// eBay Partner Network earnings for the admin "Revenue" tab.
// POST (admin login required): {action:"status"} | {action:"save", sid, token} | {action:"report", from, to}
//   | {action:"disconnect"}. EPN Reporting API (Basic auth, Account SID + Auth Token from
// EPN > cloud icon > API), Transaction Detail Report for earnings; perf_by_day / perf_by_campaign for clicks when the account may run them.
// Credentials live in Vault (epn_account_sid / epn_auth_token) via public.site_epn_settings() / site_epn_put().
// Deployed with verify_jwt false: it checks the caller's login itself.

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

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

// Campaign names for the IDs used on the site (build.mjs LEAGUE_EBAY / EBAY_CAMPAIGN).
const CAMPAIGNS: Record<string, string> = {
  '5339249901': 'NFL', '5339250072': 'MLB', '5339250074': 'NBA', '5339250075': 'NHL',
  '5339250312': 'Entertainment', '5339250313': 'Musicians', '5339250314': 'Authors', '5339250315': 'Artists',
};

class EpnError extends Error { status: number; constructor(m: string, status = 0) { super(m); this.status = status; } }
const okDay = (d: unknown) => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d);
// "$1,234.50" / "12.5%" / "3" -> number
const n = (v: unknown) => { const x = Number(String(v ?? '').replace(/[$,%\s]/g, '')); return isFinite(x) ? x : 0; };

async function report(sid: string, tok: string, name: string, q: Record<string, string>) {
  const auth = 'Basic ' + btoa(`${sid}:${tok}`);
  // eBay's docs show both casings of the path; try the newer lowercase one first.
  const paths = [`mediapartners/${encodeURIComponent(sid)}/reports/${name}.json`, `Mediapartners/${encodeURIComponent(sid)}/Reports/${name}.json`];
  let r: Response | null = null, text = '';
  for (const p of paths) {
    r = await fetch(`https://api.partner.ebay.com/${p}?${new URLSearchParams(q)}`, { headers: { Authorization: auth, Accept: 'application/json' } });
    text = await r.text();
    console.log(`epn ${name} ${p.split('/')[0]} -> ${r.status} ${text.slice(0, 300)}`);
    if (r.ok) break;
  }
  if (!r!.ok) {
    const why = text.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 200);
    if (r!.status === 429) throw new EpnError('eBay is rate-limiting reports right now. Try again in a minute.');
    throw new EpnError(`eBay said ${r!.status}${why ? ': ' + why : ''}`, r!.status);
  }
  let j: any;
  try { j = JSON.parse(text); } catch { throw new EpnError('eBay Partner Network sent something that isn\'t JSON.'); }
  // The wrapper isn't documented; accept a bare array or the first array found in the object.
  const list = Array.isArray(j) ? j : (j.Records || j.records || Object.values(j).find(Array.isArray) || []);
  return list as Record<string, unknown>[];
}

function tdr(sid: string, tok: string, from: string, to: string) {
  return report(sid, tok, 'ebay_partner_transaction_detail', { DATE_TYPE: 'event_date', STATUS: 'all', START_DATE: from, END_DATE: to, CHECKOUT_SITE: '0' });
}
// A report this account isn't permitted to run (403) counts as missing, not as an error.
async function optional(p: Promise<Record<string, unknown>[]>) {
  try { return await p; } catch (e) { if (e instanceof EpnError && e.status === 403) return null; throw e; }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'POST only' }, 405);
  try {
    if (!(await isAdmin(req))) return reply({ error: 'Admins only' }, 403);
    const body = await req.json().catch(() => ({}));
    const s = (await rpc('site_epn_settings')) || {};
    const connected = !!(s.epn_account_sid && s.epn_auth_token);

    if (body.action === 'status') return reply({ connected });
    if (body.action === 'disconnect') {
      await rpc('site_epn_put', { p_name: 'epn_auth_token', p_value: '' });
      return reply({ connected: false });
    }
    if (body.action === 'save') {
      const sid = String(body.sid || '').replace(/\s/g, ''), tok = String(body.token || '').replace(/\s/g, '');
      if (!sid || !tok) return reply({ error: 'Paste both the Account SID and the Auth Token.' }, 400);
      const day = (n: number) => new Date(Date.now() - n * 86400000).toISOString().slice(0, 10);
      await tdr(sid, tok, day(8), day(2)); // test first
      await rpc('site_epn_put', { p_name: 'epn_account_sid', p_value: sid });
      await rpc('site_epn_put', { p_name: 'epn_auth_token', p_value: tok });
      return reply({ connected: true });
    }
    if (body.action === 'report') {
      if (!connected) return reply({ connected: false });
      if (!okDay(body.from) || !okDay(body.to)) return reply({ error: 'Bad dates' }, 400);
      const sid = s.epn_account_sid, tok = s.epn_auth_token;
      // Earnings, sales and campaigns come from the Transaction Detail Report (every account may run it).
      // Clicks come from the performance reports, which some accounts aren't permitted to run: then clicks = null.
      const [rows, perfDay, perfCamp] = await Promise.all([
        tdr(sid, tok, body.from, body.to),
        optional(report(sid, tok, 'ebay_partner_perf_by_day', { CAMPAIGN_ID: '0', CHECKOUT_SITE: '0', START_DATE: body.from, END_DATE: body.to })),
        optional(report(sid, tok, 'ebay_partner_perf_by_campaign', { CHECKOUT_SITE: '0', START_DATE: body.from, END_DATE: body.to })),
      ]);
      const hasClicks = perfDay !== null;
      const byDayMap = new Map<string, any>();
      const dayRow = (d: string) => { let o = byDayMap.get(d); if (!o) { o = { date: d, clicks: hasClicks ? 0 : null, sales: 0, transactions: 0, earnings: 0 }; byDayMap.set(d, o); } return o; };
      const byCampMap = new Map<string, any>();
      const campRow = (id: string, nm?: string) => { let o = byCampMap.get(id); if (!o) { o = { id, name: CAMPAIGNS[id] || nm || `Campaign ${id}`, impressions: 0, clicks: perfCamp ? 0 : null, sales: 0, transactions: 0, earnings: 0 }; byCampMap.set(id, o); } return o; };
      for (const r of rows) {
        const d = String(r.EventDate ?? '').slice(0, 10);
        if (!d) continue;
        const e = n(r.Earnings), sa = n(r.Sales);
        const o = dayRow(d); o.earnings += e; o.sales += sa; o.transactions += 1;
        const c = campRow(String(r.CampaignId ?? ''), r.CampaignName as string); c.earnings += e; c.sales += sa; c.transactions += 1;
      }
      for (const r of perfDay || []) { const d = String(r.Date ?? '').slice(0, 10); if (d) dayRow(d).clicks += n(r.Clicks); }
      for (const r of perfCamp || []) { const c = campRow(String(r.CampaignId ?? '')); c.clicks += n(r.Clicks); c.impressions += n(r.Impressions); }
      const byDay = [...byDayMap.values()].sort((a, b) => a.date.localeCompare(b.date));
      const byCampaign = [...byCampMap.values()].filter((x) => x.id).sort((a, b) => b.earnings - a.earnings || (b.clicks || 0) - (a.clicks || 0));
      const totals: any = { clicks: hasClicks ? 0 : null, sales: 0, transactions: 0, earnings: 0, impressions: perfCamp ? 0 : null };
      for (const x of byDay) { totals.sales += x.sales; totals.transactions += x.transactions; totals.earnings += x.earnings; if (hasClicks) totals.clicks += x.clicks; }
      if (perfCamp) totals.impressions = byCampaign.reduce((a, x) => a + x.impressions, 0);
      return reply({ connected: true, totals, byDay, byCampaign });
    }
    return reply({ error: 'Unknown action' }, 400);
  } catch (e) {
    if (e instanceof EpnError) return reply({ error: e.message });
    console.error(e);
    return reply({ error: 'Something went wrong reaching eBay.' }, 500);
  }
});
