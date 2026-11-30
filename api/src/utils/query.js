/** Helpers for reading list/filter parameters from a query string. */

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const isUuid = (value) => typeof value === 'string' && UUID_PATTERN.test(value);

const DAY_MS = 86_400_000;

/** ?page=&pageSize= → limit/offset, with sane bounds. */
export function paging(query, maxPageSize = 100) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const pageSize = Math.min(maxPageSize, Math.max(1, Number.parseInt(query.pageSize, 10) || 20));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

function parseDate(value) {
  if (!value) return null;
  const date = new Date(String(value));
  return Number.isNaN(date.getTime()) ? null : date;
}

/** ?from=&to= as dates (either may be missing). */
export function dateBounds(query) {
  return { from: parseDate(query.from), to: parseDate(query.to) };
}

/**
 * The period a request asks for: ?from=…&to=… (any date-time) or, without
 * them, the last ?days= days (whole days, starting at midnight).
 * Bounds are inclusive and limited to about one year.
 */
export function period(query, defaultDays) {
  let until = parseDate(query.to) ?? new Date();
  let since = parseDate(query.from);
  if (!since) {
    const days = Math.min(366, Math.max(1, Number.parseInt(query.days, 10) || defaultDays));
    since = new Date();
    since.setHours(0, 0, 0, 0);
    since.setDate(since.getDate() - (days - 1));
  }
  if (since > until) [since, until] = [until, since];
  const maxMs = 366 * DAY_MS;
  if (until - since > maxMs) since = new Date(until.getTime() - maxMs);
  const days = Math.max(1, Math.ceil((until - since) / DAY_MS));
  return { since, until, days };
}

/** Midnight today (server time). */
export function startOfToday() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

/**
 * "abc" → "%abc%" with LIKE wildcards in the input escaped:
 * PostgreSQL uses \% \_ ; SQL Server uses [%] [_] [[].
 */
export const likePattern = (value, dialect = process.env.DB_DIALECT || 'postgres') =>
  dialect === 'mssql'
    ? `%${String(value).replace(/[%_[]/g, (c) => `[${c}]`)}%`
    : `%${String(value).replace(/[%_\\]/g, (c) => `\\${c}`)}%`;

/** Digits of a phone search without the 856 / leading 0 prefix: "020 5555 1234" → "2055551234". */
export const phoneDigits = (value) => String(value).replace(/\D/g, '').replace(/^856/, '').replace(/^0+/, '');

// Times shown on the admin pages are Laos time (UTC+7, no daylight saving).
const LAOS_OFFSET_MS = 7 * 3_600_000;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/**
 * A search that is a date or time, as the pages show it, → the period it covers:
 *   "20 Nov 2026 14:29:41" → that second, "20 Nov 2026 14:29" → that minute,
 *   "20 Nov 2026" → that day. Also "2026-11-20 14:29:41" and "20/11/2026 14:29".
 * Read as Laos time. Anything else → null (search as text).
 */
export function searchTimeRange(value) {
  const s = String(value).trim().replace(/,/g, ' ').replace(/\s+/g, ' ');
  // Optional time after the date: " 14:29", " 14:29:41", "T14:29:41.35"
  const TIME = '(?:[ T](\\d{1,2}):(\\d{2})(?::(\\d{2}))?(?:\\.\\d+)?)?$';
  let y, mo, d, m;
  if ((m = s.match(new RegExp(`^(\\d{1,2}) ([a-z]{3})[a-z]* (\\d{4})${TIME}`, 'i'))))
    [d, mo, y] = [m[1], MONTHS.indexOf(m[2].toLowerCase()) + 1, m[3]];
  else if ((m = s.match(new RegExp(`^(\\d{4})-(\\d{1,2})-(\\d{1,2})${TIME}`)))) [y, mo, d] = [m[1], m[2], m[3]];
  else if ((m = s.match(new RegExp(`^(\\d{1,2})/(\\d{1,2})/(\\d{4})${TIME}`)))) [d, mo, y] = [m[1], m[2], m[3]];
  else return null;
  const [h, mi, sec] = [m[4], m[5], m[6]].map((x) => (x === undefined ? undefined : Number(x)));
  [y, mo, d] = [Number(y), Number(mo), Number(d)];
  if (!mo || mo > 12 || d < 1 || d > 31 || (h ?? 0) > 23 || (mi ?? 0) > 59 || (sec ?? 0) > 59) return null;
  const start = Date.UTC(y, mo - 1, d, h ?? 0, mi ?? 0, sec ?? 0) - LAOS_OFFSET_MS;
  if (new Date(start + LAOS_OFFSET_MS).getUTCDate() !== d) return null; // e.g. 30 Feb
  const span = sec !== undefined ? 1000 : mi !== undefined ? 60_000 : DAY_MS;
  // [from, to): "to" is exclusive.
  return { from: new Date(start), to: new Date(start + span) };
}
