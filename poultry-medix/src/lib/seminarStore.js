export const POULTRYMEDIX_SEMINARS_KEY = 'poultrymedix_free_seminars_v1'
export const POULTRYMEDIX_SEMINARS_UPDATED_EVENT = 'poultrymedix:free-seminars-updated'
export const POULTRYMEDIX_SEMINARS_CHANNEL = 'poultrymedix_free_seminars_sync'

export const SEMINAR_CATEGORIES = [
  {
    id: 'all',
    labelEn: 'All Free Sessions',
    labelBn: 'সব ফ্রি সেমিনার',
  },
  {
    id: 'farm_management',
    labelEn: 'Farm & Housing',
    labelBn: 'খামার ও শেড ব্যবস্থাপনা',
  },
  {
    id: 'basic_guidelines',
    labelEn: 'Basic Guidelines & Vaccines',
    labelBn: 'মৌলিক গাইডলাইন ও টিকা',
  },
  {
    id: 'amr_stewardship',
    labelEn: 'AMR Stewardship',
    labelBn: 'এএমআর প্রতিরোধ ও ওষুধ নীতি',
  },
  {
    id: 'farmer_qa',
    labelEn: 'Farmer Open Q&A',
    labelBn: 'খামারি উন্মুক্ত প্রশ্নোত্তর',
  },
]

// Nothing ships with the app: seminars are the server's training events (TrainingBoard). The four sample
// sessions of the first versions are also left out of lists already saved in a browser.
const RETIRED_SEMINARS = new Set(['sem-amr-stewardship', 'sem-farm-biosecurity', 'sem-vaccine-basics', 'sem-farmer-open-qa'])

let memorySeminars = []

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

function sanitizeText(value, maxLength = 240) {
  return String(value ?? '')
    .replace(/[<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLength)
}

function broadcastSeminarSync(seminars) {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(POULTRYMEDIX_SEMINARS_UPDATED_EVENT, { detail: { seminars } }))
  if (typeof BroadcastChannel !== 'undefined') {
    try {
      const ch = new BroadcastChannel(POULTRYMEDIX_SEMINARS_CHANNEL)
      ch.postMessage({ type: 'seminars-updated', seminars })
      ch.close()
    } catch {
      // ignore broadcast unavailability
    }
  }
}

function saveFreeSeminars(list) {
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(POULTRYMEDIX_SEMINARS_KEY, JSON.stringify(list))
    } catch {
      memorySeminars = list
    }
  } else {
    memorySeminars = list
  }
  broadcastSeminarSync(list)
}

function todayKey(nowMs = Date.now()) {
  const d = new Date(nowMs)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/**
 * Status from the calendar, not from a stored flag: a seminar whose date has passed is 'ended'
 * (never shown as upcoming or live). A host's own "go live" stays live on its day.
 */
export function withEffectiveSeminarStatus(list, nowMs = Date.now()) {
  const today = todayKey(nowMs)
  return (Array.isArray(list) ? list : []).map((sem) => {
    const date = String(sem?.date || '')
    if (sem?.status !== 'ended' && /^\d{4}-\d{2}-\d{2}$/.test(date) && date < today) {
      return { ...sem, status: 'ended' }
    }
    return sem
  })
}

function readFreeSeminars() {
  const storage = getStorage()
  if (!storage) return memorySeminars
  try {
    const parsed = JSON.parse(storage.getItem(POULTRYMEDIX_SEMINARS_KEY) || '[]')
    return Array.isArray(parsed) ? parsed.filter((sem) => !RETIRED_SEMINARS.has(sem?.id)) : []
  } catch {
    return []
  }
}

export function getFreeSeminars() {
  return withEffectiveSeminarStatus(readFreeSeminars())
}

export function toggleSeminarRegistration(seminarId) {
  const current = getFreeSeminars()
  let updatedItem = null
  const next = current.map((sem) => {
    if (sem.id !== seminarId) return sem
    const nextReg = !sem.isRegistered
    updatedItem = {
      ...sem,
      isRegistered: nextReg,
      registeredCount: Math.max(0, (Number(sem.registeredCount) || 0) + (nextReg ? 1 : -1)),
    }
    return updatedItem
  })
  saveFreeSeminars(next)
  return { seminars: next, updated: updatedItem }
}

export function submitSeminarQuestion(seminarId, { author = 'Registered Farmer', text = '' } = {}) {
  const cleanText = sanitizeText(text, 300)
  if (!cleanText) return { ok: false, seminars: getFreeSeminars() }
  const cleanAuthor = sanitizeText(author, 80) || 'Farmer'
  const current = getFreeSeminars()
  const newQuestion = {
    id: `sq-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    author: cleanAuthor,
    text: cleanText,
    createdAt: new Date().toISOString(),
    answered: false,
  }
  const next = current.map((sem) => (
    sem.id === seminarId
      ? { ...sem, questions: [newQuestion, ...(Array.isArray(sem.questions) ? sem.questions : [])].slice(0, 50) }
      : sem
  ))
  saveFreeSeminars(next)
  return { ok: true, question: newQuestion, seminars: next }
}

export function toggleSeminarQuestionAnswered(seminarId, questionId) {
  const current = getFreeSeminars()
  const next = current.map((sem) => {
    if (sem.id !== seminarId) return sem
    const questions = (sem.questions || []).map((q) => (
      q.id === questionId ? { ...q, answered: !q.answered } : q
    ))
    return { ...sem, questions }
  })
  saveFreeSeminars(next)
  return next
}

export function setSeminarStatus(seminarId, nextStatus) {
  if (!['live', 'upcoming', 'ended'].includes(nextStatus)) return getFreeSeminars()
  const next = getFreeSeminars().map((sem) => (
    sem.id === seminarId ? { ...sem, status: nextStatus } : sem
  ))
  saveFreeSeminars(next)
  return next
}
