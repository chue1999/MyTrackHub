import { Op } from 'sequelize';
import { CcareLog } from '../models/index.js';
import { logger } from '../utils/logger.js';
import { searchTimeRange } from '../utils/query.js';
import { config } from '../config/index.js';

/**
 * Writes one audit entry for the CCare portal. Never throws: a logging failure
 * must not break the action it records.
 */
export async function logCcare(entry) {
  try {
    await CcareLog.create({ at: new Date(), success: true, ...entry });
  } catch (err) {
    logger.warn({ err: err.message, action: entry?.action }, 'CCare log write failed');
  }
}

/**
 * MyTPlus system deletes (admin accounts, event clean-up, SQL console). Kept in
 * the same audit table but only MyTPlus administrators see them.
 */
export const SYSTEM_ACTIONS = ['admin_account_delete', 'events_purged', 'server_logs_purged', 'sql_delete'];
/** Entries that record a delete can never be deleted themselves. */
export const PROTECTED_ACTIONS = ['log_deleted', 'logs_cleared', ...SYSTEM_ACTIONS];

/** Extra where-clause that hides MyTPlus system entries from CCare accounts. */
const scopeWhere = (hideSystem) => (hideSystem ? { action: { [Op.notIn]: SYSTEM_ACTIONS } } : {});

/** The client IP for an audit entry (behind nginx we trust the proxy). */
export const ipOf = (req) => req.ip || req.get('x-forwarded-for') || null;

/** A page of audit entries, newest first, for the CCare Activity log page. */
export async function listLogs({ search = '', action, userId, page = 1, pageSize = 50, hideSystem = false }) {
  const where = { ...scopeWhere(hideSystem) };
  if (action) where.action = hideSystem && SYSTEM_ACTIONS.includes(action) ? '__none__' : action;
  if (userId) where.ccareUserId = Number(userId);
  // A date/time ("20 Nov 2026 14:29:41") finds what happened then; anything else is text.
  const searchTime = search ? searchTimeRange(search) : null;
  if (searchTime) where.at = { [Op.gte]: searchTime.from, [Op.lt]: searchTime.to };
  else if (search) {
    where[Op.or] = [{ name: { [Op.like]: `%${search}%` } }, { actor: { [Op.like]: `%${search}%` } }];
  }
  const { rows, count } = await CcareLog.findAndCountAll({
    where,
    order: [['at', 'DESC']],
    limit: pageSize,
    offset: (page - 1) * pageSize,
  });
  return { rows, total: count, page, pageSize };
}

/** One audit entry by id, for the CCare activity detail page (null if missing). */
export async function getLog(id, { hideSystem = false } = {}) {
  const row = await CcareLog.findByPk(Number(id));
  if (row && hideSystem && SYSTEM_ACTIONS.includes(row.action)) return null;
  return row;
}

/**
 * Delete one audit entry. Returns the removed row (so the caller can record
 * what was deleted), null if missing, or 'protected' for a delete record.
 */
export async function deleteLog(id, { hideSystem = false } = {}) {
  const row = await getLog(id, { hideSystem });
  if (!row) return null;
  if (PROTECTED_ACTIONS.includes(row.action)) return 'protected';
  await row.destroy();
  return row;
}

/**
 * Bulk-delete audit entries, optionally only an action, only a user's, and/or
 * only those older than a cut-off date. With no filter it clears the whole log.
 * Returns the number of rows removed.
 */
export async function clearLogs({ action, userId, before } = {}) {
  // Delete records (and MyTPlus system entries) always survive a clear.
  const where = { action: { [Op.notIn]: PROTECTED_ACTIONS } };
  if (action) where.action = PROTECTED_ACTIONS.includes(action) ? '__none__' : action;
  if (userId) where.ccareUserId = Number(userId);
  if (before) {
    const d = new Date(before);
    if (!Number.isNaN(d.getTime())) where.at = { [Op.lt]: d };
  }
  return CcareLog.destroy({ where });
}

/** Per-user headline counts for the CCare user detail page. */
export async function userSummary(userId) {
  const id = Number(userId);
  const where = { ccareUserId: id };
  const [actions, logins, failed, last] = await Promise.all([
    CcareLog.count({ where }),
    CcareLog.count({ where: { ...where, action: 'login_ok' } }),
    CcareLog.count({ where: { ...where, action: { [Op.in]: ['login_fail', 'otp_fail', 'otp_expired'] } } }),
    CcareLog.findOne({ where, order: [['at', 'DESC']], attributes: ['at'] }),
  ]);
  return { actions, logins, failed, lastAt: last?.at ?? null };
}

/** The distinct action names present, for the filter dropdown. */
export async function listActions({ hideSystem = false } = {}) {
  const rows = await CcareLog.findAll({
    attributes: ['action'],
    where: scopeWhere(hideSystem),
    group: ['action'],
    order: [['action', 'ASC']],
  });
  return rows.map((r) => r.action);
}

/** Headline counts for the activity page (all time + today). */
export async function summary({ hideSystem = false } = {}) {
  const startOfToday = new Date();
  startOfToday.setHours(0, 0, 0, 0);
  const today = { at: { [Op.gte]: startOfToday } };
  const count = (where = {}) => CcareLog.count({ where: { ...scopeWhere(hideSystem), ...where } });
  const [total, signInsToday, failedToday, changesToday] = await Promise.all([
    count(),
    count({ ...today, action: 'login_ok' }),
    count({ ...today, action: { [Op.in]: ['login_fail', 'otp_fail', 'otp_expired', 'otp_blocked'] } }),
    count({
      ...today,
      action: {
        [Op.in]: [
          'account_create',
          'account_update',
          'account_close',
          'account_reopen',
          'password_reset_by_admin',
          'password_reset',
        ],
      },
    }),
  ]);
  return { total, signInsToday, failedToday, changesToday };
}

// ─────────────────────────── sign-in & OTP ───────────────────────────

/** Actions that make up a sign-in (or forgot-password) attempt. */
const SIGNIN_ACTIONS = [
  'login_start',
  'otp_sent',
  'forgot_request',
  'login_ok',
  'login_fail',
  'otp_fail',
  'otp_expired',
  'otp_blocked',
  'forgot_code_ok',
  'password_reset',
  'password_expired',
];
/** An SMS code was asked for (opens an attempt). */
const OTP_REQUESTS = ['login_start', 'otp_sent', 'forgot_request'];

/** "12h" / "30m" / "7d" / "3600" → milliseconds (the login token lifetime). */
function durationMs(v) {
  const m = String(v ?? '').trim().match(/^(\d+(?:\.\d+)?)\s*(ms|s|m|h|d)?$/i);
  if (!m) return 12 * 3600 * 1000;
  const n = Number(m[1]);
  const unit = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 }[(m[2] || 's').toLowerCase()];
  return n * unit;
}
/** How long a CCare login stays valid (the JWT lifetime). */
export const SESSION_MS = durationMs(config.jwt?.expiresIn);
const OTP_TTL_MS = config.otp?.ttlMs ?? 5 * 60 * 1000;

const startOfToday = () => {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
};
const plain = (r) => (typeof r?.get === 'function' ? r.get({ plain: true }) : r);
const detailOf = (r) => {
  const d = r.detail;
  if (!d) return {};
  if (typeof d === 'string') {
    try {
      return JSON.parse(d) || {};
    } catch {
      return {};
    }
  }
  return d;
};

/**
 * Turns one user's audit rows (any order) into sign-in attempts, newest first.
 * An attempt starts when a code is asked for (or the password is refused) and
 * collects what happened to that code: used, typed wrong, expired, or unused.
 *   status: signed_in | reset_ok | waiting | unused | wrong_code | expired |
 *           wrong_password | blocked | password_expired | sms_failed
 */
export function buildAttempts(rows, now = Date.now()) {
  const list = rows.map(plain).sort((a, b) => new Date(a.at) - new Date(b.at) || a.id - b.id);
  const attempts = [];
  let open = null;
  const close = () => {
    if (!open) return;
    if (open.status === 'pending') {
      const age = now - new Date(open.startedAt).getTime();
      if (open.expired) open.status = 'expired';
      else if (open.wrongCodes) open.status = age < OTP_TTL_MS ? 'waiting' : 'wrong_code';
      else open.status = age < OTP_TTL_MS ? 'waiting' : 'unused';
    }
    attempts.push(open);
    open = null;
  };
  const single = (r, status, extra = {}) => {
    const d = detailOf(r);
    attempts.push({
      id: r.id,
      purpose: r.action === 'forgot_request' ? 'reset' : 'login',
      status,
      startedAt: r.at,
      endedAt: r.at,
      ip: r.ip ?? null,
      via: d.via ?? null,
      phoneHint: d.phoneHint ?? null,
      gateway: d.gateway ?? null,
      wrongCodes: 0,
      message: d.message || d.error || d.reason || null,
      steps: [{ id: r.id, action: r.action, success: r.success, at: r.at, ip: r.ip ?? null }],
      ...extra,
    });
  };

  for (const r of list) {
    const d = detailOf(r);
    const step = { id: r.id, action: r.action, success: r.success, at: r.at, ip: r.ip ?? null };
    if (OTP_REQUESTS.includes(r.action)) {
      close();
      if (!r.success) {
        // Unknown name on "forgot", or the SMS gateway failed.
        single(r, r.action === 'forgot_request' ? 'unknown_account' : 'sms_failed');
        continue;
      }
      open = {
        id: r.id,
        purpose: d.purpose === 'reset' || r.action === 'forgot_request' ? 'reset' : 'login',
        status: 'pending',
        startedAt: r.at,
        endedAt: null,
        ip: r.ip ?? null,
        via: d.via ?? 'local',
        phoneHint: d.phoneHint ?? null,
        gateway: d.gateway ?? (d.via === 'proxy' ? 'my-ccare' : null),
        wrongCodes: 0,
        expired: false,
        message: null,
        verifiedInMs: null,
        steps: [step],
      };
      continue;
    }
    if (r.action === 'login_fail') {
      close();
      single(r, 'wrong_password');
      continue;
    }
    if (r.action === 'otp_blocked') {
      close();
      single(r, 'blocked');
      continue;
    }
    if (r.action === 'password_expired') {
      close();
      single(r, 'password_expired');
      continue;
    }
    if (!open) {
      // An outcome without a request in the window (older request cut off).
      if (r.action === 'login_ok') single(r, 'signed_in');
      else if (r.action === 'otp_fail') single(r, 'wrong_code', { wrongCodes: 1 });
      else if (r.action === 'otp_expired') single(r, 'expired');
      continue;
    }
    open.steps.push(step);
    if (r.ip && !open.ip) open.ip = r.ip;
    if (r.action === 'otp_fail') {
      open.wrongCodes += 1;
      open.message = d.message || open.message;
    } else if (r.action === 'otp_expired') {
      open.expired = true;
      open.endedAt = r.at;
    } else if (r.action === 'login_ok' || r.action === 'forgot_code_ok' || r.action === 'password_reset') {
      if (open.status === 'pending') {
        open.status = r.action === 'login_ok' ? 'signed_in' : 'reset_ok';
        open.verifiedInMs = new Date(r.at) - new Date(open.startedAt);
      }
      open.endedAt = r.at;
      if (r.action === 'login_ok' || r.action === 'password_reset') close();
    }
  }
  close();
  return attempts.reverse();
}

/** Where-clause for one account's sign-in rows (failed names may have no id). */
const signInWhere = (ids, names) => ({
  action: { [Op.in]: SIGNIN_ACTIONS },
  [Op.or]: [
    { ccareUserId: { [Op.in]: ids } },
    ...(names.length ? [{ ccareUserId: null, name: { [Op.in]: names } }] : []),
  ],
});

/** Headline sign-in facts from a user's attempts (newest first). */
function signInFacts(attempts, now = Date.now()) {
  const today = startOfToday().getTime();
  const logins = attempts.filter((a) => a.status === 'signed_in');
  const last = logins[0] ?? null;
  const lastOtp = attempts.find((a) => a.steps.some((s) => OTP_REQUESTS.includes(s.action))) ?? null;
  return {
    lastLogin: last ? { at: last.endedAt, ip: last.ip, via: last.via } : null,
    sessionActive: !!last && now - new Date(last.endedAt).getTime() < SESSION_MS,
    sessionEndsAt: last ? new Date(new Date(last.endedAt).getTime() + SESSION_MS).toISOString() : null,
    loginsToday: logins.filter((a) => new Date(a.endedAt).getTime() >= today).length,
    lastOtp: lastOtp
      ? {
          at: lastOtp.startedAt,
          status: lastOtp.status,
          purpose: lastOtp.purpose,
          phoneHint: lastOtp.phoneHint,
          wrongCodes: lastOtp.wrongCodes,
          via: lastOtp.via,
        }
      : null,
    lastAttempt: attempts[0] ? { at: attempts[0].startedAt, status: attempts[0].status } : null,
  };
}

/**
 * Sign-in facts for a page of accounts (CCare users list): last login, whether
 * the login is still valid, logins today and the latest SMS code's fate.
 * Looks back 60 days. Returns { [userId]: facts }.
 */
export async function signInOverview(users) {
  if (!users.length) return {};
  const ids = users.map((u) => u.id);
  const names = users.map((u) => u.name).filter(Boolean);
  const since = new Date(Date.now() - 60 * 86400000);
  const rows = await CcareLog.findAll({
    where: { ...signInWhere(ids, names), at: { [Op.gte]: since } },
    order: [['at', 'DESC']],
    limit: Math.min(ids.length * 60, 6000),
    raw: true,
  });
  const byName = new Map(users.map((u) => [String(u.name).toLowerCase(), u.id]));
  const grouped = new Map(ids.map((id) => [id, []]));
  for (const r of rows) {
    const id = r.ccareUserId ?? byName.get(String(r.name || '').toLowerCase());
    grouped.get(id)?.push(r);
  }
  const out = {};
  for (const [id, list] of grouped) out[id] = signInFacts(buildAttempts(list));
  return out;
}

/**
 * Every sign-in / forgot-password attempt of one account with each step, plus
 * totals: the "Sign-in & OTP" section of the CCare user page.
 */
export async function userSignIns(user, { limit = 100 } = {}) {
  const rows = await CcareLog.findAll({
    where: signInWhere([Number(user.id)], user.name ? [user.name] : []),
    order: [['at', 'DESC']],
    limit: 2000,
    raw: true,
  });
  const attempts = buildAttempts(rows);
  const count = (fn) => attempts.filter(fn).length;
  const otp = attempts.filter((a) => a.steps.some((s) => OTP_REQUESTS.includes(s.action)));
  const verified = otp.filter((a) => a.status === 'signed_in' || a.status === 'reset_ok');
  const times = verified.map((a) => a.verifiedInMs).filter((n) => Number.isFinite(n));
  const ips = new Map();
  for (const a of attempts.filter((x) => x.status === 'signed_in' && x.ip)) {
    const e = ips.get(a.ip) ?? { ip: a.ip, logins: 0, lastAt: a.endedAt };
    e.logins += 1;
    ips.set(a.ip, e);
  }
  return {
    ...signInFacts(attempts),
    totals: {
      attempts: attempts.length,
      logins: count((a) => a.status === 'signed_in'),
      wrongPassword: count((a) => a.status === 'wrong_password'),
      otpSent: otp.length,
      otpVerified: verified.length,
      otpWrongCodes: attempts.reduce((n, a) => n + (a.wrongCodes || 0), 0),
      otpExpired: count((a) => a.status === 'expired'),
      otpUnused: count((a) => a.status === 'unused'),
      blocked: count((a) => a.status === 'blocked' || a.status === 'sms_failed'),
      resets: count((a) => a.status === 'reset_ok'),
      avgVerifySeconds: times.length ? Math.round(times.reduce((x, y) => x + y, 0) / times.length / 1000) : null,
    },
    ips: [...ips.values()].sort((a, b) => b.logins - a.logins).slice(0, 10),
    attempts: attempts.slice(0, limit),
    sessionHours: Math.round(SESSION_MS / 3600000),
  };
}

/** Today's sign-in tiles for the CCare users page. */
export async function signInToday() {
  const today = { at: { [Op.gte]: startOfToday() } };
  const sessionSince = { at: { [Op.gte]: new Date(Date.now() - SESSION_MS) } };
  const distinctUsers = (where) => CcareLog.count({ where, distinct: true, col: 'ccareUserId' });
  const [signedInToday, sessionsActive, otpSentToday, otpWrongToday, wrongPasswordToday] = await Promise.all([
    distinctUsers({ ...today, action: 'login_ok', ccareUserId: { [Op.ne]: null } }),
    distinctUsers({ ...sessionSince, action: 'login_ok', ccareUserId: { [Op.ne]: null } }),
    CcareLog.count({ where: { ...today, action: { [Op.in]: OTP_REQUESTS }, success: true } }),
    CcareLog.count({ where: { ...today, action: { [Op.in]: ['otp_fail', 'otp_expired'] } } }),
    CcareLog.count({ where: { ...today, action: 'login_fail' } }),
  ]);
  return {
    signedInToday,
    sessionsActive,
    otpSentToday,
    otpWrongToday,
    wrongPasswordToday,
    sessionHours: Math.round(SESSION_MS / 3600000),
  };
}
