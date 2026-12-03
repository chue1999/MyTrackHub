/**
 * Shapes of the data the tracking API sends (see api/src/services).
 * Import with: import type { AppUser } from '~/types/api'
 */

export type EventType = 'login' | 'logout' | 'screen_view' | 'tap' | 'action' | 'api' | 'error'
// 'admin'/'viewer' come from the admins table; 'ccare' from the Tb_User_detail staff table.
export type AdminRole = 'admin' | 'viewer' | 'ccare'

/**
 * Free-form JSON recorded from the app (request/response bodies, purchase
 * info…). Its shape depends on the T-Plus API that was called.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- arbitrary JSON from external APIs
export type JsonRecord = Record<string, any>

/** A page of a list endpoint. */
export interface Paged<T> {
  items: T[]
  total: number
  page: number
  pageSize: number
}

export interface AppUser {
  id: string
  msisdn: string
  firstName: string | null
  lastName: string | null
  platform: string | null
  appVersion: string | null
  deviceModel: string | null
  loginCount: number
  firstSeenAt: string
  lastSeenAt: string
  lastLoginAt: string | null
  note?: string | null
  activePackages?:
    | {
        name?: string
        product?: string | number
        totalMb?: number
        usedMb?: number
        remainMb?: number
        expiry?: string
      }[]
    | null
  dataRemainMb?: number | null
  dataUsedMb?: number | null
  packagesUpdatedAt?: string | null
  actionCount?: number
  failedCount?: number
  packageCount?: number
}

export interface TrackedEvent {
  id: string
  userId: string | null
  msisdn: string | null
  sessionId: string | null
  type: EventType
  name: string
  screen: string | null
  properties: Record<string, unknown>
  success: boolean | null
  result: string | null
  platform: string | null
  appVersion: string | null
  deviceModel: string | null
  occurredAt: string
  createdAt?: string
  user?: Pick<AppUser, 'id' | 'msisdn' | 'firstName' | 'lastName'> | null
}

/** The logged-in admin (stored with the token). */
export interface AdminInfo {
  id: number
  username: string
  displayName?: string | null
  role?: AdminRole
  // 'admin' = MyTPlus admins table; 'ccare' = CCare staff. CCare sees the CCare page only.
  kind?: 'admin' | 'ccare'
  // CCare only: may this person add/edit CCare accounts (Descrip = 'Admin')?
  canManage?: boolean
}

/** A CCare staff account (Tb_User_detail). */
export interface CcareUser {
  id: number
  name: string
  nameLa: string | null
  descrip: string | null
  status: string | null
  anb: number | null
  brandId: string | null
  division: string | null
  position: string | null
  staffId: string | null
  staffTel: string | null
  roleCrm: string | null
  cdate: string | null
  active: boolean
  canManage: boolean
  passwordChangedAt?: string | null
  /** Password expiry (30-day rule), sent by the list/detail endpoints. */
  password?: { expiresAt: string | null; expired: boolean; daysLeft: number | null; maxAgeDays: number }
  /** Sign-in facts, sent by the list endpoint. */
  signIn?: CcareSignInFacts | null
}

/** What happened to one sign-in / forgot-password attempt. */
export type CcareAttemptStatus =
  | 'signed_in'
  | 'reset_ok'
  | 'waiting'
  | 'unused'
  | 'wrong_code'
  | 'expired'
  | 'wrong_password'
  | 'blocked'
  | 'password_expired'
  | 'sms_failed'
  | 'unknown_account'

export interface CcareSignInFacts {
  lastLogin: { at: string; ip: string | null; via: string | null } | null
  sessionActive: boolean
  sessionEndsAt: string | null
  loginsToday: number
  lastOtp: {
    at: string
    status: CcareAttemptStatus
    purpose: 'login' | 'reset'
    phoneHint: string | null
    wrongCodes: number
    via: string | null
  } | null
  lastAttempt: { at: string; status: CcareAttemptStatus } | null
}

export interface CcareAttempt {
  id: number
  purpose: 'login' | 'reset'
  status: CcareAttemptStatus
  startedAt: string
  endedAt: string | null
  ip: string | null
  via: string | null
  phoneHint: string | null
  gateway: string | null
  wrongCodes: number
  message: string | null
  verifiedInMs?: number | null
  steps: { id: number; action: string; success: boolean; at: string; ip: string | null }[]
}

export interface CcareSignIns extends CcareSignInFacts {
  totals: {
    attempts: number
    logins: number
    wrongPassword: number
    otpSent: number
    otpVerified: number
    otpWrongCodes: number
    otpExpired: number
    otpUnused: number
    blocked: number
    resets: number
    avgVerifySeconds: number | null
  }
  ips: { ip: string; logins: number; lastAt: string }[]
  attempts: CcareAttempt[]
  sessionHours: number
}

/** Rough location from an IP (looked up offline on the server). */
export interface GeoInfo {
  ip: string
  private: boolean
  country?: string
  countryName?: string
  region?: string | null
  city?: string | null
  lat?: number | null
  lon?: number | null
  timezone?: string | null
  radiusKm?: number | null
  label: string
}

/** Headline numbers for the Users page. */
export interface UserCounts {
  total: number
  onlineNow: number
  activeToday: number
  active7d: number
  active30d: number
  loggedInToday: number
  newToday: number
  new7d: number
  android: number
  ios: number
}

/** Website name and logo (Settings page). */
export interface Branding {
  logo: string | null
  name: string
  subtitle: string
  title: string
  updatedAt: string | null
  updatedBy: string | null
}

/** Pushed by the live stream when the app sends new events. */
export interface LiveEventsPayload {
  user: AppUser | null
  events: TrackedEvent[]
}
