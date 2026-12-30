// Show Calendar (/shows/): big multi-guest shows only — comic cons and sports card shows —
// built from the signings. A "show" is a group of in-person signings from the same source in
// the same city whose dates sit within a few days of each other, with at least MIN_GUESTS
// signers. One-off store, bookstore and library signings never reach that bar, and author
// signings are left out on purpose (owner: "I don't want 1 offs like book signings").

export const MIN_GUESTS = 5;
const GAP_DAYS = 4; // dates further apart than this start a new show
const BOOKISH = /book|librar|barnes|vroman|powell/i;

const dayNum = (d) => Math.round(Date.parse(`${d}T00:00:00Z`) / 86400000);

// "Yaya Han at Dragon Con 2027" -> "Dragon Con 2027"; "… at the Philly Show" -> "Philly Show".
function showNameOf(title) {
  const m = String(title || '').match(/\bat\s+(?:the\s+)?(.+)$/i);
  if (!m) return null;
  const n = m[1].replace(/\s*\(.*\)\s*$/, '').trim();
  return n.length >= 4 && n.length <= 70 ? n : null;
}

function mostCommon(values) {
  const c = new Map();
  for (const v of values) if (v) c.set(v, (c.get(v) || 0) + 1);
  return [...c.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || null;
}

export function findShows(list, slugify) {
  const groups = new Map();
  for (const s of list) {
    if (s.past || !s.inPerson || !s.eventDate || !s.city || s.rumor) continue;
    if (s.category === 'Authors' || BOOKISH.test(s.venue || '')) continue;
    const key = [s.sourceId ?? s.host, s.city.toLowerCase(), s.state || ''].join('|');
    groups.set(key, [...(groups.get(key) || []), s]);
  }
  const shows = [];
  for (const items of groups.values()) {
    items.sort((a, b) => a.eventDate.localeCompare(b.eventDate));
    let run = [];
    const flush = () => {
      const names = new Set(run.flatMap((s) => s.names.length ? s.names : [s.name]));
      if (names.size >= MIN_GUESTS) shows.push(makeShow(run, names, slugify));
      run = [];
    };
    for (const s of items) {
      if (run.length && dayNum(s.eventDate) - dayNum(run[run.length - 1].eventDate) > GAP_DAYS) flush();
      run.push(s);
    }
    flush();
  }
  // Unique slugs.
  const seen = new Map();
  for (const sh of shows.sort((a, b) => a.start.localeCompare(b.start) || a.name.localeCompare(b.name))) {
    const n = (seen.get(sh.slug) || 0) + 1;
    seen.set(sh.slug, n);
    if (n > 1) sh.slug += `-${n}`;
  }
  return shows;
}

function makeShow(run, names, slugify) {
  const city = run[0].city, state = run[0].state;
  const venue = mostCommon(run.map((s) => s.venue));
  const named = mostCommon(run.map((s) => showNameOf(s.title)));
  const sports = run.filter((s) => s.category === 'Sports').length;
  const kind = /\b(con|comic|anime|expo|fan|matsuri|trek|monster)/i.test(named || '') && !/sport|card|collector|hobby/i.test(named || '')
    ? 'Comic Con'
    : /sport|card|collector|hobby|memorabilia/i.test(named || '') || sports * 2 >= run.length ? 'Card Show' : 'Comic Con';
  const name = named || `${city} ${kind}`;
  // The full run of the show, from the date text (a guest's own event_date is often just the first day).
  const start = run.map((s) => s.showStart || s.eventDate).sort()[0];
  const end = run.map((s) => s.showEnd || s.eventDate).sort().at(-1);
  const guests = [...names];
  return {
    name, kind, city, state, venue, start, end,
    place: [city, state].filter(Boolean).join(', '),
    guests,
    signings: run,
    photo: run.find((s) => s.photo)?.photo || null,
    slug: slugify(`${name} ${/\b20\d\d\b/.test(name) ? '' : start.slice(0, 4)} ${name.toLowerCase().includes(city.toLowerCase()) ? '' : city}`.replace(/\s+/g, ' ')) || `show-${run[0].id}`,
    url: mostCommon(run.map((s) => s.listingUrl)),
  };
}
