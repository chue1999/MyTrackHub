<script setup lang="ts">
import type { CcareAttempt, CcareSignIns, CcareUser } from '~/types/api'

/** One CCare staff member: profile + their full activity (MyTPlus-style). */
interface LogRow {
  id: number
  name: string | null
  action: string
  success: boolean
  actor: string | null
  detail: Record<string, unknown> | null
  ip: string | null
  at: string
}
interface Detail {
  user: CcareUser
  summary: { actions: number; logins: number; failed: number; lastAt: string | null }
}
interface LogPage {
  rows: LogRow[]
  total: number
  page: number
  pageSize: number
}

const api = useApi()
const route = useRoute()
const { admin: me } = useAuth()
const canManage = computed(() => me.value?.role === 'admin' || me.value?.canManage === true)
if (!canManage.value) await navigateTo('/ccare-vas')
const id = computed(() => String(route.params.id))

const { data: detail, error } = await useAsyncData(`ccare-user-${id.value}`, () =>
  api<Detail>(`/ccare/users/${id.value}/detail`),
)
// Every sign-in / OTP attempt, step by step.
const { data: signIns, pending: signInsPending } = await useAsyncData(`ccare-user-signins-${id.value}`, () =>
  api<CcareSignIns>(`/ccare/users/${id.value}/signins`, { query: { limit: 200 } }),
)
const attemptFilter = ref<'all' | 'ok' | 'problem'>('all')
const OK = ['signed_in', 'reset_ok']
const shownAttempts = computed(() => {
  const list = signIns.value?.attempts ?? []
  if (attemptFilter.value === 'ok') return list.filter((a) => OK.includes(a.status))
  if (attemptFilter.value === 'problem') return list.filter((a) => !OK.includes(a.status) && a.status !== 'waiting')
  return list
})
const openAttempt = ref<number | null>(null)
const toggleAttempt = (a: CcareAttempt) => (openAttempt.value = openAttempt.value === a.id ? null : a.id)
const signInTiles = computed(() => {
  const t = signIns.value?.totals
  if (!t) return []
  const rate = t.otpSent ? Math.round((t.otpVerified / t.otpSent) * 100) : null
  return [
    { label: 'Sign-ins', value: t.logins, icon: 'mdi-login-variant', color: 'success' },
    { label: 'OTP sent', value: t.otpSent, icon: 'mdi-message-badge-outline', color: 'info' },
    { label: `OTP verified${rate != null ? ` · ${rate}%` : ''}`, value: t.otpVerified, icon: 'mdi-check-decagram', color: 'success' },
    { label: 'Wrong OTP typed', value: t.otpWrongCodes, icon: 'mdi-shield-alert-outline', color: 'error' },
    { label: 'OTP expired', value: t.otpExpired, icon: 'mdi-timer-sand-complete', color: 'warning' },
    { label: 'OTP not used', value: t.otpUnused, icon: 'mdi-message-off-outline', color: 'grey' },
    { label: 'Wrong password', value: t.wrongPassword, icon: 'mdi-lock-alert-outline', color: 'error' },
    {
      label: 'Avg. time to type OTP',
      value: t.avgVerifySeconds != null ? `${t.avgVerifySeconds}s` : '—',
      icon: 'mdi-timer-outline',
      color: 'primary',
    },
  ]
})
const seconds = (ms?: number | null) => (ms == null ? '' : ms < 60000 ? `${Math.round(ms / 1000)}s` : `${Math.round(ms / 60000)} min`)

useHead({ title: () => `${detail.value?.user.nameLa || detail.value?.user.name || 'CCare user'} · CCare` })

const action = ref<string | null>(null)
const search = ref('')
const searchDebounced = ref('')
let t: ReturnType<typeof setTimeout> | undefined
watch(search, (v) => {
  clearTimeout(t)
  t = setTimeout(() => {
    searchDebounced.value = (v || '').trim()
    page.value = 1
  }, 300)
})
const page = ref(1)
const pageSize = 50
const { data: logs, pending } = await useAsyncData(
  `ccare-user-logs-${id.value}`,
  () =>
    api<LogPage>('/ccare/logs', {
      query: {
        userId: id.value,
        action: action.value || undefined,
        search: searchDebounced.value || undefined,
        page: page.value,
        pageSize,
      },
    }),
  { watch: [action, searchDebounced, page] },
)
watch(action, () => (page.value = 1))
const rows = computed(() => logs.value?.rows ?? [])
const total = computed(() => logs.value?.total ?? 0)
const pageCount = computed(() => Math.max(1, Math.ceil(total.value / pageSize)))

const { data: actions } = await useAsyncData('ccare-log-actions', () => api<string[]>('/ccare/log-actions'))

const LABELS: Record<string, string> = {
  password_expired: 'Password expired (sign-in refused)',
  password_sent: 'Password sent by SMS',
  login_start: 'Sign-in started',
  otp_sent: 'Code sent',
  login_ok: 'Signed in',
  login_fail: 'Wrong password',
  otp_fail: 'Wrong code',
  otp_expired: 'Code expired',
  otp_blocked: 'Number not enabled',
  forgot_code_ok: 'Reset code verified',
  forgot_request: 'Forgot password',
  password_reset: 'Password reset (self)',
  logout: 'Signed out',
  account_create: 'Account created',
  account_update: 'Account edited',
  account_close: 'Account closed',
  account_reopen: 'Account reopened',
  password_reset_by_admin: 'Password reset by admin',
  import: 'Accounts imported',
  vas: 'Vas Service',
  tplus_esim_register: 'E-SIM registered',
  tplus_nice_confirm: 'Nice number confirmed',
  tplus_pool_approve: 'Number approved',
  log_deleted: 'Log entry deleted',
  logs_cleared: 'Logs cleared',
  admin_account_delete: 'Admin account deleted',
  events_purged: 'Old app events deleted',
  sql_delete: 'SQL delete run',
}
const ICONS: Record<string, string> = {
  password_expired: 'mdi-lock-clock',
  password_sent: 'mdi-message-lock-outline',
  login_ok: 'mdi-login-variant',
  login_start: 'mdi-account-key-outline',
  otp_sent: 'mdi-message-badge-outline',
  login_fail: 'mdi-lock-alert-outline',
  otp_fail: 'mdi-shield-alert-outline',
  otp_expired: 'mdi-timer-sand-complete',
  forgot_request: 'mdi-help-circle-outline',
  password_reset: 'mdi-lock-reset',
  password_reset_by_admin: 'mdi-lock-reset',
  account_create: 'mdi-account-plus-outline',
  account_update: 'mdi-account-edit-outline',
  account_close: 'mdi-account-cancel-outline',
  account_reopen: 'mdi-account-check-outline',
  vas: 'mdi-cellphone-cog',
  tplus_esim_register: 'mdi-sim-outline',
  tplus_nice_confirm: 'mdi-star-check-outline',
  tplus_pool_approve: 'mdi-check-decagram-outline',
  log_deleted: 'mdi-trash-can-outline',
  logs_cleared: 'mdi-broom',
  admin_account_delete: 'mdi-account-remove-outline',
  events_purged: 'mdi-delete-clock-outline',
  sql_delete: 'mdi-database-remove-outline',
}
const label = (a: string) => LABELS[a] ?? a
const icon = (a: string) => ICONS[a] ?? 'mdi-circle-small'
function actionColor(a: string) {
  if (['fail', 'close', 'blocked', 'expired', 'delete', 'clear', 'purge'].some((w) => a.includes(w))) return 'error'
  if (a === 'login_ok' || a === 'account_create' || a.includes('reset') || a.includes('reopen')) return 'success'
  return 'info'
}
const detailText = (d: Record<string, unknown> | null) =>
  d
    ? Object.entries(d)
        .filter(([k]) => !['self'].includes(k))
        .map(([k, v]) => `${k}: ${v}`)
        .join(' · ')
    : ''
const initial = (u?: CcareUser) => (u?.nameLa || u?.name || '?')[0]?.toUpperCase()

const tiles = computed(() => {
  const s = detail.value?.summary
  return [
    { label: 'Actions', value: s?.actions ?? 0, icon: 'mdi-lightning-bolt' },
    { label: 'Sign-ins', value: s?.logins ?? 0, icon: 'mdi-login' },
    { label: 'Failed', value: s?.failed ?? 0, icon: 'mdi-alert-circle-outline' },
  ]
})

// BrandID → "15 · HQ-Saylom-TPL"
const { data: brands } = await useAsyncData('ccare-brands', () =>
  useApi()<{ id: string; name: string }[]>('/ccare/brands'),
)
function brandLabel(id?: string | null) {
  if (!id) return '—'
  const b = brands.value?.find((x) => x.id === String(id))
  return b ? `${b.id} · ${b.name}` : String(id)
}
</script>

<template>
  <div>
    <v-btn to="/logs?tab=ccare" variant="text" prepend-icon="mdi-arrow-left" class="mb-4 text-none">CCare logs</v-btn>
    <v-alert v-if="error" type="error" variant="tonal" :text="errorMessage(error, 'Could not load this user')" />

    <v-row v-if="detail">
      <!-- profile -->
      <v-col cols="12" lg="4">
        <v-card class="bordered">
          <v-card-text class="text-center pt-8">
            <v-avatar :color="detail.user.canManage ? 'primary' : 'grey'" size="80" class="mb-3">
              <span class="text-h5 font-weight-bold" :class="detail.user.canManage ? 'text-black' : ''">
                {{ initial(detail.user) }}
              </span>
            </v-avatar>
            <div class="text-h6 font-weight-bold">{{ detail.user.nameLa || detail.user.name }}</div>
            <div class="text-body-2 text-mono text-medium-emphasis">{{ detail.user.name }}</div>
            <div class="d-flex justify-center ga-2 mt-3">
              <v-chip size="small" :color="detail.user.canManage ? 'primary' : undefined" variant="tonal">
                {{ detail.user.canManage ? 'CCare admin' : 'Staff' }}
              </v-chip>
              <v-chip size="small" :color="detail.user.active ? 'success' : 'error'" variant="tonal">
                {{ detail.user.active ? 'Active' : 'Closed' }}
              </v-chip>
            </div>
          </v-card-text>
          <v-divider />
          <v-list density="compact" class="py-2">
            <v-list-item
              prepend-icon="mdi-card-account-details-outline"
              title="Staff ID"
              :subtitle="detail.user.staffId || '—'"
            />
            <v-list-item prepend-icon="mdi-phone-outline" title="Phone" :subtitle="detail.user.staffTel || '—'" />
            <v-list-item
              prepend-icon="mdi-office-building-outline"
              title="Division"
              :subtitle="detail.user.division || '—'"
            />
            <v-list-item
              prepend-icon="mdi-badge-account-outline"
              title="Position"
              :subtitle="detail.user.position || '—'"
            />
            <v-list-item prepend-icon="mdi-tag-outline" title="BrandID" :subtitle="brandLabel(detail.user.brandId)" />
            <v-list-item prepend-icon="mdi-login-variant" title="Signed in now">
              <template #subtitle>
                <span v-if="signIns?.sessionActive" class="text-success font-weight-bold">
                  Yes · login valid until {{ formatDateTime(signIns.sessionEndsAt) }}
                </span>
                <span v-else>No</span>
              </template>
            </v-list-item>
            <v-list-item
              prepend-icon="mdi-account-clock-outline"
              title="Last sign-in"
              :subtitle="
                signIns?.lastLogin
                  ? `${timeAgo(signIns.lastLogin.at)} · ${formatDateTime(signIns.lastLogin.at)} · ${signIns.lastLogin.ip || 'no IP'} · ${viaLabel(signIns.lastLogin.via)}`
                  : 'Never'
              "
            />
            <v-list-item prepend-icon="mdi-message-badge-outline" title="Latest OTP">
              <template #subtitle>
                <template v-if="signIns?.lastOtp">
                  <span :class="`text-${attemptStatus(signIns.lastOtp.status).color}`" class="font-weight-bold">
                    {{ attemptStatus(signIns.lastOtp.status).label }}
                  </span>
                  · {{ timeAgo(signIns.lastOtp.at) }}
                  <span v-if="signIns.lastOtp.phoneHint" class="text-mono">· to {{ signIns.lastOtp.phoneHint }}</span>
                </template>
                <span v-else>None</span>
              </template>
            </v-list-item>
            <v-list-item
              prepend-icon="mdi-clock-outline"
              title="Last activity"
              :subtitle="
                detail.summary.lastAt
                  ? `${timeAgo(detail.summary.lastAt)} · ${formatDateTime(detail.summary.lastAt)}`
                  : 'Never'
              "
            />
            <v-list-item
              prepend-icon="mdi-calendar-plus"
              title="Created"
              :subtitle="detail.user.cdate ? formatDateTime(detail.user.cdate) : '—'"
            />
          </v-list>
        </v-card>

        <v-row class="mt-1" dense>
          <v-col v-for="s in tiles" :key="s.label" cols="4">
            <v-card class="bordered">
              <v-card-text class="pa-3">
                <v-icon :icon="s.icon" size="18" color="primary" />
                <div class="text-h6 font-weight-bold">{{ s.value.toLocaleString() }}</div>
                <div class="text-caption text-medium-emphasis">{{ s.label }}</div>
              </v-card-text>
            </v-card>
          </v-col>
        </v-row>
      </v-col>

      <!-- activity -->
      <v-col cols="12" lg="8">
        <!-- sign-in & OTP -->
        <v-card class="bordered mb-4">
          <div class="d-flex flex-wrap align-center ga-3 pa-4">
            <v-icon icon="mdi-shield-key-outline" size="22" class="text-medium-emphasis" />
            <div>
              <div class="text-subtitle-1 font-weight-bold">Sign-in &amp; OTP</div>
              <div class="text-caption text-medium-emphasis">
                Each try: password → SMS code → result. A login stays valid {{ signIns?.sessionHours ?? 12 }}h. The code
                itself is never stored, only what happened to it.
              </div>
            </div>
            <v-spacer />
            <v-btn-toggle v-model="attemptFilter" mandatory density="compact" variant="outlined" divided rounded="lg">
              <v-btn value="all" class="text-none">All</v-btn>
              <v-btn value="ok" class="text-none">Signed in</v-btn>
              <v-btn value="problem" class="text-none">Problems</v-btn>
            </v-btn-toggle>
          </div>
          <v-divider />
          <div class="si-tiles pa-4">
            <div v-for="t in signInTiles" :key="t.label" class="si-tile">
              <v-icon :icon="t.icon" :color="t.color" size="18" />
              <div class="si-value">{{ typeof t.value === 'number' ? t.value.toLocaleString() : t.value }}</div>
              <div class="si-label">{{ t.label }}</div>
            </div>
          </div>
          <div v-if="signIns?.ips?.length" class="px-4 pb-3 d-flex flex-wrap align-center ga-2">
            <span class="text-caption text-medium-emphasis">Signs in from:</span>
            <v-chip
              v-for="ip in signIns.ips"
              :key="ip.ip"
              size="small"
              variant="outlined"
              prepend-icon="mdi-ip-network-outline"
              :title="`Last ${formatDateTime(ip.lastAt)}`"
            >
              <span class="text-mono">{{ ip.ip }}</span>&nbsp;· {{ ip.logins }}×
            </v-chip>
          </div>
          <v-divider />
          <v-table hover density="comfortable">
            <thead>
              <tr>
                <th style="width: 170px">Started</th>
                <th>Result</th>
                <th>OTP sent to</th>
                <th class="text-end">Wrong OTP</th>
                <th>Time to type</th>
                <th>IP · checked by</th>
                <th style="width: 32px" />
              </tr>
            </thead>
            <tbody>
              <template v-for="a in shownAttempts" :key="a.id">
                <tr class="log-row" @click="toggleAttempt(a)">
                  <td class="text-no-wrap">
                    <div class="text-body-2">{{ formatDateTime(a.startedAt) }}</div>
                    <div class="text-caption text-medium-emphasis">
                      {{ a.purpose === 'reset' ? 'Forgot password' : 'Sign-in' }} · {{ timeAgo(a.startedAt) }}
                    </div>
                  </td>
                  <td>
                    <v-chip
                      size="small"
                      variant="tonal"
                      :color="attemptStatus(a.status).color"
                      :prepend-icon="attemptStatus(a.status).icon"
                      :title="attemptStatus(a.status).hint"
                    >
                      {{ attemptStatus(a.status).label }}
                    </v-chip>
                    <div v-if="a.message" class="text-caption text-medium-emphasis mt-1">{{ a.message }}</div>
                  </td>
                  <td class="text-mono text-caption">
                    {{ a.phoneHint || '—' }}
                    <div v-if="a.gateway" class="text-medium-emphasis">SMS: {{ a.gateway }}</div>
                  </td>
                  <td class="text-end">
                    <span v-if="a.wrongCodes" class="text-error font-weight-bold">{{ a.wrongCodes }}</span>
                    <span v-else class="text-medium-emphasis">0</span>
                  </td>
                  <td class="text-caption">{{ seconds(a.verifiedInMs) || '—' }}</td>
                  <td class="text-caption">
                    <span class="text-mono">{{ a.ip || '—' }}</span>
                    <div class="text-medium-emphasis">{{ viaLabel(a.via) }}</div>
                  </td>
                  <td>
                    <v-icon :icon="openAttempt === a.id ? 'mdi-chevron-up' : 'mdi-chevron-down'" size="18" />
                  </td>
                </tr>
                <tr v-if="openAttempt === a.id" class="si-steps-row">
                  <td colspan="7">
                    <v-timeline density="compact" side="end" truncate-line="both" class="py-2">
                      <v-timeline-item
                        v-for="st in a.steps"
                        :key="st.id"
                        size="x-small"
                        :dot-color="st.success ? 'success' : 'error'"
                      >
                        <div class="d-flex flex-wrap align-center ga-3">
                          <span class="text-caption text-mono text-medium-emphasis">{{ formatDateTime(st.at) }}</span>
                          <span class="font-weight-medium">{{ stepLabel(st.action) }}</span>
                          <span v-if="st.ip" class="text-caption text-mono text-medium-emphasis">{{ st.ip }}</span>
                          <v-btn
                            size="x-small"
                            variant="text"
                            class="text-none"
                            append-icon="mdi-open-in-new"
                            @click.stop="navigateTo(`/ccare-log/${st.id}`)"
                            >Log #{{ st.id }}</v-btn
                          >
                        </div>
                      </v-timeline-item>
                    </v-timeline>
                  </td>
                </tr>
              </template>
              <tr v-if="signInsPending && !shownAttempts.length">
                <td colspan="7" class="text-center py-8"><v-progress-circular indeterminate color="primary" /></td>
              </tr>
              <tr v-else-if="!shownAttempts.length">
                <td colspan="7" class="text-center py-8 text-medium-emphasis">No sign-in attempts.</td>
              </tr>
            </tbody>
          </v-table>
        </v-card>

        <v-card class="bordered">
          <div class="d-flex flex-wrap align-center ga-3 pa-4">
            <v-icon icon="mdi-timeline-text-outline" size="22" class="text-medium-emphasis" />
            <div>
              <div class="text-subtitle-1 font-weight-bold">Activity</div>
              <div class="text-caption text-medium-emphasis">{{ total.toLocaleString() }} entries · newest first</div>
            </div>
            <v-spacer />
            <v-select
              v-model="action"
              :items="[
                { title: 'All actions', value: null },
                ...(actions ?? []).map((a) => ({ title: label(a), value: a })),
              ]"
              density="compact"
              variant="outlined"
              hide-details
              style="max-width: 200px"
            />
            <v-text-field
              v-model="search"
              density="compact"
              variant="outlined"
              hide-details
              clearable
              prepend-inner-icon="mdi-magnify"
              placeholder="Search this user's actions…"
              style="max-width: 240px"
            />
          </div>
          <v-divider />
          <v-table hover density="comfortable">
            <thead>
              <tr>
                <th style="width: 160px">Time</th>
                <th style="width: 210px">Action</th>
                <th>Details</th>
                <th style="width: 120px">By</th>
              </tr>
            </thead>
            <tbody>
              <tr v-for="r in rows" :key="r.id" class="log-row" @click="navigateTo(`/ccare-log/${r.id}`)">
                <td class="text-no-wrap text-caption">{{ formatDateTime(r.at) }}</td>
                <td>
                  <v-chip size="small" :color="actionColor(r.action)" variant="tonal" :prepend-icon="icon(r.action)">
                    {{ label(r.action) }}
                  </v-chip>
                </td>
                <td class="text-caption text-medium-emphasis">{{ detailText(r.detail) }}</td>
                <td class="text-medium-emphasis text-caption">{{ r.actor || (r.detail?.self ? 'self' : '—') }}</td>
              </tr>
              <tr v-if="pending && !rows.length">
                <td colspan="4" class="text-center py-10"><v-progress-circular indeterminate color="primary" /></td>
              </tr>
              <tr v-else-if="!rows.length">
                <td colspan="4" class="text-center py-10 text-medium-emphasis">No activity for this user yet.</td>
              </tr>
            </tbody>
          </v-table>
          <div v-if="pageCount > 1" class="d-flex justify-center pa-3">
            <v-pagination v-model="page" :length="pageCount" :total-visible="6" density="comfortable" />
          </div>
        </v-card>
      </v-col>
    </v-row>
  </div>
</template>

<style scoped>
.log-row {
  cursor: pointer;
}
.si-tiles {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 10px;
}
@media (max-width: 700px) {
  .si-tiles {
    grid-template-columns: repeat(2, 1fr);
  }
}
.si-tile {
  padding: 10px 12px;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}
.si-value {
  font-size: 1.25rem;
  font-weight: 800;
  line-height: 1.2;
  margin-top: 2px;
}
.si-label {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.si-steps-row td {
  background: rgba(var(--v-theme-on-surface), 0.03);
}
</style>
