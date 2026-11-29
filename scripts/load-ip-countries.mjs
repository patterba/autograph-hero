// Loads public.ip_countries (IP ranges -> 2-letter country code) from DB-IP IP to Country Lite
// (CC BY 4.0, https://db-ip.com), via the npm package @ip-location-db/dbip-country.
// Used by public.site_record_visit for the admin "Countries · unique visitors" list.
// Run by .github/workflows/load-ip-states.yml. Needs SUPABASE_READ_KEY (a secret key: it writes past RLS).
import { execSync } from 'node:child_process';
import { createReadStream, mkdtempSync, existsSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const URL_ = (process.env.SUPABASE_URL || 'https://ravavlocylqvkmthevtv.supabase.co').replace(/\/$/, '');
const KEY = process.env.SUPABASE_READ_KEY;
if (!KEY) throw new Error('SUPABASE_READ_KEY missing');
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' };

const dir = mkdtempSync(join(tmpdir(), 'dbip-country-'));
execSync('npm pack @ip-location-db/dbip-country --silent', { cwd: dir, stdio: 'inherit' });
execSync('tar xzf *.tgz', { cwd: dir, shell: '/bin/bash' });
const pkg = join(dir, 'package');

async function read(file) {
  const out = [];
  const rl = createInterface({ input: createReadStream(join(pkg, file)) });
  for await (const line of rl) {
    const [start_ip, end_ip, country] = line.split(',');
    if (!start_ip || !end_ip || !/^[A-Z]{2}$/.test(country || '')) continue;
    out.push({ start_ip, end_ip, country });
  }
  return out;
}

let rows = [];
for (const f of ['dbip-country-ipv4.csv', 'dbip-country-ipv6.csv']) {
  if (!existsSync(join(pkg, f))) throw new Error('missing ' + f);
  const r = await read(f); console.log(f, r.length, 'ranges'); rows = rows.concat(r);
}
if (rows.length < 100000) throw new Error('Too few rows, stopping: ' + rows.length);

let res = await fetch(`${URL_}/rest/v1/ip_countries?start_ip=not.is.null`, { method: 'DELETE', headers: H });
if (!res.ok) throw new Error('clear failed ' + res.status + ' ' + await res.text());
for (let i = 0; i < rows.length; i += 5000) {
  const body = JSON.stringify(rows.slice(i, i + 5000));
  for (let tries = 0; ; tries++) {
    res = await fetch(`${URL_}/rest/v1/ip_countries`, { method: 'POST', headers: H, body });
    if (res.ok) break;
    if (tries >= 3) throw new Error('insert failed ' + res.status + ' ' + await res.text());
    await new Promise((r) => setTimeout(r, 2000));
  }
  if (i % 100000 === 0) console.log('loaded', i + 5000);
}
console.log('done', rows.length);
