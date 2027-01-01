// Autograph Hero site generator.
// Reads published signings from Supabase and writes a static site to ./dist.
// No dependencies: run with `node build.mjs` (Node 20+).

import { mkdir, writeFile, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { RARE_SIGNERS } from './rare-signers.mjs';
import { dateRange, guestEnd } from './dates.mjs';
import { POPULAR_NAMES } from './popular-names.mjs';
import { POPULAR_TEAMS } from './popular-teams.mjs';
import { findShows, MIN_GUESTS } from './shows.mjs';
import { COLLEGES, CONFERENCES, collegesFor } from './colleges.mjs';
import { PROMOTIONS, promotionsFor } from './promotions.mjs';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(ROOT, 'dist');
// Google AdSense (publisher ca-pub-8886224668564234): loader in every public page's <head>, plus /ads.txt.
const ADSENSE_CLIENT = 'ca-pub-8886224668564234';
// Display ad unit for the 8th spot in the home feed, sized to the card's photo box. Empty = no ad card.
// (The in-feed unit 5644678416 sized itself and stretched the card.)
const ADSENSE_SLOT_HOME = '9482696125'; // Display unit "Home feed photo"
// /events/ display units: spot 8, spot 20, then spot 32 and every 12 after.
const ADSENSE_SLOTS_EVENTS = ['8907981051', '7594899382', '2763364208'];
// The home feed card uses "Event 1" (2026-11-30: "Home feed photo" wasn't filling there).
const ADSENSE_SLOT_HOME_FEED = ADSENSE_SLOTS_EVENTS[0];
// Home 8th-spot ad card, back 2026-12-06 with "Event 2" to test whether that unit fills there.
const ADSENSE_SLOT_HOME_CARD = ADSENSE_SLOTS_EVENTS[1];
const ADSENSE_SLOT_SIGNING = ADSENSE_SLOTS_EVENTS[2];
// Spot 44 and below take turns: Home feed photo, Event 1, Event 2, Event 3, then again.
// Article ads (top banner, middle unit, bottom banner). Using the Event display units until dedicated
// "Article top/middle/bottom" units are made in AdSense; swap the IDs here.
const ADSENSE_SLOTS_ARTICLE = { top: '8907981051', mid: '7594899382', bottom: '2763364208' };
// Experiment (2026-11-28): 728x90 leaderboard under the header on every public page (not admin,
// not articles, which have their own top banner). Desktop/tablet only (hidden under 760px, not pushed
// when hidden). Uses the "Home feed photo" display unit until a dedicated "Top leaderboard" unit exists.
// Off: TOP_AD=off or empty this ID.
const ADSENSE_SLOT_TOP = (process.env.TOP_AD || '').toLowerCase() === 'off' ? '' : '9482696125';
// Home page: 728x90 banner after the "Coming up" grid (320x50 on phones), replaced the in-feed card 2026-12-04.
const feedBanner = () => ADS_ON && ADSENSE_SLOT_HOME_FEED ? `<div class="top-ad feed-ad"><ins class="adsbygoogle top-ad-desk" style="display:inline-block;width:728px;height:90px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_HOME_FEED}"></ins><ins class="adsbygoogle top-ad-mob" style="display:inline-block;width:320px;height:50px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_HOME_FEED}"></ins><script>(function(){var p=document.currentScript.parentNode,w=matchMedia('(min-width:760px)').matches,u=p.querySelector(w?'.top-ad-mob':'.top-ad-desk');u&&u.remove();(adsbygoogle=window.adsbygoogle||[]).push({element:p.querySelector('ins.adsbygoogle')});})();</script></div>` : '';
// Home page only (2026-12-12): desktop (1002px+ wide, room for 970 + padding) gets the 970x90 unit
// "Home Page - 970x90 (desktop)" 3010322931; tablets keep the 728x90, phones the 320x50 (unit ADSENSE_SLOT_TOP).
const ADSENSE_SLOT_HOME_TOP = '3010322931';
const homeTopAd = () => ADS_ON && ADSENSE_SLOT_TOP && ADSENSE_SLOT_HOME_TOP ? `<div class="top-ad top-ad-home"><ins class="adsbygoogle top-ad-wide" style="display:inline-block;width:970px;height:90px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_HOME_TOP}"></ins><ins class="adsbygoogle top-ad-desk" style="display:inline-block;width:728px;height:90px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_TOP}"></ins><ins class="adsbygoogle top-ad-mob" style="display:inline-block;width:320px;height:50px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_TOP}"></ins><script>(function(){var p=document.currentScript.parentNode,k=matchMedia('(min-width:1002px)').matches?'.top-ad-wide':matchMedia('(min-width:760px)').matches?'.top-ad-desk':'.top-ad-mob';p.querySelectorAll('ins.adsbygoogle').forEach(function(i){if(!i.matches(k))i.remove();});(adsbygoogle=window.adsbygoogle||[]).push({element:p.querySelector('ins.adsbygoogle')});})();</script></div>` : '';
const topAd = () => ADS_ON && ADSENSE_SLOT_TOP ? `<div class="top-ad"><ins class="adsbygoogle top-ad-desk" style="display:inline-block;width:728px;height:90px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_TOP}"></ins><ins class="adsbygoogle top-ad-mob" style="display:inline-block;width:320px;height:50px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_TOP}"></ins><script>(function(){var p=document.currentScript.parentNode,w=matchMedia('(min-width:760px)').matches,u=p.querySelector(w?'.top-ad-mob':'.top-ad-desk');u&&u.remove();(adsbygoogle=window.adsbygoogle||[]).push({element:p.querySelector('ins.adsbygoogle')});})();</script></div>` : '';
const eventsAdSlot = (k) => k < 3 ? ADSENSE_SLOTS_EVENTS[k] : [ADSENSE_SLOT_HOME, ...ADSENSE_SLOTS_EVENTS][(k - 3) % 4];
// Ad cards show unless ADS=off (AdSense approved the site 2026-11-11).
const ADS_ON = (process.env.ADS || '').toLowerCase() !== 'off';
const ADSENSE_SCRIPT = `<script>ahLate('https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}', 1);</script>`;

// The publishable key is safe to ship: the database only lets it read rows
// whose status is 'published'.
const SUPABASE_URL = (process.env.SUPABASE_URL || 'https://ravavlocylqvkmthevtv.supabase.co').replace(/\/$/, '');
const SUPABASE_KEY = process.env.SUPABASE_KEY || 'sb_publishable_a6auUU4qDwaY0vcOpHG9YA_yTMtet1O';
// The build reads signings and athletes with a private key (GitHub secret SUPABASE_READ_KEY,
// a Supabase secret key) so the tables can be closed to the public key, which ships in every
// page: otherwise anyone could download the whole database in one request. Unset = public key.
const READ_KEY = process.env.SUPABASE_READ_KEY || SUPABASE_KEY;
const BASE = (process.env.BASE_PATH || '').replace(/\/$/, '');
const NOINDEX = process.env.SITE_NOINDEX === '1';
const SITE_NAME = 'Autograph Hero';
// Public endpoint for the "Submit a signing" and sign-up forms (Supabase function site-forms).
const FORMS_URL = process.env.FORMS_URL || `${SUPABASE_URL}/functions/v1/site-forms`;
// "Email me a reminder" on signing pages and its cancel link (supabase/functions/signing-reminders).
const REMIND_URL = process.env.REMIND_URL || `${SUPABASE_URL}/functions/v1/signing-reminders`;
// Cloudflare Turnstile "are you a person" check on Submit a Signing, Sign Up, Contact and reminders.
// The site key is public (widget "Autograph Hero" in the owner's Cloudflare account); the matching
// secret is the TURNSTILE_SECRET_KEY Supabase secret. The GitHub variable TURNSTILE_SITE_KEY overrides it.
const TURNSTILE_SITE_KEY = (process.env.TURNSTILE_SITE_KEY || '0x4AAAAAAFqb9fLxUdjBVuqy').trim();
// Cloudflare Web Analytics token for autographhero.com. It is public (it sits in every page).
// The GitHub variable CF_ANALYTICS_TOKEN overrides it; set ANALYTICS=off to build without it.
const CF_ANALYTICS_TOKEN = process.env.ANALYTICS === 'off' ? '' : (process.env.CF_ANALYTICS_TOKEN || '35d2f0b32d714998a1157305df2b7064').trim();
// Contact address shown on the Terms and Privacy pages (GitHub variable CONTACT_EMAIL).
const CONTACT_EMAIL = (process.env.CONTACT_EMAIL || '').trim();
// Date the Terms and Privacy pages were last changed. Update it when you edit them.
// Google tag (Google Analytics, G-7S9BGTPL8C): right after <head> on every public page (not /admin/).
// The GitHub variable GA_ID overrides it; GA=off builds without it.
const GA_ID = process.env.GA === 'off' ? '' : (process.env.GA_ID || 'G-7S9BGTPL8C').trim();
// Google's scripts (Analytics + AdSense) load late: on the visitor's first scroll/tap/key, or 3 s after
// the page has loaded, whichever comes first, so they don't hold up the first paint on phones.
// Ad pushes made before then wait in the adsbygoogle queue. `ahLate(src, attrs)` queues one script.
const LATE_LOADER = `<script>(function(){var q=[],done=0;window.ahLate=function(src,co,at){q.push([src,co,at]);if(done)go()};function go(){done=1;q.splice(0).forEach(function(x){var e=document.createElement('script');e.async=true;if(x[1])e.crossOrigin='anonymous';if(x[2])for(var k in x[2])e.setAttribute(k,x[2][k]);e.src=x[0];document.head.appendChild(e)});}function start(){if(done)return;['scroll','pointerdown','keydown','touchstart'].forEach(function(t){removeEventListener(t,start,{passive:true})});go();}['scroll','pointerdown','keydown','touchstart'].forEach(function(t){addEventListener(t,start,{passive:true,once:true})});addEventListener('load',function(){setTimeout(start,3000)});})();</script>`;
const GA_SCRIPT = GA_ID ? `<script>ahLate('https://www.googletagmanager.com/gtm.js?id=${GA_ID}');</script>
<script>
  window.dataLayer = window.dataLayer || [];
  function gtag(){dataLayer.push(arguments);}
  gtag('js', new Date());
</script>` : '';
// Countries blocked in the .htaccess (2-letter codes); edit the default list here. Env BLOCKED_COUNTRIES overrides ('' = none).
const BLOCKED_COUNTRIES = (process.env.BLOCKED_COUNTRIES ?? 'CN').split(/[\s,]+/).map((c) => c.toUpperCase()).filter((c) => /^[A-Z]{2}$/.test(c));
const POLICY_DATE = '2027-01-01';
// Our own cookie-free unique visitor count (supabase/functions/site-visit). VISIT_COUNT=off turns it off.
const COUNT_VISITS = process.env.VISIT_COUNT !== 'off';
// Browsers where the admin page has been logged into (localStorage 'ah-nocount') send nothing.
// The beacon on every page: one POST when the page opens (a page view, which also starts or
// continues a session; {"r":1} when this browser's localStorage 'ah-first' holds an earlier day, i.e. a
// returning visitor — only that yes/no is sent), then {"t": seconds} each time the page is hidden or closed, with how long
// it was on screen since the last report. Background-tab time isn't counted.
function visitScript() {
  const url = JSON.stringify(`${SUPABASE_URL}/functions/v1/site-visit`);
  return `(function(){try{if(localStorage.getItem('ah-nocount'))return}catch(e){}var u=${url},n=navigator,d=document,on=0,ms=0,r='';function b(x){try{n.sendBeacon(u,x)}catch(e){}}` +
    `try{var t=new Date(),k=t.getFullYear()*1e4+(t.getMonth()+1)*100+t.getDate(),f=+localStorage.getItem('ah-first');if(f&&f<k)r='{"r":1}';else if(!f)localStorage.setItem('ah-first',k)}catch(e){}b(r||undefined);` +
    `function start(){if(d.visibilityState==='visible'&&!on)on=Date.now()}` +
    `function report(){if(on){ms+=Date.now()-on;on=0}var s=Math.round(ms/1000);if(s>0){ms=0;b(JSON.stringify({t:s}))}}` +
    `start();d.addEventListener('visibilitychange',function(){d.visibilityState==='hidden'?report():start()});addEventListener('pagehide',report);addEventListener('pageshow',function(e){if(e.persisted){b(r||undefined);start()}})})()`;
}
// The live address, for canonical links, the sitemap and share previews.
const ORIGIN = (process.env.SITE_ORIGIN || 'https://autographhero.com').replace(/\/$/, '');
// Search engine ownership checks (Google Search Console / Bing Webmaster Tools, "HTML tag" method).
// These codes are public: they only prove who owns the site. GitHub variables can override them.
const GOOGLE_VERIFY = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
const BING_VERIFY = (process.env.BING_SITE_VERIFICATION || '').trim();
// impact.com (affiliate network) site ownership check. Public code; IMPACT_SITE_VERIFICATION overrides.
// impact.com text-segment check: plain text in the home page footer. IMPACT_TEXT_VERIFICATION overrides.
const IMPACT_TEXT = (process.env.IMPACT_TEXT_VERIFICATION || '668d26ab-e667-4dde-bd04-babb9ce1dffd').trim();
const IMPACT_VERIFY = (process.env.IMPACT_SITE_VERIFICATION || 'fd349ada-ad40-4870-befa-5821ac33e845').trim();
// IndexNow (Bing, Yandex, Seznam, Naver): the build writes /<key>.txt and the publish workflow
// sends changed URLs (scripts/indexnow.mjs). The key is public by design; it only proves the site
// owns the submissions. A GitHub variable INDEXNOW_KEY can replace it (8-128 letters, digits or -).
const INDEXNOW_KEY = (process.env.INDEXNOW_KEY || '50ef44119e63bde18290c2a7944e0969').trim();
const US_STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ');
const SPORT_CHOICES = ['Football', 'Baseball', 'Basketball', 'Hockey', 'Soccer', 'Wrestling', 'MMA', 'Golf', 'Racing', 'Entertainment', 'Other'];

const COLUMNS = [
  'id', 'title', 'athlete_names', 'signing_type', 'event_date', 'event_date_text',
  'event_time_text', 'order_deadline', 'venue', 'city', 'state', 'price_min', 'price_max',
  'prices', 'sport', 'team_city', 'listing_url', 'image_url', 'image_source',
  'image_credit', 'image_license', 'image_page_url', 'status', 'updated_at', 'published_at',
  'signing_types', 'is_rumor', 'source_id', 'autograph_type', 'last_seen_at',
];

// Crawlers that collect pages to train AI models or build datasets (robots.txt tokens; most also
// appear in their user agent). AI *search indexers* that cite the site stay allowed for GEO and are
// deliberately not here: OAI-SearchBot, Claude-SearchBot, PerplexityBot, MistralAI-Index,
// meta-webindexer, Amzn-SearchBot, DuckAssistBot, YouBot, Applebot, Google-Extended, and every
// search engine (Googlebot, bingbot...).
const AI_TRAINING_BOTS = [
  'GPTBot', 'ClaudeBot', 'anthropic-ai', 'Claude-Web', 'CCBot', 'Applebot-Extended', 'Bytespider',
  'meta-externalagent', 'FacebookBot', 'cohere-ai', 'cohere-training-data-crawler', 'Diffbot',
  'omgili', 'Omgilibot', 'ImagesiftBot', 'Timpibot', 'AI2Bot', 'PanguBot', 'img2dataset',
  'MistralAI-Training', 'Amazonbot', 'Google-CloudVertexBot', 'GoogleOther', 'ProRataInc',
  'Kangaroo Bot', 'Webzio-Extended', 'iaskspider', 'TikTokSpider', 'GrokBot', 'xAI-Bot',
  'DeepSeekBot', 'Brightbot', 'QualifiedBot', 'Crawlspace',
];
// AI assistants and agents that open a page when someone asks a chatbot about it (they copy the
// page into the chat). Most say robots.txt doesn't apply to them, so the .htaccess refuses them.
const AI_USER_FETCHERS = [
  'ChatGPT-User', 'Claude-User', 'Perplexity-User', 'MistralAI-User', 'Amzn-User',
  'meta-externalfetcher', 'Google-GeminiNotebook', 'Google-Agent', 'Diffbot-User', 'Manus-User',
  'DuckAssistBot-User', 'Kimi-User',
];
// AI browsing agents that look like Chrome but sign their requests (Web Bot Auth "Signature-Agent"
// header): ChatGPT agent / OpenAI's cloud browser, Google's agent.
const AI_SIGNED_AGENTS = ['chatgpt.com', 'agent.bot.goog'];
// Scraping libraries and headless browsers (refused in .htaccess; no real visitor sends these).
const SCRAPER_TOOLS = [
  'Scrapy', 'python-requests', 'python-urllib', 'aiohttp', 'httpx', 'Go-http-client', 'node-fetch',
  'axios', 'okhttp', 'libwww-perl', 'Wget', 'HeadlessChrome', 'PhantomJS', 'Puppeteer', 'Playwright',
  'Selenium', 'colly', 'Crawl4AI', 'Firecrawl',
];

const TYPE_LABEL = { public: 'In person', private: 'Private signing', 'mail-in': 'Mail-in', unknown: 'Signing' };
const TYPE_BLURB = {
  public: 'Meet the signer in person at the venue.',
  private: 'Not open to the public. Send in or drop off your item and the promoter gets it signed.',
  'mail-in': 'Order online, mail in your item (or buy one from the promoter) and it is shipped back signed.',
  unknown: 'Check the organizer page for how this signing works.',
};

// ---------- helpers ----------

const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function safeUrl(u) {
  try {
    const url = new URL(String(u));
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.href : null;
  } catch {
    return null;
  }
}

const slugify = (s) => String(s).toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);

const isDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s);
const toUTC = (s) => new Date(`${s}T00:00:00Z`);
const fmt = (s, opts) => new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', ...opts }).format(toUTC(s));
const longDate = (s) => fmt(s, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
const shortDate = (s) => fmt(s, { weekday: 'short', month: 'short', day: 'numeric' });
const compact = (s) => s.replaceAll('-', '');
const nextDay = (s) => new Date(toUTC(s).getTime() + 86400000).toISOString().slice(0, 10);

// "Today" on the US west coast, so a listing stays up through its whole day nationwide.
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date());

// Price add-ons that aren't the price of an autograph: authentication (JSA, PSA, Beckett,
// holograms, grading) and inscriptions. They stay in the full price list on the signing page
// but never set the "From $xx" teaser, the price range or the description.
const ADDON_CATEGORIES = new Set(['authentication', 'inscription']);
const ADDON_ITEM = /authenticat|certificat|hologram|\bcoa\b|\bgrading\b|inscription/i;
const isAddon = (p) => (typeof p.category === 'string' && ADDON_CATEGORIES.has(p.category.toLowerCase())) || (!p.category && ADDON_ITEM.test(p.item));

function money(n) {
  if (n === null || n === undefined || n === '') return null;
  const v = Number(n);
  if (!Number.isFinite(v)) return null;
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(v) ? 0 : 2, maximumFractionDigits: 2 });
}

function joinNames(names) {
  if (names.length <= 1) return names[0] || '';
  if (names.length === 2) return names.join(' & ');
  return `${names.slice(0, -1).join(', ')} & ${names.at(-1)}`;
}

const link = (p) => `${BASE}${p}`;
const abs = (p) => ORIGIN + link(p);
// Structured data for search engines. "<" is escaped so scraped text can't close the script tag.
const jsonLd = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`;
const mdy = (s) => fmt(s, { month: 'short', day: 'numeric', year: 'numeric' });
// Asset links carry a short hash of the file, so browsers and the host's cache
// fetch the new CSS/JS as soon as it changes instead of keeping an old copy.
// Speed (2026-12-14): site.css is inlined into every page so it no longer blocks the first paint
// (Lighthouse "render-blocking requests"). Comments and extra whitespace are stripped; CSS=link goes back to the file.
const INLINE_CSS = process.env.CSS === 'link' ? '' : readFileSync(path.join(ROOT, '/assets/site.css'), 'utf8')
  .replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{};,>])\s*/g, '$1').replace(/;}/g, '}').replace(/<\/style/gi, '<\\/style').trim();
const asset = (p) => {
  const v = createHash('sha1').update(readFileSync(path.join(ROOT, p))).digest('hex').slice(0, 8);
  return `${link(p)}?v=${v}`;
};

// ---------- data ----------

async function loadSignings() {
  const qs = new URLSearchParams({
    select: COLUMNS.join(','),
    // 'past' rows are signings that were on the site and have happened (Signing Archives).
    // Same rows the public read rules allowed, so a private key (which skips those rules) sees no more.
    or: '(status.eq.published,and(status.eq.past,was_listed.is.true))',
    order: 'event_date.asc.nullslast,id.asc',
  });
  // Supabase caps each response (1000 rows by default), so read in pages until one comes back short.
  const PAGE = 1000;
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const res = await fetch(`${SUPABASE_URL}/rest/v1/signings?${qs}`, {
      headers: { apikey: READ_KEY, Range: `${from}-${from + PAGE - 1}`, 'Range-Unit': 'items' },
    });
    if (!res.ok) throw new Error(`Supabase returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const page = await res.json();
    if (!Array.isArray(page)) throw new Error('Supabase did not return a list of signings');
    rows.push(...page);
    if (page.length < PAGE) break;
  }
  return rows;
}

// For the deploy report (build-info.txt, next to build.mjs, never uploaded): which key the build
// read with, and whether that key can see a private table (proof it's a real secret key).
async function writeBuildInfo(rows) {
  const lines = [`Read key: ${READ_KEY === SUPABASE_KEY ? 'public' : 'private'}`, `Signings read: ${rows.length}`];
  if (READ_KEY !== SUPABASE_KEY) {
    try {
      const res = await fetch(`${SUPABASE_URL}/rest/v1/submissions?select=id&limit=1`, { method: 'HEAD', headers: { apikey: READ_KEY, Prefer: 'count=exact' } });
      const total = Number((res.headers.get('content-range') || '').split('/')[1]);
      lines.push(`Private key works: ${res.ok && total > 0 ? 'yes' : `no (status ${res.status})`}`);
    } catch (err) {
      lines.push(`Private key works: unknown (${err.message})`);
    }
  }
  await writeFile(path.join(ROOT, 'build-info.txt'), lines.join('\n') + '\n');
}

// Schools each signer went to (public.signer_schools, filled from Wikipedia by the edge function
// signer-schools), matched to the colleges in colleges.mjs and the wrestling/MMA promotions in promotions.mjs
// (from the article's categories). Name (lowercase) -> { colleges, promos }.
async function loadSchools() {
  const out = new Map();
  try {
    const qs = new URLSearchParams({ select: 'name,items,cats', status: 'eq.ok', limit: '50000' });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/signer_schools?${qs}`, { headers: { apikey: READ_KEY } });
    if (!res.ok) throw new Error(`Supabase returned ${res.status}`);
    for (const r of await res.json()) {
      if (typeof r?.name !== 'string') continue;
      const colleges = collegesFor(r);
      const promos = promotionsFor(r);
      if (colleges.length || promos.length) out.set(r.name.trim().toLowerCase(), { colleges, promos });
    }
  } catch (err) {
    console.warn(`Could not load signer schools (${err.message}); building college pages without them.`);
  }
  return out;
}

// Teams come from public.athletes, which the weekly crawl fills from Wikipedia.
// The public key only sees rows marked 'confirmed'. If this fails, the site
// still builds, just without team names.
async function loadAthletes() {
  const byName = new Map();
  try {
    const qs = new URLSearchParams({ select: 'name,sport,teams,image_url,image_credit,image_license,image_page_url', status: 'eq.confirmed', limit: '5000' });
    const res = await fetch(`${SUPABASE_URL}/rest/v1/athletes?${qs}`, { headers: { apikey: READ_KEY } });
    if (!res.ok) throw new Error(`Supabase returned ${res.status}`);
    const rows = await res.json();
    for (const a of Array.isArray(rows) ? rows : []) {
      if (typeof a?.name !== 'string' || !Array.isArray(a.teams)) continue;
      const key = a.name.trim().toLowerCase();
      byName.set(key, [...(byName.get(key) || []), a]);
    }
  } catch (err) {
    console.warn(`Could not load athlete teams (${err.message}); building without them.`);
  }
  return byName;
}

const THIS_YEAR = Number(TODAY.slice(0, 4));

// Team pages (/teams/<slug>/) are made only for teams in these leagues. Players' other teams
// (barnstorming, overseas, minor leagues) still show as text and still match searches,
// but a page for them would be near-empty and drag down how search engines rate the site.
const HUB_LEAGUES = new Set(['MLB', 'NFL', 'NBA', 'NHL', 'WNBA', 'MLS']);
let MAJOR_TEAMS = new Set();
// Every current team in the four big leagues, so the league pages (/categories/sports/<league>/)
// list all of them, even before we know a signer from that team. Names match Wikipedia's.
const LEAGUES = [
  { key: 'NFL', name: 'NFL', long: 'football', teams: ['Arizona Cardinals', 'Atlanta Falcons', 'Baltimore Ravens', 'Buffalo Bills', 'Carolina Panthers', 'Chicago Bears', 'Cincinnati Bengals', 'Cleveland Browns', 'Dallas Cowboys', 'Denver Broncos', 'Detroit Lions', 'Green Bay Packers', 'Houston Texans', 'Indianapolis Colts', 'Jacksonville Jaguars', 'Kansas City Chiefs', 'Las Vegas Raiders', 'Los Angeles Chargers', 'Los Angeles Rams', 'Miami Dolphins', 'Minnesota Vikings', 'New England Patriots', 'New Orleans Saints', 'New York Giants', 'New York Jets', 'Philadelphia Eagles', 'Pittsburgh Steelers', 'San Francisco 49ers', 'Seattle Seahawks', 'Tampa Bay Buccaneers', 'Tennessee Titans', 'Washington Commanders'] },
  { key: 'MLB', name: 'MLB', long: 'baseball', teams: ['Arizona Diamondbacks', 'Athletics', 'Atlanta Braves', 'Baltimore Orioles', 'Boston Red Sox', 'Chicago Cubs', 'Chicago White Sox', 'Cincinnati Reds', 'Cleveland Guardians', 'Colorado Rockies', 'Detroit Tigers', 'Houston Astros', 'Kansas City Royals', 'Los Angeles Angels', 'Los Angeles Dodgers', 'Miami Marlins', 'Milwaukee Brewers', 'Minnesota Twins', 'New York Mets', 'New York Yankees', 'Philadelphia Phillies', 'Pittsburgh Pirates', 'San Diego Padres', 'San Francisco Giants', 'Seattle Mariners', 'St. Louis Cardinals', 'Tampa Bay Rays', 'Texas Rangers', 'Toronto Blue Jays', 'Washington Nationals'] },
  { key: 'NBA', name: 'NBA', long: 'basketball', teams: ['Atlanta Hawks', 'Boston Celtics', 'Brooklyn Nets', 'Charlotte Hornets', 'Chicago Bulls', 'Cleveland Cavaliers', 'Dallas Mavericks', 'Denver Nuggets', 'Detroit Pistons', 'Golden State Warriors', 'Houston Rockets', 'Indiana Pacers', 'Los Angeles Clippers', 'Los Angeles Lakers', 'Memphis Grizzlies', 'Miami Heat', 'Milwaukee Bucks', 'Minnesota Timberwolves', 'New Orleans Pelicans', 'New York Knicks', 'Oklahoma City Thunder', 'Orlando Magic', 'Philadelphia 76ers', 'Phoenix Suns', 'Portland Trail Blazers', 'Sacramento Kings', 'San Antonio Spurs', 'Toronto Raptors', 'Utah Jazz', 'Washington Wizards'] },
  { key: 'NHL', name: 'NHL', long: 'hockey', teams: ['Anaheim Ducks', 'Boston Bruins', 'Buffalo Sabres', 'Calgary Flames', 'Carolina Hurricanes', 'Chicago Blackhawks', 'Colorado Avalanche', 'Columbus Blue Jackets', 'Dallas Stars', 'Detroit Red Wings', 'Edmonton Oilers', 'Florida Panthers', 'Los Angeles Kings', 'Minnesota Wild', 'Montreal Canadiens', 'Nashville Predators', 'New Jersey Devils', 'New York Islanders', 'New York Rangers', 'Ottawa Senators', 'Philadelphia Flyers', 'Pittsburgh Penguins', 'San Jose Sharks', 'Seattle Kraken', 'St. Louis Blues', 'Tampa Bay Lightning', 'Toronto Maple Leafs', 'Utah Mammoth', 'Vancouver Canucks', 'Vegas Golden Knights', 'Washington Capitals', 'Winnipeg Jets'] },
  { key: 'WNBA', name: 'WNBA', long: 'basketball', teams: ['Atlanta Dream', 'Chicago Sky', 'Connecticut Sun', 'Dallas Wings', 'Golden State Valkyries', 'Indiana Fever', 'Las Vegas Aces', 'Los Angeles Sparks', 'Minnesota Lynx', 'New York Liberty', 'Phoenix Mercury', 'Portland Fire', 'Seattle Storm', 'Toronto Tempo', 'Washington Mystics'] },
];
// Former names -> today's franchise, so an Oakland Raiders great also shows on the Las Vegas Raiders page.
const FRANCHISE_OF = {
  'Oakland Raiders': 'Las Vegas Raiders', 'Los Angeles Raiders': 'Las Vegas Raiders', 'San Diego Chargers': 'Los Angeles Chargers',
  'St. Louis Rams': 'Los Angeles Rams', 'Houston Oilers': 'Tennessee Titans', 'Tennessee Oilers': 'Tennessee Titans',
  'Washington Redskins': 'Washington Commanders', 'Washington Football Team': 'Washington Commanders', 'St. Louis Cardinals (NFL)': 'Arizona Cardinals',
  'Phoenix Cardinals': 'Arizona Cardinals', 'Baltimore Colts': 'Indianapolis Colts', 'Boston Patriots': 'New England Patriots',
  'Oakland Athletics': 'Athletics', 'Kansas City / Oakland Athletics': 'Athletics', 'Kansas City Athletics': 'Athletics', 'Philadelphia Athletics': 'Athletics',
  'Cleveland Indians': 'Cleveland Guardians', 'Florida Marlins': 'Miami Marlins', 'Tampa Bay Devil Rays': 'Tampa Bay Rays', 'Montreal Expos': 'Washington Nationals',
  'Anaheim Angels': 'Los Angeles Angels', 'California Angels': 'Los Angeles Angels', 'California / Anaheim Angels': 'Los Angeles Angels', 'Los Angeles Angels of Anaheim': 'Los Angeles Angels',
  'Brooklyn Dodgers': 'Los Angeles Dodgers', 'New York Giants (baseball)': 'San Francisco Giants', 'Seattle Pilots': 'Milwaukee Brewers',
  'New Jersey Nets': 'Brooklyn Nets', 'Seattle SuperSonics': 'Oklahoma City Thunder', 'Washington Bullets': 'Washington Wizards', 'Washington Bullets / Wizards': 'Washington Wizards',
  'Vancouver Grizzlies': 'Memphis Grizzlies', 'Charlotte Bobcats': 'Charlotte Hornets', 'New Orleans Hornets': 'New Orleans Pelicans', 'Cincinnati Royals': 'Sacramento Kings',
  'Kansas City Kings': 'Sacramento Kings', 'San Diego Clippers': 'Los Angeles Clippers', 'Buffalo Braves': 'Los Angeles Clippers', 'New Orleans Jazz': 'Utah Jazz',
  'Mighty Ducks of Anaheim': 'Anaheim Ducks', 'Hartford Whalers': 'Carolina Hurricanes', 'Quebec Nordiques': 'Colorado Avalanche', 'Minnesota North Stars': 'Dallas Stars',
  'Atlanta Thrashers': 'Winnipeg Jets', 'Atlanta Flames': 'Calgary Flames', 'Kansas City Scouts': 'New Jersey Devils', 'Colorado Rockies (NHL)': 'New Jersey Devils',
  'Phoenix Coyotes': 'Utah Mammoth', 'Arizona Coyotes': 'Utah Mammoth',
  'San Antonio Stars': 'Las Vegas Aces', 'San Antonio Silver Stars': 'Las Vegas Aces', 'Utah Starzz': 'Las Vegas Aces',
  'Detroit Shock': 'Dallas Wings', 'Tulsa Shock': 'Dallas Wings', 'Orlando Miracle': 'Connecticut Sun',
};
const leaguePath = (lg) => `/categories/sports/${slugify(lg.key)}/`;
// Team name -> league key, from the lists above and from signers' Wikipedia teams (old names like
// Oakland Raiders). A name used in two leagues (St. Louis Cardinals) keeps its list league.
let TEAM_LEAGUE = new Map();
function majorTeams(athletes) {
  const out = new Set();
  const league = new Map();
  for (const lg of LEAGUES) for (const t of lg.teams) { out.add(t); league.set(t, lg.key); }
  for (const rows of athletes.values()) {
    for (const a of rows) {
      for (const t of a.teams || []) {
        if (t && typeof t.team === 'string' && t.team.trim() && HUB_LEAGUES.has(t.league)) {
          const name = t.team.trim();
          out.add(name);
          if (!league.has(name)) league.set(name, t.league);
        }
      }
    }
  }
  TEAM_LEAGUE = league;
  return out;
}
const hasTeamPage = (name) => MAJOR_TEAMS.has(String(name).trim());

// All teams for the signers, in career order, plus the one they are best known for
// (the most years across all stints).
function teamsFor(names, sport, athletes) {
  const years = new Map();
  let anyYears = false;
  let current = null;
  for (const n of names) {
    const rows = athletes.get(n.trim().toLowerCase()) || [];
    const row = rows.find((a) => a.sport === sport) || rows[0];
    const stints = (row?.teams || []).filter((t) => t && typeof t.team === 'string' && t.team.trim());
    stints.forEach((t, i) => {
      const from = Number.isInteger(t.from_year) ? t.from_year : null;
      // A missing end year means "current" only on the last stint; otherwise count one season.
      const to = Number.isInteger(t.to_year) ? t.to_year : i === stints.length - 1 ? THIS_YEAR : from;
      const span = from && to ? Math.max(1, to - from + 1) : 0;
      if (span) anyYears = true;
      years.set(t.team, (years.get(t.team) || 0) + span);
      // An active player (last stint has a start year and no end year) is shown with today's team.
      if (i === stints.length - 1 && from && !Number.isInteger(t.to_year) && names.length === 1) current = t.team;
    });
  }
  const teams = [...years.keys()];
  // Without any years we can't tell which team they're known for, so don't pick one.
  const primary = current || anyYears && teams.reduce((best, t) => (best === null || years.get(t) > years.get(best) ? t : best), null) || null;
  return { teams, primary };
}

// A freely licensed Wikimedia Commons photo of the first signer that has one.
function freePhotoFor(names, sport, athletes) {
  for (const n of names) {
    const rows = athletes.get(n.trim().toLowerCase()) || [];
    const a = rows.find((r) => r.sport === sport && r.image_url) || rows.find((r) => r.image_url);
    const url = a && safeUrl(a.image_url);
    if (url) {
      return { url, credit: a.image_credit || 'Wikimedia Commons', license: a.image_license || null, page: safeUrl(a.image_page_url), wikimedia: true, of: n };
    }
  }
  return null;
}

// Two people can share a name: the voice actor Kyle Phillips is not the catcher, and Matt Ryan of
// "Constantine" is not the quarterback. The team lookup goes by name, so a row whose own sport isn't a
// sport, for someone listed only at entertainment events, has matched the wrong article: drop its teams
// and photo. Someone also listed by a sports source (Tino Martinez, filed under "Other") keeps them.
function dropWrongTeams(rows, athletes) {
  const sporty = new Set(), seen = new Set();
  for (const r of rows) for (const n of Array.isArray(r.athlete_names) ? r.athlete_names : []) {
    const k = String(n).trim().toLowerCase();
    seen.add(k);
    if (r.autograph_type !== 'Entertainment' || realSport(r.sport)) sporty.add(k);
  }
  for (const [k, list] of athletes) for (const a of list) {
    if (!a.teams.length || realSport(a.sport)) continue;
    if (String(a.sport).toLowerCase() === 'entertainment' || (seen.has(k) && !sporty.has(k))) {
      Object.assign(a, { teams: [], image_url: null, wrongPerson: true });
    }
  }
}

// The same appearance is often listed on several pages (the show's site, its ticket shop). Upcoming
// in-person rows with the same signers, day and city, from the same source or at the same venue, become
// one listing: the row with the most detail wins, takes any time, prices or photo it lacks from the
// others, and the other addresses forward to it (`copies`).
function mergeCopies(list) {
  const flat = (v) => String(v || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const score = (s) => (s.prices.length ? 4 : 0) + (s.timeText ? 2 : 0) + (s.photo ? 1 : 0) - (s.rumor ? 8 : 0);
  const groups = new Map(), out = [];
  for (const s of list) {
    if (s.past || !s.inPerson || !s.eventDate || !s.city || !s.names.length) { out.push(s); continue; }
    const key = [s.names.map(flat).sort().join('+'), s.eventDate, flat(s.city), s.state].join('|');
    const near = (groups.get(key) || []).find((g) => g.some((x) => (x.sourceId !== null && x.sourceId === s.sourceId) || (s.venue && flat(x.venue?.split(',')[0]) === flat(s.venue.split(',')[0]))));
    if (near) near.push(s); else groups.set(key, [...(groups.get(key) || []), [s]]);
  }
  for (const gs of groups.values()) for (const g of gs) {
    g.sort((a, b) => score(b) - score(a) || a.id - b.id);
    const [best, ...rest] = g;
    for (const o of rest) {
      best.timeText ||= o.timeText;
      best.venue ||= o.venue;
      best.deadline ||= o.deadline;
      best.photo ||= o.photo;
      if (!best.prices.length && o.prices.length) for (const k of ['prices', 'priceMin', 'priceMax', 'priceLow', 'priceHigh', 'baseAuto']) best[k] = o[k];
      best.types = [...new Set([...best.types, ...o.types])].filter((t, _, a) => t !== 'unknown' || a.length === 1);
      best.mailIn = best.types.includes('mail-in');
      if (o.checked && (!best.checked || o.checked > best.checked)) best.checked = o.checked;
    }
    best.location = [best.venue, best.city, best.state].filter(Boolean).join(', ');
    best.copies = rest;
    out.push(best);
  }
  return out;
}

const cityKey = (c) => String(c || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
// data/cities.json: state → city → [lat, lon], averaged from ZIP code centers (same data as assets/zips/).
const CITIES = JSON.parse(readFileSync(path.join(ROOT, 'data/cities.json'), 'utf8'));
Object.assign(CITIES.MD, { 'national harbor': [38.78, -77.02] });
Object.assign(CITIES.WA, { 'lake forest park': [47.76, -122.28] });
Object.assign(CITIES.IL, { rosemont: [41.99, -87.87] });
function latLon(city, state) {
  const k = cityKey(city), st = CITIES[stateCode(state) || ''];
  return k && st ? st[k] || st[k.replace(/^st /, 'saint ')] || st[k.replace(/^saint /, 'st ')] || null : null;
}

function shape(row, athletes) {
  const names = Array.isArray(row.athlete_names) ? row.athlete_names.filter((n) => typeof n === 'string' && n.trim()) : [];
  const name = joinNames(names) || row.title || 'Autograph signing';
  const eventDate = isDate(row.event_date) ? row.event_date : null;
  const deadline = isDate(row.order_deadline) ? row.order_deadline : null;
  const sortDate = eventDate || deadline;
  // Last day of a multi-day show, so it stays listed until it's over.
  const endDate = eventDate ? guestEnd(row.event_date_text, eventDate) : null;
  const range = dateRange(row.event_date_text, eventDate);
  // A signing can be several things at once (in person AND mail-in): signing_types lists them,
  // signing_type is the primary one.
  const listed = [...new Set((Array.isArray(row.signing_types) ? row.signing_types : []).filter((t) => typeof t === 'string' && TYPE_LABEL[t]))];
  const type = TYPE_LABEL[row.signing_type] && row.signing_type !== 'unknown' ? row.signing_type : (listed[0] || 'unknown');
  const types = listed.length ? listed : [type];
  // Fan submissions without a link get a placeholder address (/add/#submission-N): no button for it.
  const listingUrl = /autographhero\.com\/add\/#submission-/i.test(String(row.listing_url || '')) ? null : safeUrl(row.listing_url);
  const host = listingUrl ? new URL(listingUrl).hostname.replace(/^www\./, '') : null;
  const source = row.image_source === 'promoter' && row.image_credit ? row.image_credit : host;
  const place = [row.city, row.state].filter(Boolean).join(', ');
  // The teaser range comes from the itemized prices without add-ons when there are any;
  // otherwise from the stored price_min / price_max.
  const itemized = Array.isArray(row.prices)
    ? row.prices.filter((p) => p && typeof p.item === 'string' && Number.isFinite(Number(p.price)) && p.price !== null && p.price !== '')
    : [];
  const real = itemized.filter((p) => !isAddon(p)).map((p) => Number(p.price));
  const [low, high] = itemized.length
    ? (real.length ? [Math.min(...real), Math.max(...real)] : [null, null])
    : [row.price_min, row.price_max].map((v) => (v !== null && v !== '' && Number.isFinite(Number(v)) ? Number(v) : null));
  const priceMin = money(low);
  const priceMax = money(high);
  // Base autograph price: the cheapest plain autograph ticket (category 'autograph'), so signed
  // items, photo ops and combos don't count; listings without categories fall back to the low end.
  const autos = itemized.filter((p) => String(p.category || '').toLowerCase() === 'autograph').map((p) => Number(p.price));
  const baseAuto = autos.length ? Math.min(...autos) : low;
  const { teams, primary } = teamsFor(names, row.sport, athletes);
  // Promoter photo first; a free Commons photo of the player is the backup, used when
  // there is no promoter photo or it fails to load in the browser.
  const ownUrl = safeUrl(row.image_url);
  const own = ownUrl
    ? { url: ownUrl, credit: row.image_credit || null, license: row.image_license || null, page: safeUrl(row.image_page_url), wikimedia: row.image_source === 'wikimedia' }
    : null;
  const free = freePhotoFor(names, row.sport, athletes);
  const mainPhoto = own || free;
  const fallbackPhoto = own && free && free.url !== own.url ? free : null;
  const prices = Array.isArray(row.prices)
    ? row.prices.filter((p) => p && typeof p.item === 'string' && money(p.price)).map((p) => ({ item: p.item, price: money(p.price) }))
    : [];
  return {
    id: row.id,
    sourceId: row.source_id ?? null,
    slug: `${row.id}-${slugify(name) || 'signing'}`,
    name,
    names,
    title: row.title || name,
    type,
    types,
    inPerson: types.includes('public'),
    mailIn: types.includes('mail-in'),
    // Mail-in only: no place to go to, ships anywhere.
    mailOnly: types.includes('mail-in') && !types.includes('public'),
    rumor: row.is_rumor === true,
    eventDate,
    eventDateText: row.event_date_text || null,
    timeText: row.event_time_text || null,
    deadline,
    deadlinePassed: Boolean(deadline && deadline < TODAY),
    sortDate,
    endDate,
    showStart: range?.start || eventDate,
    showEnd: range?.end || eventDate,
    // When the crawl last found this listing on the organizer's page (Pacific day).
    checked: row.last_seen_at && Number.isFinite(Date.parse(row.last_seen_at)) ? new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles' }).format(new Date(row.last_seen_at)) : null,
    copies: [],
    // Over: the date has gone by, or the weekly crawl has marked it past.
    past: row.status === 'past' || !(sortDate && (endDate || sortDate) >= TODAY),
    venue: row.venue || null,
    city: row.city || null,
    state: row.state || null,
    place,
    ll: latLon(row.city, row.state),
    location: [row.venue, row.city, row.state].filter(Boolean).join(', '),
    priceMin,
    priceMax,
    priceLow: low,
    priceHigh: high,
    baseAuto,
    prices,
    sport: row.sport || null,
    teamCity: row.team_city || null,
    // Last time the crawl touched this row (YYYY-MM-DD), for the sitemap's lastmod.
    updated: typeof row.updated_at === 'string' && isDate(row.updated_at.slice(0, 10)) ? row.updated_at.slice(0, 10) : null,
    // When it first went live on the site (ms), for the home page's "Added this week" count.
    publishedAt: typeof row.published_at === 'string' && Number.isFinite(Date.parse(row.published_at)) ? Date.parse(row.published_at) : null,
    teams,
    primaryTeam: primary,
    listingUrl,
    host,
    source,
    photo: mainPhoto,
    photoFallback: fallbackPhoto,
  };
}

// ---------- components ----------

const X_URL = 'https://x.com/autographheroX';
const IG_URL = 'https://www.instagram.com/autographheroig/';
const FB_URL = 'https://www.facebook.com/profile.php?id=61595776965486';

const ICON = {
  x: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>',
  instagram: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="2" y="2" width="20" height="20" rx="5.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="17.6" cy="6.4" r="1" fill="currentColor" stroke="none"/></svg>',
  facebook: '<svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.413c0-3.026 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.971H15.83c-1.491 0-1.956.931-1.956 1.886v2.264h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z"/></svg>',
  search: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  arrow: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>',
  out: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 17L17 7M9 7h8v8"/></svg>',
  cal: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4M12 13v5M9.5 15.5h5"/></svg>',
  pin: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
  plus: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  user: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
  flag: '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 21V4M5 4h13l-2.5 4.5L18 13H5"/></svg>',
  bell: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 20a2 2 0 0 0 4 0"/></svg>',
  // Full logo: "Autograph" in brush script over block-letter HERO, with a cape on the H. The script is live text in
  // Yellowtail (loaded with the other fonts); its outline color comes from site.css. The favicon (assets/logo.svg) is the caped H alone.
  logo: '<svg class="logo-lockup" viewBox="-170 -128 566 334" role="img" aria-label="Autograph Hero"><path d="M34 0 H8 C-50 -4 -110 24 -164 76 Q-138 84 -146 112 Q-118 114 -124 146 Q-96 142 -98 184 C-84 130 -44 70 0 44 H34 Z" fill="#FF6A00"/><path d="M0 0 H34 V83 H58 V0 H92 V200 H58 V117 H34 V200 H0 Z" fill="#0A0A0A"/><path d="M102 0 H180 V32 H136 V84 H172 V116 H136 V168 H180 V200 H102 Z" fill="#0A0A0A"/><path fill-rule="evenodd" d="M190 0 H250 A34 34 0 0 1 284 34 V82 A34 34 0 0 1 250 116 H190 Z M224 30 H244 A8 8 0 0 1 252 38 V78 A8 8 0 0 1 244 86 H224 Z" fill="#0A0A0A"/><path d="M190 0 H224 V200 H190 Z M230 110 H262 L286 200 H252 Z" fill="#0A0A0A"/><path fill-rule="evenodd" d="M330 0 H354 A34 34 0 0 1 388 34 V166 A34 34 0 0 1 354 200 H330 A34 34 0 0 1 296 166 V34 A34 34 0 0 1 330 0 Z M338 32 H346 A8 8 0 0 1 354 40 V160 A8 8 0 0 1 346 168 H338 A8 8 0 0 1 330 160 V40 A8 8 0 0 1 338 32 Z" fill="#0A0A0A"/><text x="-7" y="0" transform="rotate(-6 -7 21)">Autograph</text></svg>',
};

const typeText = (s) => s.types.map((t) => TYPE_LABEL[t]).join(' · ');
const badge = (s) => `<span class="badge badge-${esc(s.type)}">${esc(typeText(s))}</span>${s.rumor ? '<span class="badge badge-rumor">Rumor</span>' : ''}`;

// What the signer does, for the name tile: authors and artists by category (categoryOf()),
// athletes get their sport, anyone else is a celebrity. Plural when there's more than one signer.
const SPORT_ROLE = {
  baseball: ['Baseball player', 'Baseball players'], football: ['Football player', 'Football players'],
  basketball: ['Basketball player', 'Basketball players'], hockey: ['Hockey player', 'Hockey players'],
  soccer: ['Soccer player', 'Soccer players'], boxing: ['Boxer', 'Boxers'], golf: ['Golfer', 'Golfers'],
  tennis: ['Tennis player', 'Tennis players'], wrestling: ['Wrestler', 'Wrestlers'], mma: ['MMA fighter', 'MMA fighters'],
  racing: ['Driver', 'Drivers'], nascar: ['Driver', 'Drivers'],
};
function profession(s) {
  const many = (s.names || []).length > 1;
  if (s.category === 'Authors') return many ? 'Authors' : 'Author';
  if (s.category === 'Artists') return many ? 'Artists' : 'Artist';
  if (s.category === 'Musicians') return many ? 'Musicians' : 'Musician';
  const role = SPORT_ROLE[String(s.sport || '').toLowerCase()];
  if (role) return role[many ? 1 : 0];
  if (s.category === 'Sports') return many ? 'Athletes' : 'Athlete';
  return many ? 'Celebrities' : 'Celebrity';
}

function photo(s, cls = '', id = '') {
  // A name tile ("/AUTHOR" over the name, like the logo's "/HERO") always sits underneath, so a listing with no
  // photo, or one whose photo fails to load, never shows an empty box.
  const tile = `<div class="photo-tile" aria-hidden="true"><span class="photo-tile-role"><span class="slash">/</span>${esc(profession(s))}</span><span class="photo-tile-name">${esc(s.name)}</span></div>`;
  // The whole photo is shown (nothing cropped off), over a blurred copy of itself that fills the box.
  const img = s.photo
    ? `<img class="photo-bg" src="${esc(resized(s.photo.url, 64))}" alt="" aria-hidden="true" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()"><img${id ? ` id="${id}"` : ''} src="${esc(resized(s.photo.url, id ? 900 : 600))}"${!id && RESIZE_ON && /^https?:\/\//i.test(s.photo.url) ? ` srcset="${esc(`${resized(s.photo.url, 320)} 320w, ${resized(s.photo.url, 450)} 450w, ${resized(s.photo.url, 600)} 600w`)}" sizes="(max-width: 560px) 92vw, (max-width: 880px) 46vw, (max-width: 1180px) 31vw, 300px"` : ''} data-orig="${esc(s.photo.url)}"${s.photoFallback ? ` data-fallback="${esc(s.photoFallback.url)}"` : ''} alt="${esc(s.name)}" loading="lazy" referrerpolicy="no-referrer" onload="this.parentNode.classList.add('has-img')" onerror="ahPhoto(this)">`
    : '';
  return `<div class="photo ${cls}">${tile}${img}</div>`;
}

function creditLine(p, id, hidden = false) {
  if (!p) return '';
  const who = p.wikimedia && p.page ? `<a href="${esc(p.page)}" rel="noopener">${esc(p.credit)}</a>` : esc(p.credit || 'the organizer');
  return `<p class="credit" id="${id}"${hidden ? ' hidden' : ''}>Photo: ${who}${p.license ? `, ${esc(p.license)}` : ''}${p.wikimedia ? ', via Wikimedia Commons' : ''}</p>`;
}

// Runs when a photo fails to load: switch to the backup photo (and its credit), or hide it.
// Photos are shrunk by the free resizer wsrv.nl (promoter photos are often 1–3 MB); if it fails,
// the browser loads the original. The blurred backdrop only needs a tiny copy.
const RESIZE_ON = process.env.RESIZE !== 'off';
const resized = (url, w) => RESIZE_ON && /^https?:\/\//i.test(url) ? `https://wsrv.nl/?url=${encodeURIComponent(url)}&w=${w}&we&output=webp&q=78` : url;
const PHOTO_SCRIPT = `<script>function ahPhoto(i){var o=i.getAttribute('data-orig');if(o&&i.src!==o){i.removeAttribute('data-orig');i.src=o;var q=i.parentNode&&i.parentNode.querySelector('.photo-bg');if(q)q.src=o;return}var f=i.getAttribute('data-fallback'),m=i.id==='main-photo',a=document.getElementById('credit-main'),b=document.getElementById('credit-fb'),g=i.parentNode&&i.parentNode.querySelector('.photo-bg');i.removeAttribute('data-fallback');if(f){i.onerror=function(){i.remove();if(g)g.remove();if(m&&b)b.hidden=true};i.src=f;if(g){g.onerror=function(){g.remove()};g.src=f}if(m){if(a)a.hidden=true;if(b)b.hidden=false}}else{i.remove();if(g)g.remove();if(m&&a)a.hidden=true}}</script>`;

function whereLine(s) {
  if (s.mailOnly) return `Mail-in${s.source ? ` · ${s.source}` : ''}`;
  if (s.venue && s.place) return `${s.venue.split(',')[0]}, ${s.place}`;
  return s.venue || s.place || (s.source ? `Via ${s.source}` : 'Location on organizer page');
}

// "Jan 8–10", "Jul 29–Aug 1"
const spanDate = (a, b) => `${fmt(a, { month: 'short', day: 'numeric' })}–${fmt(b, a.slice(0, 7) === b.slice(0, 7) ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}`;
function whenLine(s) {
  if (s.past) return s.eventDate ? mdy(s.eventDate) : s.deadline ? `Ended ${mdy(s.deadline)}` : 'Past signing';
  if (s.eventDate) return s.endDate > s.eventDate ? spanDate(s.eventDate, s.endDate) : shortDate(s.eventDate);
  if (s.deadline) return `Order by ${fmt(s.deadline, { month: 'short', day: 'numeric' })}`;
  return s.eventDateText || 'Date to be announced';
}

function priceLine(s) {
  if (!s.priceMin) return '';
  return s.priceMax && s.priceMax !== s.priceMin ? `From ${s.priceMin}` : s.priceMin;
}

function card(s) {
  const q = [s.name, s.title, s.venue, s.city, s.state, s.sport, s.teamCity, ...s.teams, s.source].filter(Boolean).join(' ').toLowerCase();
  return `<a class="card" href="${esc(link(`/signing/${s.slug}/`))}" data-q="${esc(q)}" data-sport="${esc(s.sport || '')}" data-cat="${esc(s.category || '')}" data-type="${esc(s.types.join(' '))}" data-state="${esc(s.state || '')}" data-teams="${esc([...new Set(s.teams.map((t) => FRANCHISE_OF[t] || t))].join('|'))}" data-price="${s.priceLow ?? ''}" data-date="${s.sortDate || ''}" data-end="${s.endDate || s.sortDate || ''}"${s.ll && !s.mailOnly ? ` data-ll="${s.ll.join(',')}"` : ''} data-added="${s.publishedAt || ''}">
  <div class="card-photo">${photo(s)}${badge(s)}</div>
  <div class="card-body">
    <div class="eyebrow">${esc([s.sport, s.primaryTeam].filter(Boolean).join(' · ') || 'Autographs')}</div>
    <h3>${esc(s.name)}</h3>
    <p class="where">${ICON.pin}<span>${esc(whereLine(s))}</span></p>
  </div>
  <div class="card-foot">
    <span class="mono">${esc(whenLine(s))}</span>
    <span class="price">${esc(priceLine(s))}</span>
  </div>
</a>`;
}

// A card-sized ad that sits among the signings, labelled Sponsored.
function adCard(slot) {
  // Always a standard 300x250 (owner, 2026-12-06); a card a few px narrower lets it spill into the 24px grid gap.
  // Pushed with {element} only when within ~800px of the screen: a bare push({}) fills the first unfilled
  // <ins> on the page (it was being swallowed by the hidden 320x50 banner), and /events/ has ~100 cards.
  return `<div class="card card-ad card-ad-full" aria-label="Advertisement">
  <div class="card-photo ad-box"><ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${slot}"></ins></div>
  <div class="card-body"><div class="eyebrow">Advertisement</div><h3>Sponsored</h3></div>
  <script>(function(){var c=document.currentScript.parentNode,b=c.querySelector('.ad-box'),i=b.querySelector('ins'),n=0;function go(){if(!b.clientWidth||!b.clientHeight){if(++n<600)requestAnimationFrame(go);return;}var W=b.clientWidth,H=b.clientHeight,z=W>=260?[300,250]:[250,250];i.style.display='inline-block';i.style.width=z[0]+'px';i.style.height=z[1]+'px';(adsbygoogle=window.adsbygoogle||[]).push({element:i});setTimeout(function(){if(i.getAttribute('data-ad-status')!=='filled'&&!i.querySelector('iframe'))c.classList.add('ad-empty');},15000);}function near(){if(!('IntersectionObserver' in window))return go();var o=new IntersectionObserver(function(e){if(e[0].isIntersecting){o.disconnect();go();}},{rootMargin:'800px 0px'});o.observe(c);}if(document.readyState==='complete')near();else addEventListener('load',near);})();</script>
</div>`;
}

// A card-sized prompt that sits among the signings and asks fans to add one.
function submitPrompt() {
  return `<a class="promo" href="${esc(link('/add/'))}">
  <span class="eyebrow">Built by fans</span>
  <span class="promo-title">Know a signing we're missing?</span>
  <span class="promo-text">Send it in. We check every one and add it to the calendar.</span>
  <span class="btn btn-ink btn-sm">${ICON.plus}Submit A Signing</span>
</a>`;
}

// The last card in a feed: a link to every signing, sized like the others so rows end full.
function moreCard(total, remaining, sport = null) {
  const href = sport ? `/events/?what=${encodeURIComponent(sport)}` : '/events/';
  const line = sport ? `All upcoming ${sport.toLowerCase()} signings` : remaining > 0 ? `${remaining} more coming up` : `${total} upcoming in all`;
  return `<a class="card card-more" href="${esc(link(href))}">
  <span class="eyebrow">${esc(line)}</span>
  <span class="card-more-title">See more signings</span>
  <span class="card-more-arrow">${ICON.arrow}</span>
</a>`;
}

// ---------- installable app (PWA) ----------
// Home-screen icon, launch screens and offline copies. Icons and launch screens in assets/app/ are
// rendered from the caped-H mark in assets/logo.svg; re-render them if the logo changes.

const APP_COLOR = '#F6F1E7'; // --paper: status bar and launch background
// iOS launch screens, portrait: [file, CSS width, CSS height, pixel ratio].
const SPLASH = [
  [440, 956, 3], [420, 912, 3], [402, 874, 3], [430, 932, 3], [393, 852, 3], [428, 926, 3], [390, 844, 3],
  [414, 896, 3], [375, 812, 3], [414, 896, 2], [375, 667, 2], [1024, 1366, 2], [834, 1194, 2], [820, 1180, 2], [768, 1024, 2],
].map(([w, h, r]) => ({ file: `/assets/app/splash/splash-${w * r}x${h * r}.png`, media: `(device-width: ${w}px) and (device-height: ${h}px) and (-webkit-device-pixel-ratio: ${r}) and (orientation: portrait)` }));

function appHead() {
  return [
    `<meta name="theme-color" content="${APP_COLOR}">`,
    `<link rel="manifest" href="${esc(link('/manifest.webmanifest'))}">`,
    `<link rel="apple-touch-icon" href="${esc(asset('/assets/app/apple-touch-icon.png'))}">`,
    '<meta name="mobile-web-app-capable" content="yes">',
    '<meta name="apple-mobile-web-app-capable" content="yes">',
    `<meta name="apple-mobile-web-app-title" content="${SITE_NAME}">`,
    '<meta name="apple-mobile-web-app-status-bar-style" content="default">',
    ...SPLASH.map((s) => `<link rel="apple-touch-startup-image" media="${s.media}" href="${esc(link(s.file))}">`),
  ].join('\n');
}

function manifest() {
  const icon = (file, size, purpose) => ({ src: link(`/assets/app/${file}`), sizes: `${size}x${size}`, type: 'image/png', purpose });
  return JSON.stringify({
    id: link('/'),
    name: SITE_NAME,
    short_name: SITE_NAME,
    description: 'Autograph signings, meet & greets and mail-ins in one place. Never miss a signing.',
    start_url: link('/?source=app'),
    scope: link('/'),
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    orientation: 'portrait',
    background_color: APP_COLOR,
    theme_color: APP_COLOR,
    lang: 'en-US',
    categories: ['entertainment', 'sports', 'lifestyle'],
    icons: [icon('icon-192.png', 192, 'any'), icon('icon-512.png', 512, 'any'), icon('maskable-192.png', 192, 'maskable'), icon('maskable-512.png', 512, 'maskable')],
    shortcuts: [
      { name: 'All Signings', url: link('/events/?source=app'), icons: [icon('icon-192.png', 192, 'any')] },
      { name: 'In Person', url: link('/events/?type=public&source=app'), icons: [icon('icon-192.png', 192, 'any')] },
      { name: 'Mail-In', url: link('/events/?type=mail-in&source=app'), icons: [icon('icon-192.png', 192, 'any')] },
      { name: 'Submit A Signing', url: link('/add/?source=app'), icons: [icon('icon-192.png', 192, 'any')] },
    ],
  }, null, 2);
}

// The offline worker. Pages: network first (always fresh online), with the last copy of every page
// you opened kept for when there's no signal; anything else falls back to /offline/. Site assets are
// versioned (?v=), so they're served from the cache. Promoter photos and Supabase calls go straight to
// the network. Rebuilt every publish with the current asset versions, so browsers pick up changes.
function serviceWorker() {
  const precache = [link('/offline/'), asset('/assets/site.css'), asset('/assets/app.js'), asset('/assets/logo.svg'), link('/assets/app/icon-192.png'), link('/assets/app/badge-96.png')];
  return `// Autograph Hero offline worker (generated by build.mjs; edit serviceWorker() there).
const VERSION = 'ah-v1';
const STATIC = VERSION + '-static', PAGES = VERSION + '-pages', FONTS = VERSION + '-fonts';
const BASE = ${JSON.stringify(BASE)};
const OFFLINE = ${JSON.stringify(link('/offline/'))};
const PRECACHE = ${JSON.stringify(precache)};
const NEVER = [BASE + '/admin/'];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(STATIC).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (!k.startsWith(VERSION + '-')) await caches.delete(k);
    await trim(STATIC, 60);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

async function trim(name, max) {
  const c = await caches.open(name);
  const keys = await c.keys();
  for (let i = 0; i < keys.length - max; i++) await c.delete(keys[i]);
}

const isPrivate = (u) => NEVER.some((p) => u.pathname.startsWith(p));

async function page(e, u) {
  try {
    const res = (await e.preloadResponse) || (await fetch(e.request));
    if (res.ok && res.type === 'basic' && !isPrivate(u)) {
      const copy = res.clone();
      e.waitUntil(caches.open(PAGES).then((c) => c.put(u.pathname + u.search, copy)).then(() => trim(PAGES, 80)));
    }
    return res;
  } catch (err) {
    if (!isPrivate(u)) {
      const c = await caches.open(PAGES);
      // Same page, any query (the home-screen icon opens "/?source=app").
      const hit = (await c.match(u.pathname + u.search)) || (await c.match(u.pathname, { ignoreSearch: true }));
      if (hit) return hit;
    }
    return (await caches.match(OFFLINE)) || Response.error();
  }
}

async function cacheFirst(req, name) {
  const hit = await caches.match(req);
  if (hit) return hit;
  const res = await fetch(req);
  if (res.ok || res.type === 'opaque') (await caches.open(name)).put(req, res.clone());
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const u = new URL(req.url);
  if (u.origin === self.location.origin) {
    if (req.mode === 'navigate') return e.respondWith(page(e, u));
    if (u.pathname.startsWith(BASE + '/assets/')) return e.respondWith(cacheFirst(req, STATIC));
    return;
  }
  // Google Fonts, so pages keep their look offline.
  if (u.hostname === 'fonts.googleapis.com' || u.hostname === 'fonts.gstatic.com') {
    e.respondWith(cacheFirst(req, FONTS).catch(() => Response.error()));
  }
});

// Alerts pushed to the installed app: { title, body, url }.
self.addEventListener('push', (e) => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data && e.data.text() }; }
  e.waitUntil(self.registration.showNotification(d.title || 'Autograph Hero', {
    body: d.body || 'A new signing was just added.',
    icon: BASE + '/assets/app/icon-192.png',
    badge: BASE + '/assets/app/badge-96.png',
    tag: d.tag,
    data: { url: d.url || BASE + '/' },
  }));
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const target = new URL((e.notification.data && e.notification.data.url) || BASE + '/', self.location.origin).href;
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) if (w.url === target) return w.focus();
    if (wins[0] && 'navigate' in wins[0]) { await wins[0].navigate(target); return wins[0].focus(); }
    return self.clients.openWindow(target);
  })());
});
`;
}

// noindex: true keeps a page out of search results; 'follow' does the same but lets search engines follow its links.
// image: an absolute photo URL for share previews (defaults to assets/social.png). ld: structured data objects.
// "Want alerts for <signer>?" card above the search results (assets/ask.js fills it in and shows it).
const askBox = () => `<section class="ask" data-ask data-signup="${esc(link('/signup/'))}" aria-labelledby="ask-h" hidden>
    <div>
      <div class="eyebrow accent">Free alerts</div>
      <h2 id="ask-h"><span data-ask-before>Want alerts for </span><span class="accent" data-ask-name></span><span data-ask-after></span></h2>
      <p class="muted">We'll email you when a new signing is added.</p>
      <div class="ask-yn"><button class="btn btn-accent" type="button" data-ask-yes>Yes, email me</button><button class="btn btn-ghost" type="button" data-ask-no>No thanks</button></div>
    </div>
    <form class="ask-form" novalidate>
      <label for="ask-add">Who else do you collect? Track up to 5 people and 2 teams.</label>
      <div class="ask-row"><input id="ask-add" type="text" data-suggest="add" maxlength="80" autocomplete="off" placeholder="Player, team or person" aria-describedby="ask-count"><button class="btn btn-ghost" type="button" data-ask-add>Add</button></div>
      <ul class="ask-chips" data-ask-chips aria-label="Your alerts"></ul>
      <p class="small muted" id="ask-count" data-ask-count></p>
      <div class="ask-row ask-send"><input id="ask-email" type="email" maxlength="254" autocomplete="email" inputmode="email" placeholder="Your email" aria-label="Your email"><button class="btn btn-accent" type="submit">Get Alerts</button></div>
      <p class="small ask-note" data-ask-note role="status"></p>
      <button class="ask-no" type="button" data-ask-no>No thanks</button>
    </form>
  </section>`;

// Phones: full-screen version of the card above, a few seconds after a search made on this site
// (assets/ask.js). Signs up right here, without a password. ASK_FULL=off builds without it.
const ASK_FULL_ON = process.env.ASK_FULL !== 'off';
const askFull = () => (!ASK_FULL_ON ? '' : `<dialog class="askf" data-askf data-endpoint="${esc(FORMS_URL)}" data-sitekey="${esc(TURNSTILE_SITE_KEY)}" data-ga="${esc(GA_ID)}" aria-labelledby="askf-h">
  <div class="askf-top"><span class="askf-brand">Autograph Hero</span><button type="button" class="askf-x" data-askf-no aria-label="Close"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button></div>
  <form class="askf-form" novalidate>
    <h2 id="askf-h" tabindex="-1"><span data-askf-before>Want alerts for</span> <span class="askf-name" data-askf-name></span><span data-askf-after></span></h2>
    <p>Sign up and track <span data-askf-who></span> and others now. It's free, and you can unsubscribe anytime.</p>
    <div class="askf-field"><label for="askf-email">Email address</label><input id="askf-email" name="email" type="email" maxlength="254" autocomplete="email" inputmode="email" placeholder="you@example.com" required></div>
    <div class="askf-two">
      <div class="askf-field"><label for="askf-first">First name</label><input id="askf-first" name="first_name" type="text" maxlength="60" autocomplete="given-name" required></div>
      <div class="askf-field"><label for="askf-last">Last name</label><input id="askf-last" name="last_name" type="text" maxlength="60" autocomplete="family-name" required></div>
    </div>
    <div class="askf-field" role="group" aria-labelledby="askf-more">
      <div class="askf-more"><span id="askf-more">Track 2 more</span><span>Optional</span></div>
      <input name="fav2" type="text" data-suggest="fill" maxlength="80" autocomplete="off" placeholder="Player, team or person" aria-label="Second name to track, optional">
      <input name="fav3" type="text" data-suggest="fill" maxlength="80" autocomplete="off" placeholder="Player, team or person" aria-label="Third name to track, optional">
    </div>
    <div class="hp" aria-hidden="true"><label for="askf-web">Website</label><input id="askf-web" name="website" type="text" tabindex="-1" autocomplete="off"></div>
    <div data-askf-captcha></div>
    <p class="askf-note" data-askf-note role="alert"></p>
    <button class="btn btn-accent btn-block" type="submit">Start my free alerts</button>
    <button class="askf-no" type="button" data-askf-no>No thanks, show the results</button>
    <p class="askf-fine">By signing up you agree to get alert emails. See our <a href="${esc(link('/privacy/'))}">privacy policy</a>.</p>
  </form>
  <div class="askf-done" data-askf-done hidden>
    <h2 tabindex="-1">You're <span class="askf-name">signed up!</span></h2>
    <p data-askf-message></p>
    <button class="btn btn-accent btn-block" type="button" data-askf-close>See the results</button>
  </div>
</dialog>`);

function page({ title, description, pathname, body, script = false, forms = false, captcha = false, account = false, admin = false, remind = false, myfeed = false, noindex = false, image = null, imageAlt = null, ld = [], ogType = 'website', alertFor = null }) {
  // Phones' bottom bar: alerts sign-up for visitors, "Submit A Signing" for members (assets/app.js swaps
  // in the <template>) and on pages where asking makes no sense.
  const submitBar = `<span>Know a signing we're missing?</span><a class="btn btn-accent btn-sm" href="${esc(link('/add/'))}">${ICON.plus}Submit A Signing</a>`;
  const alerts = !['/account/', '/unsubscribe/', '/reminder/', '/offline/', '/app/'].includes(pathname);
  const full = title ? `${title} | ${SITE_NAME}` : `Free Autograph Signing Tracker | ${SITE_NAME}`;
  const hidden = NOINDEX || admin || noindex;
  const robots = NOINDEX || admin ? 'noindex, nofollow' : noindex === 'follow' ? 'noindex, follow' : noindex ? 'noindex, nofollow' : 'index, follow, max-image-preview:large';
  const canonical = pathname.endsWith('/') ? abs(pathname) : null;
  const shareImage = image || abs('/assets/social.png');
  return `<!doctype html>
<html lang="en" data-base="${esc(BASE)}">
<head>
${admin ? '' : LATE_LOADER + GA_SCRIPT}
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(full)}</title>
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${robots}">
${canonical && !hidden ? `<link rel="canonical" href="${esc(canonical)}">` : ''}
${GOOGLE_VERIFY && pathname === '/' ? `<meta name="google-site-verification" content="${esc(GOOGLE_VERIFY)}">` : ''}
${BING_VERIFY && pathname === '/' ? `<meta name="msvalidate.01" content="${esc(BING_VERIFY)}">` : ''}
${IMPACT_VERIFY && pathname === '/' ? `<meta name="impact-site-verification" value="${esc(IMPACT_VERIFY)}">` : ''}
<meta property="og:site_name" content="${SITE_NAME}">
<meta property="og:title" content="${esc(title || full)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="${esc(ogType)}">
${canonical ? `<meta property="og:url" content="${esc(canonical)}">` : ''}
<meta property="og:image" content="${esc(shareImage)}">
${image ? '' : '<meta property="og:image:width" content="1200">\n<meta property="og:image:height" content="630">'}
<meta property="og:image:alt" content="${esc(imageAlt || `${SITE_NAME}: never miss a signing`)}">
<meta name="twitter:card" content="${image ? 'summary' : 'summary_large_image'}">
${hidden ? '' : ld.filter(Boolean).map(jsonLd).join('\n')}
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="preload" as="style" href="https://fonts.googleapis.com/css2?family=Anton&family=Yellowtail&family=IBM+Plex+Mono:wght@500;600&family=Instrument+Sans:wght@400;500;600;700&display=optional">
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Yellowtail&family=IBM+Plex+Mono:wght@500;600&family=Instrument+Sans:wght@400;500;600;700&display=optional" media="print" onload="this.media='all'">
<noscript><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Anton&family=Yellowtail&family=IBM+Plex+Mono:wght@500;600&family=Instrument+Sans:wght@400;500;600;700&display=optional"></noscript>
${INLINE_CSS ? `<style>${INLINE_CSS}</style>` : `<link rel="stylesheet" href="${esc(asset('/assets/site.css'))}">`}
<link rel="icon" type="image/svg+xml" href="${esc(asset('/assets/logo.svg'))}">
${admin ? '' : appHead()}
${PHOTO_SCRIPT}
${admin ? '' : ADSENSE_SCRIPT}
</head>
<body>
<a class="skip" href="#main">Skip to content</a>
<header class="site-header"><noscript><style>.site-header nav,.site-header .header-actions{display:flex!important}</style></noscript>
  <div class="brand-wrap">
    <a class="brand" href="${esc(link('/'))}">${ICON.logo}</a>
    <p class="brand-tagline">Built by collectors <span>for collectors</span></p>
  </div>
  <div class="phone-actions">
    <a class="btn btn-ink btn-sm" href="${esc(link('/signup/'))}">Sign Up</a>
    <button class="btn btn-ghost btn-sm" type="button" aria-expanded="false" aria-controls="site-nav" onclick="var o=this.closest('.site-header').classList.toggle('is-open');this.setAttribute('aria-expanded',o)">Menu</button>
  </div>
  <nav aria-label="Main" id="site-nav">
    <a href="${esc(link('/events/'))}"${pathname === '/events/' ? ' aria-current="page"' : ''}>All Signings</a>
    <a href="${esc(link('/events/?type=public'))}">In Person</a>
    <a href="${esc(link('/events/?type=mail-in'))}">Mail-In</a>
    <a href="${esc(link('/shows/'))}"${pathname.startsWith('/shows/') ? ' aria-current="page"' : ''}>Shows</a>
    <a href="${esc(link('/advertise/'))}">Advertise<span class="nav-long"> With Us</span></a>
    <a class="nav-login" data-login-link href="${esc(link('/account/'))}"${pathname === '/account/' ? ' aria-current="page"' : ''}>${ICON.user}<span data-login-label>Log In</span></a>
  </nav>
  <div class="header-actions">
    <a class="btn btn-accent btn-sm btn-pop" href="${esc(link('/add/'))}"${pathname === '/add/' ? ' aria-current="page"' : ''}>${ICON.plus}Submit A Signing</a>
    <a class="btn btn-ink btn-sm btn-stack" href="${esc(link('/signup/'))}"${pathname === '/signup/' ? ' aria-current="page"' : ''}><span class="btn-main">Sign Up</span><span class="btn-sub">Never Miss A Signing</span></a>
  </div>
</header>
${admin || pathname.startsWith('/articles/') && pathname !== '/articles/' || pathname === '/offline/' ? '' : pathname === '/' ? homeTopAd() : topAd()}
<main id="main">
${body}
</main>
${pathname === '/add/' || pathname === '/signup/' || admin ? '' : `<div class="submit-bar" hidden${alerts ? ' data-alerts' : ''}>
  ${alerts ? `<span class="bar-copy"><strong>${alertFor ? `Track ${esc(alertFor)}` : 'Never miss a signing'}</strong><span>Free email alerts</span></span>
  <a class="btn btn-accent btn-sm" href="${esc(link(`/signup/${alertFor ? `?fav=${encodeURIComponent(alertFor)}` : ''}`))}" rel="nofollow">${ICON.bell}Get Alerts</a>
  <button type="button" class="flyup-close" data-bar-close aria-label="Not now"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  <template>${submitBar}</template>` : submitBar}
</div>
<script>(function(){var bar=document.querySelector('.submit-bar'),top=document.querySelector('.site-header');if(!bar||!top||!('IntersectionObserver' in window))return;new IntersectionObserver(function(e){bar.hidden=e[0].isIntersecting}).observe(top)})();</script>`}
<footer class="site-footer">
  <div class="footer-brand">
    <div class="brand">${ICON.logo}</div>
    <div class="socials">
      <a class="social" href="${X_URL}" rel="me noopener" target="_blank" aria-label="Autograph Hero on X (Twitter)">${ICON.x}<span>@autographheroX</span></a>
      <a class="social" href="${FB_URL}" rel="me noopener" target="_blank" aria-label="Autograph Hero on Facebook">${ICON.facebook}<span>Facebook</span></a>
      <a class="social" href="${IG_URL}" rel="me noopener" target="_blank" aria-label="Autograph Hero on Instagram">${ICON.instagram}<span>Instagram</span></a>
    </div>
  </div>
  <div class="footer-about">
    <h2>About Autograph Hero</h2>
    <p>Autograph Hero is a passion project built by a lifelong autograph and sports card collector. I made it so fans can find every signing, meet &amp; greet and mail-in in one place, and never miss the chance to get something signed by the people they root for. <a href="${esc(link('/about/'))}">Read the story</a> · <a href="${esc(link('/contact/'))}">Contact us</a></p>
  </div>
  <p>Listings are gathered from promoter and shop websites and refreshed every week. Dates, prices and availability can change, so always confirm with the organizer before you order or travel.</p>
  <p class="small footer-links"><a href="${esc(link('/about/'))}">About</a><a href="${esc(link('/contact/'))}">Contact</a><a href="${esc(link('/faq/'))}">FAQ</a><a href="${esc(link('/articles/'))}">Articles</a><a href="${esc(link('/shows/'))}">Show Calendar</a><a href="${esc(link('/archive/'))}">Signing Archives</a><a href="${esc(link('/autographs/'))}">Signers A–Z</a><a href="${esc(link('/teams/'))}">Teams A–Z</a><a href="${esc(link('/colleges/'))}">College Teams</a><a href="${esc(link('/states/'))}">Signings by State</a><a href="${esc(link('/account/'))}" data-login-link data-login-short><span data-login-label>Log In</span></a><a href="${esc(link('/app/'))}">Get the App</a><a href="${esc(link('/terms/'))}">Terms</a><a href="${esc(link('/privacy/'))}">Privacy</a><a href="${esc(link('/photo-credits/'))}">Photo credits</a></p>
  <p class="mono small">Updated ${esc(longDate(TODAY))}</p>
${IMPACT_TEXT && pathname === '/' ? `  <p class="mono small">Impact-Site-Verification: ${esc(IMPACT_TEXT)}</p>\n` : ''}</footer>
${admin ? '' : `<script src="${esc(asset('/assets/suggest.js'))}" data-names="${esc(link('/fav-names.json'))}" defer></script>`}
${script ? `<script src="${esc(asset('/assets/site.js'))}" data-zips="${esc(link('/assets/zips/'))}" defer></script><script src="${esc(asset('/assets/related.js'))}" defer></script><script src="${esc(asset('/assets/ask.js'))}" defer></script>` : ''}
${forms ? `<script src="${esc(asset('/assets/forms.js'))}" defer></script>` : ''}
${captcha ? '<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>' : ''}
${account ? `<script src="${esc(asset('/assets/account.js'))}" defer></script>` : ''}
${remind ? `<script src="${esc(asset('/assets/remind.js'))}" defer></script>` : ''}
${myfeed ? `<script src="${esc(asset('/assets/myfeed.js'))}" defer></script>` : ''}
${admin || !GATE_ON || GATE_SKIP.some((x) => pathname.startsWith(x)) ? '' : gateBox()}
${admin ? `<script src="${esc(asset('/assets/admin.js'))}" defer></script>` : `<script src="${esc(asset('/assets/app.js'))}" defer></script>`}
${COUNT_VISITS && !admin && !NOINDEX ? `<script>${visitScript()}</script>` : ''}
${CF_ANALYTICS_TOKEN && !admin ? `<script>ahLate('https://static.cloudflareinsights.com/beacon.min.js',0,${JSON.stringify({ 'data-cf-beacon': JSON.stringify({ token: CF_ANALYTICS_TOKEN }) }).replace(/</g, '\\u003c')});</script>` : ''}
</body>
</html>
`;
}

// Sign-up / log-in pop-up for new visitors (assets/app.js shows it; see CLAUDE.md "Join pop-up").
const GATE_ON = process.env.GATE !== 'off';
const GATE_SKIP = ['/signup/', '/account/', '/add/', '/unsubscribe/', '/reminder/', '/offline/', '/app/'];
const GATE_PICKS = ['Yankees', 'Shohei Ohtani', 'Keanu Reeves', 'Taylor Swift'];
function gateBox() {
  const picks = GATE_PICKS.map((n) => `<button type="button" class="gate-chip" data-gate-pick="${esc(n)}" aria-pressed="false">+ ${esc(n)}</button>`).join('');
  return `<aside class="gate" data-gate data-signup="${esc(link('/signup/'))}" aria-label="Sign up for free signing alerts" hidden>
  <button type="button" class="gate-x" data-gate-close aria-label="Close"><svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
  <p class="gate-eyebrow">Free signing alerts</p>
  <h2 class="gate-title">Never Miss a Signing!</h2>
  <p class="gate-lede">Get a weekly email when your favorite teams, players, actors and artists announce signings.</p>
  <form class="gate-form" data-gate-form novalidate>
    <label for="gate-fav">Add teams, players, actors or artists</label>
    <input id="gate-fav" type="search" data-suggest="fill" placeholder="Search a favorite" autocomplete="off">
    <div class="gate-chips">${picks}</div>
    <div class="gate-row">
      <label for="gate-email" class="gate-sr">Email</label>
      <input id="gate-email" type="email" autocomplete="email" placeholder="Your email" required>
      <button type="submit" class="gate-go">Sign Up</button>
    </div>
    <p class="gate-note" data-gate-note>Free · No spam · Unsubscribe anytime</p>
  </form>
  <div class="gate-foot">
    <button type="button" class="gate-later" data-gate-close>Maybe later</button>
    <span>Member? <a href="${esc(link('/account/'))}">Log in</a></span>
  </div>
</aside>`;
}


// ---------- pages ----------

function homePage(list) {
  const categories = CATEGORIES.map((c) => [c, list.filter((s) => s.category === c).length]).filter(([, n]) => n);
  const states = countBy(list, (s) => s.state).sort((a, b) => a[0].localeCompare(b[0]));
  // 11 cards + the "See more" card = 12, which fills complete rows at 4, 3, 2 or 1 per row.
  const soon = list.slice(0, 11);

  // The hero ticket is a sign-up pass, not a signing: live counts on top, a "who do you
  // collect?" box below that carries the favorite over to the Sign Up page (?fav=).
  // Upcoming signings that went live in the last 7 days (rolling, so it never drops to 0 on Mondays).
  const weekAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
  const addedCount = list.filter((s) => s.publishedAt && s.publishedAt >= weekAgo).length;
  const mailCount = list.filter((s) => s.mailIn).length;
  const stat = (n, label) => `<div class="pass-stat"><span class="pass-num">${n}</span><span class="pass-label">${label}</span></div>`;
  const feature = `<div class="feature pass">
      <div class="pass-top">
        <span class="badge badge-public">Free fan pass</span>
        <div class="pass-stats">
          ${stat(list.length, `Upcoming signing${list.length === 1 ? '' : 's'}`)}
          ${stat(addedCount, 'Added this week')}
          ${stat(mailCount, 'By mail')}
        </div>
      </div>
      <div class="tear"></div>
      <form class="feature-body pass-form" action="${esc(link('/signup/'))}" method="get">
        <div class="feature-name">Get Signing Alerts</div>
        <p class="muted">Tell us who you collect. We'll email you when they sign. <strong>No Subscription Needed!</strong></p>
        <label class="sr-only" for="pass-fav">Favorite team, player or person</label>
        <input class="pass-input" id="pass-fav" name="fav" type="text" data-suggest="fill" placeholder="Team, player or person" autocomplete="off" maxlength="80">
        <label class="sr-only" for="pass-email">Email address</label>
        <div class="pass-row">
          <!-- No name on purpose: assets/app.js hands the email to /signup/ through sessionStorage, so it never lands in the address bar, history or logs. -->
          <input class="pass-input" id="pass-email" type="email" placeholder="Email address" autocomplete="email" inputmode="email" maxlength="254" required>
          <button class="btn btn-accent" type="submit">${ICON.bell}Sign Up</button>
        </div>
      </form>
    </div>`;

  const body = `
<div class="home">
<section class="hero">
  <div class="hero-top">
    <div class="hero-copy">
      <h1>Never miss an <span class="accent">autograph signing.</span></h1>
      <p class="lede">Search <span class="lede-num">${list.length.toLocaleString('en-US')}</span> upcoming signings with athletes and celebrities, in person or by mail.</p>
    </div>
    ${feature}
  </div>
  <form class="search" role="search" action="${esc(link('/events/'))}" method="get">
    <div class="field grow">
      <label for="h-q">Who</label>
      <input id="h-q" name="q" type="search" placeholder="Player, team or city" autocomplete="off">
    </div>
    <div class="field">
      <label for="h-what">What</label>
      <select id="h-what" name="what">
        ${whatOptions(list)}
      </select>
    </div>
    <div class="field">
      <label for="h-type">How</label>
      <select id="h-type" name="type">
        <option value="">Any type</option>
        <option value="public">In person</option>
        <option value="mail-in">Mail-in</option>
        <option value="private">Private signing</option>
      </select>
    </div>
    <div class="field">
      <label for="h-state">Where</label>
      <select id="h-state" name="state" data-state-link="h-state-page">
        <option value="">Any state</option>
        ${mailInOption(list)}
        ${states.map(([st]) => stateOption(st)).join('')}
      </select>
    </div>
    <button class="btn btn-accent" type="submit">${ICON.search}Search signings</button>
  </form>
  ${statePageLink('h-state-page')}
  ${categories.length ? `<div class="hero-browse">
    <div class="section-head"><h2>Browse by category</h2></div>
    <div class="tiles">
      ${categories.map(([c, n]) => `<a class="tile" href="${esc(link(categoryPath(c)))}"><span class="tile-name">${esc(c)}</span><span class="mono">${n} signing${n === 1 ? '' : 's'} ${ICON.arrow}</span></a>`).join('\n      ')}
    </div>
  </div>` : ''}
</section>

<section class="band home-feed">
  <div class="section-head">
    <div>
      <h2>Coming up</h2>
      <p class="muted" data-home-pane="all">${list.length} upcoming signing${list.length === 1 ? '' : 's'}${((r) => r ? `, including ${r} rumor${r === 1 ? '' : 's'}` : '')(list.filter((s) => s.rumor).length)}, soonest first.</p>
      <p class="muted" data-home-pane="mine" data-my-count hidden></p>
    </div>
    <div class="home-head-end">
      <div class="view-toggle" role="group" aria-label="Show signings" data-my-toggle data-supabase="${esc(SUPABASE_URL)}" data-key="${esc(SUPABASE_KEY)}" hidden>
        <button type="button" data-view="all" aria-pressed="true">All signings</button>
        <button type="button" data-view="mine" aria-pressed="false">${ICON.bell}My favorites</button>
      </div>
      <a class="more" href="${esc(link('/events/'))}">See all signings ${ICON.arrow}</a>
    </div>
  </div>
  <div data-home-pane="all">
  ${soon.length ? `<div class="grid grid-feed">${soon.map((s, i) => (ADS_ON && ADSENSE_SLOT_HOME_CARD && i === 7 ? adCard(ADSENSE_SLOT_HOME_CARD) : '') + card(s)).join('\n')}
${moreCard(list.length, list.length - soon.length)}</div>${feedBanner()}` : '<p class="empty">No upcoming signings are listed right now. Check back after the next weekly update.</p>'}
  </div>
  <div data-home-pane="mine" hidden>
    <ul class="feed-favs" aria-label="Your favorites" data-my-favs></ul>
    <div class="grid grid-feed" data-my-feed data-src="${esc(link('/feed-cards.html'))}"></div>
    <div class="empty" data-my-empty hidden>
      <p><strong>None of your favorites have an upcoming signing yet.</strong> We'll email you when one does. Want to follow more teams, players or people?</p>
      <a class="btn btn-accent" href="${esc(link('/account/'))}">Edit your favorites</a>
    </div>
  </div>
</section>
</div>

<section class="band">
  <div class="cta-pair">
    <div class="cta cta-dark">
      <div class="eyebrow">Alerts</div>
      <h2>Never miss your favorites</h2>
      <p>Tell us your favorite teams, players and people. We'll email you when one of them has a signing.</p>
      <a class="btn btn-accent" href="${esc(link('/signup/'))}">${ICON.bell}Sign Up</a>
    </div>
    <div class="cta">
      <div class="eyebrow">Built by fans</div>
      <h2>Know about one we missed?</h2>
      <p>Send us a signing or meet &amp; greet. We check every listing before it goes on the calendar.</p>
      <a class="btn btn-ink" href="${esc(link('/add/'))}">${ICON.plus}Submit A Signing</a>
    </div>
  </div>
</section>

<section class="band">
  <div class="section-head"><h2>Three ways to get it signed</h2></div>
  <div class="steps">
    <div class="step"><div class="step-n">01</div><h3>In person</h3><p>${esc(TYPE_BLURB.public)}</p></div>
    <div class="step"><div class="step-n">02</div><h3>Private signing</h3><p>${esc(TYPE_BLURB.private)}</p></div>
    <div class="step"><div class="step-n">03</div><h3>Mail-in</h3><p>${esc(TYPE_BLURB['mail-in'])}</p></div>
  </div>
</section>`;

  return page({
    title: '',
    description: 'Autograph Hero tracks signings and meet & greets with athletes, celebrities, musicians, authors and artists across the country. The largest autograph signing directory, with 1,000+ listings.',
    pathname: '/',
    body,
    myfeed: true,
    ld: [
      {
        '@context': 'https://schema.org',
        '@type': 'WebSite',
        name: SITE_NAME,
        url: abs('/'),
        potentialAction: { '@type': 'SearchAction', target: { '@type': 'EntryPoint', urlTemplate: `${abs('/events/')}?q={search_term_string}` }, 'query-input': 'required name=search_term_string' },
      },
      { '@context': 'https://schema.org', '@type': 'Organization', name: SITE_NAME, url: abs('/'), logo: abs('/assets/email-logo.png'), sameAs: [X_URL, FB_URL, IG_URL] },
    ],
  });
}

// "Mail-in" sits at the top of the state pickers: mail-ins have no state because they ship
// anywhere. assets/site.js treats state=mail-in as "mail-in signings".
const MAIL_IN_STATE = 'mail-in';
function mailInOption(list) {
  return list.some((s) => s.mailIn) ? `<option value="${MAIL_IN_STATE}">Mail-in · ships anywhere</option>` : '';
}

// "What" picker on the home search bar and /events/: sports first (the major ones always, then any
// other sport that has signings), then the other categories from categoryOf(). One picker, one
// URL key (?what=): a category name matches the card's data-cat, anything else its data-sport
// (assets/site.js). "All sports" is the Sports category, so it also catches wrestlers and
// card-show signers with no sport.
const MAJOR_SPORTS = ['Football', 'Baseball', 'Basketball', 'Hockey', 'Soccer'];
function whatOptions(list) {
  const others = countBy(list.filter((s) => realSport(s.sport) && !MAJOR_SPORTS.includes(s.sport)), (s) => s.sport).map(([sp]) => sp);
  const opt = (v, label = v) => `<option value="${esc(v)}">${esc(label)}</option>`;
  return `<option value="">Any category</option>
        <optgroup label="Sports">${opt('Sports', 'All sports')}${[...MAJOR_SPORTS, ...others].map((sp) => opt(sp)).join('')}</optgroup>
        <optgroup label="Entertainment &amp; more">${CATEGORIES.filter((c) => c !== 'Sports').map((c) => opt(c)).join('')}</optgroup>`;
}

// State pickers: options carry their state page, and assets/app.js shows one "<State> page" link
// under the picker once a state is chosen (so pages don't carry a link to every state).
function stateOption(st) {
  const code = stateCode(st);
  const data = code ? ` data-path="${esc(link(statePath(code)))}" data-name="${esc(STATE_NAMES[code])}"` : '';
  return `<option value="${esc(st)}"${data}>${esc(st)}</option>`;
}
const statePageLink = (id) => `<p class="state-page-link" id="${esc(id)}" hidden><a href="${esc(link('/states/'))}"></a></p>`;
// "Jump to a state" dropdown for state pages, in place of a chip for every other state.
function stateJump(states) {
  return `<form class="state-jump" action="${esc(link('/states/'))}" method="get" data-state-jump>
    <label for="state-jump">Jump to a state</label>
    <div class="state-jump-row">
      <select id="state-jump" name="s">
        <option value="">Choose a state</option>
        ${states.map((o) => `<option value="${esc(link(statePath(o.code)))}">${esc(o.name)} (${o.list.length})</option>`).join('')}
      </select>
      <a class="btn btn-ghost" href="${esc(link('/states/'))}">All states</a>
    </div>
  </form>`;
}

function countBy(list, fn) {
  const m = new Map();
  for (const s of list) {
    const k = fn(s);
    if (k) m.set(k, (m.get(k) || 0) + 1);
  }
  return [...m.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
}

function eventsPage(list) {
  const states = countBy(list, (s) => s.state).sort((a, b) => a[0].localeCompare(b[0]));
  const types = countBy(list.flatMap((s) => s.types.map((t) => ({ t }))), (x) => x.t);
  const body = `
<section class="page-head">
  <div class="eyebrow accent">All signings</div>
  <h1>Upcoming signings</h1>
</section>
<section class="band band-tight">
  <form class="filters" id="filters" role="search">
    <div class="field grow">
      <label for="f-q">Search</label>
      <input id="f-q" name="q" type="search" placeholder="Player, team or city" autocomplete="off">
    </div>
    <button class="btn btn-ghost filters-more" type="button" data-filters-more aria-expanded="false">More filters</button>
    <div class="field">
      <label for="f-type">Type</label>
      <select id="f-type" name="type">
        <option value="">Any type</option>
        ${types.map(([t]) => `<option value="${esc(t)}">${esc(TYPE_LABEL[t])}</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="f-what">Category</label>
      <select id="f-what" name="what">
        ${whatOptions(list)}
      </select>
    </div>
    <div class="field">
      <label for="f-state">State</label>
      <select id="f-state" name="state" data-state-link="f-state-page">
        <option value="">Any state</option>
        ${mailInOption(list)}
        ${states.map(([st]) => stateOption(st)).join('')}
      </select>
    </div>
    <div class="field">
      <label for="f-when">When</label>
      <select id="f-when" name="when">
        <option value="">Any date</option>
        <option value="weekend">This weekend</option>
        <option value="7">Next 7 days</option>
        <option value="30">Next 30 days</option>
        <option value="90">Next 3 months</option>
      </select>
    </div>
    <div class="field">
      <label for="f-price">Price</label>
      <select id="f-price" name="price" aria-describedby="filter-note">
        <option value="">Any price</option>
        ${[25, 50, 100, 200].map((n) => `<option value="${n}">$${n} or less</option>`).join('')}
      </select>
    </div>
    <div class="field">
      <label for="f-zip">Near ZIP code</label>
      <input id="f-zip" name="zip" type="text" inputmode="numeric" maxlength="5" placeholder="e.g. 98101" autocomplete="postal-code" aria-describedby="filter-note">
    </div>
    <div class="field">
      <label for="f-miles">Within</label>
      <select id="f-miles" name="miles">
        ${[25, 50, 100, 250].map((n) => `<option value="${n}"${n === 100 ? ' selected' : ''}>${n} miles</option>`).join('')}
      </select>
    </div>
    <button class="btn btn-ghost" type="reset">Clear</button>
  </form>
  ${askBox()}
  ${askFull()}
  <p class="small filter-note" id="filter-note" role="status" hidden></p>
  <p class="muted" id="count" aria-live="polite">${list.length} signing${list.length === 1 ? '' : 's'}</p>
  ${statePageLink('f-state-page')}
  <div class="grid" id="results">${list.map((s, i) => (ADS_ON && i >= 7 && (i - 7) % 12 === 0 ? adCard(eventsAdSlot((i - 7) / 12)) : '') + card(s)).join('\n')}</div>
  <div class="empty" id="empty" hidden>
    <div class="empty-block" data-empty="alerts" hidden>
      <p><strong data-empty-title>No active signings or meetups right now.</strong> <span data-empty-text>Sign up for alerts and we'll email you as soon as one pops up.</span></p>
      <a class="btn btn-accent" data-empty-signup href="${esc(link('/signup/'))}">${ICON.bell}Sign Up For Alerts</a>
      <a class="more" href="${esc(link('/add/'))}">Know about one we're missing? Add it.</a>
    </div>
    <div class="empty-block" data-empty="filters" hidden>
      <p><strong>No signings match those filters.</strong> Try clearing one, or if you know about a signing we don't have, add it.</p>
      <a class="btn btn-accent" href="${esc(link('/add/'))}">${ICON.plus}Submit A Signing</a>
    </div>
  </div>
  <div class="related" id="related" data-src="${esc(link('/related.json'))}" data-teams="${esc(link('/teams/'))}" data-events="${esc(link('/events/'))}" aria-labelledby="related-h" role="region" hidden>
    <div class="section-head"><h2 id="related-h"></h2><a class="more" href="${esc(link('/events/'))}"><span data-related-more></span> ${ICON.arrow}</a></div>
    <div class="grid grid-feed" data-related-cards></div>
  </div>
</section>`;
  return page({
    title: 'Upcoming Autograph Signings and Meet & Greets',
    description: `Browse ${list.length} upcoming autograph signings. Filter by athlete, sport or category, state or signing type.`,
    pathname: '/events/',
    body,
    script: true,
  });
}

function calendarFor(s) {
  const date = s.eventDate || (s.deadline && !s.deadlinePassed ? s.deadline : null);
  if (!date) return null;
  const isDeadline = !s.eventDate;
  const last = isDeadline ? date : s.endDate;
  const title = isDeadline ? `Order deadline: ${s.name} autograph signing` : `${s.name} autograph signing`;
  const details = [
    s.timeText ? `Time: ${s.timeText}` : null,
    s.deadline && !isDeadline ? `Order deadline: ${longDate(s.deadline)}` : null,
    s.listingUrl ? `Details: ${s.listingUrl}` : null,
    'Confirm details with the organizer before you go.',
  ].filter(Boolean).join('\n');
  const g = new URLSearchParams({ action: 'TEMPLATE', text: title, dates: `${compact(date)}/${compact(nextDay(last))}`, details });
  if (s.location) g.set('location', s.location);
  const ics = (v) => String(v).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
  const file = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Autograph Hero//EN', 'BEGIN:VEVENT',
    `UID:signing-${s.id}@autographhero.com`,
    `DTSTAMP:${compact(TODAY)}T000000Z`,
    `DTSTART;VALUE=DATE:${compact(date)}`,
    `DTEND;VALUE=DATE:${compact(nextDay(last))}`,
    `SUMMARY:${ics(title)}`,
    `DESCRIPTION:${ics(details)}`,
    s.location ? `LOCATION:${ics(s.location)}` : null,
    // The calendar app's own reminder: 9 AM the day before (the event is all-day, starting at midnight).
    'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${ics(isDeadline ? `Order deadline tomorrow: ${s.name}` : `Tomorrow: ${s.name} autograph signing`)}`, 'TRIGGER:-PT15H', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].filter(Boolean).join('\r\n') + '\r\n';
  return { google: `https://calendar.google.com/calendar/render?${g}`, file, isDeadline };
}

// Search result title and summary for a signing: who, what kind, where and when, and the price.
const KIND = { public: 'Autograph Signing', private: 'Private Signing', 'mail-in': 'Mail-In Signing', unknown: 'Autograph Signing' };
function signingMeta(s) {
  const where = s.inPerson && s.place ? ` in ${s.place}` : '';
  const title = `${s.name} ${KIND[s.type]}${where}${s.eventDate ? ` (${mdy(s.eventDate)})` : ''}`;
  const venue = s.venue ? s.venue.split(',')[0] : null;
  const on = s.eventDate ? ` on ${s.endDate > s.eventDate ? spanDate(s.eventDate, s.endDate) : shortDate(s.eventDate)}${s.timeText && s.inPerson ? `, ${s.timeText}` : ''}` : '';
  const by = s.deadline && !s.deadlinePassed && s.deadline !== s.eventDate ? ` Order by ${fmt(s.deadline, { month: 'short', day: 'numeric' })}.` : '';
  const lead = {
    public: `Meet ${s.name}${venue ? ` at ${venue}` : ''}${s.place ? `, ${s.place}` : ''}${on}.`,
    private: `${s.name} private signing${s.source ? ` with ${s.source}` : ''}${on}: send in your item and get it signed.`,
    'mail-in': `Get an autograph from ${s.name} by mail${s.source ? ` through ${s.source}` : ''}${on}.`,
    unknown: `${s.name} autograph signing${on}.`,
  }[s.type];
  const price = s.priceMin ? ` Autographs from ${s.priceMin}.` : '';
  if (s.past) {
    return {
      title: `${title} – Past Signing`,
      description: `Past signing: ${lead.replace(/^Meet /, 'Fans met ').replace(/^Get an autograph from /, 'Autographs from ')}${price.replace('from', 'were from')} See what's coming up next.`,
      image: s.photo?.url || null,
      imageAlt: s.name,
    };
  }
  return {
    title,
    description: `${lead}${by}${price}`,
    image: s.photo?.url || null,
    imageAlt: s.name,
  };
}

// ---------- Event times (same rules as supabase/functions/signing-reminders: zoneFor / startTime) ----------
const TZ_PACIFIC = ['CA', 'WA', 'OR', 'NV'], TZ_MOUNTAIN = ['CO', 'UT', 'NM', 'WY', 'MT', 'ID'];
const TZ_CENTRAL = ['IL', 'WI', 'MN', 'IA', 'MO', 'AR', 'LA', 'MS', 'AL', 'OK', 'KS', 'NE', 'SD', 'ND', 'TX', 'TN'];
/** IANA zone for a signing: a PT/MT/CT/ET hint in the time text wins, then the state; null if unknown. */
function zoneFor(s) {
  const t = String(s.timeText || '').toLowerCase();
  if (/\bpt\b|pacific/.test(t)) return 'America/Los_Angeles';
  if (/\bmt\b|mountain/.test(t)) return 'America/Denver';
  if (/\bct\b|central/.test(t)) return 'America/Chicago';
  if (/\bet\b|eastern/.test(t)) return 'America/New_York';
  const st = String(s.state || '').trim().toUpperCase();
  if (!US_STATES.includes(st)) return null;
  if (st === 'AZ') return 'America/Phoenix';
  if (st === 'HI') return 'Pacific/Honolulu';
  if (st === 'AK') return 'America/Anchorage';
  if (TZ_PACIFIC.includes(st)) return 'America/Los_Angeles';
  if (TZ_MOUNTAIN.includes(st)) return 'America/Denver';
  if (TZ_CENTRAL.includes(st)) return 'America/Chicago';
  if (st === 'MI') return 'America/Detroit';
  return 'America/New_York';
}
const MER = /(a\.?m\.?|p\.?m\.?)/;
const merOf = (v) => (v ? (v.startsWith('a') ? 'am' : 'pm') : null);
const hhmm = (h, mi, mer) => `${String((h % 12) + (mer === 'pm' ? 12 : 0)).padStart(2, '0')}:${String(mi).padStart(2, '0')}`;
const okTime = (h, mi) => h >= 1 && h <= 12 && mi <= 59;
/**
 * Start (and end, for a range) from the first time in the text, as HH:MM:
 * "2:00 PM - 4:00 PM", "1-2pm", "11:30-12:30pm", "10:30 - 11:30", "11am", "Photo op 11:30 am; ...".
 * Multi-day times ("Fri 3PM-9PM, Sat 10AM-7PM") give null: we don't know which day the date is.
 */
function eventClock(text) {
  const low = String(text || '').toLowerCase();
  if (/\b(mon|tue|wed|thu|fri|sat|sun)/.test(low) && (low.match(/\d\s*(?:[ap]\.?m\.?)?\s*(?:-|–|—|to)\s*\d/g) || []).length > 1) return null;
  const at = low.search(/\d/);
  if (at < 0) return null;
  const rest = low.slice(at);
  const r = rest.match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  if (r) {
    const h1 = +r[1], m1 = r[2] ? +r[2] : 0, h2 = +r[4], m2 = r[5] ? +r[5] : 0;
    if (okTime(h1, m1) && okTime(h2, m2)) {
      let a = merOf(r[3]), b = merOf(r[6]);
      if (!a && !b) a = h1 >= 8 && h1 <= 11 ? 'am' : 'pm';
      if (!a) {
        a = b; // "1-2pm" → both pm; but "11:30-12:30pm" starts in the morning
        if (hhmm(h1, m1, a) >= hhmm(h2, m2, b)) a = 'am';
      }
      if (!b) {
        b = a; // "10:30 - 11:30" → same half; "11:30 - 1:00" crosses noon
        if (hhmm(h2, m2, b) <= hhmm(h1, m1, a)) b = 'pm';
      }
      const start = hhmm(h1, m1, a), end = hhmm(h2, m2, b);
      return { start, end: end > start ? end : null };
    }
  }
  const m = rest.match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/);
  const h = +m[1], mi = m[2] ? +m[2] : 0;
  if (!okTime(h, mi) || (!m[2] && !m[3])) return null;
  let mer = merOf(m[3]);
  if (!mer) {
    const later = rest.slice(m[0].length).match(MER);
    mer = later ? merOf(later[1]) : h >= 8 && h <= 11 ? 'am' : 'pm';
  }
  return { start: hhmm(h, mi, mer), end: null };
}
/** "2026-11-05" + "14:00" in a zone → "2026-11-05T14:00:00-05:00" (daylight saving handled by Intl). */
function zonedIso(day, time, tz) {
  const [y, mo, d] = day.split('-').map(Number);
  const [h, mi] = time.split(':').map(Number);
  const wall = Date.UTC(y, mo - 1, d, h, mi);
  const offsetAt = (t) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(new Date(t)).map((x) => [x.type, x.value]));
    return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - t;
  };
  const off = offsetAt(wall - offsetAt(wall));
  const mins = Math.round(off / 60000), sign = mins < 0 ? '-' : '+', a = Math.abs(mins);
  return `${day}T${time}:00${sign}${String(Math.floor(a / 60)).padStart(2, '0')}:${String(a % 60).padStart(2, '0')}`;
}
/** Start/end for the Event: with a time and offset when the time text has one, else the date alone. */
function eventTimes(s) {
  const tz = zoneFor(s);
  const clock = tz && s.endDate === s.eventDate ? eventClock(s.timeText) : null;
  if (!clock) return { startDate: s.eventDate, endDate: s.endDate };
  return { startDate: zonedIso(s.eventDate, clock.start, tz), endDate: clock.end ? zonedIso(s.eventDate, clock.end, tz) : undefined };
}
/** "Carl's Cards & Collectibles, 22 West Eagle Road" → name + street; a bare street is both. */
function venueParts(venue) {
  const v = String(venue || '').trim();
  if (!v) return { name: null, street: null };
  if (/^\d+\s+\S/.test(v)) return { name: v, street: v };
  const i = v.search(/,\s*\d+\s+\S/);
  return i > 0 ? { name: v.slice(0, i).trim(), street: v.slice(i + 1).trim() } : { name: v, street: null };
}
const originOf = (url) => {
  try { return new URL(url).origin; } catch { return undefined; }
};

// schema.org Event, which lets Google show the signing in event search results. Only for
// in-person signings with a date and a place; mail-ins aren't events you can go to.
function eventLd(s) {
  if (s.rumor || !s.inPerson || !s.eventDate || !(s.venue || s.city)) return null;
  const us = s.state && US_STATES.includes(s.state);
  const { name: venueName, street } = venueParts(s.venue);
  const validFrom = s.publishedAt ? new Date(s.publishedAt).toISOString() : undefined;
  const offer = s.listingUrl
    ? s.priceLow !== null && s.priceHigh !== null && s.priceHigh > s.priceLow
      ? { '@type': 'AggregateOffer', url: s.listingUrl, lowPrice: s.priceLow, highPrice: s.priceHigh, priceCurrency: 'USD', availability: 'https://schema.org/InStock', validFrom }
      : { '@type': 'Offer', url: s.listingUrl, ...(s.priceLow !== null ? { price: s.priceLow, priceCurrency: 'USD' } : {}), availability: 'https://schema.org/InStock', validFrom }
    : undefined;
  return {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: `${s.name} Autograph Signing`,
    description: signingMeta(s).description,
    ...eventTimes(s),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: {
      '@type': 'Place',
      name: venueName || s.place,
      address: { '@type': 'PostalAddress', streetAddress: street || undefined, addressLocality: s.city || undefined, addressRegion: s.state || undefined, addressCountry: us ? 'US' : undefined },
    },
    image: [s.photo ? s.photo.url : abs('/assets/social.png')],
    url: abs(`/signing/${s.slug}/`),
    performer: s.names.length ? s.names.map((n) => ({ '@type': 'Person', name: n })) : undefined,
    organizer: s.source ? { '@type': 'Organization', name: s.source, url: s.listingUrl ? originOf(s.listingUrl) : undefined } : undefined,
    offers: offer,
  };
}

// Whether "Email me a reminder" makes sense: mail-in and private signings remind before the order
// deadline (so only while it's open); others before the signing day. signing-reminders decides the exact time.
function remindable(s) {
  if (s.past) return false;
  if ((s.mailIn || s.types.includes('private')) && s.deadline) return !s.deadlinePassed;
  return Boolean((s.eventDate && s.eventDate >= TODAY) || (s.deadline && !s.deadlinePassed));
}

function remindBox(s) {
  const deadline = (s.mailIn || s.types.includes('private')) && s.deadline;
  const when = deadline ? 'the day before the order deadline' : 'the day before';
  return `<div class="remind" data-remind data-signing="${esc(s.id)}" data-endpoint="${esc(REMIND_URL)}" data-path="${esc(BASE)}" data-supabase="${esc(SUPABASE_URL)}" data-key="${esc(SUPABASE_KEY)}"${TURNSTILE_SITE_KEY ? ` data-sitekey="${esc(TURNSTILE_SITE_KEY)}"` : ''}>
        <button class="btn btn-ghost btn-block" type="button" data-remind-open>${ICON.bell}Email me a reminder</button>
        <form class="remind-form" data-remind-form hidden novalidate>
          <label for="remind-email-${esc(s.id)}">Email me ${esc(when)}</label>
          <div class="remind-row">
            <input id="remind-email-${esc(s.id)}" name="email" type="email" autocomplete="email" inputmode="email" placeholder="you@example.com" required>
            <button class="btn btn-accent" type="submit">Remind me</button>
          </div>
          <div class="hp" aria-hidden="true"><label for="remind-website-${esc(s.id)}">Leave this empty</label><input id="remind-website-${esc(s.id)}" name="website" type="text" tabindex="-1" autocomplete="off"></div>
          <div class="remind-captcha"></div>
          <p class="small muted">One email about this signing. No newsletter, and you can cancel from the confirmation email.</p>
        </form>
        <p class="f-status" role="status" aria-live="polite" hidden></p>
      </div>`;
}

// Each signer's most recent past signing (archive is newest first), for "Last signed" lines.
const LAST_SIGNED = new Map();
// Past signings per signer slug, newest first (archive order), for the "last signings" tables.
const PAST_BY_SIGNER = new Map();
function rememberLastSigned(archive) {
  LAST_SIGNED.clear();
  PAST_BY_SIGNER.clear();
  for (const p of archive) for (const n of p.names) {
    const k = slugify(n);
    if (!k) continue;
    if (!LAST_SIGNED.has(k)) LAST_SIGNED.set(k, p);
    if (!PAST_BY_SIGNER.has(k)) PAST_BY_SIGNER.set(k, []);
    PAST_BY_SIGNER.get(k).push(p);
  }
}
// "Sat, Oct 4, 2026 · from $49" (price = the lowest autograph price, add-ons left out).
function lastSignedText(p) {
  const d = isDate(p.eventDate) ? p.eventDate : isDate(p.deadline) ? p.deadline : p.sortDate;
  const date = fmt(d, { month: 'short', day: 'numeric', year: 'numeric' });
  return p.priceLow != null ? `${date} · from $${Number(p.priceLow).toLocaleString('en-US')}` : date;
}

// eBay ads on signing pages (all signings; set EBAY_SIGNING_ON = false to turn off).
// Top: 900x220 eBay banner under the breadcrumb, "<name> autograph", scaled down to fit narrow screens.
// Under the photo: eBay 300x250 ("<name> sports card" for athletes, else "<name> autograph") and, on desktop,
// an AdSense 300x250 beside it. The eBay ads are iframes from epnt.ebay.com/placement with the search words in
// `k`, so each page targets its own signer; cpid = the league's or category's EPN campaign (LEAGUE_EBAY notes).
const EBAY_SIGNING_ON = true; // every signing page (tested on 247 Jerry Rice first, approved 2026-11-17)
const EBAY_CAMPAIGN = { NFL: '5339249901', MLB: '5339250072', NBA: '5339250074', NHL: '5339250075', WNBA: '5339282141', Entertainment: '5339250312', Musicians: '5339250313', Authors: '5339250314', Artists: '5339250315' };
const SPORT_LEAGUE = { football: 'NFL', baseball: 'MLB', basketball: 'NBA', hockey: 'NHL' };
const EBAY_AUTOGRAPH_CAT = { NFL: '27274', MLB: '27259', NBA: '27267', NHL: '27283' }; // Autographs-Original > league
const EBAY_SPORTS_CARDS_CAT = '212'; // Sports Mem, Cards & Fan Shop > Sports Trading Cards
// eBay rejects apostrophes and accents in the search words (code 20009): O'Neal -> ONeal, José -> Jose.
const ebayWords = (w) => w.normalize('NFD').replace(/[\u0300-\u036f'’‘`"“”]/g, '');
function ebaySrc(cpid, layout, words, cat) {
  const q = new URLSearchParams({ st: 'ACTIVE', cpid, l: layout, ft: 'Open Sans, sans-serif;', tc: '#02A2AC', clp: 'true', mi: '10', k: ebayWords(words), mkpid: 'EBAY-US', ur: 'false', cts: 'false', sf: 'true', ad_v: '2' });
  if (cat) q.set('ctids', cat);
  return `https://epnt.ebay.com/placement?${q.toString().replace(/\+/g, '%20')}`; // eBay wants %20, not +
}
// eBay answers a search it can't fill (few or no listings, common for authors and other non-athletes) with a
// raw JSON error ({"code":20003|20005,...}) inside the iframe. The build asks eBay first and falls back through
// broader words, then a category-wide search, so the page never shows that error. Network trouble = keep the ad.
const EBAY_FALLBACK = { Authors: 'signed first edition book', Musicians: 'signed vinyl record', Artists: 'signed art print', Entertainment: 'signed photo autograph' };
const EBAY_OK = new Map(); // url -> Promise<boolean>
// Phone version of the top ad for the four big leagues: three one-item ads side by side, each a different kind of
// memorabilia. The build reads the first listing of each search and uses it only when the title has the signer's
// first and last name and the right kind of item, with no repeats; under three good kinds = the plain single ad.
const EBAY_CARD = /\bcards?\b|topps|panini|bowman|donruss|fleer/i;
const EBAY_PHOTO = /photo|\b(8|11|16|20)\s?x\s?(10|14|20|24)\b|picture/i;
const EBAY_KINDS = {
  NFL: [['football', /football/i], ['photo', EBAY_PHOTO], ['helmet', /helmet/i], ['jersey', /jersey/i]],
  MLB: [['baseball', /ball\b|\b(OML|OAL|ONL|ROMLB|OMLB)\b/i], ['photo', EBAY_PHOTO], ['bat', /\bbat\b/i], ['jersey', /jersey/i]],
  NBA: [['basketball', /basketball/i], ['photo', EBAY_PHOTO], ['jersey', /jersey/i], ['shoe', /shoe|sneaker/i]],
  NHL: [['puck', /puck/i], ['photo', EBAY_PHOTO], ['jersey', /jersey/i], ['stick', /stick/i]],
};
const EBAY_FIRST = new Map(); // url -> Promise<string> (first listing's title, '' = none or no answer)
function ebayFirstTitle(url) {
  if (!EBAY_FIRST.has(url)) EBAY_FIRST.set(url, (async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Mozilla/5.0 (AutographHero build)' } });
      const m = (await res.text()).match(/class="ad-unit__title"[^>]*>([^<]*)</);
      return m ? m[1].trim() : '';
    } catch { return ''; }
  })());
  return EBAY_FIRST.get(url);
}
async function pickEbayMix(name, league, cpid) {
  const norm = (x) => ebayWords(x.replace(/&#?\w+;/g, '')).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const parts = name.replace(/,?\s+(jr|sr|ii|iii|iv|v)\.?$/i, '').trim().split(/\s+/).map(norm).filter(Boolean);
  const out = [], seen = new Set();
  for (const [kind, re] of EBAY_KINDS[league] || []) {
    const words = `${name} signed ${kind}`;
    const title = await ebayFirstTitle(ebaySrc(cpid, '900x220', words, EBAY_AUTOGRAPH_CAT[league]));
    const ball = /ball$/.test(kind);
    if (!title || seen.has(title) || !parts.length || ![parts[0], parts[parts.length - 1]].every((x) => norm(title).includes(x)) || !re.test(title) || EBAY_CARD.test(title) || (ball && /photo|\dx1\d|helmet|jersey/i.test(title))) continue;
    seen.add(title);
    out.push(words);
    if (out.length === 3) return out;
  }
  return null;
}
function ebayWorks(url) {
  if (!EBAY_OK.has(url)) EBAY_OK.set(url, (async () => {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000), headers: { 'user-agent': 'Mozilla/5.0 (AutographHero build)' } });
      const t = (await res.text()).trim();
      if (!t.startsWith('{')) return true;
      try { return !('code' in JSON.parse(t)); } catch { return true; }
    } catch { return true; }
  })());
  return EBAY_OK.get(url);
}
// Picks the first words that return listings for each signing (athletes too since 2026-11-17); signingEbay() reads s.ebayWords.
async function pickEbayWords(signings) {
  const todo = signings.filter((s) => EBAY_SIGNING_ON && s.names.length);
  const one = async (s) => {
    const name = s.names[0];
    const athlete = s.category === 'Sports';
    const league = athlete ? SPORT_LEAGUE[(s.sport || '').toLowerCase()] : null;
    const cpid = EBAY_CAMPAIGN[league] || EBAY_CAMPAIGN[s.category] || EBAY_CAMPAIGN.Entertainment;
    const last = athlete ? (league ? `${league} autograph` : `${s.sport || 'sports'} autograph signed`) : EBAY_FALLBACK[s.category] || EBAY_FALLBACK.Entertainment;
    s.ebayWords = {};
    for (const layout of ['900x220', '300x250']) {
      // Athletes: top banner in the league's autograph category, box in Sports Trading Cards (as before).
      const cat = !athlete ? null : layout === '900x220' ? EBAY_AUTOGRAPH_CAT[league] : EBAY_SPORTS_CARDS_CAT;
      const first = athlete && layout === '300x250' ? `${name} sports card` : `${name} autograph`;
      const chain = [first, `${name} signed`, name];
      s.ebayWords[layout] = null; // null = no words work: leave that ad off
      for (const w of chain) if (await ebayWorks(ebaySrc(cpid, layout, w, cat))) { s.ebayWords[layout] = w; break; }
      // Last resort drops the category filter so the broad search can't come up empty.
      if (!s.ebayWords[layout] && await ebayWorks(ebaySrc(cpid, layout, last, null))) s.ebayWords[layout] = { words: last, nocat: true };
    }
    // Skipped for past signings to keep the build quick; they keep the single ad.
    s.ebayMix = !s.past && EBAY_KINDS[league] ? await pickEbayMix(name, league, cpid) : null;
  };
  for (let i = 0; i < todo.length; i += 8) await Promise.all(todo.slice(i, i + 8).map(one));
}
function signingEbay(s) {
  if (!EBAY_SIGNING_ON || !s.names.length) return null;
  const name = s.names[0];
  const athlete = s.category === 'Sports';
  const league = athlete ? SPORT_LEAGUE[(s.sport || '').toLowerCase()] : null;
  const cpid = EBAY_CAMPAIGN[league] || EBAY_CAMPAIGN[s.category] || EBAY_CAMPAIGN.Entertainment;
  const frame = (src, w, h, title, lazy = true) => `<iframe src="${esc(src)}" width="${w}" height="${h}" scrolling="no"${lazy ? ' loading="lazy"' : ''} title="${esc(title)}"></iframe>`;
  // Top banner: from 700px wide, eBay's 900x220 (8 items) scaled to fit. Narrower, whole items only, none cut off:
  // three one-item ads (s.ebayMix, 120px each) up to 560px, else one ad laid out 112px per item + 12 (min 3 items).
  // 200px tall there trims eBay's blank bottom. The frames are made here so a phone loads only what it shows.
  const fitTop = `<script>(function(){var b=document.currentScript.parentNode.querySelector('.ebay-wide'),one=[b.getAttribute('data-one')],mix=b.getAttribute('data-mix'),f=[],on;mix=mix&&JSON.parse(mix);function fit(){var c=b.clientWidth,m=!!(mix&&c<560),p=c<700,w=m?120:p?112*Math.max(3,Math.floor((c-12)/112))+12:900,s=m?c/360:p?c/w:Math.min(1,c/900);if(!c)return;if(on!==m){on=m;b.textContent='';f=(m?mix:one).map(function(u){var x=document.createElement('iframe');x.title=b.getAttribute('data-title');x.scrolling='no';x.src=u;b.appendChild(x);return x;});}f.forEach(function(x,i){x.style.width=w+'px';x.style.left=i*w*s+'px';x.style.transform='scale('+s+')';});b.style.height=((p?200:220)*s)+'px';}fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(b);else addEventListener('resize',fit);})();</script>`;
  const pick = (layout, def) => (s.ebayWords ? s.ebayWords[layout] : def);
  const topPick = pick('900x220', `${name} autograph`), boxPick = pick('300x250', `${name} ${athlete ? 'sports card' : 'autograph'}`);
  const topWords = topPick && (topPick.words || topPick), boxWords = boxPick && (boxPick.words || boxPick);
  const topCat = topPick && topPick.nocat ? null : EBAY_AUTOGRAPH_CAT[league];
  const mix = s.ebayMix ? ` data-mix="${esc(JSON.stringify(s.ebayMix.map((w) => ebaySrc(cpid, '900x220', w, EBAY_AUTOGRAPH_CAT[league]))))}"` : '';
  const top = !topWords ? '' : `<div class="ebay-top"><div class="ebay-wide" data-title="${esc(`${name} autographs on eBay`)}" data-one="${esc(ebaySrc(cpid, '900x220', topWords, topCat))}"${mix}></div>${fitTop}</div>`;
  const ebayBox = !boxWords ? '' : `<div class="sig-ad"><div class="sig-ad-box">${frame(ebaySrc(cpid, '300x250', boxWords, athlete && !boxPick.nocat ? EBAY_SPORTS_CARDS_CAT : null), 300, 250, `${name} on eBay`)}</div></div>`;
  // Signing-page AdSense: standard 300x250 (300x236 wasn't filling) with unit "Event 3" (2026-12-06).
  const adsense = ADS_ON && ADSENSE_SLOT_SIGNING ? `<div class="sig-ad sig-ad-google"><ins class="adsbygoogle" style="display:inline-block;width:300px;height:250px" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${ADSENSE_SLOT_SIGNING}"></ins><script>(function(){var i=document.currentScript.previousElementSibling;if(matchMedia('(min-width:700px)').matches)(adsbygoogle=window.adsbygoogle||[]).push({element:i});else i.parentNode.remove();})();</script></div>` : '';
  return { top, under: ebayBox || adsense ? `<div class="sig-ads">${ebayBox}${adsense}</div>` : '' };
}

// "More like this": same kind of signer first. Only signings in the same category
// (Sports, Authors, Musicians…) qualify; within it, shared team/franchise > same sport >
// same state, then soonest. Never pads with other categories (an NBA page won't show authors).
function relatedSignings(s, list, n = 5) {
  const mine = new Set(franchises(s.teams || []));
  const names = new Set(s.names);
  const scored = [];
  for (const o of list) {
    if (o.id === s.id || o.past || o.names.some((x) => names.has(x))) continue;
    if ((o.category || '') !== (s.category || '')) continue;
    const sameSport = !!s.sportKnown && o.sportKnown === s.sportKnown;
    // Athletes: a known sport must match exactly (no football players on a baseball page).
    if (s.category === 'Sports' && s.sportKnown && !sameSport) continue;
    const shared = franchises(o.teams || []).filter((t) => mine.has(t)).length;
    const score = (shared ? 100 + shared : 0) + (sameSport ? 40 : 0) + (s.state && o.state === s.state ? 10 : 0);
    scored.push([score, o]);
  }
  return scored.sort((a, b) => b[0] - a[0]).slice(0, n).map(([, o]) => o);
}

function signingPage(s, list) {
  const cal = s.past ? null : calendarFor(s);
  // 5 related + the "See more" card = 6, which fills complete rows at 3, 2 or 1 per row.
  const more = relatedSignings(s, list);
  const mapUrl = s.location && !s.mailOnly ? `https://www.google.com/maps/search/?${new URLSearchParams({ api: '1', query: s.location })}` : null;
  const credit = creditLine(s.photo, 'credit-main') + creditLine(s.photoFallback, 'credit-fb', true);
  const rows = [
    s.eventDate ? (s.endDate > s.eventDate ? ['Dates', `${longDate(s.eventDate)} to ${longDate(s.endDate)}`] : ['Date', longDate(s.eventDate)]) : s.eventDateText ? ['Date', s.eventDateText] : null,
    s.timeText ? ['Time', s.timeText] : s.inPerson && s.eventDate && !s.past ? ['Time', 'Not listed yet. Check the organizer\'s page or flyer.'] : null,
    s.deadline ? ['Order by', `${longDate(s.deadline)}${s.deadlinePassed ? ' (passed)' : ''}`] : null,
    s.venue ? ['Venue', s.venue] : null,
    s.place ? ['City', s.city && stateCode(s.state) && !s.mailOnly
      ? { html: `${esc(s.city)}, <a href="${esc(link(statePath(stateCode(s.state))))}">${esc(s.state)}</a>` }
      : s.place] : null,
    ...[...new Set(s.names)].map((n) => {
      const p = LAST_SIGNED.get(slugify(n));
      if (!p || p.id === s.id || p.sortDate >= s.sortDate) return null;
      return [s.names.length > 1 ? `${n} last signed` : 'Last signed', { html: `<a href="${esc(link(`/signing/${p.slug}/`))}">${esc(lastSignedText(p))}</a>` }];
    }),
    s.teams.length ? [s.teams.length === 1 ? 'Team' : 'Teams', { html: s.teams.map((t) => (hasTeamPage(t) ? `<a href="${esc(link(teamPath(slugify(t))))}">${esc(t)}</a>` : esc(t))).join(', ') }, 'wide'] : null,
  ].filter(Boolean);
  const ebay = signingEbay(s);
  const trail = [['Home', '/'], ...(s.sport ? [[s.sport, sportPath(s.sport)]] : [['All signings', '/events/']]), [s.name, `/signing/${s.slug}/`]];

  const body = `
${crumbsNav(trail)}
${ebay ? ebay.top : ''}
<section class="detail">
  <div class="detail-main">
    <div class="detail-photo">
    ${photo(s, 'photo-large', 'main-photo')}
    ${credit}
    ${ebay ? ebay.under : ''}
    </div>
    <div class="detail-text">
    <h2>How this signing works</h2>
    <p class="lede">${esc(s.types.map((t) => TYPE_BLURB[t]).join(' '))}</p>
    ${s.prices.length ? `<h2>Prices</h2>
    <div class="prices">${s.prices.map((p) => `<div><span>${esc(p.item).replace(/\//g, '/<wbr>')}</span><span class="mono">${esc(p.price)}</span></div>`).join('')}</div>` : ''}
    ${signingHistory(s)}
    <p class="muted small">Listed from ${esc(s.source || 'the organizer')}. Autograph Hero does not sell tickets or handle orders.</p>
    <a class="inline-submit" href="${esc(link('/add/'))}">
      <span>${ICON.plus}</span>
      <span><strong>Know about another ${esc(s.names[0] || 'signing')}${s.names[0] ? ' signing' : ''}?</strong> Fans add signings we miss. Submit it and we'll put it on the calendar.</span>
    </a>
    </div>
  </div>
  <aside class="ticket">
    <div class="ticket-top">
      <div class="badges">${badge(s)}${s.sport ? `<span class="badge badge-outline">${esc(s.sport)}</span>` : ''}</div>
      <h1>${esc(s.name)}</h1>
      <p class="muted">${esc(s.title)}</p>
    </div>
    <div class="tear"></div>
    <div class="ticket-body">
      ${s.rumor ? '<p class="notice notice-rumor"><strong>Rumor</strong> — not yet confirmed by the promoter. Check the official source before you travel or order.</p>' : ''}
      ${s.past ? `<p class="notice">This signing is over${s.sortDate ? ` (${esc(longDate(s.sortDate))})` : ''}. It's kept in the <a href="${esc(link('/archive/'))}">Signing Archives</a>.</p>`
    : s.deadlinePassed ? '<p class="notice">The order deadline listed for this signing has passed. Check with the organizer for late availability.</p>' : ''}
      <dl>${rows.map(([k, v, wide]) => `<div${wide ? ' class="wide"' : ''}><dt>${esc(k)}</dt><dd>${v?.html ?? esc(v)}</dd></div>`).join('')}</dl>
      ${s.priceMin ? `<div class="from"><span class="eyebrow">Price</span><span class="from-n">${esc(s.priceMax && s.priceMax !== s.priceMin ? `${s.priceMin} to ${s.priceMax}` : s.priceMin)}</span></div>` : ''}
      ${s.listingUrl && !s.past ? `<a class="btn btn-accent btn-block" href="${esc(s.listingUrl)}" rel="noopener" target="_blank">${s.inPerson ? 'Get tickets' : 'Order'} at ${esc(s.host)} ${ICON.out}</a>` : ''}
      ${cal ? `<div class="cal">
        <span class="eyebrow">${cal.isDeadline ? 'Save the order deadline' : 'Add to calendar'}</span>
        <div class="cal-row">
          <a class="btn btn-ghost" href="${esc(cal.google)}" rel="noopener" target="_blank">${ICON.cal}Google</a>
          <a class="btn btn-ghost" href="${esc(link(`/signing/${s.slug}/event.ics`))}" download="${esc(s.slug)}.ics">${ICON.cal}Apple / Outlook</a>
        </div>
        ${remindable(s) ? remindBox(s) : ''}
      </div>` : ''}
      ${mapUrl && !s.past ? `<a class="maplink" href="${esc(mapUrl)}" rel="noopener" target="_blank">${ICON.pin}Open in Google Maps</a>` : ''}
      ${s.names.length ? `<a class="maplink" href="${esc(link(`/signup/?fav=${encodeURIComponent(s.names[0])}`))}">${ICON.bell}Email me when ${esc(s.names[0])} signs again</a>` : ''}
      ${s.names.filter((n) => slugify(n)).map((n) => `<a class="maplink" href="${esc(link(signerPath(slugify(n))))}">${ICON.arrow}All ${esc(n)} signings</a>`).join('\n      ')}
      <div class="checked">
        ${s.checked && s.listingUrl ? `<p class="small"><strong>Last checked ${esc(mdy(s.checked))}</strong> against the organizer's page.</p>` : ''}
        <p class="muted small">Details can change. Confirm with the organizer before you order or travel.</p>
        <a class="btn btn-ghost btn-sm" href="${esc(link(`/contact/?${new URLSearchParams({ topic: 'a signing', signing: String(s.id), about: `${s.name}${s.sortDate ? `, ${mdy(s.sortDate)}` : ''}` })}`))}" rel="nofollow">${ICON.flag}Report a mistake</a>
      </div>
    </div>
  </aside>
</section>
${more.length ? `<section class="band band-alt">
  <div class="section-head"><h2>More like this</h2><a class="more" href="${esc(link('/events/'))}">See all signings ${ICON.arrow}</a></div>
  <div class="grid grid-related">${more.map(card).join('\n')}
${moreCard(list.length, null, s.sport)}</div>
</section>` : ''}`;

  return {
    html: page({ ...signingMeta(s), pathname: `/signing/${s.slug}/`, body, remind: !s.past && remindable(s), alertFor: s.names.length === 1 ? s.names[0] : null, ld: [breadcrumbLd(trail), s.past ? null : eventLd(s)] }),
    ics: cal ? cal.file : null,
  };
}

const field = (id, label, input, hint = '') =>
  `<div class="f-field"><label for="${id}">${label}</label>${input}${hint ? `<p class="f-hint" id="${id}-hint">${hint}</p>` : ''}</div>`;
// Cloudflare Turnstile "are you a person" check, shown on Submit a Signing and Sign Up.
// Usually a single click or nothing at all. Only appears when a site key is set.
const captchaBox = () => (TURNSTILE_SITE_KEY
  ? `<div class="f-captcha"><p class="f-label" id="captcha-label">Quick check that you're a person <span class="req">Required</span></p><div class="cf-turnstile" data-sitekey="${esc(TURNSTILE_SITE_KEY)}" data-theme="light" data-size="flexible" aria-labelledby="captcha-label"></div></div>`
  : '');
const honeypot = '<div class="hp" aria-hidden="true"><label for="f-website">Leave this empty</label><input id="f-website" name="website" type="text" tabindex="-1" autocomplete="off"></div>';
const formStatus = '<p class="f-status" role="status" aria-live="polite" hidden></p><noscript><p class="notice">This form needs JavaScript turned on.</p></noscript>';

function addPage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Submit a signing</div>
  <h1>Submit a signing</h1>
  <p class="lede">Know about an autograph signing, meet &amp; greet or mail-in we don't have yet? Send it in. We check every listing against its source before it goes live.</p>
</section>
<section class="band band-tight">
  <form class="f-form f-flyer" data-form="listing" data-endpoint="${esc(FORMS_URL)}" novalidate>
    <fieldset>
      <legend><span class="f-n">A</span>Have a flyer? Upload it</legend>
      <p class="f-hint">The fastest way: upload a screenshot or photo of the flyer or post. We'll read the details from it.</p>
      ${field('f-flyer', 'Flyer or screenshot <span class="req">Required</span>', '<input id="f-flyer" name="flyer" type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*">', 'JPG, PNG or WebP image.')}
      <div class="f-flyer-preview" hidden><img alt="Your flyer" loading="lazy"><button class="btn btn-ghost btn-sm" type="button" data-flyer-clear>Remove</button></div>
      <div class="f-row">
        ${field('ff-name', 'Your name', '<input id="ff-name" name="submitter_name" type="text" maxlength="120" autocomplete="name">')}
        ${field('ff-email', 'Your email <span class="req">Required</span>', '<input id="ff-email" name="submitter_email" type="email" required maxlength="254" autocomplete="email">', 'We send one thank-you email with what you sent, and only write again if we have a question.')}
      </div>
    </fieldset>
    ${honeypot.replace(/f-website/g, 'ff-website')}
    ${captchaBox().replace(/captcha-label/g, 'ff-captcha-label')}
    <div class="f-actions"><button class="btn btn-accent" type="submit">Send flyer for review</button></div>
    ${formStatus}
  </form>
  <div class="f-or" role="separator" aria-label="or"><span>OR</span></div>
  <h2 class="f-or-title">Fill in the details</h2>
  <form class="f-form" data-form="listing" data-endpoint="${esc(FORMS_URL)}" novalidate>
    <fieldset>
      <legend><span class="f-n">01</span>The signing</legend>
      ${field('f-names', 'Who is signing? <span class="req">Required</span>', '<input id="f-names" name="athlete_names" type="text" maxlength="300" autocomplete="off" aria-describedby="f-names-hint">', 'For a group signing, separate names with commas.')}
      <div class="f-row">
        ${field('f-sport', 'Sport', `<select id="f-sport" name="sport"><option value="">Choose one</option>${SPORT_CHOICES.map((x) => `<option>${x}</option>`).join('')}</select>`)}
        <div class="f-field"><span class="f-label" id="f-type-label">How does it work? <span class="req">Required</span></span>
          <div class="f-choices" role="group" aria-labelledby="f-type-label" aria-describedby="f-type-hint">
            <label><input type="checkbox" name="signing_type" value="public"> In person</label>
            <label><input type="checkbox" name="signing_type" value="private"> Private signing</label>
            <label><input type="checkbox" name="signing_type" value="mail-in"> Mail-in</label>
          </div>
          <p class="f-hint" id="f-type-hint">Tick every one that applies.</p>
        </div>
      </div>
    </fieldset>
    <fieldset>
      <legend><span class="f-n">02</span>When and where</legend>
      <div class="f-row">
        ${field('f-date', 'Signing date', '<input id="f-date" name="event_date" type="date">')}
        ${field('f-time', 'Time', '<input id="f-time" name="event_time_text" type="text" maxlength="120" placeholder="e.g. 1pm to 3pm">')}
        ${field('f-deadline', 'Order deadline', '<input id="f-deadline" name="order_deadline" type="date" aria-describedby="f-deadline-hint">', 'For mail-in and private signings. Enter a signing date, a deadline, or both.')}
      </div>
      ${field('f-venue', 'Venue', '<input id="f-venue" name="venue" type="text" maxlength="200" placeholder="Card shop, convention center, stadium…">')}
      <div class="f-row">
        ${field('f-city', 'City <span class="req">In person</span>', '<input id="f-city" name="city" type="text" maxlength="100" autocomplete="address-level2">')}
        ${field('f-state', 'State <span class="req">In person</span>', `<select id="f-state" name="state" autocomplete="address-level1"><option value="">Choose one</option>${US_STATES.map((x) => `<option>${x}</option>`).join('')}</select>`)}
      </div>
    </fieldset>
    <fieldset>
      <legend><span class="f-n">03</span>Details</legend>
      ${field('f-url', 'Link to the official announcement or order page', '<input id="f-url" name="source_url" type="url" maxlength="1000" placeholder="https://" aria-describedby="f-url-hint">', 'Optional. A post or page from the promoter, venue, team or the person signing helps us confirm it faster.')}
      ${field('f-prices', 'Prices', '<textarea id="f-prices" name="price_text" rows="3" maxlength="1000" placeholder="Autograph $40, photo op $50…"></textarea>')}
      ${field('f-notes', 'Anything else we should know?', '<textarea id="f-notes" name="notes" rows="3" maxlength="2000"></textarea>')}
    </fieldset>
    <fieldset>
      <legend><span class="f-n">04</span>About you</legend>
      <div class="f-row">
        ${field('f-name', 'Your name', '<input id="f-name" name="submitter_name" type="text" maxlength="120" autocomplete="name">')}
        ${field('f-email', 'Your email <span class="req">Required</span>', '<input id="f-email" name="submitter_email" type="email" required maxlength="254" autocomplete="email" aria-describedby="f-email-hint">', 'We send one thank-you email with what you sent, and only write again if we have a question.')}
      </div>
    </fieldset>
    ${honeypot}
    ${captchaBox()}
    <div class="f-actions"><button class="btn btn-accent" type="submit">Send for review</button></div>
    ${formStatus}
  </form>
</section>`;
  return page({ title: 'Submit a signing', description: 'Send us an autograph signing or meet & greet we are missing. Every listing is checked before it goes live.', pathname: '/add/', body, forms: true, captcha: Boolean(TURNSTILE_SITE_KEY) });
}

// Suggestions for the favorites boxes: every team and every signer we know of.
function favOptions(list, athletes) {
  const options = new Set();
  for (const rows of athletes.values()) for (const a of rows) {
    if (a.name) options.add(a.name);
    for (const t of Array.isArray(a.teams) ? a.teams : []) if (t?.team) options.add(t.team);
  }
  for (const s of list) for (const n of s.names) options.add(n);
  for (const lg of LEAGUES) for (const t of lg.teams) options.add(t);
  const have = new Set([...options].map(slugify));
  for (const n of [...RARE_SIGNERS.map((r) => r.name), ...POPULAR_NAMES]) if (!have.has(slugify(n))) { have.add(slugify(n)); options.add(n); }
  return [...options].filter((o) => typeof o === 'string' && o.trim()).sort((a, b) => a.localeCompare(b));
}

// /related.json, for the "related signings" row under a search on /events/ (assets/related.js): who each
// signer is, so a search can suggest teammates even when the signer has nothing listed.
// teams: [name, page slug or '', sport]; who: { name: [sport, category, team numbers, longest stay first] }.
function relatedIndex(all, athletes) {
  const teams = [], at = new Map(), who = {};
  const teamNo = (name, sport) => {
    if (!at.has(name)) { at.set(name, teams.length); teams.push([name, slugify(name), sport]); }
    return at.get(name);
  };
  const SPORT = { NFL: 'football', MLB: 'baseball', NBA: 'basketball', NHL: 'hockey', WNBA: 'basketball' };
  for (const lg of LEAGUES) for (const t of lg.teams) teamNo(t, SPORT[lg.key]);
  const current = new Set(at.keys());
  for (const s of all) for (const n of s.names) {
    const k = n.trim();
    if (k && !who[k]) who[k] = [s.names.length === 1 ? s.sportKnown : realSport(s.sport) ? s.sport.toLowerCase() : '', s.category || '', []];
  }
  for (const rows of athletes.values()) {
    if (rows.length > 1) continue; // two people with one name: can't tell which is meant
    const a = rows[0], years = new Map();
    for (const t of a.teams) {
      const name = t?.team && (FRANCHISE_OF[t.team] || t.team);
      if (current.has(name)) years.set(name, (years.get(name) || 0) + Math.max(1, (t.to_year || THIS_YEAR) - (t.from_year || t.to_year || THIS_YEAR) + 1));
    }
    const k = a.name.trim();
    const was = who[k] || ['', '', []];
    who[k] = [was[0] || (realSport(a.sport) ? a.sport.toLowerCase() : ''), was[1] || (realSport(a.sport) ? 'Sports' : 'Entertainment'), [...years].sort((x, y) => y[1] - x[1]).map(([t]) => at.get(t))];
  }
  for (const p of POPULAR_TEAMS) {
    const no = p.teams.map((t) => at.get(t));
    if (no.includes(undefined)) throw new Error(`popular-teams.mjs: unknown team for ${p.name}`);
    if (!who[p.name]?.[2].length) who[p.name] = [p.sport, p.category, no];
    who[p.name][3] = 1; // a big name: wins when a search fits two people
  }
  return { teams, who };
}

function signupPage(list, athletes) {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Sign up</div>
  <h1>Never miss your favorites</h1>
  <p class="lede">Tell us who you follow. When one of your favorite teams, players or people has a signing, we'll send you an email.</p>
</section>
<section class="band band-tight">
  <form class="f-form f-narrow" data-form="signup" data-endpoint="${esc(FORMS_URL)}" data-supabase="${esc(SUPABASE_URL)}" data-key="${esc(SUPABASE_KEY)}" data-account="${esc(link('/account/'))}" novalidate>
    <fieldset>
      <legend><span class="f-n">01</span>Your account</legend>
      <div class="f-row">
        ${field('s-first', 'First name <span class="req">Required</span>', '<input id="s-first" name="first_name" type="text" required maxlength="60" autocomplete="given-name">')}
        ${field('s-last', 'Last name <span class="req">Required</span>', '<input id="s-last" name="last_name" type="text" required maxlength="60" autocomplete="family-name">')}
      </div>
      <div class="f-row">
        ${field('s-email', 'Email (your login) <span class="req">Required</span>', '<input id="s-email" name="email" type="email" required maxlength="254" autocomplete="username">')}
      </div>
      <div class="f-row">
        ${field('s-pass', 'Password <span class="req">Required</span>', '<input id="s-pass" name="password" type="password" required minlength="8" maxlength="72" autocomplete="new-password" aria-describedby="s-pass-hint">', 'At least 8 characters.')}
        ${field('s-pass2', 'Password again <span class="req">Required</span>', '<input id="s-pass2" name="password2" type="password" required maxlength="72" autocomplete="new-password">')}
      </div>
    </fieldset>
    <fieldset>
      <legend><span class="f-n">02</span>Your favorites</legend>
      <div class="f-field">
        <label for="s-fav">Add a team, player or person <span class="req">At least one</span></label>
        <p class="f-hint fav-how" id="s-fav-hint">Start typing and pick a name, or press Add for one that isn't suggested. You can add up to 25.</p>
        <div class="fav-entry">
          <input id="s-fav" type="text" data-suggest="add" maxlength="80" autocomplete="off" placeholder="e.g. Seattle Mariners or Ken Griffey Jr." aria-describedby="s-fav-hint">
          <button class="btn btn-ghost" type="button" data-fav-add>Add</button>
        </div>
        <ul class="fav-list" aria-label="Your favorites" data-fav-list></ul>
      </div>
    </fieldset>
    <label class="f-check"><input type="checkbox" name="consent" required checked> Email me when my favorites have a signing. I can unsubscribe at any time.</label>
    ${honeypot}
    ${captchaBox()}
    <div class="f-actions"><button class="btn btn-accent" type="submit">${ICON.bell}Sign Up</button></div>
    ${formStatus}
    <p class="muted small">Already have an account? <a href="${esc(link('/account/'))}">Log in</a> to change your favorites. See our <a href="${esc(link('/privacy/'))}">privacy policy</a>.</p>
  </form>
</section>`;
  return page({ title: 'Sign up', description: 'Sign up to get an email when your favorite teams, players and people have an autograph signing.', pathname: '/signup/', body, forms: true, captcha: Boolean(TURNSTILE_SITE_KEY) });
}

// Member login and account. Static HTML; assets/account.js switches between the
// "send me a login link" form and the account editor once the emailed link is used.
// Every upcoming signing as a hidden card tagged with its signers and their teams, for the
// favorites feeds (account page "Your Feed", home page "My favorites"). The scripts show the
// ones matching the member's favorites with the same rule as the alert emails.
function favoriteCards(list) {
  return list.map((s) => {
    const terms = [...s.names, ...(s.teams || [])].map((t) => String(t).toLowerCase().trim()).filter(Boolean).join('|');
    return card(s).replace('<a class="card" ', `<a class="card" hidden data-terms="${esc(terms)}" `);
  }).join('\n');
}

function accountPage(list, athletes) {
  const feedCards = favoriteCards(list);
  const pw = (id, name, label, auto, hint = '') =>
    field(id, label, `<input id="${id}" name="${name}" type="password" required ${auto === 'new-password' ? 'minlength="8" ' : ''}maxlength="72" autocomplete="${auto}"${hint ? ` aria-describedby="${id}-hint"` : ''}>`, hint);
  const body = `
<section class="page-head" data-account-head hidden>
  <div class="eyebrow accent">Members</div>
  <h1 data-account-title>Log in</h1>
  <p class="lede" data-account-lede>Log in with the email and password you signed up with.</p>
</section>
<section class="band band-tight" data-account data-supabase="${esc(SUPABASE_URL)}" data-key="${esc(SUPABASE_KEY)}" data-endpoint="${esc(FORMS_URL)}" data-path="${esc(BASE)}">
  <form class="f-form login-split" data-view="login" novalidate>
    <div class="login-hello">
      <h1 class="login-hello-big">Welcome back</h1>
      <p class="login-hello-sub">Never Miss Another Autograph</p>
    </div>
    <fieldset>
      <legend>Log in</legend>
      ${field('a-email', 'Email', '<input id="a-email" name="email" type="email" required maxlength="254" autocomplete="username">')}
      ${pw('a-pass', 'password', 'Password', 'current-password')}
      <div class="f-actions"><button class="btn btn-accent" type="submit">${ICON.user}Log in</button><button class="btn btn-ghost" type="button" data-show="forgot">Forgot password?</button></div>
      <p class="f-status" role="status" aria-live="polite" hidden></p>
    </fieldset>
    <p class="muted small login-note">No account yet? <a href="${esc(link('/signup/'))}">Sign up</a> to get alerts when your favorites have a signing.</p>
  </form>

  <form class="f-form f-narrow" data-view="forgot" novalidate hidden>
    <fieldset>
      <legend>Forgot your password?</legend>
      <p class="muted">Enter the email you signed up with and we'll send you a link to set a new password.</p>
      ${field('r-email', 'Email', '<input id="r-email" name="email" type="email" required maxlength="254" autocomplete="username">')}
      ${honeypot}
      <div class="f-actions"><button class="btn btn-accent" type="submit">Email me a link</button><button class="btn btn-ghost" type="button" data-show="login">Back to log in</button></div>
      <p class="f-status" role="status" aria-live="polite" hidden></p>
    </fieldset>
  </form>

  <form class="f-form f-narrow" data-view="setpw" novalidate hidden>
    <fieldset>
      <legend>Set a new password</legend>
      ${pw('n-pass', 'password', 'New password', 'new-password', 'At least 8 characters.')}
      ${pw('n-pass2', 'password2', 'New password again', 'new-password')}
      <div class="f-actions"><button class="btn btn-accent" type="submit">Save password</button></div>
      <p class="f-status" role="status" aria-live="polite" hidden></p>
    </fieldset>
  </form>

  <p class="notice" data-view="loading" hidden>Loading…</p>

  <div class="member" data-view="account" hidden>
    <p class="f-status" role="status" aria-live="polite" data-account-status hidden></p>
    <div class="member-tabs" role="tablist" aria-label="Your account">
      <button role="tab" type="button" id="tab-feed" aria-controls="pane-feed" aria-selected="true" data-tab="feed">Your Feed</button>
      <button role="tab" type="button" id="tab-prefs" aria-controls="pane-prefs" aria-selected="false" data-tab="prefs">Change Preferences</button>
      <button class="btn btn-ghost btn-sm member-logout" type="button" data-logout>Log out</button>
    </div>
    <div class="member-pane" role="tabpanel" id="pane-feed" aria-labelledby="tab-feed" data-pane="feed">
      <div class="feed-head">
        <p class="feed-count" data-feed-count></p>
        <ul class="feed-favs" aria-label="Your favorites" data-feed-favs></ul>
      </div>
      <div class="grid grid-feed" data-feed>${feedCards}</div>
      <div class="empty" data-feed-empty hidden>
        <p><strong>No upcoming signings for your favorites right now.</strong> We'll email you as soon as one is added.</p>
        <div class="f-actions"><button class="btn btn-accent" type="button" data-tab="prefs">Add more favorites</button><a class="btn btn-ghost" href="${esc(link('/events/'))}">See all signings</a></div>
      </div>
    </div>
  <form class="f-form f-narrow member-pane" role="tabpanel" id="pane-prefs" aria-labelledby="tab-prefs" data-pane="prefs" data-account-form novalidate hidden>
    <fieldset>
      <legend><span class="f-n">01</span>Your details</legend>
      <div class="f-row">
        ${field('m-first', 'First name', '<input id="m-first" name="first_name" type="text" required maxlength="60" autocomplete="given-name">')}
        ${field('m-last', 'Last name', '<input id="m-last" name="last_name" type="text" required maxlength="60" autocomplete="family-name">')}
      </div>
      <div class="f-row">
        <div class="f-field"><span class="f-label">Email (your login)</span><p class="account-email" data-email></p></div>
      </div>
    </fieldset>
    <fieldset>
      <legend><span class="f-n">02</span>Your favorites</legend>
      <div class="f-field">
        <label for="m-fav">Add a team, player or person</label>
        <p class="f-hint fav-how" id="m-fav-hint">Start typing and pick a name, or press Add for one that isn't suggested.</p>
        <div class="fav-entry">
          <input id="m-fav" type="text" data-suggest="add" maxlength="80" autocomplete="off" placeholder="e.g. Denver Broncos or John Elway" aria-describedby="m-fav-hint">
          <button class="btn btn-ghost" type="button" data-fav-add>Add</button>
        </div>
        <ul class="fav-list" aria-label="Your favorites" data-fav-list></ul>
      </div>
      <label class="f-check"><input type="checkbox" name="alerts"> Email me when my favorites have a signing.</label>
    </fieldset>
    <div class="f-actions">
      <button class="btn btn-accent" type="submit">Save changes</button>
    </div>
    <p class="f-status" role="status" aria-live="polite" data-save-status hidden></p>
    <fieldset data-change-pw>
      <legend><span class="f-n">03</span>Change password</legend>
      <div class="f-row">
        ${pw('c-pass', 'newpassword', 'New password', 'new-password', 'At least 8 characters.')}
        ${pw('c-pass2', 'newpassword2', 'New password again', 'new-password')}
      </div>
      <div class="f-actions"><button class="btn btn-ghost" type="button" data-change-pw-save>Change password</button></div>
      <p class="f-status" role="status" aria-live="polite" data-pw-status hidden></p>
    </fieldset>
    <div class="danger-zone">
      <h2>Delete my account</h2>
      <p class="muted">This removes your name, email, password and favorites from Autograph Hero for good. You can sign up again any time.</p>
      <div class="f-actions">
        <button class="btn btn-ghost btn-danger" type="button" data-delete>Delete my account</button>
        <button class="btn btn-danger-solid" type="button" data-delete-confirm hidden>Yes, delete everything</button>
        <button class="btn btn-ghost" type="button" data-delete-cancel hidden>Keep my account</button>
      </div>
    </div>
  </form>
  </div>
  <noscript><p class="notice">Logging in needs JavaScript turned on.</p></noscript>
</section>`;
  return page({ title: 'Log in', description: 'Log in to change your favorite teams and players, pause alerts or delete your account.', pathname: '/account/', body, account: true, noindex: 'follow' });
}

// Owner's review page. Static shell; assets/admin.js logs in with email + password
// (Supabase Auth) and calls admin_queue / admin_decide, which refuse anyone whose
// login doesn't carry the admin role. Not linked from the site, not indexed.
function adminPage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Admin</div>
  <h1 data-admin-title>Admin log in</h1>
</section>
<section class="band band-tight" data-admin data-supabase="${esc(SUPABASE_URL)}" data-key="${esc(SUPABASE_KEY)}" data-site="${esc(link('/'))}" data-analytics="${esc(`${SUPABASE_URL}/functions/v1/admin-analytics`)}">
  <form class="f-form f-narrow" data-view="login" novalidate>
    <fieldset>
      <legend>Log in to review signings</legend>
      ${field('ad-email', 'Email', '<input id="ad-email" name="email" type="email" required maxlength="254" autocomplete="username">')}
      ${field('ad-pass', 'Password', '<input id="ad-pass" name="password" type="password" required maxlength="200" autocomplete="current-password">')}
      <div class="f-actions"><button class="btn btn-accent" type="submit">Log in</button></div>
      <p class="f-status" role="status" aria-live="polite" hidden></p>
    </fieldset>
  </form>
  <p class="notice" data-view="loading" hidden>Loading…</p>
  <div class="admin" data-view="panel" hidden>
    <div class="admin-bar">
      <div class="admin-tabs" role="tablist">
        <button role="tab" type="button" data-tab="pending" aria-selected="true">Waiting <span class="admin-count" data-count="pending"></span></button>
        <button role="tab" type="button" data-tab="reviewed" aria-selected="false">Reviewed</button>
        <button role="tab" type="button" data-tab="fans" aria-selected="false">Sign-ups <span class="admin-count" data-count="fans"></span></button>
        <button role="tab" type="button" data-tab="analytics" aria-selected="false">Analytics</button>
        <button role="tab" type="button" data-tab="searches" aria-selected="false">Searches</button>
        <button role="tab" type="button" data-tab="revenue" aria-selected="false">Revenue</button>
        <button role="tab" type="button" data-tab="captcha" aria-selected="false">Captcha</button>
        <button role="tab" type="button" data-tab="flyers" aria-selected="false">Flyer reading</button>
        <button role="tab" type="button" data-tab="settings" aria-selected="false">Password</button>
      </div>
      <div class="admin-actions">
        <button class="btn btn-ghost btn-sm" type="button" data-refresh>Refresh</button>
        <button class="btn btn-ghost btn-sm" type="button" data-logout>Log out</button>
      </div>
    </div>
    <p class="f-status" role="status" aria-live="polite" data-panel-status hidden></p>
    <div data-pane="pending"></div>
    <div data-pane="reviewed" hidden></div>
    <div data-pane="fans" hidden></div>
    <div data-pane="analytics" hidden></div>
    <div data-pane="searches" hidden></div>
    <div data-pane="revenue" hidden></div>
    <form class="f-form f-narrow" data-pane="captcha" hidden novalidate>
      <fieldset>
        <legend>Spam check (Cloudflare Turnstile)</legend>
        <p data-captcha-state class="notice">Checking…</p>
        <p class="muted">The "Quick check that you're a person" box on Submit A Signing, Sign Up, Contact and reminders. Paste the <strong>Secret Key</strong> from your Turnstile widget in Cloudflare (Turnstile → Autograph Hero → Settings) to turn the check on. It's saved securely and never shown again.</p>
        ${field('ad-ts', 'Turnstile secret key', '<input id="ad-ts" name="secret" type="password" autocomplete="off" spellcheck="false" maxlength="200">')}
        <div class="f-actions"><button class="btn btn-accent" type="submit">Save and turn on</button><button class="btn btn-ghost" type="button" data-captcha-off>Turn off</button></div>
        <p class="f-status" role="status" aria-live="polite" hidden></p>
      </fieldset>
    </form>
    <form class="f-form f-narrow" data-pane="flyers" hidden novalidate>
      <fieldset>
        <legend>Reading uploaded flyers (Claude)</legend>
        <p data-flyer-state class="notice">Checking…</p>
        <p class="muted">When a fan uploads a flyer on Submit A Signing, Claude reads the picture and fills in the names, dates, place and prices for you to check. Paste an <strong>Anthropic API key</strong> (console.anthropic.com → API Keys, starts with sk-ant-) to turn this on. Without it, flyers still arrive and you type the details in yourself. Saved securely and never shown again.</p>
        ${field('ad-ak', 'Anthropic API key', '<input id="ad-ak" name="secret" type="password" autocomplete="off" spellcheck="false" maxlength="300">')}
        <div class="f-actions"><button class="btn btn-accent" type="submit">Save and turn on</button><button class="btn btn-ghost" type="button" data-flyer-off>Turn off</button></div>
        <p class="f-status" role="status" aria-live="polite" hidden></p>
      </fieldset>
    </form>
    <form class="f-form f-narrow" data-pane="settings" hidden novalidate>
      <fieldset>
        <legend>Change your password</legend>
        ${field('ad-new', 'New password', '<input id="ad-new" name="password" type="password" minlength="10" maxlength="200" autocomplete="new-password" aria-describedby="ad-new-hint">', 'At least 10 characters.')}
        ${field('ad-new2', 'New password again', '<input id="ad-new2" name="password2" type="password" maxlength="200" autocomplete="new-password">')}
        <div class="f-actions"><button class="btn btn-accent" type="submit">Change password</button></div>
        <p class="f-status" role="status" aria-live="polite" hidden></p>
      </fieldset>
    </form>
  </div>
  <noscript><p class="notice">The admin page needs JavaScript turned on.</p></noscript>
</section>`;
  return page({ title: 'Admin', description: 'Autograph Hero admin.', pathname: '/admin/', body, admin: true });
}

// "Stop these emails" link from alert emails: /unsubscribe/?t=<token>. A button (not the
// link itself) turns alerts off, so email scanners that open links can't unsubscribe anyone.
function unsubscribePage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Alerts</div>
  <h1>Stop alert emails?</h1>
  <p class="lede">You'll stop getting emails about signings for your favorites. Your account stays, and you can turn alerts back on any time.</p>
</section>
<section class="band band-tight">
  <div class="f-form f-narrow" data-unsub data-endpoint="${esc(FORMS_URL)}">
    <div class="f-actions">
      <button class="btn btn-accent" type="button" data-unsub-go>Yes, stop alert emails</button>
      <a class="btn btn-ghost" href="${esc(link('/account/'))}">Change my favorites instead</a>
    </div>
    <p class="f-status" role="status" aria-live="polite" hidden></p>
    <noscript><p class="notice">This needs JavaScript. You can also turn alerts off on your <a href="${esc(link('/account/'))}">account page</a>.</p></noscript>
  </div>
</section>
<script>
(function () {
  var box = document.querySelector('[data-unsub]');
  var go = box.querySelector('[data-unsub-go]');
  var st = box.querySelector('.f-status');
  var t = new URLSearchParams(location.search).get('t') || '';
  function show(m, k) { st.hidden = false; st.className = 'f-status ' + (k || ''); st.textContent = m; }
  if (!t) { go.disabled = true; show("This link is missing its code. You can turn alerts off on your account page.", 'is-error'); return; }
  go.addEventListener('click', function () {
    go.disabled = true;
    show('Working…', '');
    fetch(box.getAttribute('data-endpoint'), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ form: 'unsubscribe', token: t }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (r) { show((r && r.message) || 'Something went wrong. Please try again.', r && r.ok ? 'is-success' : 'is-error'); if (!(r && r.ok)) go.disabled = false; })
      .catch(function () { show("We couldn't reach the server. Please try again.", 'is-error'); go.disabled = false; });
  });
})();
</script>`;
  return page({ title: 'Stop alert emails', description: 'Stop Autograph Hero alert emails.', pathname: '/unsubscribe/', body, admin: false, noindex: true });
}

// The cancel link in a reminder's confirmation email: /reminder/?cancel=<token>.
function reminderPage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Reminders</div>
  <h1>Cancel this reminder?</h1>
  <p class="lede">You won't get the reminder email for this signing. Nothing else changes.</p>
</section>
<section class="band band-tight">
  <div class="f-form f-narrow" data-cancel data-endpoint="${esc(REMIND_URL)}">
    <div class="f-actions">
      <button class="btn btn-accent" type="button" data-cancel-go>Yes, cancel it</button>
      <a class="btn btn-ghost" href="${esc(link('/events/'))}">Keep it and see signings</a>
    </div>
    <p class="f-status" role="status" aria-live="polite" hidden></p>
    <noscript><p class="notice">This needs JavaScript turned on.</p></noscript>
  </div>
</section>
<script>
(function () {
  var box = document.querySelector('[data-cancel]');
  var go = box.querySelector('[data-cancel-go]');
  var st = box.querySelector('.f-status');
  var t = new URLSearchParams(location.search).get('cancel') || '';
  function show(m, k) { st.hidden = false; st.className = 'f-status ' + (k || ''); st.textContent = m; }
  if (!t) { go.disabled = true; show('This link is missing its code. Open the link from your confirmation email again.', 'is-error'); return; }
  go.addEventListener('click', function () {
    go.disabled = true;
    show('Working…', '');
    fetch(box.getAttribute('data-endpoint'), { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=UTF-8' }, body: JSON.stringify({ form: 'cancel_reminder', token: t }) })
      .then(function (r) { return r.json().catch(function () { return { ok: false }; }); })
      .then(function (r) { show((r && r.message) || 'Something went wrong. Please try again.', r && r.ok ? 'is-success' : 'is-error'); if (!(r && r.ok)) go.disabled = false; })
      .catch(function () { show("We couldn't reach the server. Please try again.", 'is-error'); go.disabled = false; });
  });
})();
</script>`;
  return page({ title: 'Cancel a reminder', description: 'Cancel an Autograph Hero reminder email.', pathname: '/reminder/', body, noindex: true });
}

// "Get the app": install steps for iPhone and Android. assets/app.js fills [data-app-panel] for the device in hand.
function appPage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Free · iPhone, iPad &amp; Android</div>
  <h1>Get the Autograph Hero app</h1>
  <p class="lede">Put every signing one tap from your home screen. No app store and nothing to download: it installs from your browser in a few seconds and opens full screen, like any other app.</p>
  <div class="app-panel" data-app-panel></div>
</section>
<section class="band band-tight">
  <div class="app-how">
    <div class="app-card">
      <h2 class="app-card-title">iPhone &amp; iPad</h2>
      <ol class="app-steps">
        <li>Open <strong>autographhero.com</strong> in <strong>Safari</strong>.</li>
        <li>Tap <strong>Share</strong>. Don't see it? Tap <strong>•••</strong> or <strong>☰</strong> to open the menu, then tap Share.</li>
        <li>Scroll down, tap <strong>Add to Home Screen</strong>, then <strong>Add</strong>.</li>
      </ol>
    </div>
    <div class="app-card">
      <h2 class="app-card-title">Android</h2>
      <ol class="app-steps">
        <li>Open <strong>autographhero.com</strong> in <strong>Chrome</strong>.</li>
        <li>Tap <strong>Install</strong> when it's offered, or the <strong>⋮</strong> menu, then <strong>Add to home screen</strong>.</li>
        <li>Find Autograph Hero with your other apps.</li>
      </ol>
    </div>
  </div>
  <p class="small muted app-foot">Pages you've opened keep working with no signal, which helps in a crowded convention hall. Listings still refresh every hour when you're online.</p>
</section>`;
  return page({ title: 'Get the App', description: 'Add Autograph Hero to your iPhone or Android home screen. Free, no app store needed.', pathname: '/app/', body });
}

// Shown by the offline worker when a page can't load and no saved copy exists.
function offlinePage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">No connection</div>
  <h1>You're offline</h1>
  <p class="lede">Pages you've opened recently still work. Check your signal and try again. The signing will still be there.</p>
  <div class="f-actions"><button class="btn btn-accent" type="button" onclick="location.reload()">Try again</button><a class="btn btn-ghost" href="${esc(link('/'))}">Home</a></div>
</section>`;
  return page({ title: "You're offline", description: 'No connection.', pathname: '/offline/', body, noindex: true });
}

function contactLine() {
  return CONTACT_EMAIL
    ? `email us at <a href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a>`
    : `use our <a href="${esc(link('/contact/'))}">contact form</a>, or the <a href="${esc(link('/account/'))}">account page</a> to manage or delete your details`;
}

function policyPage({ title, pathname, description, eyebrow, intro, sections }) {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">${esc(eyebrow)}</div>
  <h1>${esc(title)}</h1>
  <p class="mono small">Last updated ${esc(longDate(POLICY_DATE))}</p>
  <p class="lede">${intro}</p>
</section>
<section class="band band-tight">
  <div class="prose">
    ${sections.map(([h, html]) => `<h2>${esc(h)}</h2>\n${html}`).join('\n    ')}
  </div>
</section>`;
  return page({ title, description, pathname, body });
}

function privacyPage() {
  return policyPage({
    title: 'Privacy policy',
    pathname: '/privacy/',
    eyebrow: 'Privacy',
    description: 'What Autograph Hero collects, why, who helps us run the site, and how to change or delete your details.',
    intro: 'Autograph Hero lists upcoming autograph signings and meet &amp; greets. We collect as little as we can, we never sell your information, and you can delete your account yourself at any time.',
    sections: [
      ['What we collect and why', `<ul>
      <li><strong>When you sign up:</strong> your name, email address, a password (the short sign-up on our search page doesn't ask for one), the teams, players and people you pick, and when you agreed to receive alerts. We use these to email you when your favorites have a signing and to let you log in and manage your account. Your password is stored only in scrambled (hashed) form by our login provider; nobody at Autograph Hero can see it.</li>
      <li><strong>When you log in:</strong> your login is remembered in your browser's storage on that device for up to 3 days, or until you log out, along with a copy of your favorites so the home page can show your signings. If you forget your password, we email you a link to set a new one.</li>
      <li><strong>Reminders:</strong> if you ask for a reminder on a signing page, we keep your email and which signing it's for, send one reminder email (plus a confirmation with a cancel link), and delete the record 30 days after it's sent. Deleting your account removes your reminders too.</li>
      <li><strong>The app and offline pages:</strong> your browser keeps copies of the pages you open so they work without a signal, and remembers if you closed the "Get the app" banner. These stay on your device and are never sent to us. Clearing the site's data in your browser removes them.</li>
      <li><strong>When you submit a signing:</strong> the event details you enter (or the flyer picture you upload, which an AI service, Anthropic's Claude, reads to fill in the details), plus your name (optional) and email address. We email you one thank-you note listing what you sent (several sent close together come in one email) and only write again if we have a question. We check every submission before it goes on the calendar. Your name and email are never shown on the site.</li>
      <li><strong>When you contact us:</strong> your name (optional), email address, topic and message. We email it to ourselves so we can reply, and keep a copy to keep track of conversations. We don't add you to any mailing list.</li>
      <li><strong>To stop spam:</strong> a scrambled, one-way code made from your internet (IP) address, used to limit how many forms one visitor can send in an hour. The Submit a Signing form also uses a Cloudflare Turnstile check to tell people from bots.</li>
      <li><strong>Weekly alerts:</strong> once a week, if new signings were added for your favorites, we email you a short list with photos and links. Weeks with nothing new, you get nothing.</li>
      <li><strong>Site statistics:</strong> we use Cloudflare Web Analytics to count visits and popular pages. It does not use cookies and does not follow you to other websites. We also use Google Analytics, which uses cookies to measure how visitors find and use the site (pages viewed, rough location, device and browser, and whether our alerts sign-up was shown, used or closed). You can opt out with <a href="https://tools.google.com/dlpage/gaoptout">Google's opt-out add-on</a>.</li>
      <li><strong>Unique visitor count:</strong> to count how many different people visit each day, each page sends us your IP address and browser name, which we immediately scramble together with a random code that changes every day. We keep only the scrambled result, which can't be turned back into your IP address or linked from one day to the next. No cookies are used.</li>
      <li><strong>New or returning, country and state:</strong> your browser keeps the date of your first visit in its own storage (not a cookie) and only tells us yes or no: have you been here on an earlier day. Before scrambling your IP address we also look up which country (and, in the US, which state) it belongs to in tables kept on our own server (IP location data by <a href="https://db-ip.com">DB-IP</a>, CC BY 4.0), and keep only the country and state. Your IP address isn't sent anywhere else. Clearing your browser's site data resets the yes/no.</li>
      <li><strong>Ads:</strong> some pages show ads from Google AdSense, marked "Sponsored". Google and its partners use cookies and similar technology to show ads and measure them, which can include ads based on your visits to this and other websites. You can turn off personalized ads at <a href="https://adssettings.google.com">Google's Ads Settings</a> (or for many ad companies at <a href="https://www.aboutads.info/choices/">aboutads.info</a>), and read <a href="https://policies.google.com/technologies/partner-sites">how Google uses information from sites that use its services</a>. We don't share your name, email or favorites with advertisers.</li>
      <li><strong>Shopping links:</strong> the NFL, MLB, NBA and NHL league pages, the Entertainment, Musicians, Authors and Artists category pages and some signing pages show boxes of live eBay listings, loaded from eBay through the eBay Partner Network. eBay's code runs in that box and may use its own cookies to credit sales and pick listings; if you buy after clicking one, we may earn a commission at no extra cost to you. We don't send eBay any of your information.</li>
      <li><strong>Visit length:</strong> with the same scrambled code, we count how many pages you open in one visit and how long the pages are on your screen (when you leave or switch away from a page, it tells us the number of seconds). This shows us how long people stay, in total; it isn't linked to your account, your email or any other day.</li>
      <li><strong>Device type:</strong> from your browser name we also note whether you're on a phone or tablet, or a computer, with the same scrambled code. It isn't linked to your account, your email or any other day.</li>
    </ul>`],
      ['What we don\'t do', `<p>We don't sell or rent your information, and our own statistics don't use cookies (Google Analytics and Google's ads do). We only email you about signings for the favorites you chose, and about your account (such as login links).</p>`],
      ['Who helps us run the site', `<p>These services handle some information on our behalf, only to run Autograph Hero:</p>
    <ul>
      <li><strong>Supabase</strong>: stores sign-ups and submissions, and handles logins.</li>
      <li><strong>Resend</strong>: sends the welcome email, login links and alert emails.</li>
      <li><strong>Cloudflare</strong>: site statistics and the spam check.</li>
      <li><strong>Google AdSense</strong>: the ads on some pages.</li>
      <li><strong>Google Analytics</strong>: site statistics.</li>
      <li><strong>eBay Partner Network</strong>: shopping links on some pages.</li>
      <li><strong>Bluehost</strong>: hosts the website.</li>
      <li><strong>Google Fonts, Wikimedia Commons and promoter websites</strong>: the site's fonts and some photos load from these services, so they receive your IP address when your browser fetches them, as with any website.</li>
    </ul>`],
      ['Your choices', `<ul>
      <li>Change your favorites or turn alerts off on your <a href="${esc(link('/account/'))}">account page</a>.</li>
      <li>Delete your account there too. That removes your name, email and favorites.</li>
      <li>Every alert email includes a link to stop alerts.</li>
      <li>To ask what we hold about you, or anything else, ${contactLine()}.</li>
    </ul>`],
      ['How long we keep it', `<p>We keep your sign-up until you delete your account or ask us to. Submitted signings are kept as a record of the listings on the site. The scrambled spam-check codes are only used to count recent sends.</p>`],
      ['Children', `<p>Autograph Hero isn't meant for children under 13, and we don't knowingly collect their information. If you think a child has signed up, ${contactLine()} and we'll remove it.</p>`],
      ['Changes', `<p>If we change this policy, we'll update the date at the top of this page. If a change matters for how we use your email, we'll tell members by email before it takes effect.</p>`],
    ],
  });
}

function termsPage() {
  return policyPage({
    title: 'Terms of use',
    pathname: '/terms/',
    eyebrow: 'Terms',
    description: 'The terms for using Autograph Hero, including listings, submissions and accounts.',
    intro: 'By using Autograph Hero you agree to these terms. They are short, so please read them.',
    sections: [
      ['What Autograph Hero is', `<p>Autograph Hero is a free directory of upcoming autograph signings, meet &amp; greets and mail-in signings. Listings are gathered from public promoter and shop websites and from fans who submit them. We are not the organizer of any signing, we don't sell tickets or autographs, and we are not affiliated with the athletes, celebrities, teams, leagues or promoters listed unless we say so. Any purchase is between you and the organizer.</p>`],
      ['Listings can change', `<p>We work to keep listings accurate, but dates, times, prices, guests and availability can change or be cancelled without notice. Always confirm the details on the organizer's own page before you order, mail an item or travel. We aren't responsible for losses from relying on a listing.</p>`],
      ['Other websites', `<p>Listings link to the organizers' websites. We don't control those sites and aren't responsible for their content, products, prices or policies.</p>`],
      ['Submitting a signing', `<p>When you submit a signing, you confirm that the details are accurate to the best of your knowledge and that you're allowed to share them. You let us publish, edit and remove the listing details. We may decline any submission. We never publish your name or email.</p>`],
      ['Accounts and alerts', `<p>You can sign up for alert emails and log in with a link sent to your email. Keep access to your email account secure, since anyone who can read it can log in. You can change or delete your account at any time. We may close accounts or block form use that is abusive.</p>`],
      ['Fair use of the site', `<p>Please don't send spam or false listings, try to get around our spam checks, overload or attack the site, or copy the listings in bulk to republish elsewhere.</p>`],
      ['Names, logos and photos', `<p>Team, league and player names and logos belong to their owners and are used only to identify who is signing. Event photos belong to the promoters who published them. Some player photos come from Wikimedia Commons under their own licenses; see <a href="${esc(link('/photo-credits/'))}">photo credits</a>.</p>`],
      ['No guarantees', `<p>The site is provided as it is, without warranties of any kind. To the extent the law allows, Autograph Hero is not liable for any indirect or consequential losses arising from your use of the site or any listing.</p>`],
      ['Changes and contact', `<p>We may update these terms and will change the date at the top when we do. Questions? ${contactLine().replace(/^./, (c) => c.toUpperCase())}.</p>`],
    ],
  });
}

function creditsPage(list) {
  const seen = new Map();
  for (const s of list) {
    for (const p of [s.photo, s.photoFallback]) {
      if (p?.wikimedia && !seen.has(p.url)) seen.set(p.url, { ...p, name: p.of || s.name });
    }
  }
  const items = [...seen.values()].sort((a, b) => a.name.localeCompare(b.name));
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Photo credits</div>
  <h1>Photo credits</h1>
  <p class="lede">Event photos come from the promoters' own listings and link back to them. When a promoter photo is missing or won't load, we show a freely licensed photo of the player from Wikimedia Commons. Those photographers are credited here.</p>
</section>
<section class="band band-tight">
  ${items.length ? `<ul class="credits">${items.map((p) => `<li><strong>${esc(p.name)}</strong>: ${p.page ? `<a href="${esc(p.page)}" rel="noopener">${esc(p.credit)}</a>` : esc(p.credit)}${p.license ? `, ${esc(p.license)}` : ''}</li>`).join('')}</ul>` : '<p class="muted">No Wikimedia Commons photos are in use right now.</p>'}
</section>`;
  return page({ title: 'Photo credits', description: 'Credits for the player photos used on Autograph Hero.', pathname: '/photo-credits/', body });
}

// Contact: a form that site-forms emails to the owner (CONTACT_TO, autographhero@gmail.com).
const CONTACT_TOPICS = ['General question', 'Advertise with us', 'A signing is missing or wrong', 'Promoter or shop: list our signings', 'Account or email alerts', 'Something else'];
function contactPage() {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Contact</div>
  <h1>Get in touch</h1>
  <p class="lede">Questions, ideas, a signing we got wrong, or you run signings and want them listed? Send a message and we'll reply by email.</p>
</section>
<section class="band band-tight">
  <form class="f-form f-narrow" data-form="contact" data-endpoint="${esc(FORMS_URL)}" novalidate>
    <fieldset>
      <legend>Send us a message</legend>
      <div class="f-row">
        ${field('c-name', 'Your name', '<input id="c-name" name="name" type="text" maxlength="120" autocomplete="name">')}
        ${field('c-email', 'Email <span class="req">Required</span>', '<input id="c-email" name="email" type="email" required maxlength="254" autocomplete="email">', "So we can write back. We won't add you to any list.")}
      </div>
      ${field('c-topic', 'What is it about?', `<select id="c-topic" name="topic">${CONTACT_TOPICS.map((t) => `<option>${esc(t)}</option>`).join('')}</select>`)}
      ${field('c-message', 'Message <span class="req">Required</span>', '<textarea id="c-message" name="message" rows="6" required minlength="10" maxlength="4000"></textarea>')}
      ${honeypot}
      ${captchaBox()}
      <div class="f-actions"><button class="btn btn-accent" type="submit">Send message</button></div>
      ${formStatus}
    </fieldset>
    <p class="muted small">Quick question? The <a href="${esc(link('/faq/'))}">FAQ</a> may already have the answer. Know about a signing we don't have? The fastest way is <a href="${esc(link('/add/'))}">Submit A Signing</a>. You can also find us on <a href="${X_URL}" rel="noopener" target="_blank">X @autographheroX</a>.</p>
  </form>
</section>`;
  return page({
    title: 'Contact Autograph Hero',
    description: 'Questions, corrections or signings to list? Send Autograph Hero a message.',
    pathname: '/contact/',
    body,
    forms: true,
    captcha: Boolean(TURNSTILE_SITE_KEY),
    ld: [breadcrumbLd([['Home', '/'], ['Contact', '/contact/']]), { '@context': 'https://schema.org', '@type': 'ContactPage', name: 'Contact Autograph Hero', url: abs('/contact/') }],
  });
}

// Articles (/articles/): hand-written posts in articles/<slug>.html. Each file starts with an HTML comment
// holding JSON {title, description, date (YYYY-MM-DD), eyebrow}; the rest is trusted HTML whose root-relative
// href="/..." links go through link(). Newest first; a date in the future stays unpublished.
function loadArticles() {
  const dir = path.join(ROOT, 'articles');
  let files = [];
  try { files = readdirSync(dir).filter((f) => f.endsWith('.html')); } catch { return []; }
  const today = new Date().toISOString().slice(0, 10);
  return files.map((f) => {
    const raw = readFileSync(path.join(dir, f), 'utf8');
    const m = raw.match(/^\s*<!--([\s\S]*?)-->/);
    const meta = JSON.parse(m[1]);
    const body = raw.slice(m[0].length).replace(/href="\/(?!\/)([^"]*)"/g, (_, rest) => `href="${esc(link('/' + rest))}"`);
    return { ...meta, slug: f.replace(/\.html$/, ''), body };
  }).filter((a) => a.date <= today).sort((a, b) => b.date.localeCompare(a.date));
}

function articleDate(d) {
  return new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
}

function articlesIndexPage(articles) {
  const body = `
<section class="page-head">
  <div class="eyebrow accent">Articles</div>
  <h1>Autograph Hero Articles</h1>
  <p class="lede">Signing deals, monthly roundups and tips for collectors.</p>
</section>
<section class="band band-tight">
  <div class="article-list">
    ${articles.map((a) => `<a class="article-item${a.image ? ' has-img' : ''}" href="${esc(link(`/articles/${a.slug}/`))}">
      ${a.image ? `<img class="article-thumb" src="${esc(link(a.image))}" alt="" width="96" height="96" loading="lazy">` : ''}
      <div class="article-text"><div class="eyebrow">${esc(a.eyebrow || 'Article')} · ${esc(articleDate(a.date))}</div>
      <h2>${esc(a.title)}</h2>
      <p>${esc(a.description)}</p></div>
    </a>`).join('\n    ') || '<p class="muted">No articles yet.</p>'}
  </div>
</section>`;
  return page({
    title: 'Articles',
    description: 'Autograph Hero articles: the cheapest Hall of Fame autographs each month, signing roundups and collector tips.',
    pathname: '/articles/',
    body,
    ld: [breadcrumbLd([['Home', '/'], ['Articles', '/articles/']])],
  });
}

// A responsive AdSense display unit in the article column; hidden if Google leaves it unfilled.
function articleAd(where) {
  const slot = ADSENSE_SLOTS_ARTICLE[where];
  if (!ADS_ON || !slot) return '';
  return `<div class="article-ad article-ad-${where}"><div class="article-ad-label">Advertisement</div><ins class="adsbygoogle" style="display:block" data-ad-client="${ADSENSE_CLIENT}" data-ad-slot="${slot}" data-ad-format="auto" data-full-width-responsive="false"></ins><script>(adsbygoogle=window.adsbygoogle||[]).push({element:document.currentScript.previousElementSibling});</script></div>`;
}

// Puts the middle ad before the <h2> nearest the middle of the article (else after the middle </p>).
function withMidAd(body) {
  const ad = articleAd('mid');
  if (!ad) return body;
  const at = (re) => [...body.matchAll(re)].map((m) => m.index);
  const h2 = at(/<h2[\s>]/g).filter((i) => i > 0);
  const half = body.length / 2;
  const near = (xs) => xs.reduce((b, x) => Math.abs(x - half) < Math.abs(b - half) ? x : b);
  if (h2.length >= 2) { const i = near(h2.slice(1)); return body.slice(0, i) + ad + body.slice(i); }
  const ps = at(/<\/p>/g).map((i) => i + 4);
  if (ps.length < 3) return body;
  const i = near(ps.slice(0, -1));
  return body.slice(0, i) + ad + body.slice(i);
}

function articlePage(a) {
  const p = `/articles/${a.slug}/`;
  const body = `
<section class="page-head">
  ${crumbsNav([['Home', '/'], ['Articles', '/articles/'], [a.title, null]])}
  ${a.image ? `<img class="article-hero-img" src="${esc(link(a.image))}" alt="" width="88" height="88">` : ''}
  <div class="eyebrow accent">${esc(a.eyebrow || 'Article')}</div>
  <h1>${esc(a.title)}</h1>
  <p class="muted small">By ${SITE_NAME} · <time datetime="${esc(a.date)}">${esc(articleDate(a.date))}</time></p>
</section>
<section class="band band-tight">
  ${articleAd('top')}
  <article class="prose article-body">
    ${withMidAd(a.body)}
  </article>
  ${articleAd('bottom')}
  <p class="article-back"><a href="${esc(link('/articles/'))}">← All articles</a></p>
</section>`;
  return page({
    title: a.title,
    description: a.description,
    pathname: p,
    body,
    ogType: 'article',
    ld: [
      breadcrumbLd([['Home', '/'], ['Articles', '/articles/'], [a.title, p]]),
      { '@context': 'https://schema.org', '@type': 'Article', headline: a.title, description: a.description, datePublished: a.date, dateModified: a.date, mainEntityOfPage: abs(p), image: abs('/assets/social.png'), author: { '@type': 'Organization', name: SITE_NAME, url: abs('/') }, publisher: { '@type': 'Organization', name: SITE_NAME, logo: { '@type': 'ImageObject', url: abs('/assets/social.png') } } },
    ],
  });
}

// FAQ (/faq/): questions grouped by topic as <details> panels, plus FAQPage JSON-LD.
// Answers are trusted HTML written here; internal links go through link().
function faqGroups() {
  const a = (p, text) => `<a href="${esc(link(p))}">${text}</a>`;
  return [
    ['Getting started', [
      ['What is Autograph Hero?', `<p>Autograph Hero is one place to find upcoming autograph signings, meet &amp; greets and mail-in signings. We gather them from promoter and shop websites so you don't have to check dozens of pages. Athletes come first, but you'll also find actors, musicians, authors and artists. ${a('/events/', 'See every upcoming signing')}.</p>`],
      ['Is it free?', `<p>Yes. Browsing signings, signing up for alerts and setting reminders are all free.</p>`],
      ['Do I need an account?', `<p>No. You can browse every signing without one. ${a('/signup/', 'Sign up')} (free) to pick your favorite teams, players and people. You'll then get email alerts and a personal feed of their signings.</p>`],
      ['Is there an app?', `<p>Yes, and it's free. It installs straight from your browser on iPhone, iPad or Android, no app store needed. ${a('/app/', 'Here\'s how to add it to your home screen')}.</p>`],
    ]],
    ['Finding signings', [
      ['Where do your listings come from?', `<p>We check promoter, card shop, convention and bookstore websites every week, and fans ${a('/add/', 'send in the ones we miss')}. Every fan submission is checked before it goes live. The site refreshes every hour, and every listing links back to the promoter or shop running the signing.</p>`],
      ['What\'s the difference between in-person, private and mail-in signings?', `<ul>
        <li><strong>In person:</strong> you go to the event (a show, card shop or convention), meet the signer and get your item signed in front of you.</li>
        <li><strong>Private signing:</strong> you send or drop off your item, or buy one from the promoter, before the order deadline. It's signed without you there and shipped back.</li>
        <li><strong>Mail-in:</strong> you order from home and everything is handled by mail. These ship anywhere, so they don't depend on where you live.</li>
      </ul><p>Some signings offer more than one of these.</p>`],
      ['What kinds of signers do you list?', `<p>Browse by category: ${a('/categories/sports/', 'Sports')}, ${a('/categories/entertainment/', 'Entertainment')}, ${a('/categories/musicians/', 'Musicians')}, ${a('/categories/authors/', 'Authors')} and ${a('/categories/artists/', 'Artists')}. You can also look up a ${a('/autographs/', 'signer A–Z')} or a ${a('/teams/', 'team')}.</p>`],
      ['How do I find signings near me?', `<p>Pick your state in the "Where" box on the home page, or open ${a('/states/', 'Signings by State')}. Choose "Mail-in · ships anywhere" to see signings you can order from wherever you are.</p>`],
      ['A signing I know about isn\'t listed. Can I add it?', `<p>Please do. Use ${a('/add/', 'Submit A Signing')} and fill in what you know, or just upload a photo of the flyer and we'll read the details from it. We check every submission before it goes live.</p>`],
      ['What does "Rumor" mean on a listing?', `<p>A rumor is a signing we've heard about but the promoter hasn't confirmed yet. Treat it as a heads-up, and wait for the official announcement before you make plans.</p>`],
      ['What if a signing is canceled or changes?', `<p>We update listings when the promoter does, but plans can change quickly. Always check the details with the promoter before you order or travel. If you spot something wrong, ${a('/contact/?topic=a%20signing', 'let us know')}.</p>`],
      ['Can I see signings that already happened?', `<p>Yes. The ${a('/archive/', 'Signing Archives')} list past signings by month, newest first.</p>`],
    ]],
    ['Alerts and reminders', [
      ['How do alerts work?', `<p>${a('/signup/', 'Sign up')} and pick your favorite teams, players and people. Every Friday we email you any new signings for them, plus a few more coming up soon. If nothing new was added for your favorites that week, we don't email you.</p>`],
      ['Can I get a reminder for one signing?', `<p>Yes. On any upcoming signing's page, tap "Email me a reminder." For in-person signings we email you about a day before. For private and mail-in signings we email you the day before the order deadline. You can also add a signing to your calendar from the same page.</p>`],
      ['How do I change my favorites or stop alerts?', `<p>${a('/account/', 'Log in')} and open "Change Preferences" to add or remove favorites or pause alerts. Every alert email also has a link at the bottom to stop alerts.</p>`],
    ]],
    ['Buying and authenticity', [
      ['Do you sell tickets or autographs?', `<p>No. Autograph Hero is a free listing site, not a store. Every listing links to the promoter or shop running the signing, and they handle tickets, orders and shipping.</p>`],
      ['I have a problem with my order. Who do I contact?', `<p>The promoter or shop you ordered from. We don't take orders, so we can't change, track or refund them.</p>`],
      ['Are the autographs authentic?', `<p>Authentication is up to each promoter. Many offer certificates or holograms from known authenticators such as JSA, PSA or Beckett, often as an add-on. If you're not sure how a signing is authenticated, ask the promoter before you order.</p>`],
      ['What does the "From" price mean?', `<p>It's the lowest autograph price the promoter lists. Add-ons like authentication and inscriptions cost extra and aren't included. The signing page shows the full price list.</p>`],
    ]],
    ['For promoters and shops', [
      ['How do I get my signings listed?', `<p>Listing is free. Use ${a('/add/', 'Submit A Signing')} for a single event. If you run signings regularly, ${a('/contact/?topic=promoter', 'send us a message')} with your website and we'll add it to the sites we check every week.</p>`],
      ['Can I advertise on Autograph Hero?', `<p>Yes. Sponsored placements on the home page start at $50 per month per placement. ${a('/advertise/', 'See how they look')} or ${a('/contact/?topic=advertise', 'get in touch')}.</p>`],
      ['One of our listings has a mistake. How do I fix it?', `<p>${a('/contact/?topic=a%20signing', 'Send us a message')} with the signing's link and what needs to change, and we'll correct it.</p>`],
    ]],
  ];
}

function faqPage() {
  const groups = faqGroups();
  const plain = (html) => html.replace(/<li>/g, '\n• ').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').replace(/\n\s*/g, '\n').trim();
  const body = `
<section class="page-head">
  <div class="eyebrow accent">FAQ</div>
  <h1>Frequently asked questions</h1>
  <p class="lede">How Autograph Hero works, how to find signings and get alerts, and who to contact about an order.</p>
  <nav class="faq-jump" aria-label="FAQ topics">${groups.map(([g]) => `<a href="#${slugify(g)}">${esc(g)}</a>`).join('')}</nav>
</section>
<section class="band band-tight">
  <div class="faq">
    ${groups.map(([g, qs]) => `<h2 id="${slugify(g)}">${esc(g)}</h2>
    ${qs.map(([q, ans]) => `<details class="faq-item"><summary>${esc(q)}</summary><div class="faq-a">${ans}</div></details>`).join('\n    ')}`).join('\n    ')}
    <p class="muted faq-more">Didn't find your answer? <a href="${esc(link('/contact/'))}">Send us a message</a> and we'll reply by email.</p>
  </div>
</section>`;
  return page({
    title: 'FAQ',
    description: 'Answers about Autograph Hero: where listings come from, in-person vs. private vs. mail-in signings, email alerts and reminders, orders, authenticity and getting your signings listed.',
    pathname: '/faq/',
    body,
    ld: [
      breadcrumbLd([['Home', '/'], ['FAQ', '/faq/']]),
      {
        '@context': 'https://schema.org',
        '@type': 'FAQPage',
        mainEntity: groups.flatMap(([, qs]) => qs.map(([q, ans]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: plain(ans) } }))),
      },
    ],
  });
}

// About: the owner's story and what the site does.
function advertisePage() {
  const img = (f, alt, w, h) => `<img src="${esc(link('/assets/advertise/' + f))}" alt="${esc(alt)}" width="${w}" height="${h}" loading="lazy" style="width:100%;height:auto;border-radius:14px;border:1px solid rgba(0,0,0,.12);box-shadow:0 10px 30px rgba(0,0,0,.12)">`;
  const body = `
<section class="page-head about-head">
  <div class="eyebrow accent">Advertise</div>
  <h1>Put your signing at the top</h1>
  <p class="lede">Sponsored placements put your signing, show or shop in the first cards on the Autograph Hero home page, where collectors look first.</p>
</section>
<section class="band band-tight">
  <div class="prose">
    <h2>Sponsored homepage placements</h2>
    <p>There are three sponsored spots, the first three cards in the home page's "Coming up" list. Each one is a full signing card, with your photo or flyer, signer, place, date and a link to your tickets. A highlighted border and a yellow <strong>Sponsored</strong> badge make it stand out. It looks like the rest of the site, so collectors treat it like a listing, not a banner they skip.</p>
    <ul>
      <li><strong>Top of the page.</strong> On a laptop, the three cards sit side by side above the fold. On phones, they're the first three cards.</li>
      <li><strong>Collectors who are ready to buy.</strong> People come to Autograph Hero to plan which signings to attend or order from.</li>
      <li><strong>Links straight to you.</strong> The card's "Get tickets" link goes to your page.</li>
    </ul>
    <h2>Pricing</h2>
    <p style="font-size:1.25em"><strong>From $50 per month per placement.</strong></p>
    <p>Three placements are available. Book one, two or all three. <a href="${esc(link('/contact/?topic=advertise'))}">Get in touch</a> to check availability and reserve your dates.</p>
  </div>
</section>
<section class="band band-tight">
  <div class="prose" style="max-width:1100px">
    <h2>How it looks</h2>
    <p class="small">Example layout. Your photo or flyer, signer, venue and date fill the card.</p>
    <h3>Desktop</h3>
    ${img('sponsored-desktop.jpg', 'Autograph Hero home page on desktop with the first three signing cards highlighted as sponsored', 1279, 809)}
    <h3 style="margin-top:2em">Mobile</h3>
    <div style="max-width:375px">${img('sponsored-mobile.jpg', 'Autograph Hero home page on a phone with the first signing cards highlighted as sponsored', 375, 812)}</div>
  </div>
</section>
<section class="band">
  <div class="cta-pair">
    <div class="cta cta-dark">
      <div class="eyebrow">Advertise</div>
      <h2>Reserve a placement</h2>
      <p>From $50 per month per placement. Tell us what you'd like to promote and when.</p>
      <a class="btn btn-accent" href="${esc(link('/contact/?topic=advertise'))}">${ICON.arrow}Contact Us</a>
    </div>
  </div>
</section>`;
  return page({
    title: 'Advertise on Autograph Hero',
    description: 'Sponsored homepage placements on Autograph Hero, from $50 per month per placement. Put your autograph signing, show or shop in front of collectors.',
    pathname: '/advertise/',
    body,
    ld: [breadcrumbLd([['Home', '/'], ['Advertise', '/advertise/']])],
  });
}

function aboutPage() {
  const body = `
<section class="page-head about-head">
  <div class="eyebrow accent">About</div>
  <h1>Built by a collector, for collectors</h1>
  <p class="lede">Autograph Hero started with a simple love of autographs and sports cards, and a wish that finding the next signing were easier.</p>
</section>
<section class="band band-tight">
  <div class="prose">
    <h2>Why autographs</h2>
    <p>Autographs and sports cards have always been my passion. A signature turns a card, a ball or a jersey into something personal: a moment with a player you grew up watching, a piece of a championship season, a story you get to tell every time someone asks about it. Opening a pack and pulling a player you love is a thrill. Getting that same card signed is even better.</p>
    <p>Every collector knows the feeling: waiting in line at a show for your few seconds with an athlete you've cheered for, or opening the mail to find a piece back from a mail-in signing, signed and ready for the shelf.</p>
    <h2>Why I built this</h2>
    <p>The hard part was never the waiting in line. It was knowing the signing was happening at all. Signings are spread across dozens of promoter sites, card shop pages and social media posts. Order deadlines come and go quietly, and it's easy to hear about a signing for a player you collect only after it's too late.</p>
    <p>So I built Autograph Hero: one place to see upcoming autograph signings, meet &amp; greets and mail-in signings, with dates, prices and order deadlines side by side.</p>
    <h2>What you'll find here</h2>
    <ul>
      <li><strong>Every kind of signing.</strong> In-person signings at shows and card shops, private signings where you send your item in, and mail-in signings you can order from home.</li>
      <li><strong>Updated every week.</strong> Listings are gathered from promoter and shop websites, and fans <a href="${esc(link('/add/'))}">send in the ones we miss</a>. Every submission is checked before it goes live.</li>
      <li><strong>Alerts for your favorites.</strong> <a href="${esc(link('/signup/'))}">Sign up</a>, pick your teams, players and people, and get an email when they have a signing.</li>
      <li><strong>Player and team pages.</strong> Browse <a href="${esc(link('/autographs/'))}">signers A–Z</a> and <a href="${esc(link('/teams/'))}">teams</a>, or look back through the <a href="${esc(link('/archive/'))}">Signing Archives</a>.</li>
    </ul>
    <h2>A fan site, not a store</h2>
    <p>Autograph Hero doesn't sell tickets, take orders or handle anyone's items. Every listing links straight to the promoter or shop running the signing, and they handle the rest. Always check the details with them before you order or travel.</p>
    <h2>Say hello</h2>
    <p>If you collect too, I'd love to hear from you. <a href="${esc(link('/contact/'))}">Send me a message</a> or follow along on <a href="${X_URL}" rel="me noopener" target="_blank">X @autographheroX</a>. And if you know about a signing that isn't here yet, <a href="${esc(link('/add/'))}">send it in</a>.</p>
  </div>
</section>
<section class="band">
  <div class="cta-pair">
    <div class="cta cta-dark">
      <div class="eyebrow">Alerts</div>
      <h2>Never miss a signing</h2>
      <p>Tell us your favorite teams, players and people. We'll email you when one of them has a signing.</p>
      <a class="btn btn-accent" href="${esc(link('/signup/'))}">${ICON.bell}Sign Up</a>
    </div>
    <div class="cta">
      <div class="eyebrow">Coming up</div>
      <h2>See every upcoming signing</h2>
      <p>In person, private and mail-in signings, soonest first.</p>
      <a class="btn btn-ink" href="${esc(link('/events/'))}">${ICON.arrow}All Signings</a>
    </div>
  </div>
</section>`;
  return page({
    title: 'About Autograph Hero',
    description: 'Autograph Hero is built by a lifelong autograph and sports card collector to put every autograph signing, meet & greet and mail-in signing in one place.',
    pathname: '/about/',
    body,
    ld: [breadcrumbLd([['Home', '/'], ['About', '/about/']]), { '@context': 'https://schema.org', '@type': 'AboutPage', name: 'About Autograph Hero', url: abs('/about/') }],
  });
}

// "Signing Archives": signings that have happened, newest first, a section per month.
function archivePage(archive, opts = {}) {
  const { pathname = '/archive/', trail = [['Home', '/'], ['Signing Archives', '/archive/']], eyebrow = 'Past signings', h1 = 'Signing Archives', lede = null, title = 'Signing Archives: Past Autograph Signings', what = 'autograph signings and meet & greets', noindex = false } = opts;
  const months = new Map();
  for (const s of archive) {
    const key = s.sortDate.slice(0, 7);
    months.set(key, [...(months.get(key) || []), s]);
  }
  const monthName = (k) => fmt(`${k}-01`, { month: 'long', year: 'numeric' });
  const body = `
${crumbsNav(trail)}
<section class="page-head">
  <div class="eyebrow accent">${esc(eyebrow)}</div>
  <h1>${esc(h1)}</h1>
  <p class="lede">${lede || `Autograph signings and meet &amp; greets we've listed that have already happened, newest first. Don't miss the next one: <a href="${esc(link('/signup/'))}">sign up for alerts</a> or <a href="${esc(link('/events/'))}">see what's coming up</a>.`}</p>
</section>
${archive.length ? [...months.entries()].map(([k, items]) => `<section class="band band-tight archive-month">
  <div class="section-head"><h2>${esc(monthName(k))}</h2><span class="muted">${items.length} signing${items.length === 1 ? '' : 's'}</span></div>
  <div class="grid">${items.map(card).join('\n')}</div>
</section>`).join('\n') : `<section class="band band-tight"><p class="empty">No past signings yet. Signings move here after their date.</p></section>`}`;
  return page({
    title,
    description: `${archive.length} past ${what}, newest first${archive[0] ? `, including ${[...new Set(archive.flatMap((s) => s.names))].slice(0, 3).join(', ')}` : ''}.`,
    pathname,
    body,
    noindex,
    ld: [breadcrumbLd(trail)],
  });
}

// ---------- hub pages: one per signer, team and sport ----------
// People search "<name> autograph signing" or "<team> autograph signings", so each gets a page
// with its upcoming signings. Pages come from public.athletes as well as the signings, so a
// player's address stays the same between signings. With nothing coming up, a page still
// exists (old links keep working) but asks search engines not to list it until it has signings.

const signerPath = (slug) => `/autographs/${slug}/`;
const teamPath = (slug) => `/teams/${slug}/`;
const teamArchivePath = (slug) => `/teams/${slug}/archive/`;
const sportPath = (sport) => `/sports/${slugify(sport)}/`;

// ---------- categories: Sports, Entertainment, Musicians, Authors, Artists ----------
// The home page's "Browse by category" tiles and /categories/<slug>/ pages. Every signing gets
// one category (s.category, set in main()). The crawl only knows a sport, and comic-con and
// bookstore sources call everyone "Entertainment", so the category is worked out in this order:
//  1. A name in CATEGORY_NAMES below (people the rules get wrong: musicians and comic artists
//     at comic cons, pro wrestlers, celebrities at card shows whose listings have no sport).
//  2. Bookstore or library events, and titles that say "book signing" or "author" → Authors.
//  3. A real sport on the signing → Sports.
//  4. Titles that say musician / concert / album → Musicians;
//     artist / illustrator / cartoonist → Artists.
//  5. A signer that public.athletes knows with a real sport → Sports (catches boxers and
//     MMA fighters a promoter filed under Entertainment).
//  6. No sport at all, from a source that otherwise lists athletes (card shows) → Sports.
//  7. Everyone else (actors, voice actors, hosts) → Entertainment.
const CATEGORIES = ['Sports', 'Entertainment', 'Musicians', 'Authors', 'Artists'];
const categoryPath = (c) => `/categories/${slugify(c)}/`;
const CATEGORY_NAMES = {
  // Comic, strip and visual artists
  Artists: ['Kevin Nowlan', 'Stephan Pastis', 'Danielle Krysa'],
  // Singers, players and composers (comic cons list them as Entertainment)
  Musicians: ['JC Chasez', 'Richie Sambora', 'Orianthi', 'Scott Stapp', 'Andy Black', 'Kevin Woo', 'Ludwig Göransson'],
  Sports: [
    // Pro wrestlers (listed as Entertainment by comic cons)
    'Austin Creed', 'Kofi', 'Kofi Kingston', 'Gangrel', 'Jeff Hardy', 'Matt Hardy', 'Kane', 'Malakai Black', 'Mick Foley',
    'Mike Rotunda', 'Taylor Rotunda', 'Ted DiBiase', 'The Godfather', 'Thea Trinidad', 'Trish Stratus', 'Rick Steiner',
    'Scott Steiner', 'Jerry Lawler',
    // Athletes and broadcasters the athlete list doesn't have yet
    "Eric 'Butterbean' Esch", 'Eric Esch', 'Manny Pacquiao', 'Pat Hughes', 'Devin Bush', 'Theo Fleury',
  ],
  Entertainment: [
    // Actors and personalities at card shows, whose listings have no sport
    'Bitty Schram', 'Butch Patrick', 'C. Thomas Howell', 'Catherine Bach', 'Chris Kattan', 'Chris Serrone',
    'Heather Locklear', 'Heather Thomas', 'Henry Thomas', 'Jayne Kennedy', 'Jill Whelan', 'Linda Blair',
    'Lorenzo Lamas', 'Lorraine Bracco', 'Mancow Muller', 'Mira Sorvino', 'Ted Lange', 'Marlee Matlin',
    'Matthew De Meritt', 'Jackson Bostwick',
  ],
};
const CATEGORY_OF = new Map(Object.entries(CATEGORY_NAMES).flatMap(([c, names]) => names.map((n) => [n.toLowerCase(), c])));
const realSport = (sport) => Boolean(sport) && !['entertainment', 'other'].includes(String(sport).toLowerCase());

// Sources whose labelled signings are (almost) all athletes: card shows and sports shops.
function sportsHosts(all) {
  const m = new Map();
  for (const s of all) {
    if (!s.host || !s.sport) continue;
    const c = m.get(s.host) || { n: 0, sport: 0 };
    c.n += 1;
    if (realSport(s.sport)) c.sport += 1;
    m.set(s.host, c);
  }
  return new Set([...m].filter(([, c]) => c.sport / c.n >= 0.75).map(([h]) => h));
}

function categoryOf(s, athletes, sportyHosts) {
  for (const n of s.names) {
    const c = CATEGORY_OF.get(n.trim().toLowerCase());
    if (c) return c;
  }
  const where = [s.venue, s.host, s.source].filter(Boolean).join(' ');
  if (/(?<!face)book|librar/i.test(where) || /\b(book signing|author)\b/i.test(s.title || '')) return 'Authors';
  if (realSport(s.sport)) return 'Sports';
  if (/\b(musician|concert|album|vinyl signing)\b/i.test(s.title || '')) return 'Musicians';
  if (/\b(artist|illustrator|cartoonist)\b/i.test(s.title || '')) return 'Artists';
  if (s.names.some((n) => (athletes.get(n.trim().toLowerCase()) || []).some((a) => realSport(a.sport)))) return 'Sports';
  if (!s.sport && sportyHosts.has(s.host)) return 'Sports';
  return 'Entertainment';
}

const CATEGORY_COPY = {
  Sports: { h1: 'Sports autograph signings', who: 'athletes', title: 'Sports Autograph Signings' },
  Entertainment: { h1: 'Celebrity autograph signings', who: 'actors, voice actors and TV personalities', title: 'Celebrity Autograph Signings' },
  Authors: { h1: 'Author signings and book events', who: 'authors', title: 'Author Book Signings' },
  Musicians: { h1: 'Musician autograph signings', who: 'musicians', title: 'Musician Autograph Signings' },
  Artists: { h1: 'Artist signings', who: 'comic and visual artists', title: 'Artist Autograph Signings' },
};

function categoryPage(c, list, hubs) {
  const copy = CATEGORY_COPY[c];
  const n = list.length;
  const people = [...new Set(list.flatMap((s) => s.names.map((x) => hubs.signers.get(slugify(x))).filter(Boolean)))]
    .filter((h) => h.list.length).sort(byName);
  const sports = c === 'Sports' ? [...hubs.sports.values()].filter((sp) => sp.list.length).sort((a, b) => b.list.length - a.list.length) : [];
  return hubPage({
    pathname: categoryPath(c),
    trail: [['Home', '/'], ['All signings', '/events/'], [c, categoryPath(c)]],
    eyebrow: 'Browse by category',
    h1: copy.h1,
    lede: n ? `${esc(plural(n, 'signing'))} with ${esc(copy.who)} (${esc(typeMix(list))}), soonest first.${esc(nextLine(list))}` : `No signings with ${esc(copy.who)} are listed right now.`,
    intro: c === 'Sports' ? leagueButtons(hubs) : '',
    adsFor: { key: c, name: c }, // AdSense spots 8, 20, 32…; eBay card only where LEAGUE_EBAY has the key (not Sports)
    list,
    sections: [
      ...(sports.length ? [{ title: 'By sport', items: sports, path: (sp) => sportPath(sp.name) }] : []),
      { title: 'Signers', items: people, path: (o) => signerPath(o.slug) },
    ],
    title: `${copy.title} ${THIS_YEAR}${n ? ` (${n} upcoming)` : ''}`,
    description: `${n} upcoming autograph signings and meet & greets with ${copy.who}${people.length ? `, including ${people.slice(0, 3).map((p) => p.name).join(', ')}` : ''}. Dates, prices and order deadlines.`,
  });
}

// State pages (/states/<name>/) answer "autograph signings in <state>" searches. They hold the
// signings that have a place in that state; mail-in signings have no place and stay off them.
const STATE_NAMES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'Washington, D.C.', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
// "PA", "pa" or "Pennsylvania" -> "PA"; anything else (other countries, typos) -> null.
function stateCode(v) {
  const t = String(v || '').trim();
  if (STATE_NAMES[t.toUpperCase()]) return t.toUpperCase();
  return Object.keys(STATE_NAMES).find((k) => STATE_NAMES[k].toLowerCase() === t.toLowerCase()) || null;
}
const statePath = (code) => `/states/${slugify(STATE_NAMES[code])}/`;

// A signing's teams plus the current franchise of any former name (each once).
const franchises = (names) => [...new Set(names.flatMap((n) => [n, FRANCHISE_OF[String(n).trim()]].filter(Boolean)))];

function buildHubs(list, athletes, archive = [], schools = new Map()) {
  const signers = new Map();
  const colleges = new Map(COLLEGES.map((c) => [slugify(c.team), { ...c, slug: slugify(c.team), name: c.team, list: [], past: [], signers: new Set() }]));
  const collegesOf = (n) => (schools.get(String(n).trim().toLowerCase())?.colleges || []).map((c) => colleges.get(slugify(c.team)));
  const promos = new Map(PROMOTIONS.map((p) => [p.key, { ...p, slug: slugify(p.key), list: [], past: [], signers: new Set() }]));
  const promosOf = (n) => (schools.get(String(n).trim().toLowerCase())?.promos || []).map((p) => promos.get(p.key));
  const teams = new Map();
  const sports = new Map();
  const states = new Map();
  const state = (v) => {
    const code = stateCode(v);
    if (!code) return null;
    if (!states.has(code)) states.set(code, { code, slug: slugify(STATE_NAMES[code]), name: STATE_NAMES[code], list: [], past: [] });
    return states.get(code);
  };
  const signer = (name, sport) => {
    const slug = slugify(name);
    if (!slug) return null;
    if (!signers.has(slug)) signers.set(slug, { slug, name: name.trim(), sport: null, list: [], past: [] });
    const h = signers.get(slug);
    if (!h.sport && sport) h.sport = sport;
    return h;
  };
  const team = (name) => {
    const slug = slugify(name);
    if (!slug || !hasTeamPage(name)) return null;
    if (!teams.has(slug)) teams.set(slug, { slug, name: name.trim(), league: TEAM_LEAGUE.get(name.trim()) || null, sports: new Map(), list: [], past: [], signers: new Set() });
    return teams.get(slug);
  };
  const sport = (name) => {
    const slug = slugify(name);
    if (!slug) return null;
    if (!sports.has(slug)) sports.set(slug, { slug, name, list: [], signers: new Set(), teams: new Set() });
    return sports.get(slug);
  };

  for (const rows of athletes.values()) for (const a of rows) if (typeof a.name === 'string') signer(a.name, a.sport);
  for (const r of RARE_SIGNERS) signer(r.name, r.sport);
  for (const lg of LEAGUES) for (const t of lg.teams) team(t);
  for (const s of list) {
    for (const n of new Set(s.names)) signer(n, s.sport)?.list.push(s);
    for (const t of franchises(s.teams)) team(t)?.list.push(s);
    if (s.sport) sport(s.sport)?.list.push(s);
    if (!s.mailOnly) state(s.state)?.list.push(s);
    for (const c of new Set(s.names.flatMap(collegesOf))) c.list.push(s);
    for (const p of new Set(s.names.flatMap(promosOf))) p.list.push(s);
  }
  for (const s of archive) {
    for (const n of new Set(s.names)) signer(n, s.sport)?.past.push(s);
    for (const t of franchises(s.teams)) team(t)?.past.push(s);
    if (!s.mailOnly) state(s.state)?.past.push(s);
    for (const c of new Set(s.names.flatMap(collegesOf))) c.past.push(s);
    for (const p of new Set(s.names.flatMap(promosOf))) p.past.push(s);
  }
  for (const h of signers.values()) {
    h.colleges = collegesOf(h.name);
    for (const c of h.colleges) c.signers.add(h);
    h.promos = promosOf(h.name);
    for (const p of h.promos) p.signers.add(h);
    const { teams: ts, primary } = teamsFor([h.name], h.sport, athletes);
    h.allTeams = ts;
    h.teams = ts.map((t) => team(t)).filter(Boolean);
    h.primary = (primary && team(primary)) || h.teams[0] || null;
    for (const t of franchises(h.teams.map((x) => x.name)).map(team).filter(Boolean)) {
      t.signers.add(h);
      if (h.sport) t.sports.set(h.sport, (t.sports.get(h.sport) || 0) + 1);
    }
    h.photo = freePhotoFor([h.name], h.sport, athletes);
    if (h.sport) sport(h.sport)?.signers.add(h);
  }
  for (const t of teams.values()) {
    t.sport = [...t.sports.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || LEAGUES.find((lg) => lg.key === t.league)?.long.replace(/^./, (c) => c.toUpperCase()) || null;
    if (t.sport) sport(t.sport)?.teams.add(t);
  }
  for (const st of states.values()) {
    st.signers = new Set(st.list.flatMap((s) => s.names.map((n) => signers.get(slugify(n))).filter(Boolean)));
  }
  return { signers, teams, sports, states, colleges, promos };
}

const byName = (a, b) => a.name.localeCompare(b.name);
const plural = (n, word) => `${n} upcoming ${word}${n === 1 ? '' : 's'}`;

// Pill links to other hub pages, with a count of upcoming signings.
function chipList(items, pathFor) {
  return `<ul class="chips">${items.map((h) => `<li><a href="${esc(link(pathFor(h)))}">${esc(h.name)}${h.list.length ? `<span class="chip-n">${h.list.length}</span>` : ''}</a></li>`).join('')}</ul>`;
}

function breadcrumbLd(trail) {
  return {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: trail.map(([name, p], i) => ({ '@type': 'ListItem', position: i + 1, name, ...(p ? { item: abs(p) } : {}) })),
  };
}

function crumbsNav(trail) {
  return `<nav class="crumbs" aria-label="Breadcrumb">${trail.map(([name, p], i) => (i < trail.length - 1 && p
    ? `<a href="${esc(link(p))}">${esc(name)}</a><span aria-hidden="true">/</span>`
    : `<span>${esc(name)}</span>`)).join('')}</nav>`;
}

// Sort buttons over a hub page's upcoming grid (assets/app.js reorders the cards by data-price / data-added).
function sortBar(list, teams = null) {
  const counts = new Map();
  list.forEach((s) => s.sport && counts.set(s.sport, (counts.get(s.sport) || 0) + 1));
  const sports = [...counts].sort((a, b) => b[1] - a[1]);
  const sport = sports.length > 1
    ? `<label class="hub-pick"><span>Sport</span><select data-sport-pick><option value="">All sports</option>${sports.map(([n, c]) => `<option value="${esc(n)}">${esc(n)} (${c})</option>`).join('')}</select></label>`
    : '';
  const team = teams && teams.length
    ? `<label class="hub-pick"><span>Team</span><select data-team-pick><option value="">All teams</option>${teams.map((t) => `<option value="${esc(t.name)}">${esc(t.name)}${t.list.length ? ` (${t.list.length})` : ''}</option>`).join('')}</select></label>`
    : '';
  return `<div class="hub-picks" data-hub-tools hidden>${team}${sport}<label class="hub-pick"><span>Sort</span><select data-sort-pick><option value="soon">Soonest</option><option value="recent">Recently added</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select></label></div>`;
}

function hubPage({ indexed = false, extraLd = [], teams = null, adsFor = null, pathname, trail, eyebrow, h1, lede, photo: pic, favorite, alertText, intro = '', afterList = '', list, past = [], pastLimit = 8, pastTitle = 'Past signings', pastMore = null, sections = [], title, description }) {
  const cards = list.length
    ? `<div class="grid">${list.map((x, i) => (adsFor && i >= 7 && (i - 7) % 12 === 0 ? hubAd((i - 7) / 12) : '') + (adsFor && LEAGUE_EBAY[adsFor.key] && i === 2 ? shopCard(adsFor) : '') + card(x)).join('\n')}${adsFor && LEAGUE_EBAY[adsFor.key] && list.length < 3 ? shopCard(adsFor) : ''}</div>`
    : `<div class="empty"><p><strong>Nothing is listed right now.</strong> Signings are added every week. Sign up and we'll email you when one is announced.</p></div>`;
  const body = `
${crumbsNav(trail)}
<section class="page-head hub-head">
  <div class="hub-copy">
    <div class="eyebrow accent">${esc(eyebrow)}</div>
    <h1>${esc(h1)}</h1>
    <p class="lede">${lede}</p>
    ${favorite ? `<p><a class="btn btn-ink" href="${esc(link(`/signup/?fav=${encodeURIComponent(favorite)}`))}">${ICON.bell}${esc(alertText || `Email me when ${favorite} signs`)}</a></p>` : ''}
  </div>
  ${pic ? `<figure class="hub-photo"><img src="${esc(pic.url)}" alt="${esc(pic.of || h1)}" referrerpolicy="no-referrer" onerror="this.parentNode.remove()"><figcaption class="credit">Photo: ${pic.page ? `<a href="${esc(pic.page)}" rel="noopener">${esc(pic.credit)}</a>` : esc(pic.credit)}${pic.license ? `, ${esc(pic.license)}` : ''}, via Wikimedia Commons</figcaption></figure>` : ''}
</section>
${intro}
<section class="band band-tight hub-list">
  <div class="section-head hub-list-head"><h2>Upcoming signings</h2>${list.length > 1 ? `<div class="hub-tools">${sortBar(list, teams)}</div>` : ''}</div>
  ${cards}
</section>
${afterList}
${past.length ? `<section class="band">
  <div class="section-head"><h2>${esc(pastTitle)}</h2><a class="more" href="${esc(link(pastMore?.path || '/archive/'))}">${esc(pastMore?.label || 'Signing Archives')} ${ICON.arrow}</a></div>
  <div class="grid">${past.slice(0, pastLimit).map(card).join('\n')}</div>
</section>` : ''}
${sections.filter((x) => x && x.items.length).map((x) => `<section class="band band-alt">
  <div class="section-head"><h2>${esc(x.title)}</h2></div>
  ${x.jump ? stateJump(x.items) : chipList(x.items, x.path)}
</section>`).join('\n')}`;
  return page({
    alertFor: favorite || null,
    title,
    description,
    pathname,
    body,
    // Indexed when it lists any signing, upcoming or past; an empty page stays out of search results.
    noindex: indexed || list.length || past.length ? false : 'follow',
    image: pic?.url || list.find((s) => s.photo)?.photo.url || null,
    imageAlt: h1,
    ld: [
      breadcrumbLd(trail),
      list.length ? {
        '@context': 'https://schema.org',
        '@type': 'ItemList',
        name: h1,
        itemListElement: list.map((s, i) => ({ '@type': 'ListItem', position: i + 1, url: abs(`/signing/${s.slug}/`), name: signingMeta(s).title })),
      } : null,
      ...extraLd,
    ],
  });
}

const typeMix = (list) => {
  const n = (t) => list.filter((s) => s.types.includes(t)).length;
  return [n('public') && `${n('public')} in person`, n('mail-in') && `${n('mail-in')} by mail`, n('private') && `${n('private')} private`].filter(Boolean).join(', ');
};
const nextLine = (list) => {
  const first = list.find((s) => s.eventDate);
  return first ? ` The next one is ${longDate(first.eventDate)}${first.place && first.inPerson ? ` in ${first.place}` : ''}.` : '';
};

// The last 3 past signings, newest first, with the base autograph price, so fans can see what a
// signer usually charges. Used on signer pages and (for the first signer) on signing pages.
// Trial: only these signers' pages show the tables for now. Empty the set to turn it on for everyone.
const LAST_SIGNINGS_ONLY = new Set();
const lastSigningsOn = (name) => !LAST_SIGNINGS_ONLY.size || LAST_SIGNINGS_ONLY.has(slugify(name));
const usd = (n) => `$${Number(n).toLocaleString('en-US')}`;
function lastSigningsTable(name, rows, { heading, note = '' } = {}) {
  rows = rows.slice(0, 3);
  if (!rows.length) return '';
  const tr = rows.map((p) => {
    const d = isDate(p.eventDate) ? p.eventDate : isDate(p.deadline) ? p.deadline : p.sortDate;
    return `<tr><td><a href="${esc(link(`/signing/${p.slug}/`))}">${esc(fmt(d, { month: 'short', day: 'numeric', year: 'numeric' }))}</a></td><td>${esc(typeText(p))}</td><td class="num">${p.baseAuto != null ? esc(usd(p.baseAuto)) : '—'}</td></tr>`;
  }).join('');
  return `<div class="recent-signings">
  <h2>${esc(heading || `Last ${rows.length} ${name} signing${rows.length === 1 ? '' : 's'}`)}</h2>
  <div class="recent-wrap"><table class="recent-table"><thead><tr><th>Date of signing</th><th>Type</th><th class="num">Base auto price</th></tr></thead><tbody>${tr}</tbody></table></div>
  ${note ? `<p class="recent-note"><strong>${esc(note)}</strong></p>` : ''}
  <p class="recent-note">Base auto price is the starting price for one autograph on your own item, before inscriptions and authentication.</p>
</div>`;
}

function recentSignings(h) {
  if (!lastSigningsOn(h.name)) return '';
  const t = lastSigningsTable(h.name, h.past);
  return t ? `<section class="band band-tight">${t}</section>` : '';
}

// Signing pages: the first signer's signings before this one, with a price comparison line.
function signingHistory(s) {
  const name = s.names[0];
  if (!name || !lastSigningsOn(name)) return '';
  const before = (PAST_BY_SIGNER.get(slugify(name)) || []).filter((p) => p.id !== s.id && (!s.sortDate || !p.sortDate || p.sortDate <= s.sortDate));
  if (!before.length) return '';
  const n = Math.min(3, before.length);
  let note = '';
  const last = before[0].baseAuto;
  if (!s.past && s.baseAuto != null && last != null && s.baseAuto !== last) {
    const diff = Math.abs(s.baseAuto - last);
    note = `This signing starts at ${usd(s.baseAuto)}, ${usd(diff)} ${s.baseAuto < last ? 'less' : 'more'} than last time.`;
  }
  return lastSigningsTable(name, before, { heading: n === 1 ? `${name}'s last signing` : `${name}'s last ${n} signings`, note });
}

// Rare signers (rare-signers.mjs): signing status, how to get the autograph now, and an FAQ.
const RARE_BY_SLUG = new Map(RARE_SIGNERS.map((r) => [slugify(r.name), r]));
function rareFaq(r, h) {
  const first = r.name.split(' ')[0] === r.name ? r.name : r.name.split(' ').slice(-1)[0];
  const n = h.list.length;
  return [
    [`Does ${r.name} do autograph signings?`, r.pattern === 'occasional'
      ? `Yes, but not often. ${r.name} does public or private signings now and then, and they usually sell out quickly. ${n ? `There ${n === 1 ? 'is' : 'are'} ${n} listed on Autograph Hero right now.` : 'None are listed right now.'}`
      : `Very rarely. ${r.name} almost never does public signings; most authentic autographs come through exclusive memorabilia and card deals. ${n ? `There ${n === 1 ? 'is' : 'are'} ${n} listed on Autograph Hero right now.` : 'None are listed right now.'}`],
    [`How can I find out when ${r.name} has a signing?`, `Sign up for a free Autograph Hero alert for ${r.name}. We check promoter and shop websites every week and email you when a ${first} signing or meet & greet is announced.`],
    [`How can I get a ${r.name} autograph now?`, `${r.tip} Buy only items with authentication from a recognized company such as PSA, JSA or Beckett, or a certified hologram from the signing's promoter.`],
    [`Does ${r.name} do mail-in signings?`, `Sometimes, when a private signing is announced: promoters may take mail-in orders before the date. If one is announced, it will appear on this page with the order deadline.`],
  ];
}
function rareBlock(r, h) {
  const n = h.list.length;
  const status = n
    ? `<strong>${esc(r.name)} has ${esc(plural(n, 'signing'))} listed.</strong> See the dates and order deadlines below; ${r.pattern === 'rare' ? 'signings like this are rare and sell out fast.' : 'they often sell out.'}`
    : `<strong>No public ${esc(r.name)} signings are scheduled right now.</strong> ${r.pattern === 'rare' ? `${esc(r.name)} rarely signs for the public, so when a signing opens it goes fast.` : `${esc(r.name)} signs now and then, and slots go quickly.`} Get an email the day one is announced.`;
  const faq = rareFaq(r, h);
  return `<section class="band band-tight rare-signer">
  <div class="rare-status"><p>${status}</p><p><a class="btn btn-accent" href="${esc(link(`/signup/?fav=${encodeURIComponent(r.name)}`))}">${ICON.bell}Get a ${esc(r.name)} signing alert</a></p></div>
  <h2>How to get a ${esc(r.name)} autograph</h2>
  <p>${esc(r.name)} is ${esc(r.known)}, and one of the hardest autographs to get in person. ${esc(r.tip)}</p>
  <ul>
    <li><strong>Watch for a signing:</strong> sign up for an alert above and we'll email you when promoters announce one, in person or by mail.</li>
    <li><strong>Buy certified:</strong> look for authentication from PSA, JSA or Beckett, or a hologram from the signing's promoter.</li>
    <li><strong>Check past prices:</strong> past ${esc(r.name)} signings we've listed are below, with what they cost.</li>
  </ul>
  <h2>${esc(r.name)} autograph FAQ</h2>
  ${faq.map(([q, a]) => `<details class="faq-item"><summary>${esc(q)}</summary><p>${esc(a)}</p></details>`).join('\n  ')}
</section>`;
}
function rareLd(r, h) {
  return { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: rareFaq(r, h).map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) };
}

function signerPage(h) {
  const n = h.list.length;
  const rare = RARE_BY_SLUG.get(h.slug);
  // Every team they played for, including ones without a team page.
  const teamText = h.allTeams?.length ? `${h.name} has played for the ${joinNames(h.allTeams)}.` : '';
  const lede = n
    ? `${esc(h.name)} has ${esc(plural(n, 'autograph signing'))} (${esc(typeMix(h.list))}).${esc(nextLine(h.list))} See dates, prices and order deadlines below.`
    : `There are no ${esc(h.name)} autograph signings listed right now.`;
  const last = h.past[0] ? ` ${esc(h.name)} last signed <a href="${esc(link(`/signing/${h.past[0].slug}/`))}">${esc(lastSignedText(h.past[0]))}</a>.` : '';
  // Other signers from the team they're best known for, ones with signings coming up first.
  const related = [...(h.primary?.signers || [])].filter((o) => o !== h).sort((a, b) => (b.list.length > 0) - (a.list.length > 0) || byName(a, b)).slice(0, 30);
  return hubPage({
    pathname: signerPath(h.slug),
    trail: [['Home', '/'], ['Signers', '/autographs/'], [h.name, signerPath(h.slug)]],
    eyebrow: [h.sport, 'Autograph signings'].filter(Boolean).join(' · '),
    h1: `${h.name} autograph signings`,
    lede: lede + last + (teamText ? ` ${esc(teamText)}` : ''),
    photo: h.photo,
    favorite: h.name,
    intro: rare ? rareBlock(rare, h) : '',
    indexed: !!rare,
    extraLd: rare ? [rareLd(rare, h)] : [],
    afterList: recentSignings(h),
    list: h.list,
    past: h.past,
    sections: [
      { title: h.teams.length === 1 ? 'Team' : 'Teams', items: h.teams, path: (t) => teamPath(t.slug) },
      { title: 'College', items: h.colleges || [], path: (c) => collegePath(c.slug) },
      { title: (h.promos || []).length === 1 ? 'Promotion' : 'Promotions', items: h.promos || [], path: (p) => promoPath(p) },
      related.length ? { title: `More ${h.primary.name} signers`, items: related, path: (o) => signerPath(o.slug) } : null,
    ],
    title: `${h.name} Autograph Signings ${THIS_YEAR}${n ? ` (${n} upcoming)` : ''}`,
    description: n
      ? `${h.name} autograph signings and meet & greets: ${typeMix(h.list)}.${nextLine(h.list)} Prices, order deadlines and email alerts.`
      : rare ? `Is ${h.name} doing an autograph signing? See signing status, past signings and prices, how to get a certified ${h.name} autograph, and get an email the day a signing is announced.`
      : `Get an email when ${h.name} has an autograph signing or meet & greet. Autograph Hero lists signings from promoters and shops every week.`,
  });
}

// Upcoming signings with anyone who played for a team in the league (a signing counts once).
function leagueList(lg, hubs) {
  const seen = new Set();
  const list = [];
  for (const t of hubs.teams.values()) {
    if (t.league !== lg.key) continue;
    for (const s of t.list) if (!seen.has(s)) { seen.add(s); list.push(s); }
  }
  return list.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.id - b.id);
}

// NFL / MLB / NBA / NHL / WNBA buttons on the Sports category page; each opens its league page.
function leagueButtons(hubs) {
  return `<section class="band band-tight league-pick">
  <div class="section-head"><h2>Browse by league</h2></div>
  <ul class="league-btns">${LEAGUES.map((lg) => {
    const n = leagueList(lg, hubs).length;
    return `<li><a class="league-btn" href="${esc(link(leaguePath(lg)))}"><span class="league-name">${esc(lg.name)}</span><span class="league-sub">${esc(`${lg.teams.length} teams`)}${n ? ` · ${n} upcoming` : ''}</span></a></li>`;
  }).join('')}<li><a class="league-btn" href="${esc(link('/colleges/'))}"><span class="league-name">College</span><span class="league-sub">${esc(`${COLLEGES.length} schools`)}${collegeList(hubs).length ? ` · ${collegeList(hubs).length} upcoming` : ''}</span></a></li></ul>
  <div class="section-head more-sports-head"><h2>Wrestling &amp; MMA</h2></div>
  <ul class="league-btns">${[...hubs.promos.values()].map((p) => `<li><a class="league-btn" href="${esc(link(promoPath(p)))}"><span class="league-name">${esc(p.name)}</span><span class="league-sub">${esc(p.group)}${p.list.length ? ` · ${p.list.length} upcoming` : ''}</span></a></li>`).join('')}</ul>
</section>`;
}

// "More sports" buttons under the leagues: every other sport with upcoming signings (Soccer, Boxing,
// MMA, Wrestling, Golf…), most signings first, each to its /sports/<slug>/ page.
const LEAGUE_SPORTS = new Set(['football', 'baseball', 'basketball', 'hockey']);
function moreSportButtons(hubs) {
  const more = [...hubs.sports.values()]
    .filter((sp) => sp.list.length && !LEAGUE_SPORTS.has(sp.name.toLowerCase()))
    .sort((a, b) => b.list.length - a.list.length || a.name.localeCompare(b.name));
  if (!more.length) return '';
  return `<div class="section-head more-sports-head"><h2>More sports</h2></div>
  <ul class="league-btns">${more.map((sp) => `<li><a class="league-btn" href="${esc(link(sportPath(sp.name)))}"><span class="league-name">${esc(sp.name)}</span><span class="league-sub">${esc(plural(sp.list.length, 'signing'))}</span></a></li>`).join('')}</ul>`;
}

// /categories/sports/<league>/: every current team in the league, plus former team names we know.
// eBay Partner Network Smart Placement banners on league pages (affiliate: labelled on the page and in the privacy policy).
// One banner per league, set up in EPN > Tools > Smart Placements: 300x250, keywords "<League> autograph signed",
// category Autographs-Original > <league>, "back up my keywords with category results" on; each league has its own campaign.
// Category pages use the same card: key = category name, with their own campaigns and shop titles below.
const LEAGUE_EBAY = {
  NFL: 'fff6cb8c2cd63c66f9f1d7c3', // campaign NFL Events 5339249901
  MLB: 'fff6d0c20efb3159606cb5ff', // campaign MLB Events 5339250072
  NBA: 'fff6d120c9a45822dd175067', // campaign NBA Events 5339250074
  NHL: 'fff6d16deb198c627b8f811d', // campaign NHL Events 5339250075
  WNBA: '001e0da2e89c396463d11100', // campaign WNBA Events 5339282141, "WNBA autograph signed", Autographs-Original > Basketball-WNBA
  Entertainment: 'fff70db9eb198c627b8f811f', // campaign Entertainment Events 5339250312, "celebrity autograph signed", Entertainment Memorabilia > Autographs-Original
  Musicians: 'fff70e012cd63c66f9f1d7c5', // campaign Musicians Events 5339250313, "signed album autograph", Music Memorabilia
  Authors: 'fff70e47289aa126f8cfda23', // campaign Authors Events 5339250314, "signed book author", Books & Magazines > Books
  Artists: 'fff70e8e2cd63c66f9f1d7c6', // campaign Artists Events 5339250315, "signed comic book", Collectibles > Comic Books & Memorabilia
};
const EBAY_SHOP_TITLE = {
  Entertainment: 'Shop Celebrity Autographs',
  Musicians: 'Shop Music Autographs',
  Authors: 'Shop Signed Books',
  Artists: 'Shop Signed Comics & Art',
};
// The eBay banner as a card in the signings grid, in the 4:3 photo box. eBay's 300x250 layout is a scrolling list
// with a row every 100px, so the box is cut to 236px (exactly two rows), then scaled down to fit narrow cards
// (never up). The ID must be on the <ins> before epn-smart-tools.js runs, so the card's script loads it.
function shopCard(lg) {
  return `<div class="card card-ad card-ebay" aria-label="Sponsored: ${esc(EBAY_SHOP_TITLE[lg.key] || `Shop ${lg.name} Autographs`)} on eBay">
  <div class="card-photo ad-box ebay-box"><div class="ebay-fit" style="width:300px;height:236px;overflow:hidden"><ins class="epn-placement" data-config-id="${esc(LEAGUE_EBAY[lg.key])}" style="display:block;width:300px;height:250px"></ins></div></div>
  <div class="card-body"><div class="eyebrow">Sponsored · eBay</div><h3>${esc(EBAY_SHOP_TITLE[lg.key] || `Shop ${lg.name} Autographs`)}</h3><p class="shop-note">Affiliate links: we may earn a commission, at no extra cost to you.</p></div>
  <div class="card-foot"><span class="mono">Live listings</span><span class="price">Browse on eBay ${ICON.arrow}</span></div>
  <script>(function(){var c=document.currentScript.parentNode,b=c.querySelector('.ebay-box'),f=c.querySelector('.ebay-fit');function fit(){f.style.setProperty('--ebay-scale',Math.min(1,b.clientWidth/300,b.clientHeight/236));}fit();if(window.ResizeObserver)new ResizeObserver(fit).observe(b);else addEventListener('resize',fit);if(!window.ahEpn){window.ahEpn=1;var s=document.createElement('script');s.async=true;s.src='https://epnt.ebay.com/static/epn-smart-tools.js';document.head.appendChild(s);}})();</script>
</div>`;
}
// Ad spots in a hub grid: the league's eBay card in spot 3 (or last, on a short list); AdSense in 8, 20, 32…
function hubAd(k) {
  return ADS_ON ? adCard(eventsAdSlot(k)) : '';
}

function leaguePage(lg, hubs) {
  const list = leagueList(lg, hubs);
  const n = list.length;
  const current = lg.teams.map((name) => hubs.teams.get(slugify(name))).filter(Boolean);
  const former = [...hubs.teams.values()].filter((t) => t.league === lg.key && !lg.teams.includes(t.name) && (t.list.length || t.past.length || t.signers.size)).sort(byName);
  const others = LEAGUES.filter((x) => x !== lg);
  return hubPage({
    pathname: leaguePath(lg),
    trail: [['Home', '/'], ['Sports', categoryPath('Sports')], [lg.name, leaguePath(lg)]],
    eyebrow: `${lg.name} · Team signings`,
    h1: `${lg.name} Autograph Signings by Team`,
    lede: `Pick a team to see autograph signings with its current and former players.${n ? ` ${esc(plural(n, 'signing'))} with ${esc(lg.name)} players right now.${esc(nextLine(list))}` : ''} <a href="${esc(link(categoryPath('Sports')))}">All sports</a> · ${others.map((x) => `<a href="${esc(link(leaguePath(x)))}">${esc(x.name)}</a>`).join(' · ')}`,
    teams: current,
    adsFor: lg,
    list,
    sections: [{ title: `All ${lg.name} team pages`, items: current, path: (t) => teamPath(t.slug) }, { title: 'Former team names', items: former, path: (t) => teamPath(t.slug) }],
    title: `${lg.name} Autograph Signings by Team`,
    description: `${lg.name} autograph signings for all ${lg.teams.length} teams${n ? `: ${n} upcoming` : ''}. Pick your team to see signings with current and former players, with dates, prices and order deadlines.`,
  });
}

// ---------- Wrestling and MMA promotions (/categories/sports/<wwe|aew|tna|ufc|pfl|one>/) ----------
// Current and former roster both count (from Wikipedia categories; see promotions.mjs).
const promoPath = (p) => `/categories/sports/${p.slug}/`;
function promoPage(p, hubs) {
  const n = p.list.length;
  const people = [...p.signers].sort(byName);
  const others = [...hubs.promos.values()].filter((x) => x !== p);
  const who = p.group === 'MMA' ? 'fighters' : 'wrestlers';
  return hubPage({
    indexed: true,
    pathname: promoPath(p),
    trail: [['Home', '/'], ['Sports', categoryPath('Sports')], [p.name, promoPath(p)]],
    eyebrow: `${p.group} · ${p.long}`,
    h1: `${p.name} Autograph Signings`,
    lede: (n
      ? `${esc(plural(n, 'signing'))} with current and former ${esc(p.name)} ${who} (${esc(typeMix(p.list))}).${esc(nextLine(p.list))}`
      : `No signings with current or former ${esc(p.name)} ${who} are listed right now.`)
      + ` <a href="${esc(link(categoryPath('Sports')))}">All sports</a> · ${others.map((x) => `<a href="${esc(link(promoPath(x)))}">${esc(x.name)}</a>`).join(' · ')}`,
    favorite: null,
    adsFor: { key: p.key, name: p.name },
    list: p.list,
    past: p.past,
    pastLimit: 5,
    pastTitle: `Last ${Math.min(5, p.past.length)} ${p.name} signing${Math.min(5, p.past.length) === 1 ? '' : 's'}`,
    sections: [{ title: `${p.name} ${who}`, items: people, path: (o) => signerPath(o.slug) }],
    title: `${p.name} Autograph Signings${n ? ` (${n} upcoming)` : ''}`,
    description: n
      ? `Upcoming autograph signings with current and former ${p.name} ${who}: ${people.filter((x) => x.list.length).slice(0, 4).map((x) => x.name).join(', ')}. Dates, prices and order deadlines.`
      : `Autograph signings with current and former ${p.name} ${who}, with dates, prices and order deadlines.`,
  });
}

// ---------- College teams (/colleges/, /colleges/<slug>/) ----------
// Anyone tied to the school on Wikipedia counts: former players, coaches and famous alumni (actors too).
const collegePath = (slug) => `/colleges/${slug}/`;
function collegeList(hubs) {
  const seen = new Set();
  const out = [];
  for (const c of hubs.colleges.values()) for (const s of c.list) if (!seen.has(s)) { seen.add(s); out.push(s); }
  return out.sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.id - b.id);
}
function collegeChips(hubs) {
  return CONFERENCES.map((cf) => ({ title: `${cf} schools`, items: [...hubs.colleges.values()].filter((c) => c.conf === cf).sort(byName), path: (c) => collegePath(c.slug) }));
}
function collegesIndexPage(hubs) {
  const list = collegeList(hubs);
  const n = list.length;
  return hubPage({
    indexed: true,
    pathname: '/colleges/',
    trail: [['Home', '/'], ['Sports', categoryPath('Sports')], ['College', '/colleges/']],
    eyebrow: 'College · Team signings',
    h1: 'College Autograph Signings by School',
    lede: `Autograph signings with former players, coaches and famous alumni of ${COLLEGES.length} SEC, Big Ten, Big 12, ACC, Big East and Pac-12 schools.${n ? ` ${esc(plural(n, 'signing'))} right now.${esc(nextLine(list))}` : ''} Pick your school below. <a href="${esc(link(categoryPath('Sports')))}">All sports</a> · ${LEAGUES.map((x) => `<a href="${esc(link(leaguePath(x)))}">${esc(x.name)}</a>`).join(' · ')}`,
    adsFor: { key: 'College', name: 'College' },
    list,
    sections: collegeChips(hubs),
    title: 'College Autograph Signings by School (SEC, Big Ten, Big 12, ACC, Big East, Pac-12)',
    description: `Autograph signings with former players and alumni of ${COLLEGES.length} college programs: Alabama, Ohio State, Texas, Michigan, UConn, Boise State and more. Dates, prices and order deadlines.`,
  });
}
function collegePage(c, hubs) {
  const n = c.list.length;
  const people = [...c.signers].sort(byName);
  const sameConf = [...hubs.colleges.values()].filter((x) => x.conf === c.conf && x !== c).sort(byName);
  return hubPage({
    indexed: true,
    pathname: collegePath(c.slug),
    trail: [['Home', '/'], ['Sports', categoryPath('Sports')], ['College', '/colleges/'], [c.name, collegePath(c.slug)]],
    eyebrow: `${c.conf} · College signings`,
    h1: `${c.name} Autograph Signings`,
    lede: (n
      ? `${esc(plural(n, 'signing'))} with former ${esc(c.name)} players, coaches and ${esc(c.schools[0])} alumni (${esc(typeMix(c.list))}).${esc(nextLine(c.list))}`
      : `No signings with former ${esc(c.name)} players or ${esc(c.schools[0])} alumni are listed right now.`) + ` <a href="${esc(link('/colleges/'))}">All college teams</a>`,
    // No alert button yet: the alert emails match favorites by signer or pro team, not by school.
    adsFor: { key: 'College', name: 'College' },
    list: c.list,
    past: c.past,
    pastLimit: 5,
    pastTitle: `Last ${Math.min(5, c.past.length)} ${c.name} signing${Math.min(5, c.past.length) === 1 ? '' : 's'}`,
    sections: [
      { title: `${c.name} signers`, items: people, path: (o) => signerPath(o.slug) },
      { title: `More ${c.conf} schools`, items: sameConf, path: (x) => collegePath(x.slug) },
    ],
    title: `${c.name} Autograph Signings${n ? ` (${n} upcoming)` : ''}`,
    description: n
      ? `Upcoming autograph signings with former ${c.name} players and alumni: ${people.filter((p) => p.list.length).slice(0, 4).map((p) => p.name).join(', ')}. Dates, prices and order deadlines.`
      : `Get an email when a former ${c.name} player or ${c.schools[0]} alum has an autograph signing.`,
  });
}

// /teams/<slug>/archive/: every past signing with the team's current and former players.
function teamArchivePage(t) {
  const lg = LEAGUES.find((x) => x.key === t.league);
  const base = lg ? [['Home', '/'], ['Sports', categoryPath('Sports')], [lg.name, leaguePath(lg)]] : [['Home', '/'], ['Teams', '/teams/']];
  return archivePage(t.past, {
    pathname: teamArchivePath(t.slug),
    trail: [...base, [t.name, teamPath(t.slug)], ['Past signings', teamArchivePath(t.slug)]],
    eyebrow: `${t.name} · Signing archive`,
    h1: `Past ${t.name} Autograph Signings`,
    lede: `Every autograph signing with current and former ${esc(t.name)} players that we've listed, newest first. <a href="${esc(link(teamPath(t.slug)))}">See upcoming ${esc(t.name)} signings</a> or <a href="${esc(link(`/signup/?fav=${encodeURIComponent(t.name)}`))}">get ${esc(t.name)} signing alerts</a>.`,
    title: `Past ${t.name} Autograph Signings`,
    what: `${t.name} autograph signings`,
    noindex: t.past.length ? false : 'follow',
  });
}

function teamPage(t) {
  const n = t.list.length;
  const people = [...t.signers].sort(byName);
  const lg = LEAGUES.find((x) => x.key === t.league);
  return hubPage({
    // Every team page is indexed, even with no signings yet (evergreen "<Team> autograph signings" pages).
    indexed: true,
    pathname: teamPath(t.slug),
    trail: lg
      ? [['Home', '/'], ['Sports', categoryPath('Sports')], [lg.name, leaguePath(lg)], [t.name, teamPath(t.slug)]]
      : [['Home', '/'], ['Teams', '/teams/'], [t.name, teamPath(t.slug)]],
    eyebrow: [lg?.name || t.sport, 'Team signings'].filter(Boolean).join(' · '),
    h1: `${t.name} Autograph Signings`,
    lede: n
      ? `${esc(plural(n, 'signing'))} with current and former ${esc(t.name)} players (${esc(typeMix(t.list))}).${esc(nextLine(t.list))}`
      : `No signings with ${esc(t.name)} players are listed right now.`,
    favorite: t.name,
    alertText: `Get ${t.name} signing alerts`,
    list: t.list,
    past: t.past,
    pastLimit: 5,
    pastTitle: `Last ${Math.min(5, t.past.length)} ${t.name} signing${Math.min(5, t.past.length) === 1 ? '' : 's'}`,
    pastMore: { path: teamArchivePath(t.slug), label: `All ${t.past.length} past ${t.name} signings` },
    sections: [{ title: `${t.name} signers`, items: people, path: (o) => signerPath(o.slug) }],
    title: `${t.name} Autograph Signings${n ? ` (${n} upcoming)` : ''}`,
    description: n
      ? `Upcoming autograph signings with current and former ${t.name} players: ${people.filter((p) => p.list.length).slice(0, 4).map((p) => p.name).join(', ')}. Dates, prices and order deadlines.`
      : `Get an email when a current or former ${t.name} player has an autograph signing.`,
  });
}

function sportPage(sp) {
  const n = sp.list.length;
  const people = [...sp.signers].filter((h) => h.list.length).sort(byName);
  const teams = [...sp.teams].filter((t) => t.list.length).sort(byName);
  return hubPage({
    pathname: sportPath(sp.name),
    trail: [['Home', '/'], ['All signings', '/events/'], [sp.name, sportPath(sp.name)]],
    eyebrow: 'Browse by sport',
    h1: `${sp.name} autograph signings`,
    lede: n ? `${esc(plural(n, sp.name.toLowerCase() + ' signing'))} (${esc(typeMix(sp.list))}), soonest first.` : `No ${esc(sp.name.toLowerCase())} signings are listed right now.`,
    list: sp.list,
    sections: [
      { title: 'Signers', items: people, path: (o) => signerPath(o.slug) },
      { title: 'Teams', items: teams, path: (t) => teamPath(t.slug) },
    ],
    title: `${sp.name} Autograph Signings ${THIS_YEAR}`,
    description: `${n} upcoming ${sp.name.toLowerCase()} autograph signings and meet & greets${people.length ? ` with ${people.slice(0, 3).map((p) => p.name).join(', ')} and more` : ''}. Dates, prices and order deadlines.`,
  });
}

function statePage(st, allStates, mailIn) {
  const n = st.list.length;
  const people = [...st.signers].filter((h) => h.list.length).sort(byName);
  const cities = [...new Set(st.list.map((s) => s.city).filter(Boolean))].sort();
  const others = [...allStates.values()].filter((o) => o !== st && o.list.length).sort(byName);
  const mailLine = mailIn
    ? ` Can't get there? <a href="${esc(link('/events/?type=mail-in'))}">${esc(String(mailIn))} mail-in signing${mailIn === 1 ? '' : 's'}</a> take orders from anywhere.`
    : '';
  return hubPage({
    pathname: statePath(st.code),
    trail: [['Home', '/'], ['Signings by state', '/states/'], [st.name, statePath(st.code)]],
    eyebrow: 'Signings by state',
    h1: `Autograph signings in ${st.name}`,
    lede: (n
      ? `${esc(plural(n, 'autograph signing'))} in ${esc(st.name)} (${esc(typeMix(st.list))}).${esc(nextLine(st.list))}${cities.length > 1 ? ` Signings are in ${esc(joinNames(cities))}.` : ''}`
      : `No autograph signings in ${esc(st.name)} are listed right now.`) + mailLine,
    list: st.list,
    past: st.past,
    sections: [
      { title: `Signers in ${st.name}`, items: people, path: (o) => signerPath(o.slug) },
      { title: 'Other states', items: others, jump: true },
    ],
    title: `Autograph Signings in ${st.name} ${THIS_YEAR}${n ? ` (${n} upcoming)` : ''}`,
    description: n
      ? `Upcoming autograph signings and meet & greets in ${st.name}${cities.length ? ` (${cities.slice(0, 3).join(', ')})` : ''}${people.length ? ` with ${people.slice(0, 3).map((p) => p.name).join(', ')}` : ''}. Dates, times, venues and prices.`
      : `Autograph signings and meet & greets in ${st.name}. Get dates, venues and prices as soon as they are announced.`,
  });
}

function statesIndexPage(states) {
  const live = [...states.values()].filter((st) => st.list.length).sort(byName);
  const rest = [...states.values()].filter((st) => !st.list.length).sort(byName);
  const trail = [['Home', '/'], ['Signings by state', '/states/']];
  const body = `
${crumbsNav(trail)}
<section class="page-head">
  <div class="eyebrow accent">Signings by state</div>
  <h1>Autograph signings by state</h1>
  <p class="lede">In-person signings and meet &amp; greets, grouped by state. Numbers show upcoming signings. Mail-in signings take orders from anywhere: <a href="${esc(link('/events/?type=mail-in'))}">see them all</a>.</p>
</section>
<section class="band band-tight dir-group">
  ${live.length ? chipList(live, (o) => statePath(o.code)) : '<p>No in-person signings are listed right now.</p>'}
</section>
${rest.length ? `<section class="band band-tight dir-group">
  <h2 class="dir-h">Past signings only</h2>
  ${chipList(rest, (o) => statePath(o.code))}
</section>` : ''}`;
  return page({
    title: 'Autograph Signings by State',
    description: `Upcoming in-person autograph signings and meet & greets by state${live.length ? `: ${live.map((st) => st.name).join(', ')}` : ''}.`,
    pathname: '/states/',
    body,
    ld: [breadcrumbLd(trail)],
  });
}

// A–Z lists of every signer and team, grouped by sport, so every hub page is linked from somewhere.
function directoryPage({ pathname, eyebrow, h1, lede, items, path: pathFor, title, description }) {
  const groups = new Map();
  for (const h of [...items].sort(byName)) {
    const k = h.sport || 'Other';
    groups.set(k, [...(groups.get(k) || []), h]);
  }
  const order = [...groups.keys()].sort((a, b) => (a === 'Other') - (b === 'Other') || a.localeCompare(b));
  const body = `
${crumbsNav([['Home', '/'], [h1, pathname]])}
<section class="page-head">
  <div class="eyebrow accent">${esc(eyebrow)}</div>
  <h1>${esc(h1)}</h1>
  <p class="lede">${esc(lede)}</p>
</section>
${order.map((k) => `<section class="band band-tight dir-group">
  <h2 class="dir-h">${esc(k)}</h2>
  ${chipList(groups.get(k), pathFor)}
</section>`).join('\n')}`;
  return page({ title, description, pathname, body, ld: [breadcrumbLd([['Home', '/'], [h1, pathname]])] });
}

// ---------- Show Calendar: big comic cons and card shows (shows.mjs groups them) ----------

function showDates(sh) {
  if (sh.start === sh.end) return fmt(sh.start, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });
  const sameMonth = sh.start.slice(0, 7) === sh.end.slice(0, 7);
  return `${fmt(sh.start, { month: 'short', day: 'numeric' })}–${fmt(sh.end, sameMonth ? { day: 'numeric' } : { month: 'short', day: 'numeric' })}, ${sh.end.slice(0, 4)}`;
}

function showCard(sh) {
  const top = sh.guests.slice(0, 4).join(', ');
  return `<a class="show-card" href="${esc(link(`/shows/${sh.slug}/`))}" data-kind="${esc(sh.kind)}" data-state="${esc(sh.state || '')}">
  <span class="show-kind kind-${slugify(sh.kind)}">${esc(sh.kind)}</span>
  <h3>${esc(sh.name)}</h3>
  <p class="mono">${esc(showDates(sh))}</p>
  <p class="where">${ICON.pin}<span>${esc([sh.venue?.split(',')[0], sh.place].filter(Boolean).join(' · '))}</span></p>
  <p class="small muted">${sh.guests.length} guests: ${esc(top)}${sh.guests.length > 4 ? '…' : ''}</p>
</a>`;
}

// One month grid; each show is a chip on every day it runs.
function monthGrid(key, shows) {
  const [y, m] = key.split('-').map(Number);
  const first = new Date(Date.UTC(y, m - 1, 1));
  const days = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const cells = [];
  for (let i = 0; i < first.getUTCDay(); i++) cells.push('<div class="cal-day cal-empty"></div>');
  for (let d = 1; d <= days; d++) {
    const iso = `${key}-${String(d).padStart(2, '0')}`;
    const on = shows.filter((sh) => sh.start <= iso && sh.end >= iso);
    cells.push(`<div class="cal-day${iso === TODAY ? ' cal-today' : ''}${on.length ? ' has-shows' : ''}"><span class="cal-num">${d}</span>${on.map((sh) => `<a class="cal-chip kind-${slugify(sh.kind)}" data-kind="${esc(sh.kind)}" data-state="${esc(sh.state || '')}" href="${esc(link(`/shows/${sh.slug}/`))}" title="${esc(`${sh.name} · ${sh.place}`)}">${esc(sh.name)}<small>${esc(sh.state || '')}</small></a>`).join('')}</div>`);
  }
  return `<div class="cal-grid">${['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}${cells.join('')}</div>`;
}

function showsPage(shows) {
  const months = new Map();
  for (const sh of shows) {
    // A show appears in every month it touches.
    for (const k of new Set([sh.start.slice(0, 7), sh.end.slice(0, 7)])) months.set(k, [...(months.get(k) || []), sh]);
  }
  const keys = [...months.keys()].sort();
  const monthName = (k) => fmt(`${k}-01`, { month: 'long', year: 'numeric' });
  const states = [...new Set(shows.map((sh) => sh.state).filter(Boolean))].sort();
  const trail = [['Home', '/'], ['Show Calendar', '/shows/']];
  const body = `
${crumbsNav(trail)}
<section class="page-head">
  <div class="eyebrow accent">Comic cons &amp; card shows</div>
  <h1>Show Calendar</h1>
  <p class="lede">The big multi-guest shows on our radar — comic cons, fan expos and sports card shows with ${MIN_GUESTS}+ signing guests. Pick a show to see every guest and their autograph prices.</p>
</section>
<section class="band band-tight shows-tools" data-shows>
  <div class="shows-filters">
    <div class="seg" role="group" aria-label="Show type">
      <button type="button" class="is-on" data-kind-pick="">All shows <span class="muted">${shows.length}</span></button>
      <button type="button" data-kind-pick="Comic Con">Comic Cons <span class="muted">${shows.filter((s) => s.kind === 'Comic Con').length}</span></button>
      <button type="button" data-kind-pick="Card Show">Card Shows <span class="muted">${shows.filter((s) => s.kind === 'Card Show').length}</span></button>
    </div>
    <label class="shows-state">State <select data-state-pick><option value="">All states</option>${states.map((st) => `<option value="${esc(st)}">${esc(st)}</option>`).join('')}</select></label>
    <div class="seg" role="group" aria-label="View">
      <button type="button" class="is-on" data-view="cal">Calendar</button>
      <button type="button" data-view="list">List</button>
    </div>
  </div>
  ${keys.length ? `<div class="cal" data-cal>
    <div class="cal-head"><button type="button" class="btn btn-sm" data-cal-prev aria-label="Previous month">‹</button><h2 data-cal-title>${esc(monthName(keys[0]))}</h2><button type="button" class="btn btn-sm cal-next" data-cal-next>${keys[1] ? `To ${esc(monthName(keys[1]))}` : 'Next'} ›</button></div>
    ${keys.map((k, i) => `<div class="cal-month" data-month="${k}" data-title="${esc(monthName(k))}"${i ? ' hidden' : ''}>${monthGrid(k, months.get(k))}</div>`).join('\n')}
  </div>` : ''}
  <div class="shows-list" data-list hidden>
    ${keys.filter((k) => months.get(k).some((sh) => sh.start.slice(0, 7) === k)).map((k) => `<div class="shows-month"><div class="section-head"><h2>${esc(monthName(k))}</h2></div><div class="show-grid">${months.get(k).filter((sh) => sh.start.slice(0, 7) === k).map(showCard).join('\n')}</div></div>`).join('\n')}
  </div>
  ${shows.length ? '' : '<p class="empty">No big shows listed right now. Check back soon.</p>'}
  <p class="empty" data-shows-none hidden>No shows match those filters.</p>
</section>
<script>
(function(){var r=document.querySelector('[data-shows]');if(!r)return;var kind='',st='',ms=[].slice.call(r.querySelectorAll('.cal-month')),i=0,t=r.querySelector('[data-cal-title]');
function apply(){var n=0;r.querySelectorAll('.cal-chip,.show-card').forEach(function(e){var ok=(!kind||e.dataset.kind===kind)&&(!st||e.dataset.state===st);e.hidden=!ok;if(ok&&e.classList.contains('show-card'))n++});
r.querySelectorAll('.shows-month').forEach(function(m){m.hidden=!m.querySelector('.show-card:not([hidden])')});r.querySelector('[data-shows-none]').hidden=n>0}
function show(j){if(!ms.length)return;i=Math.max(0,Math.min(ms.length-1,j));ms.forEach(function(m,k){m.hidden=k!==i});t.textContent=ms[i].dataset.title;r.querySelector('[data-cal-prev]').disabled=i===0;var nb=r.querySelector('[data-cal-next]');nb.disabled=i===ms.length-1;nb.textContent=(ms[i+1]?'To '+ms[i+1].dataset.title:'Next')+' \u203a'}
r.addEventListener('click',function(e){var b=e.target.closest('button');if(!b)return;
if(b.hasAttribute('data-kind-pick')){kind=b.dataset.kindPick;b.parentNode.querySelectorAll('button').forEach(function(x){x.classList.toggle('is-on',x===b)});apply()}
else if(b.hasAttribute('data-view')){var cal=b.dataset.view==='cal';b.parentNode.querySelectorAll('button').forEach(function(x){x.classList.toggle('is-on',x===b)});var c=r.querySelector('[data-cal]');if(c)c.hidden=!cal;r.querySelector('[data-list]').hidden=cal}
else if(b.hasAttribute('data-cal-prev'))show(i-1);else if(b.hasAttribute('data-cal-next'))show(i+1)});
r.querySelector('[data-state-pick]').addEventListener('change',function(e){st=e.target.value;apply()});show(0);if(matchMedia('(max-width:700px)').matches){var lb=r.querySelector('[data-view=list]');if(lb)lb.click()}})();
</script>`;
  return page({
    title: 'Comic Con & Card Show Calendar',
    description: `Calendar of ${shows.length} upcoming comic cons, fan expos and sports card shows with autograph guests${shows[0] ? `, including ${shows.slice(0, 3).map((s) => s.name).join(', ')}` : ''}.`,
    pathname: '/shows/',
    body,
    ld: [breadcrumbLd(trail)],
  });
}

function showPage(sh) {
  const trail = [['Home', '/'], ['Show Calendar', '/shows/'], [sh.name, `/shows/${sh.slug}/`]];
  const body = `
${crumbsNav(trail)}
<section class="page-head">
  <div class="eyebrow accent">${esc(sh.kind)}</div>
  <h1>${esc(sh.name)}</h1>
  <p class="lede"><strong>${esc(showDates(sh))}</strong> · ${esc([sh.venue, sh.place].filter(Boolean).join(', '))}</p>
  <p class="muted">${sh.guests.length} autograph guests listed so far.${sh.url ? ` <a href="${esc(sh.url)}" rel="noopener" target="_blank">Official site ${ICON.arrow}</a>` : ''}</p>
</section>
<section class="band band-tight">
  <div class="section-head"><h2>Signing guests</h2><a class="more" href="${esc(link('/shows/'))}">All shows ${ICON.arrow}</a></div>
  <div class="grid">${[...sh.signings].sort((a, b) => a.name.localeCompare(b.name)).map(card).join('\n')}</div>
</section>`;
  const [streetName] = (sh.venue || '').split(',');
  return page({
    title: `${sh.name} Autograph Guests & Prices`,
    description: `${sh.name} (${showDates(sh)}, ${sh.place}): ${sh.guests.length} autograph guests including ${sh.guests.slice(0, 4).join(', ')}.`,
    pathname: `/shows/${sh.slug}/`,
    body,
    image: sh.photo?.url || null,
    ld: [breadcrumbLd(trail), {
      '@context': 'https://schema.org', '@type': 'Event', name: sh.name, startDate: sh.start, endDate: sh.end,
      eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode', eventStatus: 'https://schema.org/EventScheduled',
      location: { '@type': 'Place', name: streetName || sh.place, address: { '@type': 'PostalAddress', addressLocality: sh.city, addressRegion: sh.state || undefined, addressCountry: 'US' } },
      performer: sh.guests.slice(0, 20).map((n) => ({ '@type': 'Person', name: n })),
      url: abs(`/shows/${sh.slug}/`),
    }],
  });
}

// ---------- build ----------

async function put(rel, content) {
  const file = path.join(OUT, rel);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, content);
}

// A merged copy's old address: sends people and search engines on to the listing that was kept.
const forwardPage = (to) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Moved | ${SITE_NAME}</title><link rel="canonical" href="${esc(abs(to))}"><meta http-equiv="refresh" content="0; url=${esc(link(to))}"></head><body><p>This signing moved: <a href="${esc(link(to))}">see it here</a>.</p></body></html>`;

async function main() {
  const [rows, athletes, schools] = await Promise.all([loadSignings(), loadAthletes(), loadSchools()]);
  // Never publish an empty site: if the database hands back nothing (a wrong key, or public
  // reads switched off before SUPABASE_READ_KEY was set), stop and keep the last good copy online.
  if (!rows.some((r) => r.status === 'published')) throw new Error('Supabase returned no published signings; not publishing an empty site. Check the SUPABASE_READ_KEY secret.');
  await writeBuildInfo(rows);
  MAJOR_TEAMS = majorTeams(athletes);
  dropWrongTeams(rows, athletes);
  const all = mergeCopies(rows.map((row) => shape(row, athletes)).filter((s) => s.sortDate));
  const sportyHosts = sportsHosts(all);
  for (const s of all) s.category = categoryOf(s, athletes, sportyHosts);
  // Best-known sport per signing: the listing's own, else the signer's from public.athletes.
  for (const s of all) s.sportKnown = (realSport(s.sport) ? s.sport : s.names.map((n) => (athletes.get(n.trim().toLowerCase()) || []).find((a) => realSport(a.sport))?.sport).find(Boolean) || '').toLowerCase();
  const list = all.filter((s) => !s.past).sort((a, b) => a.sortDate.localeCompare(b.sortDate) || a.id - b.id);
  // Signing Archives: newest first.
  const archive = all.filter((s) => s.past).sort((a, b) => b.sortDate.localeCompare(a.sortDate) || b.id - a.id);

  await rm(OUT, { recursive: true, force: true });
  await mkdir(OUT, { recursive: true });
  await cp(path.join(ROOT, 'assets'), path.join(OUT, 'assets'), { recursive: true });

  await pickEbayWords(all);
  rememberLastSigned(archive);
  await put('index.html', homePage(list));
  // The home page's "My favorites" cards, fetched by assets/myfeed.js only for logged-in members
  // (inlined they made the home page ~1 MB).
  await put('feed-cards.html', favoriteCards(list));
  await put('events/index.html', eventsPage(list));
  // Names for the favorites boxes (assets/suggest.js), fetched when someone starts typing.
  await put('fav-names.json', JSON.stringify({ popular: [...RARE_SIGNERS.map((r) => r.name), ...POPULAR_NAMES, 'Ken Griffey Sr.', ...LEAGUES.flatMap((lg) => lg.teams)], names: favOptions(list, athletes), current: LEAGUES.flatMap((lg) => lg.teams), teams: [...new Set([...LEAGUES.flatMap((lg) => lg.teams), ...[...athletes.values()].flat().flatMap((a) => a.teams.map((t) => t.team))])].filter(Boolean) }));
  await put('related.json', JSON.stringify(relatedIndex(all, athletes)));
  for (const s of list) {
    const { html, ics } = signingPage(s, list);
    await put(`signing/${s.slug}/index.html`, html);
    if (ics) await put(`signing/${s.slug}/event.ics`, ics);
    for (const c of s.copies) await put(`signing/${c.slug}/index.html`, forwardPage(`/signing/${s.slug}/`));
  }
  // Past signings keep their pages, so old links and search results still work.
  for (const s of archive) await put(`signing/${s.slug}/index.html`, signingPage(s, list).html);
  const shows = findShows(list, slugify);
  await put('shows/index.html', showsPage(shows));
  for (const sh of shows) await put(`shows/${sh.slug}/index.html`, showPage(sh));
  await put('archive/index.html', archivePage(archive));
  await put('about/index.html', aboutPage());
  await put('advertise/index.html', advertisePage());
  await put('contact/index.html', contactPage());
  await put('faq/index.html', faqPage());
  const articles = loadArticles();
  await put('articles/index.html', articlesIndexPage(articles));
  for (const a of articles) await put(`articles/${a.slug}/index.html`, articlePage(a));
  // Google Search Console ownership file (HTML file method). Keep it: removing it can lose Search Console access.
  await put('google9017fd775e03a772.html', 'google-site-verification: google9017fd775e03a772.html');
  await put('photo-credits/index.html', creditsPage([...list, ...archive]));
  const hubs = buildHubs(list, athletes, archive, schools);
  for (const h of hubs.signers.values()) await put(`autographs/${h.slug}/index.html`, signerPage(h));
  for (const t of hubs.teams.values()) {
    await put(`teams/${t.slug}/index.html`, teamPage(t));
    if (t.past.length) await put(`teams/${t.slug}/archive/index.html`, teamArchivePage(t));
  }
  for (const sp of hubs.sports.values()) await put(`sports/${sp.slug}/index.html`, sportPage(sp));
  for (const c of CATEGORIES) await put(`categories/${slugify(c)}/index.html`, categoryPage(c, list.filter((s) => s.category === c), hubs));
  for (const lg of LEAGUES) await put(`categories/sports/${slugify(lg.key)}/index.html`, leaguePage(lg, hubs));
  await put('colleges/index.html', collegesIndexPage(hubs));
  for (const p of hubs.promos.values()) await put(`categories/sports/${p.slug}/index.html`, promoPage(p, hubs));
  for (const c of hubs.colleges.values()) await put(`colleges/${c.slug}/index.html`, collegePage(c, hubs));
  const mailIn = list.filter((s) => s.mailIn).length;
  for (const st of hubs.states.values()) await put(`states/${st.slug}/index.html`, statePage(st, hubs.states, mailIn));
  await put('states/index.html', statesIndexPage(hubs.states));
  await put('autographs/index.html', directoryPage({
    pathname: '/autographs/',
    eyebrow: 'Signers A–Z',
    h1: 'Autograph signers',
    lede: 'Every athlete and celebrity we track. Numbers show upcoming signings; pick a name to see them or get an email when they sign.',
    items: [...hubs.signers.values()],
    path: (h) => signerPath(h.slug),
    title: 'Autograph Signers A–Z',
    description: `Upcoming autograph signings for ${hubs.signers.size} athletes and celebrities, from A to Z.`,
  }));
  await put('teams/index.html', directoryPage({
    pathname: '/teams/',
    eyebrow: 'Teams A–Z',
    h1: 'Signings by team',
    lede: 'Autograph signings with current and former players, grouped by team. Numbers show upcoming signings.',
    items: [...hubs.teams.values()],
    path: (t) => teamPath(t.slug),
    title: 'Autograph Signings by Team',
    description: `Autograph signings with current and former players from ${hubs.teams.size} pro teams.`,
  }));
  await put('add/index.html', addPage());
  await put('signup/index.html', signupPage(list, athletes));
  await put('account/index.html', accountPage(list, athletes));
  await put('privacy/index.html', privacyPage());
  await put('terms/index.html', termsPage());
  await put('admin/index.html', adminPage());
  await put('unsubscribe/index.html', unsubscribePage());
  await put('app/index.html', appPage());
  await put('reminder/index.html', reminderPage());
  await put('offline/index.html', offlinePage());
  await put('manifest.webmanifest', manifest());
  await put('sw.js', serviceWorker());
  await put('404.html', page({
    title: 'Page not found',
    description: 'That page is not here.',
    pathname: '/404',
    body: `<section class="page-head"><h1>That signing is over or moved</h1><p class="lede">Past signings come off the calendar. <a href="${esc(link('/events/'))}">See what is coming up.</a></p></section>`,
  }));
  // Search engines: a sitemap of every page, only once the site is meant to be indexed.
  // Only pages meant for search results: hub pages with no signings at all (upcoming or past) are left out.
  const live = (m) => [...m.values()].filter((h) => h.list.length || h.past?.length);
  // lastmod is the newest crawl update among the signings a page shows, so search engines
  // re-read the pages that changed. Pages that don't depend on signings get no lastmod
  // (a date that changes every hourly build would teach search engines to ignore it).
  const newest = (...lists) => lists.flat().reduce((m, s) => (s?.updated && (!m || s.updated > m) ? s.updated : m), null);
  const pages = [
    ['/', newest(list)], ['/events/', newest(list)], ['/shows/', newest(list)],
    ...shows.map((sh) => [`/shows/${sh.slug}/`, newest(sh.signings)]), ['/archive/', newest(archive)],
    ['/autographs/', newest(list)], ['/teams/', newest(list)], ['/states/', newest(list)],
    ...['/about/', '/advertise/', '/contact/', '/faq/', '/articles/', ...articles.map((a) => `/articles/${a.slug}/`), '/add/', '/signup/', '/app/', '/terms/', '/privacy/', '/photo-credits/'].map((p) => [p, null]),
    ...live(hubs.sports).map((sp) => [sportPath(sp.name), newest(sp.list)]),
    ...LEAGUES.map((lg) => [leaguePath(lg), newest(leagueList(lg, hubs))]),
    ['/colleges/', newest(collegeList(hubs))],
    ...[...hubs.promos.values()].map((p) => [promoPath(p), newest(p.list, p.past)]),
    ...[...hubs.colleges.values()].map((c) => [collegePath(c.slug), newest(c.list, c.past)]),
    ...CATEGORIES.map((c) => list.filter((s) => s.category === c)).filter((l) => l.length).map((l) => [categoryPath(l[0].category), newest(l)]),
    ...[...hubs.signers.values()].filter((h) => h.list.length || h.past.length || RARE_BY_SLUG.has(h.slug)).map((h) => [signerPath(h.slug), newest(h.list, h.past)]),
    ...[...hubs.teams.values()].map((t) => [teamPath(t.slug), newest(t.list, t.past)]),
    ...[...hubs.teams.values()].filter((t) => t.past.length).map((t) => [teamArchivePath(t.slug), newest(t.past)]),
    ...live(hubs.states).map((st) => [statePath(st.code), newest(st.list, st.past)]),
    ...list.map((s) => [`/signing/${s.slug}/`, s.updated]),
    ...archive.map((s) => [`/signing/${s.slug}/`, s.updated]),
  ];
  // Search engines and AI search indexers (ChatGPT search, Perplexity, Claude search, Google AI
  // Overviews) are welcome: they send visitors and cite the site (GEO). Crawlers that collect pages
  // to train AI models or resell data, and chatbots fetching a page for a user, are asked to stay
  // out (and refused by the .htaccess below). Google-Extended stays allowed on purpose (Gemini answers).
  await put('ads.txt', `google.com, ${ADSENSE_CLIENT.replace('ca-', '')}, DIRECT, f08c47fec0942fa0\n`);
  await put('robots.txt', NOINDEX ? 'User-agent: *\nDisallow: /\n' : [
    'User-agent: *',
    `Disallow: ${link('/admin/')}`,
    'Allow: /',
    '',
    '# AI training crawlers, bulk data collectors and chatbot page fetchers: not allowed.',
    ...[...AI_TRAINING_BOTS, ...AI_USER_FETCHERS].map((b) => `User-agent: ${b}`),
    'Disallow: /',
    '',
    `Sitemap: ${ORIGIN}${link('/sitemap.xml')}`,
    '',
  ].join('\n'));
  if (!NOINDEX) {
    await put(`${INDEXNOW_KEY}.txt`, INDEXNOW_KEY);
    await put('sitemap.xml', `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.map(([p, mod]) => `  <url><loc>${esc(ORIGIN + link(p))}</loc>${mod ? `<lastmod>${mod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`);
  }
  // Once the site lives at the domain root, the old /new preview folder sends people to the same page at the root.
  if (!BASE) await put('new/.htaccess', 'RedirectMatch 301 ^/new/?(.*)$ /$1\n');
  // Apache (Bluehost): serve our index.html ahead of any WordPress index.php,
  // use our 404 page, and stop a parent WordPress .htaccess from rewriting our URLs.
  await put('.htaccess', [
    'DirectoryIndex index.html',
    `ErrorDocument 404 ${BASE}/404.html`,
    'RewriteEngine On',
    '',
    '# Addresses from the old WordPress site, so saved links and search results still work.',
    `RedirectMatch 301 ^${BASE}/terms-conditions/?$ ${BASE}/terms/`,
    `RedirectMatch 301 ^${BASE}/privacy-policy/?$ ${BASE}/privacy/`,
    `RedirectMatch 301 ^${BASE}/my-account(/.*)?$ ${BASE}/account/`,
    `RedirectMatch 301 ^${BASE}/submit-an-appearance/?$ ${BASE}/add/`,
    `RedirectMatch 301 ^${BASE}/(type|browse)(/.*)?$ ${BASE}/events/`,
    '',
    '# Scrapers get 403: AI training crawlers (also asked to stay out in robots.txt), crawlers',
    '# known to ignore robots.txt, chatbot page fetchers and AI browsing agents, and scraping tools.',
    '# Search engines, AI search indexers and link previews are not on this list. robots.txt stays',
    '# readable to everyone.',
    `RewriteCond %{REQUEST_URI} !robots\\.txt$`,
    `RewriteCond %{HTTP_USER_AGENT} (${[...AI_TRAINING_BOTS, ...AI_USER_FETCHERS].map((b) => b.replace(/[.+]/g, '\\$&').replace(/ /g, '\\s')).join('|')}) [NC,OR]`,
    `RewriteCond %{HTTP:Signature-Agent} (${AI_SIGNED_AGENTS.map((b) => b.replace(/[.+]/g, '\\$&')).join('|')}) [NC]`,
    'RewriteRule ^ - [F,L]',
    '',
    '# Scraping tools get 403 everywhere but the home page, so site-ownership checkers (impact.com',
    '# and other affiliate networks, often plain HTTP libraries) can read its verification meta tags.',
    `RewriteCond %{REQUEST_URI} !robots\\.txt$`,
    `RewriteCond %{REQUEST_URI} !^${BASE}/(index\\.html)?$`,
    `RewriteCond %{HTTP_USER_AGENT} (${SCRAPER_TOOLS.map((b) => b.replace(/[.+]/g, '\\$&').replace(/ /g, '\\s')).join('|')}) [NC]`,
    'RewriteRule ^ - [F,L]',
    '',
    ...(BLOCKED_COUNTRIES.length ? [
      '# Visitors from blocked countries get 403. Cloudflare (in front of the site) sends the visitor\'s',
      '# country in the CF-IPCountry header. robots.txt stays readable.',
      `RewriteCond %{REQUEST_URI} !robots\\.txt$`,
      `RewriteCond %{HTTP:CF-IPCountry} ^(${BLOCKED_COUNTRIES.join('|')})$ [NC]`,
      'RewriteRule ^ - [F,L]',
      '',
    ] : []),
    '# One address: www.autographhero.com forwards to autographhero.com (same page). Bots refused',
    '# above get their 403 first; the bot rules apply to both names either way.',
    'RewriteCond %{HTTP_HOST} ^www\\.(.+)$ [NC]',
    'RewriteRule ^ https://%1%{REQUEST_URI} [R=301,L]',
    '',
    '# Pages change every hour, so the host\'s cache and browsers must check for a new copy',
    '# each time. Assets are fingerprinted (?v=...), so they can be kept. The app manifest and the',
    '# offline worker (sw.js) must also be re-checked, so installed apps pick up new versions.',
    'AddType application/manifest+json .webmanifest',
    '<IfModule mod_headers.c>',
    '  <FilesMatch "\\.(html|ics|txt|webmanifest)$">',
    '    Header set Cache-Control "no-cache, max-age=0, must-revalidate"',
    '    Header set X-Endurance-Cache-Level "0"',
    '  </FilesMatch>',
    '  <Files "sw.js">',
    '    Header set Cache-Control "no-cache, no-store, must-revalidate"',
    '    Header set X-Endurance-Cache-Level "0"',
    '  </Files>',
    '  <Files "feed-cards.html">',
    '    Header set X-Robots-Tag "noindex"',
    '  </Files>',
    '</IfModule>',
    '<IfModule mod_deflate.c>',
    '  AddOutputFilterByType DEFLATE text/html text/css application/javascript text/javascript application/json image/svg+xml application/manifest+json text/plain application/xml',
    '</IfModule>',
    '<IfModule mod_headers.c>',
    '  # Fingerprinted CSS/JS (?v=hash) can be kept a year; images and fonts a week.',
    '  <FilesMatch "\\.(css|js)$">',
    '    Header set Cache-Control "public, max-age=31536000, immutable"',
    '  </FilesMatch>',
    '  <FilesMatch "\\.(png|jpg|jpeg|webp|svg|ico|woff2?)$">',
    '    Header set Cache-Control "public, max-age=604800"',
    '  </FilesMatch>',
    '  <Files "sw.js">',
    '    Header set Cache-Control "no-cache, no-store, must-revalidate"',
    '  </Files>',
    '</IfModule>',
    '',
  ].join('\n'));

  console.log(`Built ${list.length} upcoming and ${archive.length} past signings (of ${rows.length} rows) into dist/`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
