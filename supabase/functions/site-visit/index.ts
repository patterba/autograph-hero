// Counts unique visitors without cookies. Every page on autographhero.com sends one small
// request here (navigator.sendBeacon). The visitor's IP and browser name are scrambled with a
// salt that changes every day (public.site_record_visit), so nothing personal is stored.
// The same code groups page views into sessions (public.site_sessions) and adds up time on screen.
// {"q": words, "n": matches} from the /events/ search box goes to public.site_record_search instead.
// Deployed with verify_jwt false: anyone may call it; it only ever adds a scrambled code.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const BOTS = /bot|crawl|spider|slurp|preview|monitor|headless|lighthouse|pingdom|curl|wget|python|httpclient|facebookexternalhit|embedly|whatsapp/i;
const SITE = /^https:\/\/(www\.)?autographhero\.com(\/|$)/;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function rpc(name: string, args: Record<string, unknown>) {
  return fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  }).catch(() => null);
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  if (req.method !== 'POST') return new Response(null, { status: 405, headers: cors });
  const ua = req.headers.get('user-agent') || '';
  const from = req.headers.get('origin') || req.headers.get('referer') || '';
  // Only real browsers on the live site count.
  if (!ua || BOTS.test(ua) || !SITE.test(from)) return new Response(null, { status: 204, headers: cors });
  const ip = (req.headers.get('cf-connecting-ip') || req.headers.get('x-real-ip') || req.headers.get('x-forwarded-for') || '').split(',')[0].trim();
  // A page view sends an empty body or {"r": 1} (r = this browser has been here on an earlier day,
  // remembered in its own localStorage). {"t": seconds} is sent when the page is hidden or closed:
  // how long it was on screen, added to the visitor's current session.
  const text = await req.text().catch(() => '');
  let seconds: number | null = null;
  let returning = false;
  if (text) {
    let body: any = null;
    try { body = JSON.parse(text); } catch { /* not JSON */ }
    if (body && typeof body.q === 'string') {
      const n = Number(body.n);
      if (ip) await rpc('site_record_search', { p_ip: ip, p_ua: ua.slice(0, 300), p_term: body.q.slice(0, 60), p_results: Number.isFinite(n) ? Math.min(Math.max(Math.round(n), 0), 100000) : 0 });
      return new Response(null, { status: 204, headers: cors });
    }
    if (body && body.t !== undefined) {
      const t = Number(body.t); if (Number.isFinite(t)) seconds = Math.round(t);
      if (seconds === null || seconds <= 0) return new Response(null, { status: 204, headers: cors });
    } else if (body && body.r) returning = true;
  }
  if (ip) {
    await rpc('site_record_visit', seconds === null ? { p_ip: ip, p_ua: ua.slice(0, 300), p_returning: returning } : { p_ip: ip, p_ua: ua.slice(0, 300), p_seconds: Math.min(seconds, 1800) });
  }
  return new Response(null, { status: 204, headers: cors });
});
