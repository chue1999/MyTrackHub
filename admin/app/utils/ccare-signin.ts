import type { CcareAttemptStatus } from '~/types/api'

/** How a CCare sign-in / OTP attempt ended: label, colour and icon for chips. */
const STATUS: Record<CcareAttemptStatus, { label: string; color: string; icon: string; hint: string }> = {
  signed_in: {
    label: 'OTP verified · signed in',
    color: 'success',
    icon: 'mdi-check-decagram',
    hint: 'The SMS code was right and the user signed in',
  },
  reset_ok: {
    label: 'OTP verified · password reset',
    color: 'success',
    icon: 'mdi-lock-reset',
    hint: 'The SMS code was right (forgot password)',
  },
  waiting: {
    label: 'Waiting for OTP',
    color: 'info',
    icon: 'mdi-timer-sand',
    hint: 'Code sent, not typed yet (still valid)',
  },
  unused: {
    label: 'OTP not used',
    color: 'grey',
    icon: 'mdi-message-off-outline',
    hint: 'Code sent but never typed; it has run out',
  },
  wrong_code: {
    label: 'Wrong OTP',
    color: 'error',
    icon: 'mdi-shield-alert-outline',
    hint: 'A wrong code was typed and the sign-in never finished',
  },
  expired: {
    label: 'OTP expired',
    color: 'warning',
    icon: 'mdi-timer-sand-complete',
    hint: 'The code was typed after it ran out',
  },
  wrong_password: {
    label: 'Wrong password',
    color: 'error',
    icon: 'mdi-lock-alert-outline',
    hint: 'Refused at the password step (no code sent)',
  },
  blocked: {
    label: 'Number not enabled',
    color: 'error',
    icon: 'mdi-cellphone-off',
    hint: 'SMS sign-in is not enabled for this phone number yet',
  },
  password_expired: {
    label: 'Password expired',
    color: 'warning',
    icon: 'mdi-lock-clock',
    hint: 'Right password but older than the allowed age',
  },
  sms_failed: {
    label: 'SMS failed',
    color: 'error',
    icon: 'mdi-message-alert-outline',
    hint: 'The SMS gateway could not send the code',
  },
  unknown_account: {
    label: 'Unknown account',
    color: 'grey',
    icon: 'mdi-account-question-outline',
    hint: 'Forgot password for a name that does not exist or is closed',
  },
}

export const attemptStatus = (s: CcareAttemptStatus | string) =>
  STATUS[s as CcareAttemptStatus] ?? { label: s, color: 'grey', icon: 'mdi-help-circle-outline', hint: '' }

/** Labels for each audit step inside an attempt. */
const STEP: Record<string, string> = {
  login_start: 'Password OK · OTP sent',
  otp_sent: 'OTP sent',
  forgot_request: 'Forgot password · OTP sent',
  login_ok: 'OTP verified · signed in',
  login_fail: 'Wrong password',
  otp_fail: 'Wrong OTP typed',
  otp_expired: 'OTP expired',
  otp_blocked: 'Number not enabled',
  forgot_code_ok: 'OTP verified (reset)',
  password_reset: 'New password set',
  password_expired: 'Password expired',
}
export const stepLabel = (a: string) => STEP[a] ?? a

/** "My CCare" when the old My CCare system checked the password / sent the code. */
export const viaLabel = (v?: string | null) => (v === 'proxy' ? 'My CCare' : v === 'local' ? 'MyTrackHub' : v || '—')
