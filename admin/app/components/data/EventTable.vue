<script setup lang="ts">
import type { GeoInfo, TrackedEvent, JsonRecord } from '~/types/api'

const props = defineProps<{
  items: TrackedEvent[]
  total: number
  loading?: boolean
  showUser?: boolean
}>()
const openIp = ref<string | null>(null)
/** Rough location from the event's IP (sent by the API). */
const geoOf = (e: TrackedEvent) => (e as TrackedEvent & { geo?: GeoInfo | null }).geo ?? null
/** HTTP status, result code and network error of a failed call, as small tags. */
function failCodes(e: TrackedEvent) {
  const pr = (e.properties ?? {}) as JsonRecord
  const out: string[] = []
  if (pr.status != null) out.push(`HTTP ${pr.status}`)
  if (pr.resultCode != null) out.push(`Code ${pr.resultCode}`)
  if (pr.error) out.push(String(pr.error))
  if (pr.ms != null) out.push(`${pr.ms} ms`)
  return out
}
/** Failed purchase: balance before vs package price. */
function balanceOf(e: TrackedEvent) {
  const b = (e as TrackedEvent & { balanceBefore?: { amount: number } | null }).balanceBefore
  if (!b) return null
  const raw = ((e.properties ?? {}) as JsonRecord).purchase as JsonRecord | undefined
  const price = raw?.price != null && Number.isFinite(Number(raw.price)) ? Number(raw.price) : null
  return { bal: b.amount, price, short: price != null && price > b.amount ? price - b.amount : 0 }
}
const page = defineModel<number>('page', { default: 1 })
const pageSize = defineModel<number>('pageSize', { default: 50 })

const headers = computed(() => [
  { title: 'Time', key: 'occurredAt', sortable: false, width: 150 },
  ...(props.showUser ? [{ title: 'User', key: 'user', sortable: false, width: 210 }] : []),
  { title: 'What they did', key: 'action', sortable: false },
  { title: 'Details', key: 'details', sortable: false },
  { title: 'Result', key: 'success', sortable: false, width: 110, align: 'center' as const },
  { title: '', key: 'open', sortable: false, width: 44 },
])

function open(e: TrackedEvent) {
  navigateTo(`/events/${e.id}`)
}

const iconColor = (e: TrackedEvent) => {
  if (e.type === 'api') return e.success === false ? 'error' : e.success ? 'success' : 'purple'
  if (e.type === 'logout') return e.name === 'logout_to_password' ? '#eb6834' : '#2a78d6'
  return EVENT_META[e.type]?.color
}
const iconOf = (e: TrackedEvent) =>
  e.type === 'logout' && e.name === 'logout_to_password' ? 'mdi-lock-clock' : EVENT_META[e.type]?.icon
const p = (e: TrackedEvent) => e.properties as JsonRecord

function onRowClick(_: unknown, { item }: { item: TrackedEvent }) {
  open(item)
}
</script>

<template>
  <div>
    <v-data-table-server
      v-model:page="page"
      v-model:items-per-page="pageSize"
      :headers="headers"
      :items="items"
      :items-length="total"
      :loading="loading"
      :items-per-page-options="[25, 50, 100, 200]"
      item-value="id"
      hover
      density="comfortable"
      class="event-table"
      @click:row="onRowClick"
    >
      <!-- time -->
      <template #item.occurredAt="{ item }">
        <div class="py-2">
          <div class="text-body-2 font-weight-bold text-mono">{{ formatTime(item.occurredAt) }}</div>
          <div class="text-caption text-medium-emphasis">
            {{
              new Date(item.occurredAt).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric' })
            }}
          </div>
        </div>
      </template>

      <!-- user -->
      <template #item.user="{ item }">
        <NuxtLink
          v-if="item.user"
          :to="`/users/${item.user.id}`"
          class="d-flex align-center ga-2 text-decoration-none user-link"
          @click.stop
        >
          <v-avatar color="primary" variant="tonal" size="32">
            <span class="text-caption font-weight-bold">{{ initials(item.user) }}</span>
          </v-avatar>
          <div style="min-width: 0">
            <div class="text-body-2 font-weight-medium text-truncate">{{ fullName(item.user) }}</div>
            <div class="text-caption text-medium-emphasis text-mono phone">{{ formatPhone(item.user.msisdn) }}</div>
            <div
              v-if="geoOf(item)"
              class="text-caption text-medium-emphasis geo"
              :title="`${geoOf(item)!.ip} · click for details`"
              @click.stop.prevent="openIp = geoOf(item)!.ip"
            >
              <v-icon :icon="geoOf(item)!.private ? 'mdi-lan' : 'mdi-map-marker-outline'" size="12" />
              {{ geoOf(item)!.private ? 'Internal IP' : geoOf(item)!.countryName || geoOf(item)!.label }}
            </div>
          </div>
        </NuxtLink>
        <div v-else>
          <span class="text-caption text-medium-emphasis">Not logged in</span>
          <div
            v-if="geoOf(item)"
            class="text-caption text-medium-emphasis geo"
            :title="`${geoOf(item)!.ip} · click for details`"
            @click.stop.prevent="openIp = geoOf(item)!.ip"
          >
            <v-icon :icon="geoOf(item)!.private ? 'mdi-lan' : 'mdi-map-marker-outline'" size="12" />
            {{ geoOf(item)!.private ? 'Internal IP' : geoOf(item)!.countryName || geoOf(item)!.label }}
          </div>
        </div>
      </template>

      <!-- action -->
      <template #item.action="{ item }">
        <div class="d-flex align-center ga-3 py-2">
          <v-avatar :color="iconColor(item)" variant="tonal" rounded="lg" size="34">
            <v-icon :icon="iconOf(item)" size="18" />
          </v-avatar>
          <div style="min-width: 0">
            <div class="text-body-2 font-weight-bold">{{ eventTitle(item) }}</div>
            <div class="text-caption text-medium-emphasis text-truncate" style="max-width: 280px">
              <span v-if="featureOf(item)" class="feature-tag">
                <v-icon :icon="featureOf(item)!.icon" size="13" />{{ featureOf(item)!.label }}
              </span>
              <template v-else>{{ EVENT_META[item.type]?.label }}</template>
              <template v-if="item.screen && item.type !== 'screen_view'"> · {{ screenLabel(item.screen) }}</template>
            </div>
          </div>
        </div>
      </template>

      <!-- details -->
      <template #item.details="{ item }">
        <div class="py-2">
          <div v-if="item.type === 'api' && apiSummaryLine(item)" class="summary">{{ apiSummaryLine(item) }}</div>
          <!-- failed: why, in full, plus codes and (purchases) the balance -->
          <div v-if="item.success === false" class="fail">
            <div class="fail-reason">
              <v-icon icon="mdi-alert-circle-outline" size="15" />
              <span>{{ item.result || 'Failed (no message from the server)' }}</span>
            </div>
            <div v-if="failCodes(item).length" class="fail-codes">
              <span v-for="c in failCodes(item)" :key="c" class="fail-code">{{ c }}</span>
            </div>
            <div v-if="balanceOf(item)" class="fail-money">
              <span class="fm"
                >Balance <b>{{ formatMoney(balanceOf(item)!.bal) }}</b></span
              >
              <span v-if="balanceOf(item)!.price != null" class="fm"
                >Needs <b>{{ formatMoney(balanceOf(item)!.price) }}</b></span
              >
              <span v-if="balanceOf(item)!.short" class="fm short"
                >Short by <b>{{ formatMoney(balanceOf(item)!.short) }}</b></span
              >
              <span v-else-if="balanceOf(item)!.price != null" class="fm ok">Balance enough</span>
            </div>
          </div>
          <div v-else-if="item.result" class="text-body-2 text-truncate text-medium-emphasis" style="max-width: 360px">
            {{ item.result }}
          </div>
          <div v-if="item.type === 'api'" class="text-caption text-medium-emphasis text-mono">
            {{ item.name.split(' ')[0] }} {{ screenLabel(item.name.split(' ')[1] ?? '') }}
            <template v-if="p(item).ms != null"> · {{ p(item).ms }} ms</template>
          </div>
          <div v-else-if="item.type === 'logout' && p(item).reason" class="text-body-2 text-medium-emphasis">
            <v-icon
              :icon="item.name === 'logout_to_password' ? 'mdi-lock-clock' : 'mdi-logout'"
              size="14"
              class="mr-1"
            />{{ logoutReason(p(item).reason) }}
          </div>
          <div
            v-else-if="item.type === 'screen_view' && item.name.includes('/')"
            class="text-caption text-medium-emphasis text-mono text-truncate"
            style="max-width: 360px"
          >
            {{ item.name }}
          </div>
        </div>
      </template>

      <!-- result -->
      <template #item.success="{ item }">
        <v-chip
          v-if="item.success !== null && item.success !== undefined"
          size="small"
          :color="item.success ? 'success' : 'error'"
          variant="flat"
          :prepend-icon="item.success ? 'mdi-check' : 'mdi-close'"
        >
          {{ item.success ? 'Success' : 'Failed' }}
        </v-chip>
        <span v-else class="text-medium-emphasis">—</span>
      </template>

      <template #item.open>
        <v-icon icon="mdi-chevron-right" class="text-medium-emphasis" />
      </template>

      <template #no-data>
        <div class="py-10 text-medium-emphasis">
          <v-icon icon="mdi-timeline-clock-outline" size="40" class="mb-2" />
          <div>No activity found</div>
        </div>
      </template>
    </v-data-table-server>
    <IpDetailDialog v-model:ip="openIp" />
  </div>
</template>

<style scoped>
.geo {
  display: flex;
  align-items: center;
  gap: 3px;
  cursor: pointer;
}
.geo:hover {
  color: rgb(var(--v-theme-primary)) !important;
  text-decoration: underline;
}
.fail {
  display: flex;
  flex-direction: column;
  gap: 5px;
  margin: 2px 0 4px;
  max-width: 460px;
}
.fail-reason {
  display: flex;
  align-items: flex-start;
  gap: 6px;
  font-size: 0.85rem;
  font-weight: 600;
  line-height: 1.35;
  white-space: normal;
  color: rgb(var(--v-theme-error));
}
.fail-reason .v-icon {
  margin-top: 2px;
  flex: none;
}
.fail-codes,
.fail-money {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}
.fail-code {
  font-family: Menlo, Consolas, monospace;
  font-size: 0.7rem;
  padding: 1px 7px;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), 0.07);
  color: rgba(var(--v-theme-on-surface), 0.7);
}
.fm {
  font-size: 0.75rem;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), 0.06);
  white-space: nowrap;
}
.fm b {
  font-variant-numeric: tabular-nums;
}
.fm.short {
  background: rgba(var(--v-theme-error), 0.14);
  color: rgb(var(--v-theme-error));
}
.fm.ok {
  background: rgba(var(--v-theme-success), 0.14);
  color: rgb(var(--v-theme-success));
}
.event-table :deep(tbody tr) {
  cursor: pointer;
}
.event-table :deep(thead th) {
  font-weight: 700 !important;
  text-transform: uppercase;
  font-size: 0.72rem !important;
  letter-spacing: 0.04em;
  color: rgba(var(--v-theme-on-surface), 0.6) !important;
}
.feature-tag {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  font-weight: 700;
  color: #8a5a00;
}
.v-theme--dark .feature-tag {
  color: #fcd021;
}
.summary {
  display: inline-block;
  font-weight: 700;
  font-size: 0.875rem;
  padding: 2px 8px;
  margin-bottom: 2px;
  border-radius: 6px;
  background: rgba(var(--v-theme-on-surface), 0.06);
}
.user-link {
  color: inherit;
}
</style>
