import { Op, QueryTypes } from 'sequelize';
import { isMssql, sequelize } from '../db/index.js';
import { AppUser } from '../models/index.js';
import { HttpError } from '../utils/http-error.js';
import { cleanIp, geoOf } from '../utils/geo.js';
import net from 'node:net';
import { isUuid, likePattern, period, phoneDigits } from '../utils/query.js';
import { countIf, isFalse, jsonLength, limit, top } from '../utils/sql.js';

/** People using the mobile app (the "Users" pages). */

// Case-insensitive LIKE: ILIKE on PostgreSQL; SQL Server's collation already ignores case.
const LIKE = isMssql ? Op.like : Op.iLike;

const SORTS = Object.freeze({
  lastSeenAt: [['lastSeenAt', 'DESC']],
  loginCount: [['loginCount', 'DESC']],
  firstSeenAt: [['firstSeenAt', 'DESC']],
  // Lowest data first; users without a snapshot last.
  dataRemainMb: [
    [sequelize.literal('CASE WHEN "AppUser"."data_remain_mb" IS NULL THEN 1 ELSE 0 END'), 'ASC'],
    ['dataRemainMb', 'ASC'],
  ],
});

/**
 * Search users by name or phone. With from/to, only users active in that
 * period are returned and their counts cover only that period.
 */
export async function listUsers(query, { page, pageSize, offset }) {
  const where = {};
  const search = String(query.search || '').trim();
  if (search) {
    const digits = phoneDigits(search);
    where[Op.or] = [
      { firstName: { [LIKE]: likePattern(search) } },
      { lastName: { [LIKE]: likePattern(search) } },
      ...(digits ? [{ msisdn: { [Op.like]: likePattern(digits) } }] : []),
    ];
  }

  const hasRange = Boolean(query.from || query.to);
  const { since, until } = period(query, 3650);
  const inRange = hasRange
    ? ` AND e.occurred_at BETWEEN ${sequelize.escape(since.toISOString())} AND ${sequelize.escape(until.toISOString())}`
    : '';
  if (hasRange) {
    where[Op.and] = [sequelize.literal(`EXISTS (SELECT 1 FROM events e WHERE e.user_id = "AppUser"."id"${inRange})`)];
  }

  const { rows, count } = await AppUser.findAndCountAll({
    where,
    order: SORTS[query.sort] ?? SORTS.lastSeenAt,
    limit: pageSize,
    offset,
    attributes: {
      exclude: ['activePackages'],
      include: [
        [
          sequelize.literal(`(SELECT CAST(COUNT(*) AS int) FROM events e WHERE e.user_id = "AppUser"."id"${inRange})`),
          'actionCount',
        ],
        [
          sequelize.literal(
            `(SELECT CAST(COUNT(*) AS int) FROM events e WHERE e.user_id = "AppUser"."id" AND ${isFalse('e.success')}${inRange})`,
          ),
          'failedCount',
        ],
        [sequelize.literal(jsonLength('"AppUser"."active_packages"')), 'packageCount'],
      ],
    },
  });
  return { items: rows, total: count, page, pageSize, counts: await userCounts() };
}

/**
 * Headline numbers for the Users page (all users, not just the filtered page):
 * how many there are, who is using the app now / today / this week, who logged
 * in today, who is new, and the Android / iOS split.
 */
export async function userCounts() {
  const now = Date.now();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const ago = (ms) => new Date(now - ms);
  const count = (where = {}) => AppUser.count({ where });
  const [total, onlineNow, activeToday, active7d, active30d, loggedInToday, newToday, new7d, android, ios] =
    await Promise.all([
      count(),
      count({ lastSeenAt: { [Op.gte]: ago(5 * 60 * 1000) } }),
      count({ lastSeenAt: { [Op.gte]: today } }),
      count({ lastSeenAt: { [Op.gte]: ago(7 * 86400000) } }),
      count({ lastSeenAt: { [Op.gte]: ago(30 * 86400000) } }),
      count({ lastLoginAt: { [Op.gte]: today } }),
      count({ firstSeenAt: { [Op.gte]: today } }),
      count({ firstSeenAt: { [Op.gte]: ago(7 * 86400000) } }),
      count({ platform: 'android' }),
      count({ platform: 'ios' }),
    ]);
  return { total, onlineNow, activeToday, active7d, active30d, loggedInToday, newToday, new7d, android, ios };
}

async function findUser(id) {
  const user = isUuid(id) ? await AppUser.findByPk(id) : null;
  if (!user) throw HttpError.notFound('User not found');
  return user;
}

/** One user's profile plus a summary of what they use most. */
export async function getUserDetail(id) {
  const user = await findUser(id);
  const replacements = { id: user.id };
  const [[summary], topScreens, devices, ips] = await Promise.all([
    sequelize.query(
      `SELECT CAST(COUNT(*) AS int) AS "totalEvents",
              ${countIf("type = 'screen_view'")} AS "screenViews",
              ${countIf("type = 'tap'")} AS "taps",
              ${countIf(isFalse('success'))} AS "failed",
              CAST(COUNT(DISTINCT session_id) AS int) AS "sessions"
         FROM events WHERE user_id = :id`,
      { replacements, type: QueryTypes.SELECT },
    ),
    sequelize.query(
      `SELECT ${top(5)} name AS "name", CAST(COUNT(*) AS int) AS "count" FROM events
        WHERE user_id = :id AND type = 'screen_view'
        GROUP BY name ORDER BY "count" DESC ${limit(5)}`,
      { replacements, type: QueryTypes.SELECT },
    ),
    sequelize.query(
      `SELECT ${top(10)} device_id AS "deviceId", device_model AS "deviceModel", platform AS "platform",
              MAX(occurred_at) AS "lastUsedAt"
         FROM events WHERE user_id = :id AND device_id IS NOT NULL
        GROUP BY device_id, device_model, platform
        ORDER BY "lastUsedAt" DESC ${limit(10)}`,
      { replacements, type: QueryTypes.SELECT },
    ),
    // Where the app was used from (IP → rough location, looked up offline).
    sequelize.query(
      `SELECT ${top(20)} ip AS "ip", CAST(COUNT(*) AS int) AS "events",
              MIN(occurred_at) AS "firstAt", MAX(occurred_at) AS "lastAt"
         FROM events WHERE user_id = :id AND ip IS NOT NULL
        GROUP BY ip ORDER BY "lastAt" DESC ${limit(20)}`,
      { replacements, type: QueryTypes.SELECT },
    ),
  ]);
  const locations = ips.map((r) => ({ ...r, geo: geoOf(r.ip) }));
  return { user, summary, topScreens, devices, locations, lastLocation: locations[0] ?? null };
}

/** Staff can correct the name or keep a note. */
export async function updateUser(id, changes) {
  const user = await findUser(id);
  await user.update(changes);
  return user;
}

/**
 * Everything about one IP address: rough location, how many users and actions
 * came from it, who they are, and the latest actions. Many different users on
 * one IP means it is a shared gateway / proxy, not anyone's real location.
 */
export async function ipDetail(rawIp) {
  const ip = cleanIp(rawIp);
  if (!net.isIP(ip)) throw HttpError.badRequest('Invalid IP address');
  // Stored as given by Express: an IPv4 may carry the "::ffff:" prefix.
  const replacements = { ip, mapped: `::ffff:${ip}` };
  const q = (sql) => sequelize.query(sql, { replacements, type: QueryTypes.SELECT });
  const [[totals], users, recent] = await Promise.all([
    q(`SELECT CAST(COUNT(*) AS int) AS "events", CAST(COUNT(DISTINCT user_id) AS int) AS "users",
              CAST(COUNT(DISTINCT device_id) AS int) AS "devices",
              MIN(occurred_at) AS "firstAt", MAX(occurred_at) AS "lastAt"
         FROM events WHERE ip IN (:ip, :mapped)`),
    q(`SELECT ${top(20)} u.id AS "id", u.msisdn AS "msisdn", u.first_name AS "firstName", u.last_name AS "lastName",
              CAST(COUNT(*) AS int) AS "events", MAX(e.occurred_at) AS "lastAt"
         FROM events e JOIN app_users u ON u.id = e.user_id
        WHERE e.ip IN (:ip, :mapped)
        GROUP BY u.id, u.msisdn, u.first_name, u.last_name
        ORDER BY "lastAt" DESC ${limit(20)}`),
    q(`SELECT ${top(15)} CAST(e.id AS varchar(20)) AS "id", e.occurred_at AS "occurredAt", e.type AS "type",
              e.name AS "name", e.success AS "success", e.result AS "result", e.device_model AS "deviceModel",
              u.msisdn AS "msisdn"
         FROM events e LEFT JOIN app_users u ON u.id = e.user_id
        WHERE e.ip IN (:ip, :mapped)
        ORDER BY e.occurred_at DESC ${limit(15)}`),
  ]);
  return { ip, geo: geoOf(ip), totals, users, recent, shared: (totals?.users ?? 0) > 3 };
}
