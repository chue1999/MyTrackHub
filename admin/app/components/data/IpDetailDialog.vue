<script setup lang="ts">
import type { GeoInfo } from '~/types/api'

/** One IP address: rough location, who used it, and the latest actions from it. */
interface IpDetail {
  ip: string
  geo: GeoInfo | null
  shared: boolean
  totals: { events: number; users: number; devices: number; firstAt: string | null; lastAt: string | null }
  users: {
    id: string
    msisdn: string
    firstName: string | null
    lastName: string | null
    events: number
    lastAt: string
  }[]
  recent: {
    id: string
    occurredAt: string
    type: string
    name: string
    success: boolean | null
    result: string | null
    deviceModel: string | null
    msisdn: string | null
  }[]
}

const ip = defineModel<string | null>('ip', { default: null })
const api = useApi()
const data = ref<IpDetail | null>(null)
const loading = ref(false)
const failed = ref('')

watch(ip, async (v) => {
  data.value = null
  failed.value = ''
  if (!v) return
  loading.value = true
  try {
    data.value = await api<IpDetail>(`/users/ip/${encodeURIComponent(v)}`)
  } catch (e) {
    failed.value = errorMessage(e, 'Could not load this IP')
  } finally {
    loading.value = false
  }
})

const g = computed(() => data.value?.geo ?? null)
const facts = computed(() => {
  const x = g.value
  if (!x) return []
  return [
    { label: 'Country', value: x.countryName ? `${x.countryName} (${x.country})` : null },
    { label: 'Region', value: x.region },
    { label: 'City', value: x.city },
    { label: 'Coordinates', value: x.lat != null && x.lon != null ? `${x.lat}, ${x.lon}` : null },
    { label: 'Accuracy', value: x.radiusKm ? `± ${x.radiusKm.toLocaleString()} km` : null },
    { label: 'Time zone', value: x.timezone },
    { label: 'Network', value: x.private ? 'Private / internal address' : 'Public internet address' },
  ].filter((f) => f.value)
})
const mapUrl = computed(() =>
  g.value?.lat != null && g.value?.lon != null
    ? `https://www.openstreetmap.org/?mlat=${g.value.lat}&mlon=${g.value.lon}#map=5/${g.value.lat}/${g.value.lon}`
    : null,
)
</script>

<template>
  <v-dialog :model-value="!!ip" max-width="760" scrollable @update:model-value="(v) => !v && (ip = null)">
    <v-card rounded="xl">
      <v-card-item prepend-icon="mdi-map-marker-radius-outline">
        <v-card-title class="font-weight-bold">
          <span class="text-mono">{{ ip }}</span>
        </v-card-title>
        <v-card-subtitle>{{ g?.label || 'IP address' }}</v-card-subtitle>
        <template #append>
          <v-btn icon="mdi-close" variant="text" size="small" @click="ip = null" />
        </template>
      </v-card-item>
      <v-divider />

      <v-card-text>
        <div v-if="loading" class="text-center py-10"><v-progress-circular indeterminate color="primary" /></div>
        <v-alert v-else-if="failed" type="error" variant="tonal" :text="failed" />

        <template v-else-if="data">
          <!-- is it really the user's place? -->
          <v-alert
            v-if="data.shared"
            type="warning"
            variant="tonal"
            density="compact"
            class="mb-4"
            icon="mdi-router-network"
          >
            <strong>{{ data.totals.users.toLocaleString() }} different users</strong> come from this one IP. It is a
            shared gateway / proxy (operator network, Apigee or VPN), so this location is where that gateway is, not
            where the users are.
          </v-alert>
          <v-alert
            v-else-if="g?.private"
            type="info"
            variant="tonal"
            density="compact"
            class="mb-4"
            text="An internal (private) address: the request came through a company proxy, so the phone's own IP is not known."
          />

          <!-- numbers -->
          <div class="ip-tiles mb-4">
            <div class="ip-tile">
              <div class="ip-v">{{ data.totals.users.toLocaleString() }}</div>
              <div class="ip-l">Users</div>
            </div>
            <div class="ip-tile">
              <div class="ip-v">{{ data.totals.devices.toLocaleString() }}</div>
              <div class="ip-l">Devices</div>
            </div>
            <div class="ip-tile">
              <div class="ip-v">{{ data.totals.events.toLocaleString() }}</div>
              <div class="ip-l">Actions</div>
            </div>
            <div class="ip-tile">
              <div class="ip-v ip-small">{{ data.totals.firstAt ? formatDateTime(data.totals.firstAt) : '—' }}</div>
              <div class="ip-l">First seen</div>
            </div>
            <div class="ip-tile">
              <div class="ip-v ip-small">{{ data.totals.lastAt ? timeAgo(data.totals.lastAt) : '—' }}</div>
              <div class="ip-l">Last seen</div>
            </div>
          </div>

          <!-- location facts -->
          <div v-if="facts.length" class="ip-wrap mb-4">
            <table class="ip-table">
              <thead>
                <tr>
                  <th v-for="f in facts" :key="f.label">{{ f.label }}</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td v-for="f in facts" :key="f.label">{{ f.value }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div v-if="mapUrl" class="mb-4">
            <v-btn
              :href="mapUrl"
              target="_blank"
              variant="tonal"
              size="small"
              prepend-icon="mdi-map-outline"
              class="text-none"
              >Show on map (approximate)</v-btn
            >
          </div>

          <!-- users -->
          <div class="text-subtitle-2 font-weight-bold mb-2">Users from this IP</div>
          <div class="ip-wrap mb-4">
            <table class="ip-table">
              <thead>
                <tr>
                  <th>User</th>
                  <th>Phone</th>
                  <th class="text-end">Actions</th>
                  <th>Last</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="u in data.users" :key="u.id" class="ip-link" @click="navigateTo(`/users/${u.id}`)">
                  <td>{{ fullName(u) }}</td>
                  <td class="text-mono">{{ formatPhone(u.msisdn) }}</td>
                  <td class="text-end">{{ u.events.toLocaleString() }}</td>
                  <td>{{ timeAgo(u.lastAt) }}</td>
                </tr>
                <tr v-if="!data.users.length">
                  <td colspan="4" class="text-medium-emphasis">No logged-in user from this IP</td>
                </tr>
              </tbody>
            </table>
          </div>

          <!-- recent actions -->
          <div class="text-subtitle-2 font-weight-bold mb-2">Latest actions from this IP</div>
          <div class="ip-wrap">
            <table class="ip-table">
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Action</th>
                  <th>Phone</th>
                  <th>Device</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                <tr v-for="r in data.recent" :key="r.id" class="ip-link" @click="navigateTo(`/events/${r.id}`)">
                  <td class="text-no-wrap">{{ formatDateTime(r.occurredAt) }}</td>
                  <td class="ip-name">{{ r.name }}</td>
                  <td class="text-mono">{{ r.msisdn ? formatPhone(r.msisdn) : '—' }}</td>
                  <td>{{ r.deviceModel || '—' }}</td>
                  <td>
                    <v-chip
                      v-if="r.success !== null"
                      size="x-small"
                      :color="r.success ? 'success' : 'error'"
                      variant="tonal"
                      :title="r.result || ''"
                      >{{ r.success ? 'Success' : 'Failed' }}</v-chip
                    >
                    <span v-else class="text-medium-emphasis">—</span>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </template>
      </v-card-text>
    </v-card>
  </v-dialog>
</template>

<style scoped>
.ip-tiles {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 8px;
}
@media (max-width: 640px) {
  .ip-tiles {
    grid-template-columns: repeat(2, 1fr);
  }
}
.ip-tile {
  padding: 10px 12px;
  border-radius: 12px;
  background: rgba(var(--v-theme-on-surface), 0.05);
}
.ip-v {
  font-size: 1.3rem;
  font-weight: 800;
}
.ip-v.ip-small {
  font-size: 0.85rem;
  font-weight: 700;
}
.ip-l {
  font-size: 0.72rem;
  color: rgba(var(--v-theme-on-surface), 0.6);
}
.ip-wrap {
  overflow-x: auto;
  border-radius: 12px;
  border: 1px solid rgba(var(--v-theme-on-surface), 0.1);
}
.ip-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.82rem;
}
.ip-table th {
  text-align: left;
  padding: 8px 12px;
  font-size: 0.66rem;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.06em;
  white-space: nowrap;
  color: rgba(var(--v-theme-on-surface), 0.55);
  background: rgba(var(--v-theme-on-surface), 0.035);
}
.ip-table td {
  padding: 8px 12px;
  border-top: 1px solid rgba(var(--v-theme-on-surface), 0.06);
  white-space: nowrap;
}
.ip-name {
  max-width: 220px;
  overflow: hidden;
  text-overflow: ellipsis;
}
.ip-link {
  cursor: pointer;
}
.ip-link:hover {
  background: rgba(var(--v-theme-primary), 0.06);
}
</style>
