/**
 * The app in numbers: turns the reply of the database function public_results into what the panel shows.
 * Twin of lib/features/outbreak/app_numbers.dart; the website reads the same function (pranimedix.app/results).
 */
export const APP_MODES = Object.freeze(['farmer', 'vet_student', 'intern_vet', 'reg_vet'])

const count = (value) => (Number.isFinite(Number(value)) ? Math.max(0, Math.trunc(Number(value))) : 0)
const cells = (rows) => (Array.isArray(rows) ? rows : []).filter((row) => row && typeof row.key === 'string').map((row) => ({ key: row.key, count: count(row.count) }))

/** This month in Bangladesh, 'YYYY-MM'. */
export const dhakaMonth = (now = Date.now()) => new Date(now + 6 * 3_600_000).toISOString().slice(0, 7)

/** Every month from `first` to `last`, the newest last, at most `most`. */
export function monthsBetween(first, last, most = 12) {
  const out = []
  if (!/^\d{4}-\d{2}$/.test(first || '')) return out
  let [year, month] = last.split('-').map(Number)
  while (out.length < most) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    if (key < first) break
    out.unshift(key)
    month -= 1
    if (month === 0) { month = 12; year -= 1 }
  }
  return out
}

export function readAppNumbers(reply, now = Date.now()) {
  const data = reply && typeof reply === 'object' && reply.ok === true ? reply : {}
  const totals = data.totals || {}
  const last = dhakaMonth(now)
  const byMonth = (rows) => {
    const had = new Map(cells(rows).map((row) => [row.key, row.count]))
    const first = [...had.keys()].sort()[0]
    return monthsBetween(first, last).map((key) => ({ key, count: had.get(key) || 0 }))
  }
  const modes = new Map(cells(data.parts?.users).map((row) => [row.key, row.count]))
  const diseases = new Map()
  for (const row of Array.isArray(data.disease) ? data.disease : []) {
    if (row?.disease_slug) diseases.set(row.disease_slug, (diseases.get(row.disease_slug) || 0) + count(row.cases))
  }
  const byDisease = [...diseases].map(([key, n]) => ({ key, count: n })).sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : 1))
  return {
    ready: data.ok === true,
    months: monthsBetween(data.first, last, 24).reverse(),
    users: count(totals.users),
    consults: count(totals.consults),
    prescriptions: count(totals.rx_written) + count(totals.rx_checked),
    reports: byDisease.reduce((sum, row) => sum + row.count, 0),
    byMode: APP_MODES.map((key) => ({ key, count: modes.get(key) || 0 })),
    usersByMonth: byMonth(data.months?.users),
    consultsByMonth: byMonth(data.months?.consults),
    byDisease: byDisease.slice(0, 8),
  }
}
