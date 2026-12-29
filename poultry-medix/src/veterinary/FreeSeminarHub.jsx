import { useEffect, useMemo, useState } from 'react'
import { FilterButton, FilterGroup, FilterSheet } from '../components/FilterSheet.jsx'
import {
  Calendar,
  CheckCircle2,
  Clock,
  MessageSquarePlus,
  Radio,
  Users,
  Video,
  X,
} from 'lucide-react'
import './Telemedicine.css'
import TrainingBoard from '../components/TrainingBoard.jsx'
import LiveMediaStage from './LiveMediaStage.jsx'
import LiveQaHandRaisePanel from './LiveQaHandRaisePanel.jsx'
import {
  getRoomInteractionState,
  getRoomRoleGrouping,
  POULTRYMEDIX_ROOM_INTERACTION_CHANNEL,
  POULTRYMEDIX_ROOM_INTERACTION_EVENT,
} from '../lib/liveRoomInteractionStore.js'
import {
  POULTRYMEDIX_SEMINARS_CHANNEL,
  POULTRYMEDIX_SEMINARS_UPDATED_EVENT,
  SEMINAR_CATEGORIES,
  getFreeSeminars,
  setSeminarStatus,
  toggleSeminarRegistration,
} from '../lib/seminarStore.js'
import { useLanguage } from '../context/useLanguage.js'
import { useUser } from '../context/user-context.js'

function readSavedProfileName() {
  try {
    return localStorage.getItem('poultry-profile-name')?.trim() || ''
  } catch {
    return ''
  }
}

export default function FreeSeminarHub({ preselectedSeminarId = '', preselectedTrainingId = '', onTrainingOpened }) {
  const { language, t } = useLanguage()
  const { role } = useUser()
  const isBn = language === 'bn'
  const roleGroup = getRoomRoleGrouping(role)
  const isRoomHost = roleGroup.isHost
  const participantDisplayName = readSavedProfileName() || t(roleGroup.roleLabelKey)

  const [seminars, setSeminars] = useState(() => getFreeSeminars())
  const [activeCategory, setActiveCategory] = useState('all')
  const [activeStatus, setActiveStatus] = useState('all')
  const [filterSheetOpen, setFilterSheetOpen] = useState(false)
  const closeFilterSheet = () => setFilterSheetOpen(false)
  const [activeLiveSeminarId, setActiveLiveSeminarId] = useState(() => {
    const initial = getFreeSeminars()
    if (preselectedSeminarId) {
      const target = initial.find((s) => s.id === preselectedSeminarId)
      if (target?.status === 'live') return target.id
    }
    return ''
  })
  const [expandedQaId, setExpandedQaId] = useState('')
  const [interactionTick, setInteractionTick] = useState(0)

  useEffect(() => {
    function syncSeminars() {
      setSeminars(getFreeSeminars())
      setInteractionTick((n) => n + 1)
    }
    window.addEventListener(POULTRYMEDIX_SEMINARS_UPDATED_EVENT, syncSeminars)
    window.addEventListener(POULTRYMEDIX_ROOM_INTERACTION_EVENT, syncSeminars)
    window.addEventListener('storage', syncSeminars)

    let bc = null
    let qaBc = null
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(POULTRYMEDIX_SEMINARS_CHANNEL)
      bc.onmessage = syncSeminars
      qaBc = new BroadcastChannel(POULTRYMEDIX_ROOM_INTERACTION_CHANNEL)
      qaBc.onmessage = syncSeminars
    }
    return () => {
      if (bc) bc.close()
      if (qaBc) qaBc.close()
      window.removeEventListener(POULTRYMEDIX_SEMINARS_UPDATED_EVENT, syncSeminars)
      window.removeEventListener(POULTRYMEDIX_ROOM_INTERACTION_EVENT, syncSeminars)
      window.removeEventListener('storage', syncSeminars)
    }
  }, [])

  const filteredSeminars = useMemo(() => {
    const list = seminars
      .filter((s) => activeCategory === 'all' || s.category === activeCategory)
      .filter((s) => activeStatus === 'all' || s.status === activeStatus)
    const order = { live: 0, upcoming: 1, ended: 2 }
    return [...list].sort((a, b) => (order[a.status] ?? 9) - (order[b.status] ?? 9))
  }, [seminars, activeCategory, activeStatus])
  const activeFilterCount = (activeCategory !== 'all' ? 1 : 0) + (activeStatus !== 'all' ? 1 : 0)

  const liveSeminar = useMemo(
    () => seminars.find((s) => s.id === activeLiveSeminarId) || null,
    [seminars, activeLiveSeminarId]
  )

  const liveCount = seminars.filter((s) => s.status === 'live').length
  const upcomingCount = seminars.filter((s) => s.status === 'upcoming').length
  const totalSeatsReserved = seminars.reduce((sum, s) => sum + (Number(s.registeredCount) || 0), 0)

  function categoryLabel(catId) {
    const item = SEMINAR_CATEGORIES.find((c) => c.id === catId)
    return item ? (isBn ? item.labelBn : item.labelEn) : catId
  }

  function handleRegisterToggle(id) {
    const res = toggleSeminarRegistration(id)
    setSeminars(res.seminars)
  }

  return (
    <main className="veterinary-page seminar-hub-page w-full min-w-0 max-w-full bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      <section className="veterinary-page-heading">
        <span className="veterinary-kicker">{t('seminarHubKicker')}</span>
        <h1>{t('seminarHubTitle')}</h1>
        <p>{t('seminarHubSubtitle')}</p>
      </section>

      <TrainingBoard openId={preselectedTrainingId} onOpened={onTrainingOpened} />

      {seminars.length > 0 && <>
      <h2 className="tr-older-title">{t('trOlderSessions')}</h2>
      {/* Counts of the older in-app sessions */}
      <section className="seminar-overview-strip dark:bg-gray-800 dark:border-gray-700">
        <div className="seminar-stats-row">
          <div className="seminar-stat-pill is-live">
            <Radio size={14} aria-hidden="true" />
            <span>{isBn ? `${liveCount}টি লাইভ সেশন` : `${liveCount} Live Now`}</span>
          </div>
          <div className="seminar-stat-pill">
            <Calendar size={14} aria-hidden="true" />
            <span>{isBn ? `${upcomingCount}টি আসন্ন ফ্রি সেশন` : `${upcomingCount} Upcoming Free`}</span>
          </div>
          <div className="seminar-stat-pill">
            <Users size={14} aria-hidden="true" />
            <span>{isBn ? `${totalSeatsReserved} জন অংশগ্রহণকারী` : `${totalSeatsReserved} Participants`}</span>
          </div>
        </div>

        <span className="pmx-live-role-badge is-participant">
          {t(isRoomHost ? 'liveRoleHostBadge' : 'liveRoleParticipantBadge')} · {t(roleGroup.roleLabelKey)}
        </span>
      </section>

      {/* Embedded Live In-App Seminar Auditorium Room */}
      {liveSeminar && (
        <section className="seminar-auditorium dark:bg-gray-800 dark:border-gray-700" aria-label={t('seminarLiveRoomLabel')}>
          <header className="seminar-auditorium-head dark:bg-gray-950 dark:border-gray-800">
            <div>
              <div className="seminar-card-badges">
                <span className="seminar-status-pill is-live">● {t('seminarLiveNowBadge')}</span>
                <span className="seminar-free-badge">{isBn ? 'ফ্রি প্রবেশ' : 'FREE ACCESS'}</span>
                <span className="pmx-room-code-pill">{liveSeminar.roomCode}</span>
              </div>
              <h2>{isBn ? liveSeminar.titleBn : liveSeminar.titleEn}</h2>
              <p>{liveSeminar.hostName} · {isBn ? liveSeminar.hostRoleBn : liveSeminar.hostRoleEn}</p>
            </div>
            <button
              type="button"
              className="pmx-secondary-btn dark:bg-gray-800 dark:text-gray-200 dark:border-gray-700"
              onClick={() => setActiveLiveSeminarId('')}
            >
              <X size={15} aria-hidden="true" />
              <span>{t('seminarLeaveRoomBtn')}</span>
            </button>
          </header>

          <div className="seminar-auditorium-grid">
            <LiveMediaStage
              key={`${liveSeminar.roomCode}-${roleGroup.side}`}
              roomId={liveSeminar.roomCode}
              userRole={role}
              displayName={participantDisplayName}
              remoteTitle={liveSeminar.hostName}
              remoteSubtitle={isBn ? liveSeminar.hostRoleBn : liveSeminar.hostRoleEn}
              heightPx={380}
              endButtonLabel={isRoomHost ? t('seminarEndSessionBtn') : t('seminarLeaveRoomBtn')}
              onLeaveOrEnd={() => {
                if (isRoomHost) {
                  setSeminars(setSeminarStatus(liveSeminar.id, 'ended'))
                }
                setActiveLiveSeminarId('')
              }}
            />

            <aside className="seminar-auditorium-sidebar dark:bg-gray-900 dark:border-gray-700">
              <div className="seminar-agenda-card dark:bg-gray-800 dark:border-gray-700">
                <strong>{t('seminarAgendaHeading')}</strong>
                <p>{isBn ? liveSeminar.agendaBn : liveSeminar.agendaEn}</p>
              </div>

              <LiveQaHandRaisePanel
                key={`qa-${liveSeminar.roomCode}-${roleGroup.side}`}
                roomId={liveSeminar.roomCode}
                userRole={role}
                participantName={participantDisplayName}
                initialQuestions={liveSeminar.questions}
              />
            </aside>
          </div>
        </section>
      )}

      {/* Topic and status in one Filter sheet (UI/UX redesign step 5). */}
      <div className="pm-filter-bar">
        <FilterButton count={activeFilterCount} onClick={() => setFilterSheetOpen(true)} label={t('filterButton')} language={language} expanded={filterSheetOpen} />
        <span className="pm-filter-summary">{t('filterShowingCount', { count: isBn ? String(filteredSeminars.length).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : filteredSeminars.length })}</span>
      </div>
      <FilterSheet
        open={filterSheetOpen}
        onClose={closeFilterSheet}
        title={t('filterSeminarsTitle')}
        onReset={() => { setActiveCategory('all'); setActiveStatus('all') }}
        resetLabel={t('filterReset')}
        doneLabel={t('filterDone')}
        closeLabel={t('close')}
      >
        <FilterGroup
          label={t('seminarCategoriesLabel')}
          language={language}
          value={activeCategory}
          onChange={setActiveCategory}
          options={SEMINAR_CATEGORIES.map((cat) => ({
            value: cat.id,
            label: isBn ? cat.labelBn : cat.labelEn,
            count: cat.id === 'all' ? seminars.length : seminars.filter((s) => s.category === cat.id).length,
          }))}
        />
        <FilterGroup
          label={t('filterStatusLabel')}
          language={language}
          value={activeStatus}
          onChange={setActiveStatus}
          options={[
            { value: 'all', label: t('notifFilterAll'), count: seminars.length },
            { value: 'live', label: t('seminarLiveNowBadge'), count: liveCount },
            { value: 'upcoming', label: t('seminarUpcomingBadge'), count: upcomingCount },
            { value: 'ended', label: t('seminarEndedBadge'), count: seminars.filter((s) => s.status === 'ended').length },
          ]}
        />
      </FilterSheet>

      {filteredSeminars.length === 0 && <p className="veterinary-hint" role="status">{t('filterNoMatches')}</p>}
      {/* Seminar Directory Cards */}
      <section className="seminar-cards-grid" data-sync={interactionTick}>
        {filteredSeminars.map((sem) => {
          const isLive = sem.status === 'live'
          const isEnded = sem.status === 'ended'
          const isQaOpen = expandedQaId === sem.id
          const syncedCount = Math.max(
            (sem.questions || []).length,
            getRoomInteractionState(sem.roomCode).messages.length
          )
          return (
            <article key={sem.id} className={`seminar-card${isLive ? ' is-live' : ''} dark:bg-gray-800 dark:border-gray-700`}>
              <div className="seminar-card-badges">
                <span className={`seminar-status-pill is-${sem.status}`}>
                  {isLive
                    ? `● ${t('seminarLiveNowBadge')}`
                    : isEnded
                      ? t('seminarEndedBadge')
                      : t('seminarUpcomingBadge')}
                </span>
                <span className="seminar-free-badge">{isBn ? 'ফ্রি · ৳ ০' : 'FREE · ৳ 0'}</span>
                <span className="seminar-topic-badge dark:bg-gray-900 dark:text-gray-300 dark:border-gray-700">
                  {categoryLabel(sem.category)}
                </span>
              </div>

              <h3>{isBn ? sem.titleBn : sem.titleEn}</h3>
              <p className="seminar-card-agenda dark:text-gray-300">
                {isBn ? sem.agendaBn : sem.agendaEn}
              </p>

              <div className="seminar-card-meta dark:border-gray-700">
                <div>
                  <strong>{sem.hostName}</strong>
                  <small>{isBn ? sem.hostRoleBn : sem.hostRoleEn}</small>
                </div>
                <div className="seminar-time-meta">
                  <span><Calendar size={12} aria-hidden="true" /> {sem.date} · {sem.time}</span>
                  <span><Clock size={12} aria-hidden="true" /> {sem.durationMinutes} {isBn ? 'মিনিট' : 'min'} · {sem.registeredCount} {isBn ? 'জন' : 'joined'}</span>
                </div>
              </div>

              <div className="seminar-card-actions">
                {isLive ? (
                  <button
                    type="button"
                    className="pmx-primary-submit-btn"
                    style={{ flex: 1 }}
                    onClick={() => setActiveLiveSeminarId(sem.id)}
                  >
                    <Video size={15} aria-hidden="true" />
                    <span>{t('seminarJoinLiveBtn')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isEnded}
                    className={sem.isRegistered ? 'pmx-sandbox-btn' : 'pmx-primary-submit-btn'}
                    style={{ flex: 1 }}
                    onClick={() => handleRegisterToggle(sem.id)}
                  >
                    <CheckCircle2 size={15} aria-hidden="true" />
                    <span>
                      {isEnded
                        ? t('seminarEndedBadge')
                        : sem.isRegistered
                          ? t('seminarSpotSavedBtn')
                          : t('seminarSaveFreeSpotBtn')}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  className="pmx-secondary-btn dark:bg-gray-900 dark:border-gray-700 dark:text-gray-200"
                  onClick={() => setExpandedQaId(isQaOpen ? '' : sem.id)}
                >
                  <MessageSquarePlus size={14} aria-hidden="true" />
                  <span>Q&A ({syncedCount})</span>
                </button>
              </div>

              {isRoomHost && (
                <div className="seminar-host-controls">
                  {!isLive && (
                    <button
                      type="button"
                      className="seminar-host-ctrl-btn is-go-live"
                      onClick={() => {
                        setSeminars(setSeminarStatus(sem.id, 'live'))
                        setActiveLiveSeminarId(sem.id)
                      }}
                    >
                      <Radio size={12} aria-hidden="true" />
                      <span>{t('seminarGoLiveBtn')}</span>
                    </button>
                  )}
                  {isLive && (
                    <button
                      type="button"
                      className="seminar-host-ctrl-btn"
                      onClick={() => {
                        setSeminars(setSeminarStatus(sem.id, 'ended'))
                        if (activeLiveSeminarId === sem.id) setActiveLiveSeminarId('')
                      }}
                    >
                      <span>{t('seminarEndSessionBtn')}</span>
                    </button>
                  )}
                </div>
              )}

              {isQaOpen && (
                <LiveQaHandRaisePanel
                  key={`card-qa-${sem.roomCode}-${roleGroup.side}`}
                  roomId={sem.roomCode}
                  userRole={role}
                  participantName={participantDisplayName}
                  initialQuestions={sem.questions}
                  compact
                />
              )}
            </article>
          )
        })}
      </section>
      </>}
    </main>
  )
}
