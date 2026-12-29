// Aktivitas usaha menurut jenisnya. Gym dan kolam renang diukur dari check-in
// member, lapangan dari booking, biliar/PS dari sesi sewa, jasa dari nota yang
// masuk, kuliner dan ritel dari nota penjualan. Jenisnya ditentukan server
// (`activity_kind`, loka-kasir-service entity/activity_kind.go).

/** `unset` hanya ada di panel: bisnis yang belum mengisi jenis usahanya. */
export type ActivityKind = 'unset' | 'member' | 'booking' | 'rental' | 'service' | 'sales'
export type ActivityMetric = 'sales' | 'orders' | 'checkins' | 'classes' | 'bookings' | 'rentals'
export type ActivityPeriod = 'day' | 'week'

/** 24 jam terakhir, 7 hari terakhir, dan 7 hari sebelumnya. */
export interface ActivityCount { today: number; this_week: number; prev_week: number }
export type BusinessOperations = Record<ActivityMetric, ActivityCount>

/** Bagian baris pemakaian yang dibutuhkan di sini. Service lama tidak mengirim `operations`. */
export interface ActivityRow {
  activity_kind?: ActivityKind
  business_type_name?: string
  business_vertical_name?: string
  operations?: BusinessOperations
  trx_this_week?: number
  active_today: number
  active_this_week: number
  active_members?: number
  sales_amount_today?: number
  sales_amount_this_week?: number
}

export const ACTIVITY_KINDS: { kind: ActivityKind; label: string; metric: ActivityMetric }[] = [
  { kind: 'sales', label: 'Kuliner & ritel', metric: 'sales' },
  { kind: 'service', label: 'Jasa', metric: 'orders' },
  { kind: 'member', label: 'Gym & renang', metric: 'checkins' },
  { kind: 'booking', label: 'Lapangan', metric: 'bookings' },
  { kind: 'rental', label: 'Sewa meja & unit', metric: 'rentals' },
  { kind: 'unset', label: 'Jenis belum diisi', metric: 'sales' },
]

export const METRIC_NOUNS: Record<ActivityMetric, string> = {
  sales: 'nota penjualan',
  orders: 'nota jasa masuk',
  checkins: 'check-in member',
  classes: 'hadir di kelas',
  bookings: 'booking',
  rentals: 'sesi sewa',
}

const METRICS = Object.keys(METRIC_NOUNS) as ActivityMetric[]

/** Server menyebut bisnis tanpa jenis usaha `sales`; di sini dipisah agar tidak terbaca sebagai kuliner atau ritel. */
export function activityKind(row: ActivityRow) {
  const kind = row.business_type_name || row.business_vertical_name ? row.activity_kind : 'unset'
  return ACTIVITY_KINDS.find(k => k.kind === kind) ?? ACTIVITY_KINDS[0]
}

const inPeriod = (count: ActivityCount, period: ActivityPeriod) => period === 'day' ? count.today : count.this_week

/** Angka satu metrik; `null` bila service belum mengirimnya (bukan nol). */
export function metricCount(row: ActivityRow, metric: ActivityMetric, period: ActivityPeriod): number | null {
  if (row.operations) return inPeriod(row.operations[metric], period)
  return metric === 'sales' && period === 'week' ? row.trx_this_week ?? null : null
}

/** Tanda utama usaha ini pada periode terpilih, beserta 7 hari sebelumnya. */
export function primaryActivity(row: ActivityRow, period: ActivityPeriod) {
  const { metric } = activityKind(row)
  return {
    metric,
    noun: METRIC_NOUNS[metric],
    count: metricCount(row, metric, period),
    previous: period === 'week' ? row.operations?.[metric].prev_week ?? null : null,
  }
}

/** Aktivitas lain yang tidak nol, mis. nota minuman di gym atau booking di salon. */
export function otherActivities(row: ActivityRow, period: ActivityPeriod) {
  const { metric: primary } = activityKind(row)
  return METRICS.filter(metric => metric !== primary)
    .map(metric => ({ metric, noun: METRIC_NOUNS[metric], count: metricCount(row, metric, period) ?? 0 }))
    .filter(item => item.count > 0)
}

/** Usaha berjalan bila ada aktivitas apa pun, tidak hanya tanda utamanya. */
export function isOperating(row: ActivityRow, period: ActivityPeriod): boolean {
  return METRICS.some(metric => (metricCount(row, metric, period) ?? 0) > 0)
}

export const wasOperatingPrevWeek = (row: ActivityRow) =>
  !!row.operations && METRICS.some(metric => row.operations![metric].prev_week > 0)

export const hasActiveUsers = (row: ActivityRow, period: ActivityPeriod) =>
  (period === 'day' ? row.active_today : row.active_this_week) > 0

/** Aplikasinya dibuka, tetapi tidak ada aktivitas usaha yang tercatat. */
export const openedOnly = (row: ActivityRow, period: ActivityPeriod) =>
  hasActiveUsers(row, period) && !isOperating(row, period)

export const salesAmount = (row: ActivityRow, period: ActivityPeriod) =>
  (period === 'day' ? row.sales_amount_today : row.sales_amount_this_week) ?? null

/** Ringkasan per jenis usaha; jenis tanpa bisnis tidak ditampilkan. */
export function summarizeByKind(rows: ActivityRow[], period: ActivityPeriod) {
  return ACTIVITY_KINDS.map(({ kind, label, metric }) => {
    const group = rows.filter(row => activityKind(row).kind === kind)
    const sum = (read: (row: ActivityRow) => number | null | undefined) => group.reduce((n, row) => n + (read(row) ?? 0), 0)
    return {
      kind, label, noun: METRIC_NOUNS[metric],
      total: group.length,
      operating: group.filter(row => isOperating(row, period)).length,
      count: sum(row => metricCount(row, metric, period)),
      previous: period === 'week' ? sum(row => row.operations?.[metric].prev_week) : null,
      activeMembers: sum(row => row.active_members),
      sales: sum(row => salesAmount(row, period)),
    }
  }).filter(group => group.total > 0)
}
