import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const bucket = "question-share-images";
const siteUrl = "https://drillgre.com";

const escapeHtml = (value: unknown) => String(value ?? "").replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c] as string));

function htmlResponse(body: string, status = 200) {
  return new Response(body, { status, headers: { ...corsHeaders, "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-cache" } });
}
function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function page(title: string, description: string, imageUrl: string, questionUrl: string) {
  const imageTag = imageUrl ? `<meta property="og:image" content="${escapeHtml(imageUrl)}"><meta property="og:image:secure_url" content="${escapeHtml(imageUrl)}"><meta property="og:image:type" content="image/png"><meta property="og:image:alt" content="DrillGRE GRE practice question"><meta name="twitter:image" content="${escapeHtml(imageUrl)}">` : "";
  const safeUrl = escapeHtml(questionUrl);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><meta property="og:type" content="website"><meta property="og:site_name" content="DrillGRE"><meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}">${imageTag}<meta property="og:url" content="${safeUrl}"><meta name="twitter:card" content="${imageUrl ? "summary_large_image" : "summary"}"><link rel="canonical" href="${safeUrl}"><meta http-equiv="refresh" content="0;url=${safeUrl}"><script>location.replace(${JSON.stringify(questionUrl)});</script></head><body><p>Opening your <a href="${safeUrl}">DrillGRE question</a>…</p></body></html>`;
}

async function getQuestion(id: string) {
  const publicClient = createClient(supabaseUrl, anonKey, { auth: { persistSession: false } });
  const { data, error } = await publicClient.rpc("get_shared_gre_question", { p_question_id: id });
  if (error || !data) return null;
  return data;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const url = new URL(req.url);
  const id = url.searchParams.get("id") || url.searchParams.get("slug") || "";
  if (!id || id.length > 180) return req.method === "GET" ? htmlResponse("Question not found", 404) : jsonResponse({ error: "Invalid question identifier." }, 400);

  if (req.method === "POST") {
    const authHeader = req.headers.get("Authorization") || "";
    const token = authHeader.replace(/^Bearer\s+/i, "");
    if (!token) return jsonResponse({ error: "Sign in to prepare a social preview image." }, 401);
    const userClient = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: `Bearer ${token}` } }, auth: { persistSession: false } });
    const { data: userData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !userData.user) return jsonResponse({ error: "Your session has expired. Please sign in again." }, 401);

    const question = await getQuestion(id);
    if (!question) return jsonResponse({ error: "This question is not available for sharing." }, 404);
    let payload: { image?: string };
    try { payload = await req.json(); } catch { return jsonResponse({ error: "Invalid image payload." }, 400); }
    const encoded = String(payload.image || "").replace(/^data:image\/png;base64,/, "");
    if (!encoded || encoded.length > 6_990_000) return jsonResponse({ error: "The share image is missing or too large." }, 400);
    let bytes: Uint8Array;
    try { bytes = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0)); } catch { return jsonResponse({ error: "Invalid image encoding." }, 400); }
    if (bytes.length < 8 || bytes[0] !== 137 || bytes[1] !== 80 || bytes[2] !== 78 || bytes[3] !== 71) return jsonResponse({ error: "Only PNG share images are accepted." }, 400);

    const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
    await admin.storage.createBucket(bucket, { public: true, fileSizeLimit: "5MB", allowedMimeTypes: ["image/png"] }).catch(() => null);
    if (bytes.length > 5 * 1024 * 1024) return jsonResponse({ error: "The share image exceeds the 5 MB limit." }, 400);
    const { data: existingImages } = await admin.storage.from(bucket).list("", { search: `${id}.png`, limit: 1 });
    const alreadyPublished = (existingImages || []).some((item) => item.name === `${id}.png`);
    if (!alreadyPublished) {
      const { error: uploadError } = await admin.storage.from(bucket).upload(`${id}.png`, bytes, { contentType: "image/png", upsert: false, cacheControl: "86400" });
      if (uploadError) return jsonResponse({ error: "Could not publish the social preview image: " + uploadError.message }, 500);
    }
    const { data: publicData } = admin.storage.from(bucket).getPublicUrl(`${id}.png`);
    return jsonResponse({ imageUrl: publicData.publicUrl });
  }

  if (req.method !== "GET") return jsonResponse({ error: "Method not allowed." }, 405);
  const question = await getQuestion(id);
  if (!question) return htmlResponse(page("Question unavailable | DrillGRE", "This GRE practice question is no longer available.", "", `${siteUrl}/quant/question-bank.html`), 404);
  const questionUrl = `${siteUrl}/question/${encodeURIComponent(question.slug || id)}`;
  const topic = question.topic || question.topic_category || "GRE Quant";
  const prompt = String(question.question_text || "Practise this GRE question on DrillGRE").replace(/\s+/g, " ").trim();
  const title = `${topic} GRE Practice Question | DrillGRE`;
  const description = prompt.length > 190 ? prompt.slice(0, 187) + "…" : prompt;
  const admin = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false } });
  const { data: storedImages } = await admin.storage.from(bucket).list("", { search: `${id}.png`, limit: 1 });
  const hasImage = (storedImages || []).some((item) => item.name === `${id}.png`);
  const imageUrl = hasImage ? admin.storage.from(bucket).getPublicUrl(`${id}.png`).data.publicUrl : "";
  return htmlResponse(page(title, description, imageUrl, questionUrl));
});
