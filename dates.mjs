// Multi-day shows: the crawl stores only one event_date (usually the first day) and keeps the full
// range as text ("January 8-10, 2027", "Sep. 2 – Sep. 6, 2027", "July 29-August 1, 2027").
// dateRange() reads that text; only ranges of 2–10 days that contain event_date count.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const RE = /\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*(?:-|–|—|to|through)\s*(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+)?(\d{1,2})(?:st|nd|rd|th)?(?:,?\s*(20\d\d))?(?![\d:])/i;
const iso = (y, m, d) => {
  const t = new Date(Date.UTC(y, m, d));
  return t.getUTCMonth() === m && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};

export function dateRange(text, eventDate) {
  const m = eventDate && RE.exec(String(text || ''));
  if (!m) return null;
  const m1 = MONTHS.indexOf(m[1].toLowerCase());
  const m2 = m[3] ? MONTHS.indexOf(m[3].toLowerCase()) : m1;
  const y2 = m[5] ? Number(m[5]) : Number(eventDate.slice(0, 4)) + (m2 < m1 && Number(eventDate.slice(5, 7)) - 1 === m1 ? 1 : 0);
  const start = iso(m2 < m1 ? y2 - 1 : y2, m1, Number(m[2])), end = iso(y2, m2, Number(m[4]));
  if (!start || !end) return null;
  const days = (Date.parse(end) - Date.parse(start)) / 86400000;
  if (days < 1 || days > 9 || eventDate < start || eventDate > end) return null;
  return { start, end };
}

// The last day this guest signs. Text naming weekdays in brackets ("August 4-8, 2027 (Sunday)"), or a
// date later than the show's first day, means the guest isn't there for the whole show: just their own date.
export function guestEnd(text, eventDate) {
  const r = dateRange(text, eventDate);
  if (!r || r.start !== eventDate || /\([^)]*(mon|tue|wed|thu|fri|sat|sun)[a-z]*day/i.test(text)) return eventDate;
  return r.end;
}
