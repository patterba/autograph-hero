// signer-schools: finds the schools each signer attended on Wikipedia and saves them, raw, in
// public.signer_schools (items = infobox college / alma mater / education values, cats = categories
// (all visible ones except birth/death/living)). build.mjs matches them to the college list in colleges.mjs,
// so the list can change without re-reading Wikipedia.
// POST with header x-cron-secret (Vault 'weekly_alerts_secret'). Body: {} = next batch of signers with no row;
// {"names": ["..."]} = just these (re-checked); {"limit": N}; {"dry": true} = don't save.
const DB = `${Deno.env.get("SUPABASE_URL")}/rest/v1`;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const UA = "AutographHeroBot/1.0 (https://autographhero.com; signer info lookup)";
const json = (status: number, body: unknown) => Response.json(body, { status });
const db = (path: string, init: RequestInit = {}) =>
  fetch(`${DB}/${path}`, { ...init, headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } });

async function secret() {
  const r = await db("rpc/site_cron_secret", { method: "POST", body: "{}" });
  const v = r.ok ? await r.json() : "";
  return typeof v === "string" ? v.trim() : "";
}

async function wiki(params: Record<string, string>) {
  const url = `https://en.wikipedia.org/w/api.php?${new URLSearchParams({ format: "json", formatversion: "2", ...params })}`;
  const res = await fetch(url, { headers: { "User-Agent": UA } });
  if (!res.ok) throw new Error(`wikipedia ${res.status}`);
  return await res.json();
}

const FIELD = /^\s*\|\s*(college|colleges|alma[_ ]mater|education|university|school)\s*=\s*([\s\S]*?)(?=\n\s*\||\n\s*\}\})/gim;
function fieldItems(text: string) {
  const out = new Set<string>();
  for (const m of text.matchAll(FIELD)) {
    let v = m[2].replace(/<ref[\s\S]*?(<\/ref>|\/>)/gi, "").replace(/<!--[\s\S]*?-->/g, "");
    for (const l of v.matchAll(/\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|([^\]]+))?\]\]/g)) {
      out.add(l[1].trim());
      if (l[2]) out.add(l[2].trim());
    }
    v = v.replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1").replace(/\{\{[^{}]*\}\}/g, " ").replace(/<[^>]+>/g, "\n").replace(/'{2,}/g, "");
    for (const part of v.split(/[\n,;•*]|\s\(|\)/)) {
      const t = part.replace(/\s+/g, " ").trim();
      if (t.length > 1 && t.length < 90) out.add(t);
    }
  }
  return [...out];
}

async function lookup(name: string, title: string) {
  const r = await wiki({ action: "query", prop: "revisions|categories|pageprops", rvprop: "content", rvslots: "main", clshow: "!hidden", cllimit: "max", ppprop: "disambiguation", redirects: "1", titles: title });
  const p = r?.query?.pages?.[0];
  if (!p || p.missing || p.invalid) return { name, wikipedia_title: null, items: [], cats: [], status: "missing" };
  if (p.pageprops && "disambiguation" in p.pageprops) return { name, wikipedia_title: p.title, items: [], cats: [], status: "missing" };
  const text = p.revisions?.[0]?.slots?.main?.content || "";
  const cats = (p.categories || []).map((c: { title: string }) => c.title.replace(/^Category:/, "")).filter((c: string) => !/^(living people|\d{4} births|.*deaths)$/i.test(c));
  return { name, wikipedia_title: p.title, items: fieldItems(text.slice(0, 20000)), cats, status: "ok" };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "POST only" });
  const want = await secret();
  if (!want || req.headers.get("x-cron-secret") !== want) return json(401, { error: "unauthorized" });
  const body = await req.json().catch(() => ({}));
  const limit = Math.min(Number(body.limit) || 40, 200);

  let names: string[] = Array.isArray(body.names) ? body.names.filter((n: unknown) => typeof n === "string" && n.trim()).map((n: string) => n.trim()) : [];
  if (!names.length) {
    const [s, d] = await Promise.all([
      db("signings?select=athlete_names&or=(status.eq.published,and(status.eq.past,was_listed.eq.true))&limit=20000").then((r) => r.json()),
      db("signer_schools?select=name&limit=50000").then((r) => r.json()),
    ]);
    const done = new Set((d || []).map((x: { name: string }) => x.name.toLowerCase()));
    const all = new Set<string>();
    for (const row of s || []) for (const n of row.athlete_names || []) if (typeof n === "string" && n.trim() && !done.has(n.trim().toLowerCase())) all.add(n.trim());
    names = [...all];
    // Then re-check rows saved before every category was kept (v < 2), for the wrestling / MMA pages.
    if (names.length < limit) {
      const old = await db(`signer_schools?select=name&v=lt.2&limit=${limit - names.length}`).then((r) => (r.ok ? r.json() : []));
      names.push(...(old || []).map((x: { name: string }) => x.name));
    }
  }
  names = names.slice(0, limit);
  if (!names.length) return json(200, { checked: 0 });

  // Use the Wikipedia article the athlete lookup already matched, when there is one.
  const inList = names.map((n) => `"${n.replace(/["\\]/g, "")}"`).join(",");
  const ath = await db(`athletes?select=name,wikipedia_url&name=in.(${encodeURIComponent(inList)})`).then((r) => (r.ok ? r.json() : []));
  const known = new Map<string, string>();
  for (const a of ath || []) {
    const m = String(a.wikipedia_url || "").match(/\/wiki\/(.+)$/);
    if (m) known.set(a.name.toLowerCase(), decodeURIComponent(m[1]).replace(/_/g, " "));
  }

  const rows = [];
  for (const n of names) {
    try { rows.push(await lookup(n, known.get(n.toLowerCase()) || n)); }
    catch (e) { rows.push({ name: n, wikipedia_title: null, items: [], cats: [], status: "error", note: String(e) }); }
  }
  const save = rows.filter((r) => r.status !== "error").map(({ note: _n, ...r }: any) => ({ ...r, checked_at: new Date().toISOString(), v: 2 }));
  if (!body.dry && save.length) {
    const w = await db("signer_schools?on_conflict=name", { method: "POST", headers: { Prefer: "resolution=merge-duplicates" }, body: JSON.stringify(save) });
    if (!w.ok) return json(500, { error: await w.text() });
  }
  return json(200, { checked: rows.length, found: rows.filter((r) => r.items.length || r.cats.length).length, rows: body.dry ? rows : undefined });
});
