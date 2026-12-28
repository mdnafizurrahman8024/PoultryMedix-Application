/**
 * Smart Disease Diagnosis without internet or AI (pure; Dart port: DxPipeline.offlineResult).
 * Only the written signs are matched with the disease reference: never above "possible", and a photo
 * is never judged, because nothing has checked what it shows. Same shape as /api/dx/analyze.
 */
import { biosecurityAlerts, decideDifferentials, shouldEscalate } from './dxPipeline.js'
import { followUpQuestions, offTopicReason, readSigns, scoreSigns, signLabel } from './dxSigns.js'

export function offlineDiagnosis({ lexicon, diseaseIndex, text = '', context = {}, language = 'en', hasPhoto = false }) {
  const read = readSigns(lexicon, text)
  if (hasPhoto && !read.present.length && !read.mentioned.length) return { status: 'rejected', reason: 'unverified', stage: 'device' }
  if (offTopicReason(lexicon, text, read)) return { status: 'rejected', reason: 'off_topic', stage: 'device' }
  const clinical = scoreSigns(lexicon, read, { ...context, duck: read.duck })
  const labels = (codes) => codes.map((code) => ({ code, en: signLabel(lexicon, code, 'en'), bn: signLabel(lexicon, code, 'bn') }))
  const differentials = decideDifferentials({ diseaseIndex, clinical }).map((item) => {
    const matched = labels(item.signs)
    return { ...item, matched, matchedSigns: matched.map((sign) => sign[language === 'bn' ? 'bn' : 'en']), reasoning: '' }
  })
  const alerts = biosecurityAlerts({ differentials, signCodes: read.present, clinical })
  return {
    status: 'ok',
    offline: true,
    saved: false,
    logId: null,
    imageCheck: null,
    imageModel: null,
    photoIgnored: hasPhoto ? 'unverified' : null,
    understood: { language: '', signs: labels(read.present), absent: labels(read.absent), other: [] },
    differentials,
    determined: differentials.some((item) => item.level !== 'less_likely'),
    external: null,
    evidence: [],
    alerts,
    observations: [],
    summary: '',
    questions: followUpQuestions(lexicon, read),
    escalate: shouldEscalate({ differentials, alerts }),
    stages: [
      { code: 'guard', status: 'unavailable' },
      { code: 'ml', status: 'skipped' },
      { code: 'database', status: 'done' },
      { code: 'ai', status: 'unavailable' },
    ],
    aiUsed: false,
    needsAiButUnavailable: true,
  }
}
