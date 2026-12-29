import { carePromptText, followupLineText } from './careFollowup.js'
import { getClinicalLogs } from './clinicalLogsStore.js'
import { evaluateConsultationScheduleWindow, getActiveRoomCalls } from './telehealthNotifier.js'
import { getConsolidatedVaccineAlarms } from './vaccineManager.js'
import { getFreeSeminars } from './seminarStore.js'
import { trainingAlerts, trainingText, trainingWhen } from './trainingEvents.js'
import { toDbUserRole } from './roleAccessControl.js'
import { getPendingSupervisorRxList, getSupervisedRxQueue } from './supervisedRxStore.js'
import { getLocalUserContributions } from './bookContributionsStore.js'
import { getMergedGovtNotices, selectTipOfTheDay } from './noticesAndTipsStore.js'
import { findDoctorProfile, getDoctorsDirectory } from './doctorsStore.js'
import {
  getSponsorshipApplicationsForDoctor,
  getSponsorshipApplicationsForStudent,
} from './vetCircleModulesStore.js'

export const POULTRYMEDIX_READ_NOTIFICATIONS_KEY = 'poultrymedix_read_notifications_v1'
export const POULTRYMEDIX_NOTIFICATIONS_READ_EVENT = 'poultrymedix:notifications-read'

let memoryReadIds = new Set()

function getStorage() {
  if (typeof window === 'undefined') return null
  try {
    return window.localStorage
  } catch {
    return null
  }
}

export function getReadNotificationIds() {
  const storage = getStorage()
  if (!storage) return new Set(memoryReadIds)
  try {
    const raw = storage.getItem(POULTRYMEDIX_READ_NOTIFICATIONS_KEY)
    const parsed = raw ? JSON.parse(raw) : []
    return new Set(Array.isArray(parsed) ? parsed : [])
  } catch {
    return new Set()
  }
}

function persistReadIds(set) {
  const arr = Array.from(set).slice(-200)
  const storage = getStorage()
  if (storage) {
    try {
      storage.setItem(POULTRYMEDIX_READ_NOTIFICATIONS_KEY, JSON.stringify(arr))
    } catch {
      memoryReadIds = new Set(arr)
    }
  } else {
    memoryReadIds = new Set(arr)
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(POULTRYMEDIX_NOTIFICATIONS_READ_EVENT))
  }
}

export function markNotificationRead(id) {
  if (!id) return
  const set = getReadNotificationIds()
  set.add(String(id))
  persistReadIds(set)
}

export function markAllNotificationsRead(ids = []) {
  const set = getReadNotificationIds()
  ids.forEach((id) => {
    if (id) set.add(String(id))
  })
  persistReadIds(set)
}

/**
 * Aggregates live notifications across all PoultryMedix app subsystems:
 * - Telemedicine Room Calls & Schedule Reminders
 * - Heat Stress & Shed Microclimate Alerts
 * - Vaccination Schedule Alarms (Today / Overdue / 1-Day Advance)
 * - Free In-App Seminar Updates (LIVE / Upcoming)
 * - Daily Care Tips & Regulatory / AMR Safety Notices
 */
function toBnDigits(value) {
  return String(value).replace(/[0-9]/g, (d) => '০১২৩৪৫৬৭৮৯'[Number(d)])
}

/** "2026-12-19 10:30" in Dhaka time ('' when invalid). */
function formatDhakaSlot(iso) {
  const ms = Date.parse(String(iso || ''))
  if (!Number.isFinite(ms)) return ''
  return new Date(ms + 6 * 60 * 60 * 1000).toISOString().slice(0, 16).replace('T', ' ')
}

export function buildAppNotifications({
  weather = null,
  heatStress = false,
  shedThermalSummary = null,
  sheds = [],
  dailyTipsEnabled = true,
  noticesEnabled = true,
  freeSeminars = null,
  language = 'en',
  nowMs = Date.now(),
  userRole = 'FARMER',
  userId = '',
  supervisorId = '',
  supervisorRegNo = '',
  pendingInternPrescriptions = null,
  govtNotices = null,
  dailyTips = null,
  contributionUpdates = null,
  consultReminders = null,
  consultMessages = null,
  carePrompt = null,
  internCases = null,
  internDrafts = null,
  trainings = [],
  t = (key) => key,
} = {}) {
  const isBn = language === 'bn'
  const readSet = getReadNotificationIds()
  const items = []

  const pushItem = (entry) => {
    items.push({
      ...entry,
      isRead: readSet.has(entry.id),
    })
  }

  // 0. Supervisor Co-Sign Alerts (Registered Veterinarian Only)
  if (String(userRole || '').toUpperCase() === 'REGISTERED_VET') {
    const pendingList = Array.isArray(pendingInternPrescriptions)
      ? pendingInternPrescriptions
      : getPendingSupervisorRxList({ supervisorId, supervisorRegNo })
    pendingList.slice(0, 5).forEach((item) => {
      const diag = item?.prescription?.diagnosis || (isBn ? 'ক্লিনিক্যাল খসড়া' : 'Clinical Rx Draft')
      const internLabel = item?.preparedByName || (isBn ? 'ইন্টার্ন ডাক্তার' : 'Intern Vet')
      pushItem({
        id: `intern-rx-cosign-${item.rxCode || item.id}`,
        category: 'telemedicine',
        severity: 'urgent',
        priority: 0,
        title: isBn
          ? `ইন্টার্ন প্রেসক্রিপশন যাচাই প্রয়োজন (${item.rxCode || item.id})`
          : `Pending Intern Rx Co-Sign (${item.rxCode || item.id})`,
        body: isBn
          ? `${internLabel} "${diag}"-এর খসড়া পাঠিয়েছেন। রিভিউ করে Approve & Co-Sign করুন।`
          : `${internLabel} submitted an Rx draft for "${diag}". Review, edit if needed, and Approve & Co-Sign.`,
        meta: isBn ? 'কো-সাইন অপেক্ষমাণ' : 'PENDING CO-SIGN',
        targetView: 'telemedicine',
      })
    })
  }

  // 0a. Intern Doctor: a case given by the supervising doctor, a draft sent back, a draft co-signed.
  if (String(userRole || '').toUpperCase() === 'INTERN_VET') {
    const openCases = { targetView: 'telemedicine', targetViewSection: 'pmx-intern-cases' }
    for (const c of (Array.isArray(internCases) ? internCases : []).filter((item) => item.state === 'new').slice(0, 5)) {
      const doctor = (isBn ? c.doctorNameBn || c.doctorName : c.doctorName) || (isBn ? 'আপনার ডাক্তার' : 'Your doctor')
      const slot = formatDhakaSlot(c.startsAt)
      pushItem({
        id: `intern-case-${c.bookingRef}-${c.assignedAt}`,
        category: 'telemedicine',
        severity: 'action',
        priority: 0,
        title: isBn ? `নতুন কেস (${c.bookingRef})` : `New case (${c.bookingRef})`,
        body: isBn
          ? `${doctor} আপনাকে একটি কেস দিয়েছেন। পরামর্শের সময় ${toBnDigits(slot)} (ঢাকা)। আগে ইতিহাস ও লক্ষণ লিখে রাখুন।`
          : `${doctor} gave you a case. The consultation is at ${slot} (Dhaka). Write the history and signs before it.`,
        meta: isBn ? 'আমার কেস' : 'MY CASES',
        ...openCases,
      })
    }
    const drafts = Array.isArray(internDrafts) ? internDrafts : getSupervisedRxQueue({ creatorId: userId || 'intern-local' })
    for (const item of drafts.filter((d) => d.status === 'draft' && d.reviewNote).slice(0, 5)) {
      pushItem({
        id: `intern-rx-returned-${item.rxCode}-${item.returnedAt}`,
        category: 'telemedicine',
        severity: 'urgent',
        priority: 0,
        title: isBn ? `খসড়া ফেরত এসেছে (${item.rxCode})` : `Draft sent back (${item.rxCode})`,
        body: isBn ? `ডাক্তারের মন্তব্য: ${item.reviewNote}` : `The doctor wrote: ${item.reviewNote}`,
        meta: isBn ? 'ঠিক করে আবার পাঠান' : 'CORRECT AND RESEND',
        ...openCases,
      })
    }
    const recently = nowMs - 14 * 86_400_000
    for (const item of drafts.filter((d) => d.status === 'approved' && Date.parse(d.approvedAt) > recently).slice(0, 3)) {
      const diag = item.prescription?.diagnosis || (isBn ? 'প্রেসক্রিপশন' : 'Prescription')
      pushItem({
        id: `intern-rx-approved-${item.rxCode}`,
        category: 'telemedicine',
        severity: 'info',
        priority: 2,
        title: isBn ? `কো-সাইন হয়েছে (${item.rxCode})` : `Co-signed (${item.rxCode})`,
        body: isBn ? `"${diag}": ডাক্তার অনুমোদন করেছেন, খামারি প্রেসক্রিপশনটি পেয়েছেন।` : `"${diag}": approved by the doctor and sent to the farmer.`,
        meta: isBn ? 'অনুমোদিত' : 'APPROVED',
        ...openCases,
      })
    }
  }

  // 0b. Vet Circle Workshop Sponsorship Alerts (Doctor review & Student outcome)
  const normRoleUpper = String(userRole || '').toUpperCase()
  if (normRoleUpper === 'REGISTERED_VET') {
    // The signed-in vet only (no stand-in doctor): without an id or BVC number there is nothing to match.
    const matchedDoc = findDoctorProfile(
      { id: supervisorId, regNo: supervisorRegNo },
      getDoctorsDirectory()
    ) || { id: supervisorId || '', regNo: supervisorRegNo || '' }
    const pendingApps = (matchedDoc.id || matchedDoc.regNo)
      ? getSponsorshipApplicationsForDoctor({
          doctorId: matchedDoc.id,
          doctorRegNo: supervisorRegNo || matchedDoc.regNo,
        }).filter((a) => a.status === 'pending')
      : []

    pendingApps.slice(0, 5).forEach((app) => {
      pushItem({
        id: `vc-sponsor-req-${app.id}`,
        category: 'mentorship',
        severity: 'urgent',
        priority: 0,
        title: isBn
          ? `শিক্ষার্থী স্পন্সরশিপ আবেদন: ${app.studentName}`
          : `Workshop Sponsorship Request: ${app.studentName}`,
        body: isBn
          ? `${app.studentName} (${app.studentMeta || 'ভেট শিক্ষার্থী'}) "${app.workshopTitleBn || app.workshopTitleEn}" ওয়ার্কশপের জন্য আপনার স্পন্সরশিপ চেয়েছেন।`
          : `${app.studentName} (${app.studentMeta || 'Vet Student'}) requested your sponsorship for "${app.workshopTitleEn}".`,
        meta: isBn ? 'রিভিউ অপেক্ষমাণ' : 'MENTOR REVIEW',
        targetView: 'vet-circle',
        targetVetCircleTab: 'workshops',
        canQuickReviewSponsorship: true,
        sponsorshipApplicationId: app.id,
        sponsorshipDoctorId: matchedDoc.id,
        sponsorshipDoctorRegNo: matchedDoc.regNo,
      })
    })
  } else if (normRoleUpper === 'VET_STUDENT' || normRoleUpper === 'INTERN_VET') {
    const resolvedStudentId = userId || (normRoleUpper === 'INTERN_VET' ? 'local-intern_vet' : 'local-vet_student')
    const studentApps = getSponsorshipApplicationsForStudent(resolvedStudentId)
      .filter((a) => a.status === 'approved' || a.status === 'rejected')
    studentApps.slice(0, 4).forEach((app) => {
      const approved = app.status === 'approved'
      pushItem({
        id: `vc-sponsor-outcome-${app.id}-${app.status}`,
        category: 'mentorship',
        severity: approved ? 'info' : 'action',
        priority: 0,
        title: approved
          ? (isBn ? `স্পন্সরশিপ অনুমোদিত! · ${app.doctorName}` : `Sponsorship Accepted! · ${app.doctorName}`)
          : (isBn ? `স্পন্সরশিপ প্রত্যাখ্যাত · লক মুক্ত` : `Sponsorship Declined · Lock Released`),
        body: approved
          ? (isBn
            ? `${app.doctorName} আপনার "${app.workshopTitleBn || app.workshopTitleEn}" ফি স্পন্সর করেছেন। ডিজিটাল সার্টিফিকেট প্রস্তুত!`
            : `${app.doctorName} sponsored your "${app.workshopTitleEn}" seat. Open Vet Circle Workshops for your certificate.`)
          : (isBn
            ? `${app.doctorName} আবেদনটি গ্রহণ করেননি। এখন আপনি অন্য ডাক্তারকে আবেদন করতে পারবেন।`
            : `${app.doctorName} declined this slot request. Your 1-at-a-time lock is released—apply to another mentor.`),
        meta: approved ? (isBn ? 'অনুমোদিত' : 'SPONSORED') : (isBn ? 'লক মুক্ত' : 'UNLOCKED'),
        targetView: 'vet-circle',
        targetVetCircleTab: 'workshops',
      })
    })
  }

  // 0c. Consultation reminders 15 and 5 minutes before a paid slot (list_my_consult_reminders, kept by
  // the call center). One item per booking: the 5-minute one takes the place of the 15-minute one.
  const latestReminder = new Map()
  for (const r of Array.isArray(consultReminders) ? consultReminders : []) {
    if (r?.bookingRef && r.minutesBefore && !(latestReminder.get(r.bookingRef)?.minutesBefore <= r.minutesBefore)) latestReminder.set(r.bookingRef, r)
  }
  for (const r of latestReminder.values()) {
    const key = `${r.bookingRef}:${r.minutesBefore}`
    const other = isBn ? (r.otherNameBn || r.otherName) : r.otherName
    const slot = formatDhakaSlot(r.startsAt)
    pushItem({
      id: `consult-reminder-${key}`,
      category: 'telemedicine',
      severity: r.minutesBefore === 5 ? 'urgent' : 'action',
      priority: r.minutesBefore === 5 ? 0 : 1,
      title: isBn
        ? `পরামর্শের রিমাইন্ডার (${r.bookingRef})`
        : `Consultation reminder (${r.bookingRef})`,
      body: isBn
        ? `${other || 'পরামর্শ'} · ${toBnDigits(slot)} (ঢাকা সময়)। কল রুম খুলতে ট্যাপ করুন।`
        : `${other || 'Consultation'} · ${slot} (Dhaka time). Tap to open the call room.`,
      meta: isBn ? `${toBnDigits(r.minutesBefore)} মিনিট আগে` : `${r.minutesBefore} MIN`,
      targetView: 'telemedicine',
      callRoomRef: r.bookingRef,
      reminderKey: key,
    })
  }

  // 0d. Unread messages about a booking (kept by the call center); gone once they are read in the room.
  for (const m of Array.isArray(consultMessages) ? consultMessages : []) {
    if (!m?.bookingRef) continue
    pushItem({
      id: `consult-message-${m.bookingRef}-${m.at}`,
      category: 'telemedicine',
      severity: 'action',
      priority: 0,
      title: t('cmFrom', { name: (isBn ? m.nameBn : m.name) || '—' }),
      body: m.kind === 'moved' ? t('cmMoved', { slot: isBn ? toBnDigits(formatDhakaSlot(m.body)) : formatDhakaSlot(m.body) }) : m.kind === 'cancelled' ? t('cmCancelled') : m.kind === 'followup' ? followupLineText(m.body, t, isBn ? toBnDigits : String) : m.body,
      meta: t('cmUnread', { count: isBn ? toBnDigits(m.count) : m.count }),
      targetView: 'telemedicine',
      callRoomRef: m.bookingRef,
    })
  }

  // 0e. The one question that is open now: rate the vet, or how the birds are. Answered on Home.
  if (carePrompt) {
    pushItem({
      id: `care-${carePrompt.key}`,
      category: 'telemedicine',
      severity: 'info',
      priority: 1,
      ...carePromptText(carePrompt, { t, isBn, digits: isBn ? toBnDigits : String, nowMs }),
      meta: '',
      targetView: 'home',
      careKey: carePrompt.key,
    })
  }

  // 1. Telemedicine Incoming Doctor Calls & Upcoming Consultations
  const activeRooms = getActiveRoomCalls()
  for (const room of Object.values(activeRooms)) {
    if (room?.status === 'DOCTOR_CALLING') {
      pushItem({
        id: `tele-ring-${room.roomCode}-${room.initiatedAt || ''}`,
        category: 'telemedicine',
        severity: 'urgent',
        priority: 0,
        title: isBn
          ? `চিকিৎসক কল করছেন (${room.roomCode})`
          : `Incoming Consultation Call (${room.roomCode})`,
        body: isBn
          ? `${room.doctorName} রুম ${room.roomCode}-এ কল শুরু করেছেন। যুক্ত হতে টেলিমেডিসিন খুলুন।`
          : `${room.doctorName} initiated an encrypted ${room.callType || 'video'} call in Room ${room.roomCode}.`,
        meta: isBn ? 'এখনই লাইভ' : 'LIVE ROOM',
        targetView: 'telemedicine',
      })
    }
  }

  const consultations = getClinicalLogs('consultation')
  consultations.slice(0, 5).forEach((consult) => {
    if (!consult?.roomCode || activeRooms[consult.roomCode]?.status === 'COMPLETED') return
    const slotEval = evaluateConsultationScheduleWindow(consult.bookingDate, consult.bookingTime, nowMs)
    if (slotEval.phase === 'ACTIVE' || slotEval.phase === 'UPCOMING') {
      pushItem({
        id: `tele-slot-${consult.id || consult.roomCode}`,
        category: 'telemedicine',
        severity: slotEval.phase === 'ACTIVE' ? 'action' : 'info',
        priority: slotEval.phase === 'ACTIVE' ? 1 : 4,
        title: isBn
          ? `পরামর্শ রিমাইন্ডার · ${consult.roomCode}`
          : `Telemedicine Reminder · ${consult.roomCode}`,
        body: isBn
          ? `${consult.doctorName || consult.vetName} — ${consult.bookingDate} · ${consult.bookingTime} (${slotEval.countdownBn})`
          : `${consult.doctorName || consult.vetName} — ${consult.bookingDate} · ${consult.bookingTime} (${slotEval.countdownEn})`,
        meta: `${consult.bookingDate || ''} ${consult.bookingTime || ''}`.trim(),
        targetView: 'telemedicine',
      })
    }
  })

  // 2. Heat Stress & Shed Microclimate Alerts
  if (heatStress) {
    const shedName = shedThermalSummary?.highestReport?.shed?.name
    const count = shedThermalSummary?.activeAlerts?.length || 1
    pushItem({
      id: `heat-stress-${weather?.temperature ?? 'alert'}-${shedName || 'farm'}`,
      category: 'heat_stress',
      severity: 'urgent',
      priority: 1,
      title: isBn
        ? `তাপ-পীড়ন সতর্কতা${shedName ? `: ${shedName}` : ''}`
        : `Heat Stress Alert${shedName ? `: ${shedName}` : ''}`,
      body: shedThermalSummary?.highestReport
        ? (isBn ? shedThermalSummary.highestReport.adviceBn : shedThermalSummary.highestReport.adviceEn)
        : (isBn
          ? `${count}টি শেডে অতিরিক্ত তাপের ঝুঁকি রয়েছে। পরিষ্কার ঠান্ডা পানি, ইলেক্ট্রোলাইট ও বাতাস চলাচল বাড়ান।`
          : `Elevated heat-stress risk (${weather?.temperature ?? ''}°C). Increase ventilation and provide electrolytes.`),
      meta: weather?.temperature != null ? `${weather.temperature}°C` : (isBn ? 'তাপ সতর্কতা' : 'Heat Risk'),
      targetView: 'home',
      targetSection: 'sheds',
    })
  } else if (shedThermalSummary?.broodingHeatAlerts?.length > 0) {
    const first = shedThermalSummary.broodingHeatAlerts[0]
    pushItem({
      id: `brooding-heat-${first.shed?.id || 'shed'}`,
      category: 'heat_stress',
      severity: 'action',
      priority: 3,
      title: isBn
        ? `ব্রুডিং তাপমাত্রা নির্দেশনা: ${first.shed?.name || ''}`
        : `Brooding Heat Advisory: ${first.shed?.name || ''}`,
      body: isBn ? first.adviceBn : first.adviceEn,
      meta: isBn ? 'ব্রুডার তাপ' : 'Brooding',
      targetView: 'home',
      targetSection: 'sheds',
    })
  }

  // 3. Vaccination Schedule Alarms across all sheds
  const vaccineAlarms = getConsolidatedVaccineAlarms(sheds)
  vaccineAlarms.slice(0, 6).forEach((alarm) => {
    const statusLabel = alarm.status === 'due_today'
      ? (isBn ? 'আজ টিকার দিন' : 'Due Today')
      : alarm.status === 'overdue'
        ? (isBn ? 'মেয়াদোত্তীর্ণ' : 'Overdue')
        : (isBn ? 'আগামীকাল (১ দিন বাকি)' : 'Tomorrow (1-Day Alert)')
    pushItem({
      id: `vac-${alarm.recordKey}-${alarm.status}`,
      category: 'vaccine',
      severity: alarm.status === 'overdue' ? 'urgent' : alarm.status === 'due_today' ? 'action' : 'info',
      priority: alarm.status === 'due_today' ? 1 : alarm.status === 'overdue' ? 2 : 3,
      title: isBn
        ? `${statusLabel}: ${alarm.nameBn}`
        : `${statusLabel}: ${alarm.name}`,
      body: `${alarm.shedName} (${alarm.species}) · ${isBn ? alarm.routeBn : alarm.route}`,
      meta: alarm.dueDateKey || statusLabel,
      targetView: 'home',
      targetSection: 'vaccines',
    })
  })

  // 4. Free Online Seminars & Training Updates
  const seminars = Array.isArray(freeSeminars) ? freeSeminars : getFreeSeminars()
  const todayDate = new Date(nowMs)
  const todayKey = `${todayDate.getFullYear()}-${String(todayDate.getMonth() + 1).padStart(2, '0')}-${String(todayDate.getDate()).padStart(2, '0')}`
  seminars.forEach((sem) => {
    if (sem.status === 'ended') return
    // A catalogue date that has already passed is not "upcoming": never announce it.
    if (/^\d{4}-\d{2}-\d{2}$/.test(String(sem.date || '')) && sem.date < todayKey) return
    const isLive = sem.status === 'live'
    pushItem({
      id: `sem-${sem.id}-${sem.status}`,
      category: 'seminar',
      severity: isLive ? 'urgent' : 'info',
      priority: isLive ? 1 : sem.isRegistered ? 3 : 5,
      title: isLive
        ? (isBn ? `লাইভ ফ্রি সেমিনার: ${sem.titleBn}` : `LIVE Free Seminar: ${sem.titleEn}`)
        : (isBn ? `আসন্ন ফ্রি সেমিনার: ${sem.titleBn}` : `Upcoming Free Seminar: ${sem.titleEn}`),
      body: `${sem.hostName} · ${sem.date} · ${sem.time} (${isBn ? 'সম্পূর্ণ ফ্রি' : '100% Free'})`,
      meta: isLive ? 'LIVE' : sem.date,
      targetView: 'seminars',
      seminarId: sem.id,
    })
  })

  // Trainings with registration: a new one for this role, my own seat, a seat tomorrow, cancelled.
  trainingAlerts(trainings, toDbUserRole(userRole), nowMs).forEach(({ id, kind, event }) => {
    pushItem({
      id,
      category: 'training',
      severity: kind === 'soon' || kind === 'cancelled' ? 'urgent' : 'info',
      priority: { cancelled: 1, soon: 1, confirmed: 3, new: 3 }[kind],
      title: `${t(`trAlert_${kind}`)}: ${trainingText(event, 'title', isBn)}`,
      body: `${trainingWhen(event.starts_at, isBn)} · ${event.organizer}`,
      meta: t(`trKind_${event.kind}`),
      targetView: 'seminars',
      trainingId: event.id,
    })
  })

  // 5. Govt. Regulatory Notices (from govt_notices / seed)
  const resolvedNotices = Array.isArray(govtNotices) ? govtNotices : getMergedGovtNotices([])
  if (noticesEnabled) {
    // The same circular can come from the bundled copy and the govt_notices table: show it once.
    const seenTitles = new Set()
    resolvedNotices.slice(0, 6).forEach((notice) => {
      if (notice?.is_active === false) return
      const titleKey = String(notice.title_en || notice.title_bn || notice.id).trim().toLowerCase()
      if (seenTitles.has(titleKey)) return
      seenTitles.add(titleKey)
      const sev = notice.severity === 'critical' ? 'urgent' : notice.severity === 'regulatory' ? 'action' : 'info'
      pushItem({
        id: `govt-notice-${notice.id}`,
        category: 'govt_notice',
        severity: sev,
        priority: notice.severity === 'critical' ? 0 : 2,
        title: isBn ? (notice.title_bn || notice.title_en) : notice.title_en,
        body: isBn ? (notice.body_bn || notice.body_en) : notice.body_en,
        meta: notice.authority || 'DLS / DGDA',
        targetView: 'home',
        targetSection: 'notices-modal',
      })
    })
  }

  // 6. Book Contributions Review Status Updates (+5 pts approved / needs_revision)
  const userContribs = Array.isArray(contributionUpdates)
    ? contributionUpdates
    : getLocalUserContributions(userId)
  userContribs
    .filter((c) => c && (c.status === 'approved' || c.status === 'needs_revision' || c.status === 'rejected'))
    .slice(0, 5)
    .forEach((c) => {
      const approved = c.status === 'approved'
      pushItem({
        id: `contrib-review-${c.id}-${c.status}`,
        category: 'contribution',
        severity: approved ? 'info' : 'action',
        priority: approved ? 1 : 2,
        title: approved
          ? (isBn ? `হ্যান্ডবুক অবদান অনুমোদিত (+৫ পয়েন্ট): ${c.chapter_title || c.disease_title_bn || c.disease_title_en || 'পোল্ট্রিমেডিক্স হ্যান্ডবুক'}` : `Contribution Approved (+5 pts): ${c.chapter_title || c.disease_title_en || 'PoultryMedix Handbook'}`)
          : (isBn ? `হ্যান্ডবুক অবদানে সংশোধন প্রয়োজন: ${c.chapter_title || c.disease_title_bn || c.disease_title_en || 'পোল্ট্রিমেডিক্স হ্যান্ডবুক'}` : `Contribution Needs Revision: ${c.chapter_title || c.disease_title_en || 'PoultryMedix Handbook'}`),
        body: c.admin_feedback || (approved
          ? (isBn ? 'আপনার তথ্য যাচাই সম্পন্ন হয়ে প্রোফাইলে +৫ পয়েন্ট যোগ হয়েছে।' : 'PoultryMedix team verified your submission and awarded +5 Points.')
          : (isBn ? 'বিস্তারিত মতামত দেখতে "আমার অবদান" দেখুন।' : 'Check reviewer feedback in My Contributions.')),
        meta: approved ? '+5 pts' : (isBn ? 'রিভিউ' : 'Review'),
        targetView: 'home',
        targetSection: 'contributions',
      })
    })

  // 7. Automated Daily Care Tip of the Day (prioritizes heat_stress if temp > 32C)
  if (dailyTipsEnabled) {
    const tipPick = selectTipOfTheDay({
      tips: Array.isArray(dailyTips) && dailyTips.length > 0 ? dailyTips : undefined,
      date: new Date(nowMs),
      ambientTempC: weather?.temperature ?? null,
    })
    if (tipPick?.tip) {
      pushItem({
        id: `daily-tip-day-${tipPick.tip.id}-${tipPick.dayOfYear}`,
        category: 'daily_tip',
        severity: tipPick.isHeatStressPriority ? 'action' : 'info',
        priority: tipPick.isHeatStressPriority ? 3 : 5,
        title: isBn ? (tipPick.tip.title_bn || tipPick.tip.title_en) : tipPick.tip.title_en,
        body: isBn ? (tipPick.tip.body_bn || tipPick.tip.body_en) : tipPick.tip.body_en,
        meta: tipPick.isHeatStressPriority ? (isBn ? 'তাপ টিপস' : 'Heat Tip') : (isBn ? 'দৈনিক টিপস' : 'Daily Tip'),
        targetView: 'home',
        targetSection: 'notices',
      })
    }
  }

  items.sort((a, b) => (a.priority - b.priority) || Number(a.isRead) - Number(b.isRead))
  return items
}
