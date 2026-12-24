// AdSense earnings for the admin "Analytics" tab.
// POST (admin login required): {action:"status"} | {action:"save", client_id, client_secret} -> {url}
//   | {action:"report", from, to} | {action:"disconnect"}.
// Also Google Search Console for the admin "Searches" tab, with the same OAuth client and its own
// refresh token: {action:"gsc_connect"} -> {url} | {action:"gsc_report", from, to} | {action:"gsc_disconnect"}.
// GET ?code=&state= is Google's OAuth redirect: swaps the code for a refresh token, then sends
// the browser back to /admin/. The OAuth client and refresh token live in Vault, read and written
// with the service role through public.site_adsense_settings() / site_adsense_put().
// Deployed with verify_jwt false: it checks the caller's login itself.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const SELF = 'https://ravavlocylqvkmthevtv.supabase.co/functions/v1/admin-adsense';
const ADMIN = 'https://autographhero.com/admin/';
const SCOPE = 'https://www.googleapis.com/auth/adsense.readonly';
const GSC_SCOPE = 'https://www.googleapis.com/auth/webmasters.readonly';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const back = (q: string) => new Response(null, { status: 302, headers: { Location: `${ADMIN}?${q}#analytics` } });

async function isAdmin(req: Request): Promise<boolean> {
  const auth = req.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const r = await fetch(`${SUPABASE_URL}/auth/v1/user`, { headers: { apikey: ANON_KEY, Authorization: auth } });
  if (!r.ok) return false;
  const u = await r.json().catch(() => null);
  return u?.app_metadata?.role === 'admin';
}

async function rpc(name: string, args: Record<string, unknown> = {}) {
  const r = await fetch(`${SUPABASE_URL}/rest/v1/rpc/${name}`, {
    method: 'POST',
    headers: { apikey: SERVICE_KEY, Authorization: `Bearer ${SERVICE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) throw new Error(`${name} ${r.status}`);
  const t = await r.text();
  return t ? JSON.parse(t) : null;
}
type Settings = Record<string, string | undefined>;
const settings = async (): Promise<Settings> => (await rpc('site_adsense_settings')) || {};
const put = (name: string, value: string) => rpc('site_adsense_put', { p_name: name, p_value: value });

class AdError extends Error {}

async function accessToken(s: Settings, key = 'adsense_refresh_token'): Promise<string> {
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: s.adsense_client_id!, client_secret: s.adsense_client_secret!,
      refresh_token: s[key]!, grant_type: 'refresh_token',
    }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === 'invalid_grant') {
      await put(key, '');
      throw new AdError('Google ended the ' + (key === 'gsc_refresh_token' ? 'Search Console' : 'AdSense') + ' connection (it expires after 7 days while the Google Cloud app is in "Testing"). Connect again.');
    }
    throw new AdError(`Google sign-in failed: ${j.error_description || j.error || r.status}`);
  }
  return j.access_token;
}

async function g(token: string, path: string) {
  const r = await fetch(`https://adsense.googleapis.com/v2/${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new AdError(`AdSense: ${j?.error?.message || r.status}`);
  return j;
}

// Search Console. The Google Cloud project number is the start of the OAuth client ID.
const enableUrl = (s: Settings) => {
  const p = (s.adsense_client_id || '').match(/^(\d+)-/)?.[1];
  return 'https://console.cloud.google.com/apis/library/searchconsole.googleapis.com' + (p ? `?project=${p}` : '');
};
async function gsc(token: string, path: string, body?: unknown) {
  const r = await fetch(`https://searchconsole.googleapis.com/webmasters/v3/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const m = String(j?.error?.message || r.status);
    if (/disabled|has not been used/i.test(m)) throw new AdError('The Search Console API is still off in your Google Cloud project. Turn it on with the link below, wait a minute, then reload this page.');
    throw new AdError(`Search Console: ${m}`);
  }
  return j;
}
async function gscSite(token: string): Promise<string> {
  const j = await gsc(token, 'sites');
  const mine = (j.siteEntry || []).filter((x: any) => x.permissionLevel !== 'siteUnverifiedUser' && /^(sc-domain:|https?:\/\/(www\.)?)autographhero\.com\/?$/.test(x.siteUrl)).map((x: any) => x.siteUrl as string);
  const pick = mine.find((x: string) => x.startsWith('sc-domain:')) || mine.find((x: string) => x === 'https://autographhero.com/') || mine[0];
  if (!pick) throw new AdError('That Google login has no Search Console access to autographhero.com. Disconnect, then connect with the login that does.');
  return pick;
}

async function account(token: string, s: Settings): Promise<string> {
  if (s.adsense_account) return s.adsense_account;
  const j = await g(token, 'accounts');
  const a = j.accounts?.[0]?.name;
  if (!a) throw new AdError('No AdSense account found for that Google login.');
  await put('adsense_account', a);
  return a;
}

const METRICS = ['ESTIMATED_EARNINGS', 'PAGE_VIEWS', 'PAGE_VIEWS_RPM', 'IMPRESSIONS', 'CLICKS', 'IMPRESSIONS_CTR'];
function dateArgs(from: string, to: string) {
  const [fy, fm, fd] = from.split('-'), [ty, tm, td] = to.split('-');
  return `dateRange=CUSTOM&startDate.year=${+fy}&startDate.month=${+fm}&startDate.day=${+fd}&endDate.year=${+ty}&endDate.month=${+tm}&endDate.day=${+td}`;
}
// AdSense answers {headers:[{name}], rows:[{cells:[{value}]}], totals:{cells}}; turn rows into objects.
function rows(j: any) {
  const names = (j.headers || []).map((h: any) => h.name);
  const obj = (cells: any[]) => Object.fromEntries(names.map((n: string, i: number) => {
    const v = cells?.[i]?.value;
    return [n, v != null && v !== '' && !isNaN(Number(v)) && n !== 'DATE' ? Number(v) : v];
  }));
  return { rows: (j.rows || []).map((r: any) => obj(r.cells)), totals: j.totals ? obj(j.totals.cells) : null, currency: (j.headers || []).find((h: any) => h.currencyCode)?.currencyCode || 'USD' };
}

const okDay = (d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  try {
    if (req.method === 'GET') {
      const u = new URL(req.url);
      const code = u.searchParams.get('code'), state = u.searchParams.get('state');
      const forGsc = (state || '').startsWith('gsc-');
      const flag = forGsc ? 'gsc' : 'adsense';
      if (u.searchParams.get('error')) return back(`${flag}=declined`);
      const s = await settings();
      const [want, at] = (s.adsense_state || '').split('|');
      if (!code || !state || !want || state !== want || Date.now() - Number(at) > 15 * 60000) return back(`${flag}=expired`);
      await put('adsense_state', '');
      const r = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: s.adsense_client_id!, client_secret: s.adsense_client_secret!, redirect_uri: SELF, grant_type: 'authorization_code' }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.refresh_token) return back(`${flag}=failed`);
      if (forGsc) {
        // Google lets people untick the permission on its consent screen.
        if (!String(j.scope || '').includes('webmasters')) return back('gsc=failed');
        await put('gsc_refresh_token', j.refresh_token);
        return back('gsc=connected');
      }
      await put('adsense_refresh_token', j.refresh_token);
      await put('adsense_account', '');
      return back('adsense=connected');
    }
    if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
    if (!(await isAdmin(req))) return reply({ error: 'not an admin' }, 403);
    const body = await req.json().catch(() => ({}));
    const s = await settings();

    if (body.action === 'status') return reply({ hasClient: !!(s.adsense_client_id && s.adsense_client_secret), connected: !!s.adsense_refresh_token });

    if (body.action === 'save') {
      const id = String(body.client_id || '').trim(), secret = String(body.client_secret || '').trim();
      if (id && !/\.apps\.googleusercontent\.com$/.test(id)) return reply({ error: 'That Client ID should end in .apps.googleusercontent.com' }, 400);
      if (id) await put('adsense_client_id', id);
      if (secret) await put('adsense_client_secret', secret);
      if (!(id || s.adsense_client_id) || !(secret || s.adsense_client_secret)) return reply({ error: 'Paste both the Client ID and the Client secret.' }, 400);
      const state = crypto.randomUUID();
      await put('adsense_state', `${state}|${Date.now()}`);
      const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: id || s.adsense_client_id!, redirect_uri: SELF, response_type: 'code', scope: SCOPE,
        access_type: 'offline', prompt: 'consent', state,
      });
      return reply({ url });
    }

    if (body.action === 'gsc_connect') {
      if (!s.adsense_client_id || !s.adsense_client_secret) return reply({ error: 'Connect AdSense on the Revenue tab first; Search Console uses the same Google setup.' }, 400);
      const state = `gsc-${crypto.randomUUID()}`;
      await put('adsense_state', `${state}|${Date.now()}`);
      return reply({ url: 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
        client_id: s.adsense_client_id, redirect_uri: SELF, response_type: 'code', scope: GSC_SCOPE,
        access_type: 'offline', prompt: 'consent', state,
      }) });
    }
    if (body.action === 'gsc_disconnect') { await put('gsc_refresh_token', ''); return reply({ ok: true }); }
    if (body.action === 'gsc_report') {
      if (!s.gsc_refresh_token) return reply({ connected: false, enableUrl: enableUrl(s) });
      if (!okDay(body.from) || !okDay(body.to)) return reply({ error: 'from/to must be YYYY-MM-DD' }, 400);
      try {
        const token = await accessToken(s, 'gsc_refresh_token');
        const path = `sites/${encodeURIComponent(await gscSite(token))}/searchAnalytics/query`;
        const ask = { startDate: body.from, endDate: body.to, dataState: 'all' };
        const [all, q] = await Promise.all([gsc(token, path, ask), gsc(token, path, { ...ask, dimensions: ['query'], rowLimit: 5000 })]);
        const list = (q.rows || []).map((r: any) => ({ query: r.keys[0], clicks: r.clicks, impressions: r.impressions, position: r.position }));
        const by = (a: string, b: string) => [...list].sort((x: any, y: any) => y[a] - x[a] || y[b] - x[b]);
        const t = all.rows?.[0];
        return reply({
          connected: true, queries: list.length,
          totals: { clicks: t?.clicks || 0, impressions: t?.impressions || 0, position: t?.position || 0 },
          byClicks: by('clicks', 'impressions').filter((x: any) => x.clicks > 0).slice(0, 50),
          byImpressions: by('impressions', 'clicks').slice(0, 50),
        });
      } catch (e) {
        if (e instanceof AdError) return reply({ connected: true, problem: e.message, enableUrl: enableUrl(s) });
        throw e;
      }
    }

    if (body.action === 'disconnect') {
      await put('adsense_refresh_token', ''); await put('adsense_account', '');
      return reply({ ok: true });
    }

    if (body.action === 'report') {
      if (!s.adsense_refresh_token) return reply({ connected: false, hasClient: !!s.adsense_client_id });
      if (!okDay(body.from) || !okDay(body.to)) return reply({ error: 'from/to must be YYYY-MM-DD' }, 400);
      const token = await accessToken(s);
      const acct = await account(token, s);
      const m = METRICS.map((x) => `metrics=${x}`).join('&');
      const base = `${acct}/reports:generate?${dateArgs(body.from, body.to)}&${m}`;
      const [byDay, byUnit] = await Promise.all([
        g(token, `${base}&dimensions=DATE&orderBy=%2BDATE`),
        g(token, `${base}&dimensions=AD_UNIT_NAME&orderBy=-ESTIMATED_EARNINGS`),
      ]);
      const d = rows(byDay), u = rows(byUnit);
      return reply({ connected: true, currency: d.currency, totals: d.totals, byDay: d.rows, byUnit: u.rows });
    }
    return reply({ error: 'unknown action' }, 400);
  } catch (e) {
    if (e instanceof AdError) return reply({ error: e.message });
    console.error(e);
    return reply({ error: 'Something went wrong reading AdSense.' }, 500);
  }
});
