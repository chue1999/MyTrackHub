<script setup lang="ts">
/**
 * One value in a DataView table, styled by what it is:
 * phone number, money, date, ID code, short label (badge) or plain text.
 */
export type CellKind = 'empty' | 'text' | 'strong' | 'phone' | 'money' | 'date' | 'id' | 'badge'
export type Cell = {
  kind: CellKind
  text: string
  /** date → the time; shown smaller under the text */
  sub?: string
  /** badge colour */
  tone?: 'good' | 'bad' | 'plain'
  icon?: string
}
defineProps<{ cell: Cell }>()

/** Long text is cut with "…"; clicking it shows (or hides) the whole text. */
function toggle(e: MouseEvent) {
  const el = e.currentTarget as HTMLElement
  if (el.classList.contains('open') || el.scrollWidth > el.clientWidth) el.classList.toggle('open')
}
</script>

<template>
  <span v-if="cell.kind === 'empty'" class="dc-empty">—</span>

  <span v-else-if="cell.kind === 'phone'" class="dc-phone">
    <v-icon icon="mdi-phone-outline" size="14" class="dc-phone-icon" />{{ cell.text }}
  </span>

  <span v-else-if="cell.kind === 'money'" class="dc-money">{{ cell.text }}</span>

  <span v-else-if="cell.kind === 'date'" class="dc-date">
    <span class="dc-date-day">{{ cell.text }}</span>
    <span v-if="cell.sub" class="dc-date-time">{{ cell.sub }}</span>
  </span>

  <code v-else-if="cell.kind === 'id'" class="dc-id clip" :title="cell.text" @click="toggle">{{ cell.text }}</code>

  <span v-else-if="cell.kind === 'badge'" class="dc-badge" :class="cell.tone">
    <v-icon v-if="cell.icon" :icon="cell.icon" size="14" />{{ cell.text }}
  </span>

  <div v-else class="clip cell" :class="{ 'dc-strong': cell.kind === 'strong' }" :title="cell.text" @click="toggle">
    {{ cell.text }}
  </div>
</template>

<style scoped>
.dc-empty {
  color: rgba(var(--v-theme-on-surface), 0.35);
}
.dc-strong {
  font-weight: 700;
}
.dc-phone {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dc-phone-icon {
  opacity: 0.45;
}
.dc-money {
  font-weight: 800;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}
.dc-date {
  display: inline-flex;
  flex-direction: column;
  line-height: 1.25;
  white-space: nowrap;
}
.dc-date-day {
  font-weight: 600;
}
.dc-date-time {
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
  color: rgba(var(--v-theme-on-surface), 0.55);
}
.dc-id {
  display: inline-block;
  max-width: 260px;
  padding: 2px 8px;
  border-radius: 6px;
  font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
  font-size: 0.78rem;
  letter-spacing: 0.01em;
  background: rgba(var(--v-theme-on-surface), 0.06);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.08);
}
.dc-badge {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 0.78rem;
  font-weight: 700;
  white-space: nowrap;
  background: rgba(var(--v-theme-on-surface), 0.07);
  color: rgba(var(--v-theme-on-surface), 0.8);
}
.dc-badge.good {
  background: rgba(var(--v-theme-success), 0.14);
  color: rgb(var(--v-theme-success));
}
.dc-badge.bad {
  background: rgba(var(--v-theme-error), 0.12);
  color: rgb(var(--v-theme-error));
}
.clip {
  display: block;
  min-width: 0;
  max-width: 100%;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
  cursor: default;
}
.clip.cell {
  max-width: 320px;
}
.dc-id.clip {
  display: inline-block;
  max-width: 260px;
}
.clip.open {
  white-space: normal;
  overflow-wrap: anywhere;
  cursor: pointer;
}
.clip:not(.open):hover {
  cursor: pointer;
}
</style>
