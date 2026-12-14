/** Date filter helper shared by notices and Clinical Log: 'all' | '7' | '30' | '90' (days). */
export function withinDays(value, range) {
  if (range === 'all') return true
  const time = new Date(value || 0).getTime()
  if (!time) return false
  return Date.now() - time <= Number(range) * 24 * 60 * 60 * 1000
}
