(() => {
  "use strict";
  const SUPABASE_URL = "https://aayzpcfryixauwsytphd.supabase.co";
  const SUPABASE_KEY = "sb_publishable_hdrTlMQ0yEIzHYzJMOBDIQ_u0rWfRNz";
  if (!window.supabase?.createClient) return;
  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false }
  });
  let lastSent = 0;
  async function send(type, message) {
    const now = Date.now();
    if (now - lastSent < 5000) return;
    lastSent = now;
    try {
      const { data } = await client.auth.getSession();
      if (!data?.session) return;
      await client.rpc("report_platform_error", {
        p_error_type: String(type || "runtime_error").slice(0, 80),
        p_message: String(message || "Unknown application error").slice(0, 1200),
        p_page_path: location.pathname.slice(0, 300)
      });
    } catch (_) { /* Monitoring must never interrupt the application. */ }
  }
  window.addEventListener("error", event => {
    send("javascript_error", event.message || "JavaScript runtime error");
  });
  window.addEventListener("unhandledrejection", event => {
    const reason = event.reason;
    send("unhandled_rejection", reason?.message || String(reason || "Unhandled promise rejection"));
  });
})();