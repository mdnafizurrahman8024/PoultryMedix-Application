const DAY_PARTS = [[4, 'ভোর'], [6, 'সকাল'], [12, 'দুপুর'], [15, 'বিকাল'], [18, 'সন্ধ্যা'], [20, 'রাত']]
/** "রাত ১০:৫৫" / "10:55 pm", with the date in front for a saved weather. */
export function weatherTime(at, language, num, withDate) {
  if (at === null) return ''
  const d = new Date(at)
  const h = d.getHours()
  const clock = num(`${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')}`)
  const part = (DAY_PARTS.filter(([from]) => h >= from).at(-1) ?? DAY_PARTS.at(-1))[1]
  const time = language === 'bn' ? `${part} ${clock}` : `${clock} ${h < 12 ? 'am' : 'pm'}`
  return withDate ? `${num(`${d.getDate()}/${d.getMonth() + 1}`)}, ${time}` : time
}

/**
 * The words under the 3D shed: what the fans, pads and curtains do now, and why. The state comes from
 * lib/shedClimate.js. Mirrored by Flutter lib/features/farm/planner/ventilation_why.dart.
 */
export function ventilationWhy(t, num, climate, { tempC, humidity, isEc }) {
  const p = {
    temp: num(tempC),
    rh: num(humidity),
    min: num(climate.minC),
    max: num(climate.maxC),
    full: num(climate.fullFromC),
    on: num(climate.fansOn),
    n: num(climate.totalFans),
    pct: num(climate.curtainPct),
    over: num(Math.round(Math.max(0, tempC - climate.maxC) * 10) / 10),
  }
  const lines = []
  if (isEc) {
    // A small shed cannot run a part of its fans: they work in pairs, so the words differ.
    const all = climate.fansOn === climate.totalFans && ['comfort', 'chicksHot', 'warm'].includes(climate.reason)
    lines.push({ id: 'fans', title: t(`fpFanState_${climate.fanState}`, p), text: climate.fanState === 'none' ? '' : t(`fpWhyEc_${climate.reason}${all ? 'All' : ''}`, p) })
    if (climate.paired && !all) lines[0].text += ` ${t('fpWhyPaired')}`
    lines.push({ id: 'pads', title: t(climate.padsOn ? 'fpClimatePadsWet' : 'fpClimatePadsDry'), text: t(`fpWhyPad_${climate.padReason}`, p) })
  } else {
    lines.push({ id: 'curtain', title: t('fpClimateCurtain', { n: p.pct }), text: t(`fpWhyOpen_${climate.reason}`, p) })
    if (climate.totalFans > 0) {
      lines.push({ id: 'fans', title: t(climate.fansOn > 0 ? 'fpClimateCeilingOn' : 'fpClimateCeilingOff'), text: t(climate.fansOn > 0 ? 'fpWhyCeilingOn' : 'fpWhyCeilingOff', p) })
    }
  }
  return lines
}
