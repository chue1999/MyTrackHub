<script setup lang="ts">
import type { CcareUser } from '~/types/api'

/**
 * CCare staff accounts (Tb_User_detail — the same login as the My CCare web).
 * Everyone logged in can view; a CCare administrator or a MyTPlus admin can add,
 * edit, reset passwords and close/reopen accounts.
 */
useHead({ title: 'CCare users' })
const api = useApi()
const { admin: me } = useAuth()
const canManage = computed(() => me.value?.role === 'admin' || me.value?.canManage === true)
// Managing accounts is for CCare administrators / MyTPlus admins only.
if (!canManage.value) await navigateTo('/ccare-vas')

interface CcarePage {
  rows: CcareUser[]
  total: number
  page: number
  pageSize: number
  counts: { total: number; active: number; managers: number; closed: number }
  today?: {
    signedInToday: number
    sessionsActive: number
    otpSentToday: number
    otpWrongToday: number
    wrongPasswordToday: number
    sessionHours: number
  }
}

const search = ref('')
const page = ref(1)
const pageSize = ref(50)
const { data, pending, refresh, error } = await useAsyncData(
  'ccare-users',
  () =>
    api<CcarePage>('/ccare/users', {
      query: { search: search.value || undefined, page: page.value, pageSize: pageSize.value },
    }),
  { watch: [page, pageSize] },
)
let searchTimer: ReturnType<typeof setTimeout> | undefined
watch(search, () => {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    page.value = 1
    refresh()
  }, 300)
})
const users = computed(() => data.value?.rows ?? [])
const total = computed(() => data.value?.total ?? 0)
const headers = computed(() => [
  { title: 'Staff', key: 'name', sortable: false },
  { title: 'Staff ID', key: 'staffId', sortable: false },
  { title: 'Division / Position', key: 'division', sortable: false },
  { title: 'Phone', key: 'staffTel', sortable: false },
  { title: 'Signed in', key: 'session', sortable: false },
  { title: 'Last sign-in', key: 'lastLogin', sortable: false },
  { title: 'Latest OTP', key: 'lastOtp', sortable: false },
  { title: 'Role', key: 'role', sortable: false },
  { title: 'Status', key: 'active', sortable: false },
  { title: 'Password', key: 'password', sortable: false },
  ...(canManage.value ? [{ title: '', key: 'actions', sortable: false, align: 'end' as const, width: 150 }] : []),
])
function openUser(_e: unknown, { item }: { item: CcareUser }) {
  navigateTo(`/ccare-user/${item.id}`)
}
const stats = computed(() => {
  const c = data.value?.counts ?? { total: 0, active: 0, managers: 0, closed: 0 }
  return [
    { label: 'Staff', value: c.total, icon: 'mdi-account-group-outline', tone: 'teal' },
    { label: 'Active', value: c.active, icon: 'mdi-account-check-outline', tone: 'green' },
    { label: 'CCare admins', value: c.managers, icon: 'mdi-shield-crown-outline', tone: 'amber' },
    { label: 'Closed', value: c.closed, icon: 'mdi-account-cancel-outline', tone: 'red' },
  ]
})
// Today's sign-ins and SMS codes (whole system, not just this page).
const todayStats = computed(() => {
  const t = data.value?.today
  if (!t) return []
  return [
    {
      label: `Signed in now (login < ${t.sessionHours}h)`,
      value: t.sessionsActive,
      icon: 'mdi-account-clock-outline',
      tone: 'green',
    },
    { label: 'Signed in today', value: t.signedInToday, icon: 'mdi-login-variant', tone: 'teal' },
    { label: 'OTP sent today', value: t.otpSentToday, icon: 'mdi-message-badge-outline', tone: 'amber' },
    {
      label: `Wrong / expired OTP today · ${t.wrongPasswordToday} wrong password`,
      value: t.otpWrongToday,
      icon: 'mdi-shield-alert-outline',
      tone: 'red',
    },
  ]
})
// Only show staff whose login is still valid.
const onlyOnline = ref(false)
const shownUsers = computed(() => (onlyOnline.value ? users.value.filter((u) => u.signIn?.sessionActive) : users.value))

// ── branch list for the BrandID dropdown ──
interface Brand {
  id: string
  name: string
}
const { data: brands } = await useAsyncData('ccare-brands', () => api<Brand[]>('/ccare/brands'))
const brandItems = computed(() => {
  const list = (brands.value ?? []).map((b) => ({ title: `${b.id} · ${b.name}`, value: b.id }))
  // An older account may hold a BrandID that is not in the list: still show it.
  if (form.brandId && !list.some((b) => b.value === form.brandId)) {
    list.unshift({ title: `${form.brandId} · (not in list)`, value: form.brandId })
  }
  return list
})

// ── create / edit ──
const dialog = ref(false)
const editing = ref<CcareUser | null>(null)
const form = reactive({
  name: '',
  nameLa: '',
  staffId: '',
  staffTel: '',
  division: '',
  position: '',
  brandId: null as string | null,
  descrip: 'user' as 'user' | 'Admin',
})
const saving = ref(false)
const formError = ref('')

function openCreate() {
  editing.value = null
  Object.assign(form, {
    name: '',
    nameLa: '',
    staffId: '',
    staffTel: '',
    division: '',
    position: '',
    brandId: null,
    descrip: 'user',
  })
  formError.value = ''
  dialog.value = true
}
function openEdit(u: CcareUser) {
  editing.value = u
  Object.assign(form, {
    name: u.name,
    nameLa: u.nameLa ?? '',
    staffId: u.staffId ?? '',
    staffTel: u.staffTel ?? '',
    division: u.division ?? '',
    position: u.position ?? '',
    brandId: u.brandId || null,
    descrip: (u.descrip || '').toLowerCase() === 'admin' ? 'Admin' : 'user',
  })
  formError.value = ''
  dialog.value = true
}

async function save() {
  formError.value = ''
  if (!editing.value && form.name.trim().length < 1) {
    formError.value = 'Enter a username'
    return
  }
  if (!editing.value && form.staffTel.trim().length < 6) {
    formError.value = 'Enter the phone number: the password is sent to it by SMS.'
    return
  }
  saving.value = true
  try {
    const body: Record<string, unknown> = {
      nameLa: form.nameLa.trim() || null,
      staffId: form.staffId.trim() || null,
      staffTel: form.staffTel.trim() || null,
      division: form.division.trim() || null,
      position: form.position.trim() || null,
      brandId: form.brandId || null,
      descrip: form.descrip,
    }
    if (editing.value) {
      await api(`/ccare/users/${editing.value.id}`, { method: 'PATCH', body })
      toast('Account updated')
    } else {
      body.name = form.name.trim()
      const r = await api<PasswordResult>('/ccare/users', { method: 'POST', body })
      afterPassword(r, `Account "${form.name.trim()}" created`)
    }
    dialog.value = false
    await refresh()
  } catch (e) {
    formError.value = errorMessage(e, 'Could not save')
  } finally {
    saving.value = false
  }
}

// ── password delivery (generated by the server, texted to the staff phone) ──
interface PasswordResult {
  name: string
  passwordSent?: boolean
  passwordError?: string
  phoneHint?: string
  devPassword?: string
  // SMS failed and SMS_PASSWORD_FALLBACK is on: hand this over in person.
  fallbackPassword?: string
  gatewayError?: string
}
// Development only (no SMS gateway): the API returns the password so it can be tested.
const devPassword = ref<{ name: string; password: string; fallback?: boolean; reason?: string } | null>(null)
function afterPassword(r: PasswordResult, done: string) {
  if (r.fallbackPassword) {
    toast(`${done} — the SMS could not be sent, give the password to the staff member yourself`, 'warning')
    devPassword.value = { name: r.name, password: r.fallbackPassword, fallback: true, reason: r.gatewayError }
    return
  }
  if (r.passwordSent === false) {
    toast(`${done}, but the SMS failed: ${r.passwordError ?? ''} Use "Send new password".`, 'warning')
  } else if (r.devPassword) {
    toast(`${done} — SMS is off on this computer (no SMS_APIKEY), so the password is shown instead`, 'warning')
  } else {
    toast(`${done} — password sent by SMS to ${r.phoneHint ?? 'the phone'}`)
  }
  if (r.devPassword) devPassword.value = { name: r.name, password: r.devPassword }
}

// ── send a new password ──
const pwTarget = ref<CcareUser | null>(null)
const resetting = ref(false)
function openReset(u: CcareUser) {
  pwTarget.value = u
}
async function doReset() {
  if (!pwTarget.value) return
  resetting.value = true
  try {
    const r = await api<PasswordResult>(`/ccare/users/${pwTarget.value.id}/password`, { method: 'POST', body: {} })
    afterPassword(r, `New password for "${pwTarget.value.name}"`)
    pwTarget.value = null
    await refresh()
  } catch (e) {
    toast(errorMessage(e, 'Could not reset'), 'error')
  } finally {
    resetting.value = false
  }
}

// ── close / reopen ──
async function toggleActive(u: CcareUser) {
  try {
    await api(`/ccare/users/${u.id}/active`, { method: 'POST', body: { active: !u.active } })
    toast(u.active ? `"${u.name}" closed` : `"${u.name}" reopened`)
    await refresh()
  } catch (e) {
    toast(errorMessage(e, 'Could not change'), 'error')
  }
}

// ── toast ──
const snack = reactive({ show: false, text: '', color: 'success' })
function toast(text: string, color = 'success') {
  Object.assign(snack, { show: true, text, color })
}
</script>

<template>
  <div>
    <div class="d-flex flex-wrap align-center ga-3 mb-6">
      <div>
        <h1 class="page-title">CCare users</h1>
        <div class="text-body-2 text-medium-emphasis">Staff who can log in to My CCare</div>
      </div>
    </div>
    <div class="d-flex flex-wrap align-center ga-3 mb-5">
      <v-text-field
        v-model="search"
        density="compact"
        variant="solo-filled"
        flat
        rounded="lg"
        hide-details
        clearable
        prepend-inner-icon="mdi-magnify"
        placeholder="Search name, staff ID, division…"
        style="max-width: 320px"
      />
      <v-spacer />
      <v-btn
        v-if="canManage"
        color="primary"
        class="text-black text-none"
        prepend-icon="mdi-account-plus"
        @click="openCreate"
      >
        New account
      </v-btn>
    </div>

    <div class="cc-tiles mb-5">
      <div v-for="s in stats" :key="s.label" class="cc-tile" :class="`tone-${s.tone}`">
        <div class="cc-tile-icon"><v-icon :icon="s.icon" size="20" /></div>
        <div>
          <div class="cc-tile-value">{{ s.value.toLocaleString() }}</div>
          <div class="cc-tile-label">{{ s.label }}</div>
        </div>
      </div>
    </div>

    <div v-if="todayStats.length" class="cc-tiles mb-5">
      <div v-for="s in todayStats" :key="s.label" class="cc-tile" :class="`tone-${s.tone}`">
        <div class="cc-tile-icon"><v-icon :icon="s.icon" size="20" /></div>
        <div>
          <div class="cc-tile-value">{{ s.value.toLocaleString() }}</div>
          <div class="cc-tile-label">{{ s.label }}</div>
        </div>
      </div>
    </div>

    <div class="d-flex align-center mb-2">
      <v-switch
        v-model="onlyOnline"
        color="success"
        density="compact"
        hide-details
        inset
        label="Only staff signed in now (on this page)"
      />
    </div>

    <v-alert
      v-if="error"
      type="error"
      variant="tonal"
      class="mb-4"
      :text="errorMessage(error, 'Could not load CCare accounts')"
    />

    <v-card class="bordered">
      <v-data-table-server
        v-model:page="page"
        v-model:items-per-page="pageSize"
        :headers="headers"
        :items="shownUsers"
        :items-length="total"
        :loading="pending"
        :items-per-page-options="[10, 20, 50, 100]"
        item-value="id"
        hover
        density="comfortable"
        class="cc-accounts-table"
        @click:row="openUser"
      >
        <template #item.name="{ item }">
          <div class="d-flex align-center ga-3 py-2" style="cursor: pointer">
            <v-avatar :color="item.canManage ? 'primary' : 'grey'" variant="tonal" size="36">
              <span class="text-body-2 font-weight-bold">{{ (item.nameLa || item.name)[0]?.toUpperCase() }}</span>
            </v-avatar>
            <div style="min-width: 0">
              <div class="font-weight-medium text-truncate">{{ item.nameLa || item.name }}</div>
              <div class="text-caption text-medium-emphasis text-mono">{{ item.name }}</div>
            </div>
          </div>
        </template>
        <template #item.staffId="{ item }">
          <span class="text-mono">{{ item.staffId || '—' }}</span>
        </template>
        <template #item.division="{ item }">
          <div>{{ item.division || '—' }}</div>
          <div class="text-caption text-medium-emphasis">{{ item.position || '' }}</div>
        </template>
        <template #item.staffTel="{ item }">
          <span class="text-mono">{{ item.staffTel || '—' }}</span>
        </template>
        <template #item.session="{ item }">
          <v-chip
            v-if="item.signIn?.sessionActive"
            size="small"
            color="success"
            variant="tonal"
            prepend-icon="mdi-circle-medium"
            :title="`Login valid until ${formatDateTime(item.signIn.sessionEndsAt)}`"
            >Signed in</v-chip
          >
          <span v-else class="text-caption text-medium-emphasis">Not signed in</span>
          <div v-if="item.signIn?.loginsToday" class="text-caption text-medium-emphasis">
            {{ item.signIn.loginsToday }}× today
          </div>
        </template>
        <template #item.lastLogin="{ item }">
          <template v-if="item.signIn?.lastLogin">
            <div class="text-no-wrap" :title="formatDateTime(item.signIn.lastLogin.at)">
              {{ timeAgo(item.signIn.lastLogin.at) }}
            </div>
            <div class="text-caption text-medium-emphasis text-no-wrap">
              {{ formatDateTime(item.signIn.lastLogin.at) }}
            </div>
            <div class="text-caption text-medium-emphasis text-mono text-no-wrap">
              {{ item.signIn.lastLogin.ip || '' }} · {{ viaLabel(item.signIn.lastLogin.via) }}
            </div>
          </template>
          <span v-else class="text-medium-emphasis">Never (60 days)</span>
        </template>
        <template #item.lastOtp="{ item }">
          <template v-if="item.signIn?.lastOtp">
            <v-chip
              size="small"
              variant="tonal"
              :color="attemptStatus(item.signIn.lastOtp.status).color"
              :prepend-icon="attemptStatus(item.signIn.lastOtp.status).icon"
              :title="attemptStatus(item.signIn.lastOtp.status).hint"
            >
              {{ attemptStatus(item.signIn.lastOtp.status).label }}
            </v-chip>
            <div class="text-caption text-medium-emphasis text-no-wrap mt-1">
              {{ item.signIn.lastOtp.purpose === 'reset' ? 'Forgot password' : 'Sign-in' }} ·
              {{ timeAgo(item.signIn.lastOtp.at) }}
            </div>
            <div class="text-caption text-medium-emphasis text-no-wrap">
              <span v-if="item.signIn.lastOtp.phoneHint" class="text-mono">to {{ item.signIn.lastOtp.phoneHint }}</span>
              <span v-if="item.signIn.lastOtp.wrongCodes" class="text-error font-weight-bold">
                · {{ item.signIn.lastOtp.wrongCodes }} wrong</span
              >
            </div>
          </template>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.password="{ item }">
          <template v-if="item.password?.expiresAt && item.active">
            <v-chip
              v-if="item.password.expired"
              size="small"
              color="error"
              variant="tonal"
              prepend-icon="mdi-lock-clock"
              :title="`Expired ${formatDateTime(item.password.expiresAt)} — send a new password or use Forgot password`"
              >Expired</v-chip
            >
            <v-chip
              v-else
              size="small"
              :color="(item.password.daysLeft ?? 99) <= 7 ? 'warning' : 'success'"
              variant="tonal"
              :title="`Expires ${formatDateTime(item.password.expiresAt)}`"
              >{{ item.password.daysLeft }} day(s) left</v-chip
            >
          </template>
          <span v-else class="text-medium-emphasis">—</span>
        </template>
        <template #item.role="{ item }">
          <v-chip
            size="small"
            :color="item.canManage ? 'primary' : undefined"
            variant="tonal"
            :prepend-icon="item.canManage ? 'mdi-shield-crown-outline' : 'mdi-account-outline'"
          >
            {{ item.canManage ? 'CCare admin' : 'Staff' }}
          </v-chip>
        </template>
        <template #item.active="{ item }">
          <v-chip size="small" :color="item.active ? 'success' : 'error'" variant="tonal">
            {{ item.active ? 'Active' : 'Closed' }}
          </v-chip>
        </template>
        <template #item.actions="{ item }">
          <div class="text-no-wrap" @click.stop>
            <v-btn icon="mdi-pencil-outline" variant="text" size="small" title="Edit" @click="openEdit(item)" />
            <v-btn
              icon="mdi-lock-reset"
              variant="text"
              size="small"
              title="Send new password (SMS)"
              @click="openReset(item)"
            />
            <v-btn
              :icon="item.active ? 'mdi-account-cancel-outline' : 'mdi-account-check-outline'"
              variant="text"
              size="small"
              :color="item.active ? 'error' : 'success'"
              :title="item.active ? 'Close account' : 'Reopen account'"
              @click="toggleActive(item)"
            />
          </div>
        </template>
        <template #no-data>
          <div class="py-8 text-medium-emphasis">No accounts found</div>
        </template>
      </v-data-table-server>
    </v-card>

    <!-- create / edit -->
    <v-dialog v-model="dialog" max-width="560">
      <v-card rounded="xl">
        <v-card-item :prepend-icon="editing ? 'mdi-account-edit-outline' : 'mdi-account-plus-outline'">
          <v-card-title class="font-weight-bold">{{ editing ? 'Edit account' : 'New CCare account' }}</v-card-title>
          <v-card-subtitle>{{ editing ? editing.name : 'Staff login for My CCare' }}</v-card-subtitle>
        </v-card-item>
        <v-card-text>
          <div class="d-flex ga-3">
            <v-text-field
              v-model="form.name"
              label="Username"
              :disabled="!!editing"
              variant="outlined"
              density="comfortable"
              class="flex-grow-1"
            />
            <v-select
              v-model="form.descrip"
              :items="[
                { title: 'Staff', value: 'user' },
                { title: 'CCare admin', value: 'Admin' },
              ]"
              label="Role"
              variant="outlined"
              density="comfortable"
              style="max-width: 160px"
            />
          </div>
          <v-alert
            v-if="!editing"
            type="info"
            variant="tonal"
            density="compact"
            rounded="lg"
            class="mb-4"
            icon="mdi-message-lock-outline"
            text="No password to type: the system creates one (8 characters: 1 upper-case, 1 lower-case, 6 digits) and sends it by SMS to the phone below. Every sign-in also needs an SMS code."
          />
          <v-text-field v-model="form.nameLa" label="Name (Lao)" variant="outlined" density="comfortable" />
          <div class="d-flex ga-3">
            <v-text-field v-model="form.staffId" label="Staff ID" variant="outlined" density="comfortable" />
            <v-text-field
              v-model="form.staffTel"
              :label="editing ? 'Phone' : 'Phone (password SMS) *'"
              prepend-inner-icon="mdi-cellphone-message"
              placeholder="20xxxxxxxx"
              variant="outlined"
              density="comfortable"
            />
          </div>
          <v-autocomplete
            v-model="form.brandId"
            :items="brandItems"
            label="BrandID"
            placeholder="Choose a branch"
            prepend-inner-icon="mdi-store-marker-outline"
            variant="outlined"
            density="comfortable"
            clearable
            no-data-text="No branch matches"
          />
          <div class="d-flex ga-3">
            <v-text-field
              v-model="form.division"
              label="Division (optional)"
              variant="outlined"
              density="comfortable"
            />
            <v-text-field
              v-model="form.position"
              label="Position (optional)"
              variant="outlined"
              density="comfortable"
            />
          </div>
          <v-alert v-if="formError" type="error" variant="tonal" density="compact" :text="formError" />
        </v-card-text>
        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" class="text-none" @click="dialog = false">Cancel</v-btn>
          <v-btn color="primary" variant="flat" class="text-black text-none" :loading="saving" @click="save">
            {{ editing ? 'Save' : 'Create' }}
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- send a new password -->
    <v-dialog :model-value="!!pwTarget" max-width="440" @update:model-value="pwTarget = null">
      <v-card rounded="xl">
        <v-card-item prepend-icon="mdi-message-lock-outline">
          <v-card-title class="font-weight-bold">Send new password</v-card-title>
          <v-card-subtitle>{{ pwTarget?.nameLa || pwTarget?.name }}</v-card-subtitle>
        </v-card-item>
        <v-card-text>
          <template v-if="pwTarget?.staffTel">
            A new password (8 characters: 1 upper-case, 1 lower-case, 6 digits) is created and sent by SMS to
            <strong class="text-mono">{{ pwTarget.staffTel }}</strong>. The old password stops working. A closed account
            is reopened.
          </template>
          <v-alert
            v-else
            type="warning"
            variant="tonal"
            density="compact"
            text="This account has no phone number. Add it with Edit first."
          />
        </v-card-text>
        <v-card-actions class="px-4 pb-4">
          <v-spacer />
          <v-btn variant="text" class="text-none" @click="pwTarget = null">Cancel</v-btn>
          <v-btn
            color="primary"
            variant="flat"
            class="text-black text-none"
            prepend-icon="mdi-send"
            :disabled="!pwTarget?.staffTel"
            :loading="resetting"
            @click="doReset"
          >
            Send by SMS
          </v-btn>
        </v-card-actions>
      </v-card>
    </v-dialog>

    <!-- development only: the generated password (no SMS gateway) -->
    <v-dialog :model-value="!!devPassword" max-width="420" @update:model-value="devPassword = null">
      <v-card v-if="devPassword" rounded="xl" class="pa-5">
        <template v-if="devPassword.fallback">
          <div class="text-overline text-warning">SMS could not be sent</div>
          <div class="text-body-2 mb-2">
            Give this password to <strong>{{ devPassword.name }}</strong> yourself (in person or by phone). It is shown
            only now; this is recorded in the CCare log.
          </div>
          <div v-if="devPassword.reason" class="text-caption text-medium-emphasis mb-3">
            Gateway: {{ devPassword.reason }}
          </div>
        </template>
        <template v-else>
          <div class="text-overline text-warning">Development · SMS is off</div>
          <div class="text-body-2 mb-3">
            In production this is sent by SMS and never shown. Password for <strong>{{ devPassword.name }}</strong>:
          </div>
        </template>
        <div class="dev-pw">{{ devPassword.password }}</div>
        <div class="d-flex justify-end mt-4">
          <v-btn variant="text" class="text-none" @click="devPassword = null">Close</v-btn>
        </div>
      </v-card>
    </v-dialog>

    <v-snackbar v-model="snack.show" :color="snack.color" timeout="2500" location="bottom">{{ snack.text }}</v-snackbar>
  </div>
</template>

<style scoped>
.user-link {
  font-weight: 600;
  color: rgb(var(--v-theme-on-surface));
  text-decoration: none;
}
.user-link:hover {
  color: #d97706;
  text-decoration: underline;
}
.cc-tiles {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
}
@media (max-width: 860px) {
  .cc-tiles {
    grid-template-columns: repeat(2, 1fr);
  }
}
.cc-tile {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 14px 16px;
  border-radius: 16px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
  background: rgb(var(--v-theme-surface));
}
.cc-tile-icon {
  width: 42px;
  height: 42px;
  border-radius: 12px;
  display: grid;
  place-items: center;
}
.cc-tile-value {
  font-size: 1.5rem;
  font-weight: 800;
  line-height: 1.1;
}
.cc-tile-label {
  font-size: 0.78rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.tone-teal .cc-tile-icon {
  background: rgba(13, 148, 136, 0.14);
  color: #0d9488;
}
.tone-green .cc-tile-icon {
  background: rgba(46, 158, 91, 0.14);
  color: #2e9e5b;
}
.tone-amber .cc-tile-icon {
  background: rgba(237, 161, 0, 0.16);
  color: #e09a00;
}
.tone-red .cc-tile-icon {
  background: rgba(217, 68, 58, 0.14);
  color: #d9443a;
}
.dev-pw {
  font-family: Menlo, Consolas, monospace;
  font-size: 1.6rem;
  font-weight: 800;
  letter-spacing: 0.12em;
  text-align: center;
  padding: 12px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}
</style>
