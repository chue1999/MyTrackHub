<script setup lang="ts">
import type { AppUser, GeoInfo, Paged, TrackedEvent } from '~/types/api'

interface UserDetail {
  user: AppUser
  summary: { totalEvents: number; screenViews: number; taps: number; sessions: number; failed: number }
  topScreens: { name: string; count: number }[]
  devices: { deviceId: string; deviceModel: string | null; platform: string | null; lastUsedAt: string }[]
  locations?: { ip: string; events: number; firstAt: string; lastAt: string; geo: GeoInfo | null }[]
  lastLocation?: { ip: string; lastAt: string; geo: GeoInfo | null } | null
}
const openIp = ref<string | null>(null)

const api = useApi()
const route = useRoute()
const id = computed(() => String(route.params.id))

const {
  data: detail,
  error,
  refresh: refreshDetail,
} = await useAsyncData(`user-${id.value}`, () => api<UserDetail>(`/users/${id.value}`))

const type = ref<string | null>(null)
const userFeature = ref<string | null>(null)
const userRange = ref({ from: '', to: '' })
const userSearch = ref('')
const userSearchDebounced = ref('')
let usTimer: ReturnType<typeof setTimeout> | undefined
watch(userSearch, (v) => {
  clearTimeout(usTimer)
  usTimer = setTimeout(() => {
    userSearchDebounced.value = (v || '').trim()
    page.value = 1
  }, 300)
})
const page = ref(1)
const pageSize = ref(50)
const { data: events, pending } = await useAsyncData(
  `user-events-${id.value}`,
  () =>
    api<Paged<TrackedEvent>>('/events', {
      query: {
        userId: id.value,
        type: type.value || undefined,
        search: userSearchDebounced.value || undefined,
        apis: userFeature.value ? Object.keys(FEATURE_BY_KEY[userFeature.value]!.apis).join(',') : undefined,
        from: rangeIso(userRange.value.from),
        to: rangeIso(userRange.value.to, true),
        page: page.value,
        pageSize: pageSize.value,
      },
    }),
  { watch: [type, userSearchDebounced, userFeature, userRange, page, pageSize] },
)
watch(type, () => (page.value = 1))

// ── features this user used ──
const { data: featureUsage } = await useAsyncData(
  `user-features-${id.value}`,
  () =>
    api<{ apis: { name: string; uses: number; succeeded: number; failed: number; lastAt: string }[] }>(
      '/stats/features',
      {
        query: {
          userId: id.value,
          // follows the activity date range; without one, the last year
          ...(userRange.value.from || userRange.value.to
            ? { from: rangeIso(userRange.value.from), to: rangeIso(userRange.value.to, true) }
            : { days: 365 }),
        },
      },
    ),
  { watch: [userRange] },
)
const userFeatures = computed(() => {
  const map = new Map<
    string,
    { key: string; label: string; icon: string; uses: number; failed: number; lastAt: string }
  >()
  for (const a of featureUsage.value?.apis ?? []) {
    const f = lookupApi(a.name)?.feature
    const key = f?.key ?? 'other'
    const row = map.get(key) ?? {
      key,
      label: f?.label ?? 'Other',
      icon: f?.icon ?? 'mdi-dots-horizontal',
      uses: 0,
      failed: 0,
      lastAt: a.lastAt,
    }
    row.uses += a.uses
    row.failed += a.failed
    if (a.lastAt > row.lastAt) row.lastAt = a.lastAt
    map.set(key, row)
  }
  return [...map.values()].sort((a, b) => b.uses - a.uses)
})
function filterFeature(key: string) {
  userFeature.value = userFeature.value === key || key === 'other' ? null : key
  page.value = 1
}

// ── edit user ──
const { admin: me } = useAuth()
const editOpen = ref(false)
const editForm = reactive({ firstName: '', lastName: '', note: '' })
const editSaving = ref(false)
const editError = ref('')
function openEdit() {
  if (!detail.value) return
  const u = detail.value.user
  Object.assign(editForm, { firstName: u.firstName ?? '', lastName: u.lastName ?? '', note: u.note ?? '' })
  editError.value = ''
  editOpen.value = true
}
async function saveEdit() {
  editSaving.value = true
  editError.value = ''
  try {
    const user = await api<AppUser>(`/users/${id.value}`, {
      method: 'PATCH',
      body: {
        firstName: editForm.firstName.trim() || null,
        lastName: editForm.lastName.trim() || null,
        note: editForm.note.trim() || null,
      },
    })
    if (detail.value) detail.value = { ...detail.value, user }
    editOpen.value = false
  } catch (e) {
    editError.value = errorMessage(e, 'Could not save')
  } finally {
    editSaving.value = false
  }
}

const refreshDetailSoon = debounce(() => refreshDetail(), 1500)
useLive().onEvents(({ user, events: incoming }) => {
  if (user?.id !== id.value) return
  if (detail.value) detail.value = { ...detail.value, user: { ...detail.value.user, ...user } }
  const mine = incoming.filter((e) => !type.value || e.type === type.value)
  if (events.value && page.value === 1 && mine.length) {
    const known = new Set(events.value.items.map((e) => e.id))
    const fresh = mine.filter((e) => !known.has(e.id)).reverse()
    events.value = {
      ...events.value,
      items: [...fresh, ...events.value.items],
      total: events.value.total + fresh.length,
    }
  }
  refreshDetailSoon()
})
</script>

<template>
  <div>
    <v-btn to="/users" variant="text" prepend-icon="mdi-arrow-left" class="mb-4 text-none">All users</v-btn>

    <v-alert v-if="error" type="error" variant="tonal" :text="errorMessage(error, 'Could not load this user')" />

    <template v-if="detail">
      <v-row>
        <v-col cols="12" lg="4">
          <v-card class="bordered">
            <v-card-text class="text-center pt-8">
              <v-avatar color="primary" size="80" class="mb-3">
                <span class="text-h5 font-weight-bold text-black">{{ initials(detail.user) }}</span>
              </v-avatar>
              <div class="text-h6 font-weight-bold">{{ fullName(detail.user) }}</div>
              <div class="text-body-1 text-mono text-medium-emphasis phone">{{ formatPhone(detail.user.msisdn) }}</div>
              <v-btn
                v-if="me?.role === 'admin'"
                size="small"
                variant="tonal"
                class="mt-3 text-none"
                prepend-icon="mdi-pencil-outline"
                @click="openEdit"
              >
                Edit
              </v-btn>
              <v-alert
                v-if="detail.user.note"
                variant="tonal"
                color="warning"
                density="compact"
                class="mt-3 text-left"
                icon="mdi-note-text-outline"
                style="white-space: pre-wrap"
              >
                {{ detail.user.note }}
              </v-alert>
            </v-card-text>
            <v-divider />
            <v-list density="compact" class="py-2">
              <v-list-item prepend-icon="mdi-login" title="Logins" :subtitle="String(detail.user.loginCount)" />
              <v-list-item
                prepend-icon="mdi-clock-outline"
                title="Last active"
                :subtitle="`${timeAgo(detail.user.lastSeenAt)} · ${formatDateTime(detail.user.lastSeenAt)}`"
              />
              <v-list-item
                prepend-icon="mdi-account-clock-outline"
                title="Last login"
                :subtitle="formatDateTime(detail.user.lastLoginAt)"
              />
              <v-list-item
                prepend-icon="mdi-calendar-plus"
                title="First seen"
                :subtitle="formatDateTime(detail.user.firstSeenAt)"
              />
              <v-list-item
                :prepend-icon="detail.user.platform === 'ios' ? 'mdi-apple' : 'mdi-android'"
                title="Device"
                :subtitle="
                  [detail.user.deviceModel, detail.user.appVersion && `app v${detail.user.appVersion}`]
                    .filter(Boolean)
                    .join(' · ') || '—'
                "
              />
            </v-list>
          </v-card>

          <v-row class="mt-1" dense>
            <v-col
              v-for="s in [
                { label: 'Actions', value: detail.summary.totalEvents, icon: 'mdi-lightning-bolt' },
                { label: 'Sessions', value: detail.summary.sessions, icon: 'mdi-timer-outline' },
                { label: 'Screens', value: detail.summary.screenViews, icon: 'mdi-cellphone-screenshot' },
                { label: 'Taps', value: detail.summary.taps, icon: 'mdi-gesture-tap' },
                { label: 'Failed', value: detail.summary.failed, icon: 'mdi-alert-circle-outline' },
                { label: 'Logins', value: detail.user.loginCount, icon: 'mdi-login' },
              ]"
              :key="s.label"
              cols="6"
            >
              <v-card class="bordered">
                <v-card-text class="pa-3">
                  <v-icon :icon="s.icon" size="18" color="primary" />
                  <div class="text-h6 font-weight-bold">{{ s.value.toLocaleString() }}</div>
                  <div class="text-caption text-medium-emphasis">{{ s.label }}</div>
                </v-card-text>
              </v-card>
            </v-col>
          </v-row>

          <v-card class="bordered mt-3">
            <v-card-item prepend-icon="mdi-apps">
              <v-card-title class="text-subtitle-1 font-weight-bold">Features used</v-card-title>
              <v-card-subtitle>Click one to see only those actions</v-card-subtitle>
            </v-card-item>
            <div class="uf-list">
              <button
                v-for="f in userFeatures"
                :key="f.key"
                type="button"
                class="uf-item"
                :class="{ on: userFeature === f.key }"
                @click="filterFeature(f.key)"
              >
                <v-icon :icon="f.icon" size="18" />
                <span class="flex-grow-1 text-left text-truncate">{{ f.label }}</span>
                <span v-if="f.failed" class="text-error font-weight-bold">{{ f.failed }} ✕</span>
                <strong>{{ f.uses }}</strong>
              </button>
              <div v-if="!userFeatures.length" class="text-body-2 text-medium-emphasis pa-2">
                No app features used yet
              </div>
            </div>
          </v-card>

          <v-card class="bordered mt-3">
            <v-card-item prepend-icon="mdi-package-variant">
              <v-card-title class="text-subtitle-1 font-weight-bold">Packages &amp; data</v-card-title>
              <v-card-subtitle v-if="detail.user.packagesUpdatedAt"
                >Checked {{ timeAgo(detail.user.packagesUpdatedAt) }} in the app</v-card-subtitle
              >
            </v-card-item>
            <v-card-text v-if="detail.user.activePackages?.length" class="pt-0">
              <div class="data-total">
                <div>
                  <div class="text-caption text-medium-emphasis">Data left</div>
                  <div class="text-h5 font-weight-black">{{ formatMb(detail.user.dataRemainMb) }}</div>
                </div>
                <div class="text-right">
                  <div class="text-caption text-medium-emphasis">Used</div>
                  <div class="text-subtitle-1 font-weight-bold">{{ formatMb(detail.user.dataUsedMb) }}</div>
                </div>
              </div>
              <div v-for="(pk, i) in detail.user.activePackages" :key="i" class="pkg">
                <div class="d-flex align-center justify-space-between ga-2">
                  <span class="font-weight-bold text-truncate">{{ pk.name || 'Package' }}</span>
                  <span class="text-body-2 font-weight-bold text-no-wrap">{{ formatMb(pk.remainMb) }} left</span>
                </div>
                <v-progress-linear
                  :model-value="pk.totalMb ? ((pk.usedMb ?? 0) / pk.totalMb) * 100 : 0"
                  :color="pk.totalMb && (pk.remainMb ?? 0) / pk.totalMb < 0.1 ? 'error' : 'primary'"
                  bg-color="grey-lighten-1"
                  height="8"
                  rounded
                  class="my-1"
                />
                <div class="d-flex justify-space-between text-caption text-medium-emphasis">
                  <span>{{ formatMb(pk.usedMb) }} of {{ formatMb(pk.totalMb) }} used</span>
                  <span v-if="pk.expiry">expires {{ pk.expiry }}</span>
                </div>
              </div>
            </v-card-text>
            <v-card-text v-else class="pt-0 text-medium-emphasis text-body-2">
              No package information yet. It appears after the user opens the app's home screen.
            </v-card-text>
          </v-card>

          <v-card class="bordered mt-3">
            <v-card-item prepend-icon="mdi-star-outline">
              <v-card-title class="text-subtitle-1 font-weight-bold">Favourite screens</v-card-title>
            </v-card-item>
            <v-list density="compact">
              <v-list-item v-for="s in detail.topScreens" :key="s.name" :title="s.name">
                <template #append
                  ><v-chip size="small" variant="tonal">{{ s.count }}</v-chip></template
                >
              </v-list-item>
              <v-list-item v-if="!detail.topScreens.length" subtitle="No screens yet" />
            </v-list>
          </v-card>

          <v-card v-if="detail.devices.length" class="bordered mt-3">
            <v-card-item prepend-icon="mdi-cellphone-link">
              <v-card-title class="text-subtitle-1 font-weight-bold">Devices</v-card-title>
            </v-card-item>
            <v-list density="compact">
              <v-list-item
                v-for="d in detail.devices"
                :key="d.deviceId"
                :prepend-icon="d.platform === 'ios' ? 'mdi-apple' : 'mdi-android'"
                :title="d.deviceModel || d.deviceId"
                :subtitle="`Last used ${timeAgo(d.lastUsedAt)}`"
              />
            </v-list>
          </v-card>

          <v-card class="bordered mt-3">
            <v-card-item prepend-icon="mdi-map-marker-radius-outline">
              <v-card-title class="text-subtitle-1 font-weight-bold">Locations (from IP)</v-card-title>
              <v-card-subtitle>
                Rough: mobile networks share IPs, so in Laos this is usually the country only
              </v-card-subtitle>
            </v-card-item>
            <v-card-text v-if="!detail.locations" class="text-body-2 text-medium-emphasis pt-0">
              The API on the server is not updated yet. Run <code>npm install</code> in <code>api</code> and restart
              <code>mytrackhub-api</code>.
            </v-card-text>
            <v-card-text v-else-if="!detail.locations.length" class="text-body-2 text-medium-emphasis pt-0">
              No IP address recorded for this user yet.
            </v-card-text>
            <div v-else class="loc-list">
              <button v-for="l in detail.locations" :key="l.ip" type="button" class="loc-row" @click="openIp = l.ip">
                <span
                  class="loc-icon"
                  :class="l.geo?.private ? 'lan' : l.geo?.country && l.geo.country !== 'LA' ? 'abroad' : 'home'"
                >
                  <v-icon
                    :icon="
                      l.geo?.private
                        ? 'mdi-lan'
                        : l.geo?.country && l.geo.country !== 'LA'
                          ? 'mdi-airplane'
                          : 'mdi-map-marker-outline'
                    "
                    size="18"
                  />
                </span>
                <span class="loc-main">
                  <span class="loc-title">
                    {{ l.geo?.label || 'Unknown location' }}
                    <v-chip
                      v-if="l.geo?.country && l.geo.country !== 'LA'"
                      size="x-small"
                      color="warning"
                      variant="tonal"
                      class="ml-1"
                      >Abroad?</v-chip
                    >
                  </span>
                  <span class="loc-sub">
                    <span class="text-mono">{{ l.ip }}</span> · {{ l.events.toLocaleString() }} actions · last
                    {{ timeAgo(l.lastAt) }}
                  </span>
                </span>
                <span class="loc-go">
                  Details
                  <v-icon icon="mdi-chevron-right" size="18" />
                </span>
              </button>
            </div>
          </v-card>
        </v-col>

        <v-col cols="12" lg="8">
          <v-card class="bordered">
            <v-card-item prepend-icon="mdi-timeline-text-outline">
              <v-card-title class="font-weight-bold">Activity</v-card-title>
              <v-card-subtitle>{{ (events?.total ?? 0).toLocaleString() }} actions, newest first</v-card-subtitle>
              <template #append>
                <div class="d-flex flex-wrap align-center ga-3">
                  <v-chip
                    v-if="userFeature"
                    closable
                    color="primary"
                    variant="tonal"
                    :prepend-icon="FEATURE_BY_KEY[userFeature]!.icon"
                    @click:close="userFeature = null"
                  >
                    {{ FEATURE_BY_KEY[userFeature]!.label }}
                  </v-chip>
                  <DateRange v-model="userRange" clearable dense />
                  <v-text-field
                    v-model="userSearch"
                    placeholder="Search this user's actions…"
                    prepend-inner-icon="mdi-magnify"
                    clearable
                    hide-details
                    density="compact"
                    style="width: 260px"
                  />
                  <v-select
                    v-model="type"
                    :items="EVENT_TYPE_OPTIONS"
                    label="Type"
                    clearable
                    hide-details
                    density="compact"
                    style="width: 170px"
                  />
                </div>
              </template>
            </v-card-item>
            <EventTable
              v-model:page="page"
              v-model:page-size="pageSize"
              :items="events?.items ?? []"
              :total="events?.total ?? 0"
              :loading="pending"
            />
          </v-card>
        </v-col>
      </v-row>

      <v-dialog v-model="editOpen" max-width="480">
        <v-card rounded="xl">
          <v-card-item prepend-icon="mdi-account-edit-outline">
            <v-card-title class="font-weight-bold">Edit user</v-card-title>
            <v-card-subtitle class="text-mono phone">{{ formatPhone(detail.user.msisdn) }}</v-card-subtitle>
          </v-card-item>
          <v-card-text>
            <v-text-field v-model="editForm.firstName" label="First name" />
            <v-text-field v-model="editForm.lastName" label="Last name" />
            <v-textarea v-model="editForm.note" label="Internal note (only staff see this)" rows="3" auto-grow />
            <v-alert type="info" variant="tonal" density="compact" class="mb-2">
              The app sends the customer's real name when they open it, which may replace an edited name.
            </v-alert>
            <v-alert v-if="editError" type="error" variant="tonal" density="compact" :text="editError" />
          </v-card-text>
          <v-card-actions class="pa-4 pt-0">
            <v-spacer />
            <v-btn variant="text" class="text-none" @click="editOpen = false">Cancel</v-btn>
            <v-btn color="secondary" variant="flat" class="text-none" :loading="editSaving" @click="saveEdit"
              >Save</v-btn
            >
          </v-card-actions>
        </v-card>
      </v-dialog>
    </template>
    <IpDetailDialog v-model:ip="openIp" />
  </div>
</template>

<style scoped>
.loc-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 0 12px 12px;
}
.loc-row {
  display: flex;
  align-items: center;
  gap: 12px;
  width: 100%;
  padding: 10px 12px;
  border-radius: 14px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1);
  background: rgba(var(--v-theme-on-surface), 0.03);
  color: inherit;
  text-align: left;
  cursor: pointer;
  transition:
    background 0.15s,
    border-color 0.15s,
    transform 0.15s;
}
.loc-row:hover {
  background: rgba(var(--v-theme-primary), 0.08);
  border-color: rgba(var(--v-theme-primary), 0.5);
  transform: translateY(-1px);
}
.loc-icon {
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: grid;
  place-items: center;
}
.loc-icon.home {
  background: rgba(var(--v-theme-success), 0.14);
  color: rgb(var(--v-theme-success));
}
.loc-icon.abroad {
  background: rgba(var(--v-theme-warning), 0.16);
  color: rgb(var(--v-theme-warning));
}
.loc-icon.lan {
  background: rgba(var(--v-theme-on-surface), 0.08);
}
.loc-main {
  display: flex;
  flex-direction: column;
  min-width: 0;
  flex: 1;
}
.loc-title {
  font-weight: 600;
  font-size: 0.92rem;
}
.loc-sub {
  font-size: 0.75rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.loc-go {
  flex: none;
  display: flex;
  align-items: center;
  gap: 2px;
  font-size: 0.78rem;
  font-weight: 700;
  color: rgb(var(--v-theme-primary));
}
.uf-list {
  padding: 0 12px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.uf-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: 10px;
  font-size: 0.9rem;
  cursor: pointer;
}
.uf-item:hover {
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.uf-item.on {
  background: rgba(var(--v-theme-primary), 0.16);
  font-weight: 700;
}
.data-total {
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  padding: 12px 14px;
  margin-bottom: 10px;
  border-radius: 12px;
  background: rgba(var(--v-theme-primary), 0.12);
}
.pkg + .pkg {
  margin-top: 12px;
}
</style>
