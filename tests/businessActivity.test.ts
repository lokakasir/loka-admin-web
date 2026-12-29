import assert from 'node:assert/strict'
import test from 'node:test'
import { isOperating, openedOnly, otherActivities, primaryActivity, summarizeByKind, type ActivityMetric, type ActivityRow } from '../src/lib/businessActivity.ts'

const row = (activity_kind: ActivityRow['activity_kind'], counts: Partial<Record<ActivityMetric, [number, number, number]>>, extra: Partial<ActivityRow> = {}): ActivityRow => {
  const count = (metric: ActivityMetric) => {
    const [today, this_week, prev_week] = counts[metric] ?? [0, 0, 0]
    return { today, this_week, prev_week }
  }
  return {
    activity_kind, business_type_name: 'Jenis usaha', active_today: 0, active_this_week: 1,
    operations: { sales: count('sales'), orders: count('orders'), checkins: count('checkins'), classes: count('classes'), bookings: count('bookings'), rentals: count('rentals') },
    ...extra,
  }
}

test('kolam renang tanpa transaksi tetap beroperasi dari check-in', () => {
  const pool = row('member', { checkins: [2, 14, 20] })
  assert.deepEqual(primaryActivity(pool, 'week'), { metric: 'checkins', noun: 'check-in member', count: 14, previous: 20 })
  assert.equal(primaryActivity(pool, 'day').count, 2)
  assert.equal(primaryActivity(pool, 'day').previous, null)
  assert.equal(isOperating(pool, 'week'), true)
  assert.equal(openedOnly(pool, 'week'), false)
})

test('aktivitas di luar tanda utama tetap terhitung', () => {
  const padel = row('booking', { sales: [0, 3, 0] })
  assert.equal(primaryActivity(padel, 'week').count, 0)
  assert.equal(isOperating(padel, 'week'), true)
  assert.equal(isOperating(padel, 'day'), false)
  assert.deepEqual(otherActivities(padel, 'week'), [{ metric: 'sales', noun: 'nota penjualan', count: 3 }])
})

test('dibuka tanpa aktivitas', () => {
  assert.equal(openedOnly(row('sales', {}), 'week'), true)
  assert.equal(openedOnly(row('sales', {}), 'day'), false)
})

test('ringkasan per jenis usaha melewati jenis yang kosong', () => {
  const groups = summarizeByKind([
    row('member', { checkins: [1, 5, 9] }, { active_members: 40 }),
    row('member', {}, { active_members: 2 }),
    row('sales', { sales: [1, 8, 4] }, { sales_amount_this_week: 90000 }),
  ], 'week')
  assert.deepEqual(groups.map(g => [g.kind, g.operating, g.total, g.count, g.previous, g.activeMembers, g.sales]), [
    ['sales', 1, 1, 8, 4, 0, 90000],
    ['member', 1, 2, 5, 9, 42, 0],
  ])
})

test('bisnis tanpa jenis usaha tidak dihitung sebagai kuliner atau ritel', () => {
  const [group] = summarizeByKind([row('sales', { sales: [0, 2, 0] }, { business_type_name: '', business_vertical_name: '' })], 'week')
  assert.deepEqual([group.kind, group.label, group.count], ['unset', 'Jenis belum diisi', 2])
})

test('service lama: transaksi 7 hari dipakai, angka 24 jam tidak ditebak', () => {
  const old: ActivityRow = { active_today: 1, active_this_week: 1, trx_this_week: 6 }
  assert.equal(primaryActivity(old, 'week').count, 6)
  assert.equal(primaryActivity(old, 'day').count, null)
  assert.equal(isOperating(old, 'week'), true)
})
