import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import Select from '../components/ui/Select'
import DetailLink from '../components/ui/DetailLink'
import DetailModal from '../components/ui/DetailModal'
import Pagination from '../components/ui/Pagination'
import { Card, StatCard } from '../components/ui/Card'
import { AnalyticsHeader, AnalyticsState } from '../components/analytics/AnalyticsUI'
import { useListQuery, usePageBounds } from '../hooks/useListQuery'
import { useAnalytics } from '../hooks/useAnalytics'
import { getActiveUsers } from '../api/admin'
import type { ActiveUsersStats, BusinessActiveUsers } from '../api/admin'
import { calendarSeries, dailySeries, formatDate, formatHours, formatNumber, percentage } from '../lib/analytics'
import {
  ACTIVITY_KINDS, METRIC_NOUNS, activityKind, hasActiveUsers, isOperating, openedOnly, otherActivities, primaryActivity,
  salesAmount, summarizeByKind, wasOperatingPrevWeek, type ActivityPeriod,
} from '../lib/businessActivity'
import { formatMoneyShort } from '../lib/dashboard'
import { formatMoney } from '../lib/sales'
import { planBucketLabel } from '../lib/membership'

const LIMIT = 15

/** Pilihan dua atau tiga keadaan yang saling menggantikan. */
function Segmented<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: readonly (readonly [T, string])[]; onChange: (value: T) => void }) {
  return <div role="group" aria-label={label} className="inline-flex rounded-lg border border-slate-200 bg-white p-0.5 text-sm">
    {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}
      className={`rounded-md px-3 py-1.5 font-medium transition-colors ${value === key ? 'bg-indigo-600 text-white' : 'text-slate-600 hover:bg-slate-50'}`}>{text}</button>)}
  </div>
}

function PlanBadge({ plan }: { plan?: string }) {
  const key = plan?.toLowerCase()
  // `free` dari server = tanpa langganan berlaku (trial/Pro sudah berakhir).
  const label = plan ? planBucketLabel(plan) : '—'
  return <span className={`inline-flex rounded-md px-2 py-1 text-xs font-medium ${key?.startsWith('pro') ? 'bg-indigo-50 text-indigo-700' : key === 'trial' ? 'bg-amber-50 text-amber-700' : 'bg-slate-100 text-slate-500'}`}>{label}</span>
}

const TRENDS = [['operating', 'Bisnis beroperasi'], ['hours', 'Durasi sesi']] as const

function TrendCard({ stats }: { stats: ActiveUsersStats }) {
  const [chosen, setChosen] = useState<'operating' | 'hours'>('operating')
  const trend = stats.operating_trend ? chosen : 'hours'
  const operating = trend === 'operating'
  const data = operating
    ? calendarSeries(stats.operating_trend, point => point.businesses)
    : dailySeries(stats.daily_trend, 14, point => point.hours)
  return <Card className="h-full" title="Tren 14 hari"
    description={operating ? 'Bisnis yang punya nota, check-in, booking, atau sewa per tanggal WIB' : 'Total durasi sesi aplikasi per tanggal UTC'}>
    {stats.operating_trend && <div className="mb-4"><Segmented label="Data tren" value={trend} options={TRENDS} onChange={setChosen} /></div>}
    <ResponsiveContainer width="100%" height={344}>
      <BarChart data={data} margin={{ left: -12, right: 8 }}>
        <CartesianGrid strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11 }} tickLine={false} axisLine={false} minTickGap={24} />
        <YAxis tick={{ fontSize: 11 }} tickLine={false} axisLine={false} allowDecimals={false} unit={operating ? '' : ' j'} />
        <Tooltip formatter={value => operating ? [formatNumber(Number(value)), 'Bisnis beroperasi'] : [formatHours(Number(value)), 'Durasi sesi']} />
        <Bar dataKey="value" fill="var(--color-indigo-600)" radius={[4, 4, 0, 0]} maxBarSize={28} isAnimationActive={false} />
      </BarChart>
    </ResponsiveContainer>
    {!data.some(point => point.value > 0) && <p className="text-center text-xs text-slate-500">Belum ada {operating ? 'aktivitas usaha' : 'durasi sesi'} tercatat pada periode ini.</p>}
  </Card>
}

/** Rincian aktivitas menurut jenis usaha; tiap baris menyaring tabel di bawah. */
function KindCard({ rows, period, selected, onSelect }: { rows: BusinessActiveUsers[]; period: ActivityPeriod; selected: string; onSelect: (kind: string) => void }) {
  return <Card title="Aktivitas menurut jenis usaha" description="Pilih satu jenis untuk menyaring daftar bisnis">
    <ul className="divide-y divide-slate-200">
      {summarizeByKind(rows, period).map(group => {
        const active = selected === group.kind
        const extra = [
          group.activeMembers > 0 && `${formatNumber(group.activeMembers)} member aktif`,
          group.sales > 0 && `nilai nota ${formatMoneyShort(group.sales)}`,
        ].filter(Boolean).join(' · ')
        return <li key={group.kind}>
          <button type="button" aria-pressed={active} onClick={() => onSelect(active ? '' : group.kind)}
            className={`-mx-2 block w-[calc(100%+1rem)] rounded-lg px-2 py-3 text-left transition-colors ${active ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
            <span className="flex items-baseline justify-between gap-4">
              <span className={`text-sm font-medium ${active ? 'text-indigo-700' : 'text-slate-800'}`}>{group.label}</span>
              <span className="text-right text-sm tabular-nums text-slate-900"><span className="font-semibold">{formatNumber(group.count)}</span> {group.noun}</span>
            </span>
            <span className="mt-2 block h-1.5 overflow-hidden rounded-full bg-slate-200" aria-hidden>
              <span className="block h-full rounded-full bg-indigo-500" style={{ width: `${percentage(group.operating, group.total)}%` }} />
            </span>
            <span className="mt-1.5 flex flex-wrap justify-between gap-x-4 text-xs text-slate-500 tabular-nums">
              <span>{formatNumber(group.operating)} dari {formatNumber(group.total)} bisnis beroperasi</span>
              <span>{[group.previous != null && `7 hari sebelumnya ${formatNumber(group.previous)}`, extra].filter(Boolean).join(' · ')}</span>
            </span>
          </button>
        </li>
      })}
    </ul>
  </Card>
}

function ActivityCell({ row, period }: { row: BusinessActiveUsers; period: ActivityPeriod }) {
  const { count, noun, previous } = primaryActivity(row, period)
  return <>
    <p className="whitespace-nowrap"><span className={`tabular-nums ${count ? 'font-semibold text-slate-900' : 'text-slate-500'}`}>{formatNumber(count)}</span> <span className="text-slate-500">{noun}</span></p>
    {previous != null && (previous > 0 || !!count) && <p className="mt-1 text-xs text-slate-500 tabular-nums">7 hari sebelumnya {formatNumber(previous)}</p>}
  </>
}

export default function UsagePage() {
  const { data: stats, loading, error, updatedAt, refresh } = useAnalytics(getActiveUsers)
  const { params, page, setPage, setFilters } = useListQuery()
  const period: ActivityPeriod = params.get('period') === 'day' ? 'day' : 'week'
  const periodLabel = period === 'day' ? '24 jam' : '7 hari'
  const search = params.get('search') ?? ''
  const kind = params.get('kind') ?? ''
  // `selling` adalah nama lama filter ini di tautan yang sudah tersimpan.
  const filter = params.get('activity') === 'selling' ? 'operating' : params.get('activity') ?? 'all'
  const sort = params.get('sort') === 'transactions' ? 'activity' : params.get('sort') ?? 'recent'
  const rows = stats?.businesses ?? []
  const available = rows.every(row => row.operations) || period === 'week'
  const activeKey = period === 'day' ? 'active_today' : 'active_this_week'
  const hoursKey = period === 'day' ? 'hours_today' : 'hours_this_week'
  const apiKey = period === 'day' ? 'api_calls_today' : 'api_calls_this_week'

  const operating = rows.filter(row => isOperating(row, period)).length
  const operatingBefore = rows.filter(wasOperatingPrevWeek).length
  const idle = rows.filter(row => openedOnly(row, period)).length
  const opened = rows.filter(row => hasActiveUsers(row, period)).length

  const filtered = rows.filter(row => {
    const text = `${row.business_name} ${row.business_id} ${row.business_vertical_name ?? ''} ${row.business_type_name ?? ''}`.toLowerCase()
    if (!text.includes(search.trim().toLowerCase())) return false
    if (kind && activityKind(row).kind !== kind) return false
    return filter === 'all' || (filter === 'operating' && isOperating(row, period)) || (filter === 'idle' && openedOnly(row, period))
      || (filter === 'active' && hasActiveUsers(row, period)) || (filter === 'quiet' && !hasActiveUsers(row, period))
  }).sort((a, b) => {
    const score = (row: BusinessActiveUsers) => sort === 'activity' ? primaryActivity(row, period).count ?? -1
      : sort === 'sales' ? salesAmount(row, period) ?? -1
      : sort === 'users' ? row[activeKey]
      : sort === 'hours' ? row[hoursKey]
      : sort === 'operation' ? Date.parse(row.last_operation_at ?? '') || 0
      : Date.parse(row.last_seen_at ?? '') || 0
    return score(b) - score(a) || a.business_name.localeCompare(b.business_name, 'id')
  })
  usePageBounds(page, stats ? filtered.length : undefined, LIMIT, setPage)
  const inconsistent = stats && (stats.active_today > stats.active_this_week || stats.active_this_week > stats.total_users || rows.some(row => row.active_today > row.active_this_week || row.active_this_week > row.total_users))
  const filterClass = 'rounded-lg border border-slate-200 px-3 py-2 text-sm'

  return <div className="space-y-6">
    <DetailModal kind="business" onChanged={refresh} />
    <AnalyticsHeader title="Aktivitas & Pemakaian" description="Bisnis yang beroperasi menurut jenis usahanya, dan siapa yang memakai aplikasi." loading={loading} updatedAt={updatedAt} refresh={refresh} />
    <AnalyticsState loading={loading} error={error} hasData={!!stats} />
    {stats && <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented label="Periode" value={period} options={[['day', '24 jam terakhir'], ['week', '7 hari terakhir']]} onChange={value => setFilters({ period: value })} />
        <p className="text-xs text-slate-500">Akun demo tidak dihitung</p>
      </div>
      {inconsistent && <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">Hitungan pengguna dari server belum konsisten: pengguna aktif melebihi total, atau aktif 24 jam melebihi 7 hari. Angka asli tetap ditampilkan agar masalah data bisa ditelusuri.</div>}
      <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Bisnis beroperasi" value={available ? formatNumber(operating) : '—'}
          detail={available ? `${percentage(operating, rows.length)}% dari ${formatNumber(rows.length)} bisnis${period === 'week' && stats.operating_trend ? ` · 7 hari sebelumnya ${formatNumber(operatingBefore)}` : ''}` : 'Menunggu pembaruan service'} />
        <StatCard label="Dibuka tanpa aktivitas" value={available ? formatNumber(idle) : '—'} onClick={() => setFilters({ activity: 'idle', kind: '' })}
          detail="Aplikasinya dipakai, tetapi belum ada nota, check-in, booking, atau sewa" />
        <StatCard label="Pengguna aktif" value={formatNumber(stats[activeKey])}
          detail={`${percentage(stats[activeKey], stats.total_users)}% dari ${formatNumber(stats.total_users)} akun · tersebar di ${formatNumber(opened)} bisnis`} />
        <StatCard label="Durasi sesi" value={formatHours(stats[hoursKey])}
          detail={`${formatNumber(stats[apiKey])} request API ${period === 'day' ? 'hari ini' : 'dalam 7 hari kalender'} (UTC)`} />
      </div>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-5">
        <div className="min-w-0 lg:col-span-3"><KindCard rows={rows} period={period} selected={kind} onSelect={value => setFilters({ kind: value })} /></div>
        <div className="min-w-0 lg:col-span-2"><TrendCard stats={stats} /></div>
      </div>
      <div className="card overflow-hidden">
        <div className="space-y-4 border-b border-slate-200 p-4 sm:p-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2"><h2 className="text-sm font-semibold text-slate-800">Aktivitas per bisnis</h2><span className="text-xs text-slate-500">{formatNumber(filtered.length)} dari {formatNumber(rows.length)} bisnis</span></div>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            <input type="search" aria-label="Cari bisnis" placeholder="Nama, jenis usaha, atau ID" value={search} onChange={e => setFilters({ search: e.target.value })} className={`min-w-0 flex-1 sm:min-w-48 ${filterClass}`} />
            <Select aria-label="Jenis usaha" value={kind} onChange={e => setFilters({ kind: e.target.value })} className={filterClass}><option value="">Semua jenis usaha</option>{ACTIVITY_KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}</Select>
            <Select aria-label="Filter aktivitas" value={filter} onChange={e => setFilters({ activity: e.target.value })} className={filterClass}><option value="all">Semua aktivitas</option><option value="operating">Beroperasi</option><option value="idle">Dibuka tanpa aktivitas</option><option value="active">Ada pengguna aktif</option><option value="quiet">Tanpa pengguna aktif</option></Select>
            <Select aria-label="Urutkan bisnis" value={sort} onChange={e => setFilters({ sort: e.target.value })} className={filterClass}><option value="recent">Terakhir dibuka</option><option value="operation">Terakhir beroperasi</option><option value="activity">Aktivitas utama terbanyak</option><option value="sales">Nilai nota terbesar</option><option value="users">Pengguna aktif terbanyak</option><option value="hours">Durasi sesi terbanyak</option></Select>
          </div>
        </div>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-slate-50 text-xs text-slate-500"><tr>
            {['Bisnis', `Aktivitas utama · ${periodLabel}`, 'Aktivitas lain', 'Terakhir (WIB)'].map(label => <th key={label} className="px-4 py-3 text-left font-medium">{label}</th>)}
            <th className="px-4 py-3 text-right font-medium">Nilai nota</th>
            <th className="px-4 py-3 text-left font-medium">Paket</th>
            {[`Pengguna · ${periodLabel}`, 'Durasi sesi', 'Produk'].map(label => <th key={label} className="px-4 py-3 text-right font-medium">{label}</th>)}
          </tr></thead>
          <tbody className="divide-y divide-slate-200 align-top">
            {filtered.slice((page - 1) * LIMIT, page * LIMIT).map(row => {
              const others = otherActivities(row, period)
              const sales = salesAmount(row, period)
              return <tr key={row.business_id} className="hover:bg-slate-50">
                <td className="max-w-64 px-4 py-3"><DetailLink kind="business" id={row.business_id} className="font-semibold text-slate-800 hover:text-indigo-700 hover:underline">{row.business_name}</DetailLink>
                  <p className="mt-1 text-xs text-slate-500">{row.business_vertical_name || row.business_type_name || 'Jenis usaha belum diisi'}{(row.outlet_count ?? 0) > 1 && ` · ${formatNumber(row.outlet_count)} outlet`}</p>
                  <p className="text-xs text-slate-500">Daftar {formatDate(row.created_at)}</p></td>
                <td className="px-4 py-3"><ActivityCell row={row} period={period} /></td>
                <td className="px-4 py-3 text-xs leading-5 text-slate-600 tabular-nums">
                  {others.map(item => <p key={item.metric} className="whitespace-nowrap">{formatNumber(item.count)} {item.noun}</p>)}
                  {(row.active_members ?? 0) > 0 && <p className="whitespace-nowrap">{formatNumber(row.active_members)} member aktif</p>}
                  {!others.length && !row.active_members && <span className="text-slate-500">—</span>}
                </td>
                <td className="whitespace-nowrap px-4 py-3 text-xs leading-5 text-slate-600">
                  {row.operations && <p>Beroperasi {row.last_operation_at ? formatDate(row.last_operation_at, true) : 'belum pernah'}</p>}
                  <p className="text-slate-500">Dibuka {row.last_seen_at ? formatDate(row.last_seen_at, true) : 'belum tercatat'}</p></td>
                <td className="whitespace-nowrap px-4 py-3 text-right text-slate-700 tabular-nums">{sales == null ? '—' : formatMoney(sales)}</td>
                <td className="px-4 py-3"><PlanBadge plan={row.plan} />{row.plan_ends_at && <p className="mt-1 whitespace-nowrap text-xs text-slate-500">s.d. {formatDate(row.plan_ends_at)}</p>}</td>
                <td className="px-4 py-3 text-right tabular-nums"><span className={row[activeKey] > 0 ? 'font-semibold text-slate-900' : 'text-slate-500'}>{formatNumber(row[activeKey])}</span><span className="text-slate-500"> / {formatNumber(row.total_users)}</span></td>
                <td className="whitespace-nowrap px-4 py-3 text-right text-slate-700 tabular-nums">{formatHours(row[hoursKey])}<p className="mt-1 text-xs text-slate-500">{formatNumber(row[apiKey])} API</p></td>
                <td className="px-4 py-3 text-right tabular-nums">{(row.record_count ?? 0) > 0 ? <Link to={`/products?business_id=${row.business_id}`} title="Lihat produk toko ini" className="text-indigo-700 hover:underline">{formatNumber(row.record_count)}</Link> : <span className="text-slate-500">0</span>}</td>
              </tr>
            })}
            {!filtered.length && <tr><td colSpan={9} className="px-5 py-12 text-center text-slate-500">{rows.length ? <>Tidak ada bisnis yang cocok. <button type="button" onClick={() => setFilters({ search: '', kind: '', activity: '' })} className="font-medium text-indigo-700 hover:underline">Hapus filter</button></> : 'Belum ada bisnis tercatat.'}</td></tr>}
          </tbody>
        </table></div>
        <div className="border-t border-slate-200 px-5 py-3"><Pagination page={page} total={filtered.length} limit={LIMIT} onChange={setPage} /></div>
      </div>
      <details className="card p-4 text-sm text-slate-600"><summary className="cursor-pointer font-medium">Cara membaca data</summary><div className="mt-3 max-w-prose space-y-2 text-xs leading-5">
        <p>Aktivitas utama mengikuti jenis usaha: {ACTIVITY_KINDS.map(k => `${k.label.toLowerCase()} dari ${METRIC_NOUNS[k.metric]}`).join(', ')}. Bisnis disebut beroperasi bila salah satu aktivitas itu ada, termasuk yang bukan aktivitas utamanya.</p>
        <p>Nota penjualan dan nilai nota menghitung nota terbayar atau dibayar sebagian, tanpa pembatalan dan refund. Nota jasa masuk juga menghitung nota yang belum dibayar, karena banyak usaha jasa menagih saat barang diambil. Booking dihitung pada jam mulainya. Check-in ulang dalam 2 jam dan check-in yang ditolak tidak dihitung.</p>
        <p>Pengguna aktif adalah akun pemilik, admin, atau karyawan yang memakai aplikasi pada periode itu, bukan jumlah yang sedang online.</p>
        <p>Durasi sesi diperkirakan dari request pertama hingga terakhir; jeda lebih dari 15 menit memulai sesi baru. Ini bukan waktu layar atau jam buka toko, dan sinkronisasi latar belakang bisa ikut tercatat.</p>
        <p>Angka API memakai hari kalender UTC, yang berganti pukul 07.00 WIB. Tanda — berarti data belum tersedia.</p>
      </div></details>
    </>}
  </div>
}
