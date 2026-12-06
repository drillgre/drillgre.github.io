// Supabase Edge Function: grade-vocabulary
// Required project secret: GEMINI_API_KEY
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
  const geminiKey = Deno.env.get("GEMINI_API_KEY");
  if (!supabaseUrl || !anonKey || !geminiKey) {
    console.error("Missing SUPABASE_URL, SUPABASE_ANON_KEY, or GEMINI_API_KEY.");
    return json({ error: "The vocabulary evaluator is not configured yet." }, 503);
  }

  const authorization = req.headers.get("Authorization");
  if (!authorization?.startsWith("Bearer ")) return json({ error: "Sign in to use AI evaluation." }, 401);

  // Verify the learner's Supabase access token. Never trust a user ID supplied by the browser.
  const authResponse = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: { apikey: anonKey, Authorization: authorization },
  });
  if (!authResponse.ok) return json({ error: "Your session is invalid or has expired. Please sign in again." }, 401);

  let input: { word?: string; meanings?: string[]; synonyms?: string[]; learner_answer?: string };
  try { input = await req.json(); } catch { return json({ error: "Invalid request body." }, 400); }

  const word = String(input.word || "").trim();
  const answer = String(input.learner_answer || "").trim();
  const meanings = Array.isArray(input.meanings) ? input.meanings.map(x => String(x).slice(0, 500)).slice(0, 3) : [];
  const synonyms = Array.isArray(input.synonyms) ? input.synonyms.map(x => String(x).slice(0, 80)).slice(0, 20) : [];
  if (!word || word.length > 100 || !answer || answer.length > 1200 || !meanings.length) {
    return json({ error: "A word, reference meaning, and answer are required. Keep your answer under 1,200 characters." }, 400);
  }

  const prompt = `You are a fair, encouraging GRE vocabulary tutor. Evaluate the learner's explanation of the word "${word}".
Reference meanings: ${meanings.join(" | ")}
Synonyms: ${synonyms.join(", ") || "None supplied"}
Learner's explanation: ${answer}

Judge semantic understanding, not exact wording. Accept accurate paraphrases, synonyms, and examples that demonstrate the correct sense. Do not require every nuance when the central meaning is clear. "correct" means the core meaning is accurately conveyed. "partially_correct" means some relevant meaning is present but important meaning is missing, vague, or confused. "incorrect" means the answer does not demonstrate the meaning or gives a materially wrong meaning.
Be supportive but academically rigorous. Do not reward a merely related word or a circular restatement. If the word has multiple senses, accept a valid sense supported by the supplied reference meanings.
Return only valid JSON with these fields:
{"verdict":"correct|partially_correct|incorrect","feedback":"One or two concise sentences explaining the judgement.","missing_concept":"A short phrase describing what is missing, or an empty string.","model_answer":"A concise plain-language core meaning."}`;

  try {
    const response = await fetch("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent?key=" + encodeURIComponent(geminiKey), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.15, responseMimeType: "application/json" },
      }),
    });
    if (!response.ok) {
      const detail = await response.text();
      console.error("Gemini API error:", response.status, detail.slice(0, 1200));
      return json({ error: response.status === 429 ? "The AI tutor is busy. Please wait a moment and try again." : "Gemini could not evaluate this answer right now." }, 502);
    }
    const payload = await response.json();
    const raw = payload?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text || "").join("").trim();
    if (!raw) return json({ error: "Gemini returned an empty evaluation. Please try again." }, 502);
    const parsed = JSON.parse(raw);
    const verdict = ["correct", "partially_correct", "incorrect"].includes(parsed.verdict) ? parsed.verdict : null;
    if (!verdict) return json({ error: "Gemini returned an invalid evaluation. Please try again." }, 502);
    return json({
      verdict,
      feedback: String(parsed.feedback || "").slice(0, 600),
      missing_concept: String(parsed.missing_concept || "").slice(0, 240),
      model_answer: String(parsed.model_answer || "").slice(0, 300),
    });
  } catch (error) {
    console.error("Vocabulary grading failed:", error);
    return json({ error: "The AI evaluation service encountered an error. Please try again." }, 502);
  }
});
