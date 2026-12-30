import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Brain, CalendarCheck, Calculator, Camera, ChevronDown, ChevronLeft, ClipboardList, DraftingCompass, ExternalLink, FilePen, FlaskConical, Flame, Globe, GraduationCap, HeartHandshake, Megaphone, Trophy, UserRoundPen, Microscope, Pill, ScanLine, Share2, ShieldAlert, Syringe, Users, Warehouse, X } from 'lucide-react'
import ToolGrid from './components/ToolGrid.jsx'
import { HOME_TOOL_TARGETS, TOOL_PILLS, TOOL_TITLES, getActiveFooterIndex, getFooterTabs, getHomeToolOrder, getRoleViews, showsHeaderVetCircle, showsMenuHistory } from './lib/homeTools.js'
import BottomDock from './components/BottomDock.jsx'
import DoseWithdrawalCalculator from './veterinary/DoseWithdrawalCalculator.jsx'
import MedicineList from './veterinary/MedicineList.jsx'
import { showsMedicineList } from './lib/medicineList.js'
import AIChat from './AIChat.jsx'
import { ENABLE_AI_DIAGNOSTIC } from './config/features.js'
import { SIGN_IN_REQUIRED_EVENT } from './lib/devAccess.js'
import { useTrainings } from './lib/useTrainings.js'
import DiagnosisHub from './DiagnosisHub.jsx'
import { supabase } from './lib/supabase.js'
import { useLanguage } from './context/useLanguage.js'
import RoleManual from './components/RoleManual.jsx'
import ResearchChoice from './components/ResearchChoice.jsx'
import LiveLocationChoice from './components/LiveLocationChoice.jsx'
import { farmWhenAway, followLiveLocation, useLiveLocation } from './lib/liveLocation.js'
import Icon from './components/Icon.jsx'
import DataHub from './veterinary/DataHub.jsx'
import TeamPage from './veterinary/TeamPage.jsx'
import PrivacyPolicy from './veterinary/PrivacyPolicy.jsx'
import ActivityHistory from './veterinary/ActivityHistory.jsx'
import Telemedicine from './veterinary/Telemedicine.jsx'
import CallCenter from './veterinary/CallCenter.jsx'
import { CareCard, CareDays, FollowupSwitch } from './veterinary/CareFollowup.jsx'
import { useCareApi, useCarePrompt } from './veterinary/useCare.js'
import { useFinishRemovals } from './veterinary/useFinishRemovals.js'
import { CONSULT_REMINDERS_EVENT, INTERN_CASES_EVENT, RX_FOR_BOOKING_EVENT, getStoredConsultReminders, getStoredInternCases, getStoredUnreadMessages, openCallRoom } from './lib/consultCallEvents.js'
import { openCaseCount } from './lib/internCases.js'
import ShedFlockManager from './veterinary/ShedFlockManager.jsx'
import VaccineScheduleTracker from './veterinary/VaccineScheduleTracker.jsx'
import UloDirectoryModal from './veterinary/UloDirectoryModal.jsx'
import { NoticesTipsArchiveModal, PostGovtNoticeModal } from './veterinary/NoticesTipsModal.jsx'
import {
  POULTRYMEDIX_OPEN_TELEMEDICINE_EVENT,
  POULTRYMEDIX_OPEN_ULO_EVENT,
} from './lib/uloDirectory.js'
import { POULTRYMEDIX_ROOMS_UPDATED_EVENT } from './lib/telehealthNotifier.js'
import { CLINICAL_LOGS_UPDATED_EVENT } from './lib/clinicalLogsStore.js'
import { getSheds, evaluateAllSheds, POULTRYMEDIX_SHEDS_UPDATED_EVENT } from './lib/shedManager.js'
import { POULTRYMEDIX_VACCINES_UPDATED_EVENT, getConsolidatedVaccineAlarms } from './lib/vaccineManager.js'
import {
  POULTRYMEDIX_SEMINARS_CHANNEL,
  POULTRYMEDIX_SEMINARS_UPDATED_EVENT,
  getFreeSeminars,
} from './lib/seminarStore.js'
import {
  POULTRYMEDIX_NOTIFICATIONS_READ_EVENT,
  buildAppNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './lib/notificationsEngine.js'
import {
  POULTRYMEDIX_POINTS_UPDATED_EVENT,
  formatPointsCompact,
  formatPointsValue,
  getPointsWalletState,
  refreshPointsFromServer,
} from './lib/pointsStore.js'
import { readLastWeather, saveLastWeather } from './lib/shedClimate.js'
import ThemeToggle from './components/ThemeToggle.jsx'
import { USER_ROLES, useUser } from './context/user-context.js'
import {
  POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT,
  syncSupervisedRxFromServer,
  SUPERVISED_RX_CHANNEL,
} from './lib/supervisedRxStore.js'
import {
  GOVT_NOTICES_CHANNEL,
  POULTRYMEDIX_NOTICES_UPDATED_EVENT,
  SEED_DAILY_TIPS,
  SEED_GOVT_NOTICES,
  buildShareableNoticeOrTipText,
  fetchActiveGovtNoticesWithFallback,
  fetchDailyTipsWithFallback,
  selectTipOfTheDay,
} from './lib/noticesAndTipsStore.js'
import {
  BOOK_CONTRIBUTIONS_UPDATED_EVENT,
  fetchMyBookContributions,
  getLocalUserContributions,
} from './lib/bookContributionsStore.js'
import { BASELINE_DISEASE_CHAPTERS } from './lib/handbookChaptersStore.js'
import { canAccessVetCircle } from './lib/vetCircleStore.js'
import {
  VET_CIRCLE_MODULES_CHANNEL,
  VET_CIRCLE_MODULES_UPDATED_EVENT,
  reviewSponsorshipApplication,
} from './lib/vetCircleModulesStore.js'
import MyContributionsPanel from './veterinary/MyContributionsPanel.jsx'
import PointsWalletModal from './veterinary/PointsWalletModal.jsx'
import PublicCreditForm from './veterinary/PublicCreditForm.jsx'
import { OPEN_PUBLIC_CREDIT_EVENT } from './lib/contributorCreditStore.js'
import AuthRoleFields from './components/AuthRoleFields.jsx'
import AvatarCropper from './components/AvatarCropper.jsx'
import { MAX_SOURCE_BYTES } from './lib/avatarCrop.js'
import { PraniFooter, PraniSettings, VerifyChip } from './components/PraniMedixBrand.jsx'
import { AccountReviewsPanel, AccountRolesPanel } from './components/AccountRoles.jsx'
import { devAccountRoles, serverAccountRoles } from './lib/accountRoles.js'
import { profileFormFrom } from './lib/profileForm.js'
import { verifyProofMissing, verifyStateOf } from './lib/praniMedix.js'
import {
  fetchVerifiedSupervisors,
  resolveProfileAvatarDisplayUrl,
  fetchAuthenticatedProfile,
  saveEditedProfile,
  saveProfileAvatar,
  toAppUserRole,
} from './lib/roleAccessControl.js'
import { getProfileCoordinates, resolveAdminCentroid } from './lib/geoLocation.js'
import './Dashboard.css'
import './VeterinaryFeatures.css'

const EpidemiologyMap = React.lazy(() => import('./veterinary/EpidemiologyMap.jsx'))
const VetHospitalFinder = React.lazy(() => import('./veterinary/VetHospitalFinder.jsx'))
const FarmBlueprint = React.lazy(() => import('./veterinary/FarmBlueprint.jsx'))
const FreeSeminarHub = React.lazy(() => import('./veterinary/FreeSeminarHub.jsx'))
const DiseaseHandbook = React.lazy(() => import('./veterinary/DiseaseHandbook.jsx'))
const VetCircle = React.lazy(() => import('./veterinary/VetCircle.jsx'))

const WEATHER_REFRESH_MS = 15 * 60_000

function resolveWeatherTheme(weather) {
  if (weather?.icon?.endsWith('n')) return 'night'

  const condition = weather?.main?.toLowerCase()
  if (condition === 'thunderstorm') return 'storm'
  if (condition === 'rain' || condition === 'drizzle') return 'rain'
  if (condition === 'snow') return 'snow'
  if (['mist', 'smoke', 'haze', 'dust', 'fog', 'sand', 'ash', 'squall', 'tornado'].includes(condition)) return 'mist'
  if (condition === 'clouds') return 'cloudy'
  return 'sunny'
}

const openWeatherApiKey = import.meta.env.VITE_OPENWEATHER_API_KEY

// Home tool grid: card ids, per-role order, accents and targets live in lib/homeTools.js (shared
// with the Android home), and so do the 4 footer tabs per role. Every tool lives in exactly one place:
// header, footer or Home (docs/ROLE_NAVIGATION_SPEC.md).
const TOOL_ICONS = {
  diagnosis: Microscope, rxscan: ScanLine, vaccines: Syringe, sheds: Warehouse, withdrawal: CalendarCheck,
  planner: DraftingCompass, contribute: Camera, quiz: Brain, formulary: Pill, errata: FlaskConical,
  seminars: GraduationCap, cases: ClipboardList, cosign: FilePen, dosecalc: Calculator, sponsor: HeartHandshake,
}

function Dashboard({ onLogout, onRequestSignIn, initialName, initialLocation }) {
  const { t, language, setLanguage } = useLanguage()
  const { role, setRole, profile, updateAuthenticatedProfile, applyAuthenticatedProfile, canSwitchDevRole, isDevGuest, isGuestPreview, authEmail } = useUser()
  const [signInPromptOpen, setSignInPromptOpen] = useState(false)

  // Guest Preview: any clinical / AI / prescription action dispatches SIGN_IN_REQUIRED_EVENT.
  useEffect(() => {
    const openPrompt = () => setSignInPromptOpen(true)
    window.addEventListener(SIGN_IN_REQUIRED_EVENT, openPrompt)
    return () => window.removeEventListener(SIGN_IN_REQUIRED_EVENT, openPrompt)
  }, [])
  const showVetCircle = canAccessVetCircle(role)
  const [handbookTargetChapterId, setHandbookTargetChapterId] = useState('')
  const [vetCircleTargetTab, setVetCircleTargetTab] = useState('feed')
  const [desktopProfileMenuOpen, setDesktopProfileMenuOpen] = useState(false)
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false)
  const [isWideDesktop, setIsWideDesktop] = useState(() => window.matchMedia('(min-width: 1024px)').matches)
  const [showPointsPopup, setShowPointsPopup] = useState(false)
  const [showNotificationsPopup, setShowNotificationsPopup] = useState(false)
  const [notificationFilter, setNotificationFilter] = useState('all')
  const [selectedSeminarId, setSelectedSeminarId] = useState('')
  const { rows: trainings, refresh: refreshTrainingNews } = useTrainings()
  const [selectedTrainingId, setSelectedTrainingId] = useState('')
  const [freeSeminars, setFreeSeminars] = useState(() => getFreeSeminars())
  const [notifRevision, setNotifRevision] = useState(0)
  const [notifNowMs, setNotifNowMs] = useState(() => Date.now())
  const headerRef = useRef(null)
  const pointsPopupRef = useRef(null)
  const notificationsPopupRef = useRef(null)
  const live = useLiveLocation()
  useEffect(followLiveLocation, [])
  const livePlace = live.on ? live.point : null
  const liveLat = livePlace?.lat ?? null
  const liveLng = livePlace?.lng ?? null
  const awayFromFarm = Boolean(farmWhenAway(profile, live))
  const waitingForLive = live.status === 'waiting' && !profile?.district
  // Weather follows the live place; without one, the saved farm pin and then the saved district
  const farmCoords = getProfileCoordinates(profile)
  const farmPinLat = farmCoords?.precise ? farmCoords.lat : null
  const farmPinLng = farmCoords?.precise ? farmCoords.lng : null
  const canFetchWeather = Boolean(openWeatherApiKey && (liveLat !== null || farmPinLat !== null || live.on || profile?.district))
  const [weather, setWeather] = useState(null)
  const [farmWeather, setFarmWeather] = useState(null) // the shed's own weather while the user is away from the farm
  const [weatherError, setWeatherError] = useState('')
  const [weatherLoadingState, setWeatherLoading] = useState(() => canFetchWeather)
  const [weatherRefresh, setWeatherRefresh] = useState(0)
  const [lastWeather] = useState(readLastWeather) // the planner's fallback when the internet is off
  const weatherLoading = Boolean(canFetchWeather && weatherLoadingState)
  const weatherErrorMessage = !openWeatherApiKey
      ? t('weatherKeyMissing')
      : liveLat === null && farmPinLat === null && !live.on && !profile?.district
        ? t('geoUnavailable')
        : weatherError
          ? t(weatherError)
          : ''
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [profileAction, setProfileAction] = useState('')
  const [uloModalOpen, setUloModalOpen] = useState(false)
  const [uloDistrict, setUloDistrict] = useState('')
  const [dailyTips, setDailyTips] = useState(SEED_DAILY_TIPS)
  const [govtNotices, setGovtNotices] = useState(SEED_GOVT_NOTICES)
  const [contributionUpdates, setContributionUpdates] = useState(() => getLocalUserContributions(profile?.id || ''))
  const [allNoticesModalOpen, setAllNoticesModalOpen] = useState(false)
  const [postGovtNoticeOpen, setPostGovtNoticeOpen] = useState(false)
  const [isSupabaseAdmin, setIsSupabaseAdmin] = useState(false)

  // Settings opens on its list; the profile form, "My roles" and the administrator's account checks
  // are one step in (same as the phone).
  const [settingsPage, setSettingsPage] = useState('')
  const canUseRoles = isDevGuest || (!isGuestPreview && Boolean(profile?.id))
  const accountRoles = useMemo(() => (isDevGuest
    ? devAccountRoles({ role, setRole })
    : serverAccountRoles(supabase, { userId: profile?.id || '', fullName: profile?.full_name || '' })), [isDevGuest, role, setRole, profile?.id, profile?.full_name])
  // null: not an administrator; otherwise the number of accounts waiting.
  const [reviewsWaiting, setReviewsWaiting] = useState(null)
  const refreshReviewsWaiting = useCallback(async () => {
    if (!canUseRoles || !await accountRoles.isReviewer()) return null
    const res = await accountRoles.reviews('pending')
    return res.ok ? res.rows.length : 0
  }, [accountRoles, canUseRoles])

  function openSettingsModal() {
    setSettingsPage('')
    refreshReviewsWaiting().then(setReviewsWaiting)
    setProfileAction('')
    setUloModalOpen(false)
    setSettingsMessage('')
    setSettingsOpen(true)
  }

  function openProfileActionModal(action) {
    setSettingsOpen(false)
    setUloModalOpen(false)
    setProfileAction(action)
  }

  const [activeView, setActiveView] = useState(() => {
    if (typeof window === 'undefined') return 'home'
    const params = new URLSearchParams(window.location.search)
    if (!params.get('pmx_session')) return 'home'
    try {
      const pendingRaw = window.sessionStorage.getItem('poultrymedix_pending_booking_v1')
      const pending = pendingRaw ? JSON.parse(pendingRaw) : null
      return pending?.returnView === 'blueprint' ? 'blueprint' : 'telemedicine'
    } catch {
      return 'telemedicine'
    }
  })

  useEffect(() => {
    function handleOpenTelemedicine() {
      setSettingsOpen(false)
      setProfileAction('')
      setUloModalOpen(false)
      setActiveView('telemedicine')
      window.scrollTo({ top: 0, behavior: 'smooth' })
    }
    function handleOpenUlo(event) {
      setSettingsOpen(false)
      setProfileAction('')
      setUloDistrict(event?.detail?.district || profile?.district || '')
      setUloModalOpen(true)
    }
    window.addEventListener(POULTRYMEDIX_OPEN_TELEMEDICINE_EVENT, handleOpenTelemedicine)
    window.addEventListener(POULTRYMEDIX_OPEN_ULO_EVENT, handleOpenUlo)
    // The doctor's "Send prescription" in a call room opens the prescription builder (Consult Vet).
    window.addEventListener(RX_FOR_BOOKING_EVENT, handleOpenTelemedicine)
    return () => {
      window.removeEventListener(POULTRYMEDIX_OPEN_TELEMEDICINE_EVENT, handleOpenTelemedicine)
      window.removeEventListener(POULTRYMEDIX_OPEN_ULO_EVENT, handleOpenUlo)
      window.removeEventListener(RX_FOR_BOOKING_EVENT, handleOpenTelemedicine)
    }
  }, [profile?.district])
  const [pointsRevision, setPointsRevision] = useState(0)
  const [pointsWalletOpen, setPointsWalletOpen] = useState(false)
  const [pointsWalletInitialTab, setPointsWalletInitialTab] = useState('redeem')
  // Public credit & Leaderboard name (menu, Suggest Edit and the Leaderboard open it).
  const [publicCreditOpen, setPublicCreditOpen] = useState(false)
  useEffect(() => {
    const open = () => setPublicCreditOpen(true)
    window.addEventListener(OPEN_PUBLIC_CREDIT_EVENT, open)
    return () => window.removeEventListener(OPEN_PUBLIC_CREDIT_EVENT, open)
  }, [])
  function openLeaderboard() {
    setShowPointsPopup(false)
    setPointsWalletInitialTab('leaderboard')
    setPointsWalletOpen(true)
  }
  const [pointsToast, setPointsToast] = useState(false)
  // One points source for the header pill, the wallet and every other screen (lib/pointsStore.js):
  // signed-in = profiles.total_points + point_transactions; Dev Guest = local sandbox from 0.
  const walletState = useMemo(() => {
    void pointsRevision
    return getPointsWalletState({ userId: profile?.id || '' })
  }, [pointsRevision, profile?.id])
  const points = walletState.total
  const pointsHistory = walletState.transactions
  const [fontSize, setFontSize] = useState(() => {
    const savedSize = Number(localStorage.getItem('poultry-font-size'))
    return Number.isInteger(savedSize) && savedSize >= 14 && savedSize <= 24 ? savedSize : 16
  })
  const [fontFamily, setFontFamily] = useState(() => {
    const savedFamily = localStorage.getItem('poultry-font-family')
    return ['system', 'hind-siliguri', 'noto-bengali', 'inter', 'poppins'].includes(savedFamily) ? savedFamily : 'system'
  })
  const [name, setName] = useState(() => profile?.full_name || localStorage.getItem('poultry-profile-name') || initialName || '')
  const [profileLocation, setProfileLocation] = useState(() => profile?.farm_location || localStorage.getItem('poultry-profile-location') || initialLocation || '')
  const [avatar, setAvatar] = useState(() => localStorage.getItem('poultry-profile-avatar') || '')
  const [avatarSource, setAvatarSource] = useState(null)
  const [profileSaving, setProfileSaving] = useState(false)
  const [supSearchQuery, setSupSearchQuery] = useState('')
  const [supSearchState, setSupSearchState] = useState({ queryKey: '', supervisors: [] })
  const [profileForm, setProfileForm] = useState(() => profileFormFrom(profile, { fullName: initialName, language }))
  const [dailyTipsEnabled, setDailyTipsEnabled] = useState(() => localStorage.getItem('poultry-notify-tips') !== 'false')
  const [noticesEnabled, setNoticesEnabled] = useState(() => localStorage.getItem('poultry-notify-notices') !== 'false')
  const [feedback, setFeedback] = useState('')
  const [feedbackSent, setFeedbackSent] = useState(false)
  const [settingsMessage, setSettingsMessage] = useState('')
  const [shareMessage, setShareMessage] = useState('')
  // Home tool grid (UI/UX audit §4): null shows the grid; a tool id shows that tool on its own page.
  const [homeTool, setHomeTool] = useState(null)
  const [doseMedicine, setDoseMedicine] = useState('')
  const showHeaderPoints = activeView === 'home' && !homeTool
  const [weatherDetailsOpen, setWeatherDetailsOpen] = useState(false)
  const [sheds, setSheds] = useState(() => getSheds())

  function openHomeTool(tool) {
    setActiveView('home')
    setHomeTool(tool)
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
  }

  function openHeatStressSection() {
    openHomeTool('sheds')
  }

  // One way to switch the main view from cards, the header and the points wallet.
  function navigateToView(view, opts = {}) {
    setIsMobileMenuOpen(false)
    setDesktopProfileMenuOpen(false)
    setShowPointsPopup(false)
    setShowNotificationsPopup(false)
    if (view === 'vet-circle') setVetCircleTargetTab(opts.vetCircleTab || 'feed')
    if (view === 'handbook') setHandbookTargetChapterId(opts.chapterId || '')
    setHomeTool(null)
    setActiveView(view)
    requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: 'smooth' }))
    // A card can point at a section inside the view (e.g. the co-sign queue in Telemedicine).
    if (opts.section) {
      // The co-sign queue is there only while drafts wait; otherwise go straight to the prescription form.
      const ids = [].concat(opts.section)
      const reach = (tries) => {
        const target = ids.map((id) => document.getElementById(id)).find(Boolean)
        if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        else if (tries > 0) window.setTimeout(() => reach(tries - 1), 250)
      }
      window.setTimeout(() => reach(12), 350)
    }
  }

  // Role switch (dev switcher / guest mode): drop everything tied to the previous role. The
  // role-dependent subtrees are also keyed by role below, so no view keeps the old role's state.
  const [shellRole, setShellRole] = useState(role)
  if (shellRole !== role) {
    setShellRole(role)
    if (!getRoleViews(role).has(activeView)) setActiveView('home')
    setHomeTool(null)
    setShowPointsPopup(false)
    setShowNotificationsPopup(false)
    setPointsWalletOpen(false)
    setVetCircleTargetTab('feed')
    setProfileAction((current) => (current === 'manual' ? current : ''))
  }

  function openHomeCard(id) {
    const target = HOME_TOOL_TARGETS[id] || {}
    if (target.tool) {
      setDoseMedicine('')
      openHomeTool(id)
    } else if (target.wallet) {
      setPointsWalletInitialTab(target.wallet)
      setPointsWalletOpen(true)
    } else if (target.profileAction) {
      openProfileActionModal(target.profileAction)
    } else if (target.view) {
      navigateToView(target.view, target)
    }
  }

  // Interns' drafts and co-signed prescriptions live on the server: read them on opening, when the
  // window gets focus again and every 2 minutes, so work done on a phone shows here too.
  useEffect(() => {
    const isRxRole = role === 'REGISTERED_VET' || role === 'INTERN_VET'
    if (!isRxRole || isDevGuest || !profile?.id) return undefined
    const sync = () => { if (document.visibilityState !== 'hidden') syncSupervisedRxFromServer(supabase, profile.id) }
    sync()
    const timer = window.setInterval(sync, 120000)
    window.addEventListener('focus', sync)
    return () => {
      window.clearInterval(timer)
      window.removeEventListener('focus', sync)
    }
  }, [role, isDevGuest, profile?.id])

  useEffect(() => {
    function syncSheds() {
      setSheds(getSheds())
      setNotifNowMs(Date.now())
      setNotifRevision((r) => r + 1)
    }
    function syncNotificationsAndSeminars() {
      setFreeSeminars(getFreeSeminars())
      setNotifNowMs(Date.now())
      setNotifRevision((r) => r + 1)
    }
    window.addEventListener(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncSheds)
    window.addEventListener(POULTRYMEDIX_VACCINES_UPDATED_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(POULTRYMEDIX_ROOMS_UPDATED_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(CLINICAL_LOGS_UPDATED_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(POULTRYMEDIX_SEMINARS_UPDATED_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(POULTRYMEDIX_NOTIFICATIONS_READ_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(VET_CIRCLE_MODULES_UPDATED_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(CONSULT_REMINDERS_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(INTERN_CASES_EVENT, syncNotificationsAndSeminars)
    window.addEventListener(POULTRYMEDIX_NOTICES_UPDATED_EVENT, refreshNoticesAndTips)
    window.addEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, refreshContributionUpdates)
    window.addEventListener('storage', syncSheds)

    let active = true
    function refreshNoticesAndTips() {
      fetchActiveGovtNoticesWithFallback(supabase).then((list) => {
        if (active) setGovtNotices(list)
      })
      setNotifRevision((r) => r + 1)
    }
    function refreshContributionUpdates() {
      fetchMyBookContributions(supabase, profile?.id || '', BASELINE_DISEASE_CHAPTERS).then((list) => {
        if (active) setContributionUpdates(list)
      })
      setNotifRevision((r) => r + 1)
    }

    fetchDailyTipsWithFallback(supabase).then((list) => {
      if (active) setDailyTips(list)
    })
    refreshNoticesAndTips()
    refreshContributionUpdates()
    supabase.auth.getUser().then(({ data }) => {
      if (active) {
        setIsSupabaseAdmin(String(data?.user?.app_metadata?.role || '').toLowerCase() === 'admin')
      }
    }).catch(() => {})

    let seminarChannel = null
    let supervisedRxChannel = null
    let noticesChannel = null
    let vcModulesChannel = null
    if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
      seminarChannel = new BroadcastChannel(POULTRYMEDIX_SEMINARS_CHANNEL)
      seminarChannel.onmessage = syncNotificationsAndSeminars
      supervisedRxChannel = new BroadcastChannel(SUPERVISED_RX_CHANNEL)
      supervisedRxChannel.onmessage = syncNotificationsAndSeminars
      noticesChannel = new BroadcastChannel(GOVT_NOTICES_CHANNEL)
      noticesChannel.onmessage = refreshNoticesAndTips
      vcModulesChannel = new BroadcastChannel(VET_CIRCLE_MODULES_CHANNEL)
      vcModulesChannel.onmessage = syncNotificationsAndSeminars
    }
    const tick = window.setInterval(() => setNotifNowMs(Date.now()), 30000)

    return () => {
      active = false
      if (seminarChannel) seminarChannel.close()
      if (supervisedRxChannel) supervisedRxChannel.close()
      if (noticesChannel) noticesChannel.close()
      if (vcModulesChannel) vcModulesChannel.close()
      window.clearInterval(tick)
      window.removeEventListener(POULTRYMEDIX_SHEDS_UPDATED_EVENT, syncSheds)
      window.removeEventListener(POULTRYMEDIX_VACCINES_UPDATED_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(POULTRYMEDIX_ROOMS_UPDATED_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(CLINICAL_LOGS_UPDATED_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(POULTRYMEDIX_SEMINARS_UPDATED_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(POULTRYMEDIX_NOTIFICATIONS_READ_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(POULTRYMEDIX_SUPERVISED_RX_UPDATED_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(VET_CIRCLE_MODULES_UPDATED_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(CONSULT_REMINDERS_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(INTERN_CASES_EVENT, syncNotificationsAndSeminars)
      window.removeEventListener(POULTRYMEDIX_NOTICES_UPDATED_EVENT, refreshNoticesAndTips)
      window.removeEventListener(BOOK_CONTRIBUTIONS_UPDATED_EVENT, refreshContributionUpdates)
      window.removeEventListener('storage', syncSheds)
    }
  }, [profile?.id])

  useEffect(() => {
    const desktopQuery = window.matchMedia('(min-width: 1024px)')
    const updateDesktopLayout = () => setIsWideDesktop(desktopQuery.matches)
    updateDesktopLayout()
    desktopQuery.addEventListener('change', updateDesktopLayout)
    return () => desktopQuery.removeEventListener('change', updateDesktopLayout)
  }, [])

  useEffect(() => {
    const root = document.documentElement
    root.style.setProperty('--app-font-size', `${fontSize}px`)
    root.style.setProperty('--app-scale', String(fontSize / 16))
  }, [fontSize])

  useEffect(() => {
    document.documentElement.dataset.fontFamily = fontFamily
  }, [fontFamily])

  useEffect(() => {
    function closeProfileMenuOnOutsideClick(event) {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setDesktopProfileMenuOpen(false)
      }
    }

    function closeProfileMenuOnEscape(event) {
      if (event.key === 'Escape') setDesktopProfileMenuOpen(false)
    }

    document.addEventListener('mousedown', closeProfileMenuOnOutsideClick)
    document.addEventListener('keydown', closeProfileMenuOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeProfileMenuOnOutsideClick)
      document.removeEventListener('keydown', closeProfileMenuOnEscape)
    }
  }, [])

  useEffect(() => {
    if (!isMobileMenuOpen) return undefined

    function closeMobileMenu(event) {
      if (headerRef.current && !headerRef.current.contains(event.target)) {
        setIsMobileMenuOpen(false)
      }
    }

    function closeMobileMenuOnEscape(event) {
      if (event.key === 'Escape') {
        setIsMobileMenuOpen(false)
      }
    }

    document.addEventListener('mousedown', closeMobileMenu)
    document.addEventListener('keydown', closeMobileMenuOnEscape)
    return () => {
      document.removeEventListener('mousedown', closeMobileMenu)
      document.removeEventListener('keydown', closeMobileMenuOnEscape)
    }
  }, [isMobileMenuOpen])

  useEffect(() => {
    if (!showPointsPopup && !showNotificationsPopup) return undefined

    function closePopupsOnOutsideClick(event) {
      if (showPointsPopup && pointsPopupRef.current && !pointsPopupRef.current.contains(event.target)) {
        setShowPointsPopup(false)
      }
      if (showNotificationsPopup && notificationsPopupRef.current && !notificationsPopupRef.current.contains(event.target)) {
        setShowNotificationsPopup(false)
      }
    }

    function closePopupsOnEscape(event) {
      if (event.key === 'Escape') {
        setShowPointsPopup(false)
        setShowNotificationsPopup(false)
      }
    }

    document.addEventListener('mousedown', closePopupsOnOutsideClick)
    document.addEventListener('keydown', closePopupsOnEscape)
    return () => {
      document.removeEventListener('mousedown', closePopupsOnOutsideClick)
      document.removeEventListener('keydown', closePopupsOnEscape)
    }
  }, [showPointsPopup, showNotificationsPopup])

  useEffect(() => {
    if (!shareMessage) return undefined
    const timeout = window.setTimeout(() => setShareMessage(''), 3000)
    return () => window.clearTimeout(timeout)
  }, [shareMessage])

  useEffect(() => {
    if (!pointsToast) return undefined
    const timeout = window.setTimeout(() => setPointsToast(false), 3000)
    return () => window.clearTimeout(timeout)
  }, [pointsToast])

  // Signed-in balance and ledger from the server: on sign-in and whenever the app comes back to the
  // foreground (points are added by database triggers after verification).
  useEffect(() => {
    if (!profile?.id) return undefined
    refreshPointsFromServer(supabase, { userId: profile.id, language })
    function onFocus() {
      if (document.visibilityState === 'visible') refreshPointsFromServer(supabase, { userId: profile.id, language })
    }
    document.addEventListener('visibilitychange', onFocus)
    window.addEventListener('focus', onFocus)
    return () => {
      document.removeEventListener('visibilitychange', onFocus)
      window.removeEventListener('focus', onFocus)
    }
  }, [profile?.id, language])

  useEffect(() => {
    function handlePointsUpdate(event) {
      setPointsRevision((r) => r + 1)
      const delta = Number(event?.detail?.entry?.amount ?? event?.detail?.entry?.points ?? 0)
      if (delta > 0) setPointsToast(true)
    }

    function handleStorageSync(event) {
      if (!event?.key || event.key.startsWith('poultrymedix_point')) {
        setPointsRevision((r) => r + 1)
      }
    }

    window.addEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, handlePointsUpdate)
    window.addEventListener('storage', handleStorageSync)
    return () => {
      window.removeEventListener(POULTRYMEDIX_POINTS_UPDATED_EVENT, handlePointsUpdate)
      window.removeEventListener('storage', handleStorageSync)
    }
  }, [])

  const savedDistrict = profile?.district || profileForm.district || ''
  const savedUpazila = profile?.upazila || profileForm.upazila || ''
  const savedLocationTitle = [savedUpazila, savedDistrict].filter(Boolean).join(', ')

  useEffect(() => {
    if (!openWeatherApiKey) return undefined
    let active = true

    async function fetchWeatherByQueryParams(paramsObj) {
      const queryParams = { ...paramsObj }
      delete queryParams.fromFarmPin
      delete queryParams.fromLive
      const query = new URLSearchParams({
        ...queryParams,
        appid: openWeatherApiKey,
        units: 'metric',
        lang: language,
      })
      const weatherUrl = `https://api.openweathermap.org/data/2.5/weather?${query.toString()}`
      const optionalWeatherRequest = (url) => fetch(url)
        .then((response) => response.ok ? response.json() : null)
        .catch(() => null)
      const [response, uv, places] = await Promise.all([
        fetch(weatherUrl),
        paramsObj.lat ? optionalWeatherRequest(`https://api.openweathermap.org/data/2.5/uvi?${query.toString()}`) : Promise.resolve(null),
        paramsObj.lat ? optionalWeatherRequest(`https://api.openweathermap.org/geo/1.0/reverse?${query.toString()}&limit=1`) : Promise.resolve(null),
      ])
      const current = await response.json().catch(() => null)
      if (!response.ok || !current?.main || !Array.isArray(current.weather)) {
        throw new Error('weatherFetchError')
      }
      const place = Array.isArray(places) ? places[0] : null
      const currentWeather = current.weather[0]
      if (active) {
        const at = Date.now()
        if (!awayFromFarm) saveLastWeather({ temperature: Math.round(current.main.temp), humidity: current.main.humidity, at })
        setWeather({
          at,
          city: place?.local_names?.[language] || place?.name || savedLocationTitle || current.name || t('yourLocation'),
          country: place?.country || current.sys?.country || '',
          temperature: Math.round(current.main.temp),
          feelsLike: Math.round(current.main.feels_like),
          condition: currentWeather?.description || t('weatherUnavailable'),
          icon: /^\d{2}[dn]$/.test(currentWeather?.icon || '') ? currentWeather.icon : '01d',
          theme: resolveWeatherTheme(currentWeather),
          humidity: current.main.humidity,
          wind: Math.round((current.wind?.speed || 0) * 3.6),
          uv: Number.isFinite(uv?.value) ? uv.value : null,
          fromFarmPin: Boolean(paramsObj.fromFarmPin),
          fromLive: Boolean(paramsObj.fromLive),
        })
        setWeatherError('')
      }
    }

    // The shed stays where the farm is: its weather must not follow the user to another district.
    async function fetchFarmWeather() {
      const query = new URLSearchParams({ lat: String(farmPinLat), lon: String(farmPinLng), appid: openWeatherApiKey, units: 'metric' })
      const current = await fetch(`https://api.openweathermap.org/data/2.5/weather?${query.toString()}`).then((response) => (response.ok ? response.json() : null)).catch(() => null)
      if (!active || !current?.main) return
      const reading = { temperature: Math.round(current.main.temp), humidity: current.main.humidity, at: Date.now() }
      saveLastWeather(reading)
      setFarmWeather(reading)
    }

    async function fallbackToSavedDistrictWeather(errKey) {
      if (savedDistrict) {
        // The weather service does not know every upazila and district by name; it knows every point.
        const centre = resolveAdminCentroid(savedDistrict, savedUpazila)
        if (centre) {
          try {
            await fetchWeatherByQueryParams({ lat: String(centre.lat), lon: String(centre.lng) })
            return
          } catch {
            // try the names below
          }
        }
        try {
          await fetchWeatherByQueryParams({
            q: savedUpazila ? `${savedUpazila}, ${savedDistrict}, BD` : `${savedDistrict}, BD`,
          })
          return
        } catch {
          try {
            await fetchWeatherByQueryParams({ q: `${savedDistrict}, BD` })
            return
          } catch {
            // fall through to geo error
          }
        }
      }
      if (active) setWeatherError(errKey)
    }

    if (awayFromFarm) fetchFarmWeather()

    const spot = liveLat !== null
      ? { lat: String(liveLat), lon: String(liveLng), fromLive: true }
      : farmPinLat !== null && farmPinLng !== null ? { lat: String(farmPinLat), lon: String(farmPinLng), fromFarmPin: true } : null
    if (spot) {
      fetchWeatherByQueryParams(spot)
        .catch(() => fallbackToSavedDistrictWeather('weatherFetchError'))
        .finally(() => {
          if (active) setWeatherLoading(false)
        })
      return () => { active = false }
    }

    // Nothing saved yet: the live place is still on its way.
    if (waitingForLive) return () => { active = false }
    fallbackToSavedDistrictWeather(live.status === 'denied' ? 'geoPermissionError' : 'geoUnavailable').finally(() => {
      if (active) setWeatherLoading(false)
    })
    return () => { active = false }
  }, [awayFromFarm, farmPinLat, farmPinLng, language, live.status, liveLat, liveLng, waitingForLive, savedDistrict, savedLocationTitle, savedUpazila, t, weatherRefresh])

  // Keep the weather live: every 15 minutes while the page is visible, and when it comes back.
  const weatherAt = weather?.at ?? null
  useEffect(() => {
    if (weatherAt === null) return undefined
    const refreshIfOld = () => {
      if (document.visibilityState === 'visible' && navigator.onLine !== false && Date.now() - weatherAt >= WEATHER_REFRESH_MS) {
        setWeatherRefresh((refresh) => refresh + 1)
      }
    }
    const timer = window.setInterval(refreshIfOld, 60_000 * 5)
    document.addEventListener('visibilitychange', refreshIfOld)
    window.addEventListener('online', refreshIfOld)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshIfOld)
      window.removeEventListener('online', refreshIfOld)
    }
  }, [weatherAt])

  useEffect(() => {
    if (!settingsOpen && !profileAction && !allNoticesModalOpen && !postGovtNoticeOpen) return undefined
    function closeOnEscape(event) {
      if (event.key === 'Escape') {
        setSettingsOpen(false)
        setProfileAction('')
        setAllNoticesModalOpen(false)
        setPostGovtNoticeOpen(false)
      }
    }
    document.addEventListener('keydown', closeOnEscape)
    return () => document.removeEventListener('keydown', closeOnEscape)
  }, [settingsOpen, profileAction, allNoticesModalOpen, postGovtNoticeOpen])

  const shedThermalSummary = sheds.length > 0 && weather
    ? evaluateAllSheds(sheds, weather.temperature, weather.humidity)
    : null

  const fallbackHeatStress = weather && (
    weather.temperature >= 35
    || (weather.temperature >= 30 && weather.humidity >= 70)
    || weather.feelsLike >= 36
  )
  const heatStress = shedThermalSummary
    ? shedThermalSummary.activeAlerts.length > 0
    : fallbackHeatStress
  const weatherTheme = weather?.theme || 'sunny'

  // Tool cards, ordered for the role so each person sees their everyday tasks first (same order as
  // the Android home). Cards either open a tool page above or switch the footer view.
  const topShed = shedThermalSummary?.activeAlerts?.length ? shedThermalSummary.highestReport : null
  const shedHeatBadge = topShed
    ? { badge: language === 'bn' ? topShed.severityLabelBn : topShed.severityLabelEn, tone: 'alert' }
    : {}
  const vaccineDue = useMemo(() => {
    void notifRevision
    const alarms = getConsolidatedVaccineAlarms(sheds).filter((a) => a.status === 'due_today' || a.status === 'overdue')
    return { count: alarms.length, overdue: alarms.some((a) => a.status === 'overdue') }
  }, [notifRevision, sheds])
  const internCases = useMemo(() => {
    void notifRevision
    return role === 'INTERN_VET' ? getStoredInternCases(isDevGuest ? 'dev-guest' : (profile?.id || '')) : []
  }, [notifRevision, role, isDevGuest, profile?.id])
  const localDigits = (value) => (language === 'bn' ? String(value).replace(/\d/g, (d) => '০১২৩৪৫৬৭৮৯'[d]) : String(value))
  const toolPillText = { ai: 'AI', amr: t('toolPillAmrSafe'), live: t('toolPillLive') }
  const homeToolExtras = {
    sheds: { subtitle: sheds.length ? t('toolShedsSub', { count: localDigits(sheds.length) }) : t('toolShedsEmpty'), ...shedHeatBadge },
    vaccines: vaccineDue.count > 0
      ? { badge: t('toolVaccinesDue', { count: localDigits(vaccineDue.count) }), tone: 'alert' }
      : {},
    cases: openCaseCount(internCases) > 0
      ? { badge: t('toolCasesOpen', { count: localDigits(openCaseCount(internCases)) }), tone: 'alert' }
      : {},
    // "Live" only while a seminar is actually live (amber: an alert, like due vaccines).
    seminars: freeSeminars.some((sem) => sem?.status === 'live') ? { badge: toolPillText.live, tone: 'alert' } : {},
  }
  const homeTools = getHomeToolOrder(role).map((id) => ({
    id,
    Icon: TOOL_ICONS[id],
    title: t(TOOL_TITLES[id]),
    subtitle: t(`${TOOL_TITLES[id]}Sub`),
    badge: TOOL_PILLS[id] ? toolPillText[TOOL_PILLS[id]] : undefined,
    onClick: () => openHomeCard(id),
    ...homeToolExtras[id],
  }))

  const clearSelectedTraining = useCallback(() => setSelectedTrainingId(''), [])
  // Training news: read again every ten minutes and when the person comes back to the page.
  useEffect(() => {
    const again = () => { if (document.visibilityState === 'visible') refreshTrainingNews() }
    const timer = window.setInterval(again, 600_000)
    document.addEventListener('visibilitychange', again)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
    }
  }, [refreshTrainingNews])

  const careApi = useCareApi({ userId: isGuestPreview ? '' : (profile?.id || ''), isDevGuest })
  const care = useCarePrompt({ api: careApi, t, language })
  useFinishRemovals(isGuestPreview || isDevGuest ? '' : (profile?.id || ''))

  const appNotifications = useMemo(() => {
    void notifRevision
    return buildAppNotifications({
      weather,
      heatStress,
      shedThermalSummary,
      sheds,
      dailyTipsEnabled,
      noticesEnabled,
      freeSeminars,
      language,
      nowMs: notifNowMs,
      userRole: role,
      userId: profile?.id || '',
      supervisorId: profile?.id || '',
      supervisorRegNo: profile?.bvc_reg_no || '',
      govtNotices,
      dailyTips,
      contributionUpdates,
      consultReminders: getStoredConsultReminders(isDevGuest ? 'dev-guest' : (profile?.id || '')),
      consultMessages: getStoredUnreadMessages(isDevGuest ? 'dev-guest' : (profile?.id || '')),
      carePrompt: care.notify,
      internCases,
      trainings,
      t,
    })
  }, [care.notify, trainings, t, isDevGuest, internCases, notifRevision, weather, heatStress, shedThermalSummary, sheds, dailyTipsEnabled, noticesEnabled, freeSeminars, language, notifNowMs, role, profile?.id, profile?.bvc_reg_no, govtNotices, dailyTips, contributionUpdates])

  const tipOfTheDayResult = useMemo(
    () => selectTipOfTheDay({
      tips: dailyTips,
      date: new Date(notifNowMs),
      ambientTempC: weather?.temperature ?? null,
    }),
    [dailyTips, notifNowMs, weather?.temperature]
  )
  const latestGovtNotice = govtNotices[0] || null

  const unreadNotificationsCount = useMemo(
    () => appNotifications.filter((n) => !n.isRead).length,
    [appNotifications]
  )

  const filteredNotifications = useMemo(() => {
    if (notificationFilter === 'all') return appNotifications
    if (notificationFilter === 'alerts') {
      return appNotifications.filter((n) => n.category === 'heat_stress' || n.category === 'vaccine' || n.category === 'govt_notice')
    }
    if (notificationFilter === 'telemedicine') {
      return appNotifications.filter((n) => n.category === 'telemedicine' || n.category === 'mentorship')
    }
    return appNotifications.filter((n) => n.category === 'seminar' || n.category === 'training' || n.category === 'daily_tip' || n.category === 'contribution' || n.category === 'mentorship')
  }, [appNotifications, notificationFilter])

  async function handleQuickReviewSponsorship(item, decision) {
    try {
      await reviewSponsorshipApplication({
        supabaseClient: supabase,
        role,
        doctorId: item.sponsorshipDoctorId || profile?.id || '',
        doctorRegNo: item.sponsorshipDoctorRegNo || profile?.bvc_reg_no || '',
        applicationId: item.sponsorshipApplicationId,
        decision,
      })
      markNotificationRead(item.id)
      setNotifRevision((r) => r + 1)
      setShareMessage(decision === 'approved' ? t('vcSponsorAcceptedToast') : t('vcSponsorDeclinedToast'))
    } catch (err) {
      setShareMessage(err?.message || t('pleaseWait'))
    }
  }

  function handleOpenNotification(item) {
    markNotificationRead(item.id)
    setShowNotificationsPopup(false)
    if (item.targetView === 'vet-circle') {
      setVetCircleTargetTab(item.targetVetCircleTab || 'feed')
      setActiveView('vet-circle')
      return
    }
    if (item.targetView === 'seminars') {
      setSelectedSeminarId(item.seminarId || '')
      setSelectedTrainingId(item.trainingId || '')
      setActiveView('seminars')
      return
    }
    if (item.callRoomRef) {
      openCallRoom(item.callRoomRef)
      return
    }
    if (item.targetView === 'telemedicine') {
      navigateToView('telemedicine', { section: item.targetViewSection })
      return
    }
    if (item.targetSection === 'contributions') {
      openProfileActionModal('contributions')
      return
    }
    if (item.targetSection === 'notices-modal') {
      setAllNoticesModalOpen(true)
      return
    }
    setActiveView('home')
    setHomeTool(null)
    if (item.targetSection === 'sheds') {
      openHomeTool('sheds')
    } else if (item.targetSection === 'vaccines') {
      openHomeTool('vaccines')
    } else if (item.targetSection === 'notices') {
      requestAnimationFrame(() => {
        document.getElementById('notices-heading')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
      })
    }
  }

  async function handleShareNoticeOrTip(item, isNotice = false) {
    const shareText = buildShareableNoticeOrTipText(item, isNotice, language)
    if (!shareText) return
    try {
      if (navigator.share) {
        await navigator.share({ title: 'PoultryMedix', text: shareText })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareText)
        setShareMessage(t('linkCopied'))
      } else {
        setShareMessage(t('shareUnavailable'))
      }
    } catch (error) {
      if (error?.name !== 'AbortError') setShareMessage(t('shareUnavailable'))
    }
  }

  async function shareApp() {
    setShareMessage('')
    try {
      if (navigator.share) {
        await navigator.share({ title: 'PoultryMedix', text: t('shareText'), url: window.location.origin })
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(window.location.origin)
        setShareMessage(t('linkCopied'))
      } else {
        setShareMessage(t('shareUnavailable'))
      }
    } catch (error) {
      if (error.name !== 'AbortError') setShareMessage(t('shareUnavailable'))
    }
  }

  useEffect(() => {
    const path = profile?.avatar_url
    if (typeof path !== 'string') return undefined
    let active = true
    resolveProfileAvatarDisplayUrl(supabase, path).then((resolved) => {
      if (!active || (path && !resolved)) return
      setAvatar(resolved) // an empty path: the photo was removed, maybe on the phone
      try {
        localStorage.setItem('poultry-profile-avatar', resolved)
      } catch {
        // ignore storage quota
      }
    })
    return () => { active = false }
  }, [profile?.id, profile?.avatar_url])

  const shouldLoadProfileSupervisors = Boolean(settingsOpen && role === 'INTERN_VET')
  const supQueryKey = `${shouldLoadProfileSupervisors}:${supSearchQuery}`
  const profileSupsLoading = Boolean(shouldLoadProfileSupervisors && supSearchState.queryKey !== supQueryKey)
  const profileSupsList = supSearchState.queryKey === supQueryKey ? supSearchState.supervisors : []

  useEffect(() => {
    if (!shouldLoadProfileSupervisors) return undefined
    let cancelled = false
    fetchVerifiedSupervisors(supabase, supSearchQuery).then((res) => {
      if (cancelled) return
      setSupSearchState({
        queryKey: supQueryKey,
        supervisors: res.ok ? res.supervisors : [],
      })
    })
    return () => { cancelled = true }
  }, [shouldLoadProfileSupervisors, supSearchQuery, supQueryKey])

  // The database changed the role: read the profile again so the app and the form follow it.
  async function applySwitchedRole() {
    if (isDevGuest) return true
    const row = await fetchAuthenticatedProfile(supabase, { id: profile?.id })
    if (!row) return false
    applyAuthenticatedProfile(row)
    setProfileForm(profileFormFrom(row, { fullName: initialName, language }))
    setProfileLocation(row.farm_location || [row.union_name, row.upazila, row.district].filter(Boolean).join(', '))
    return true
  }

  async function saveProfile() {
    setProfileSaving(true)
    setSettingsMessage('')
    try {
      const displayName = String(name || profileForm.fullName || '').trim()
      const res = await saveEditedProfile(supabase, profile || { id: '', role }, {
        ...profileForm,
        role,
        fullName: displayName,
        farmLocation: profileLocation,
        enforceExtendedRequired: false,
      })
      if (!res.ok) {
        setSettingsMessage(t(res.errorKey || 'profileSaveError'))
        return
      }
      if (res.profile) {
        updateAuthenticatedProfile(res.profile)
        if (res.profile.avatar_url) {
          const resolved = await resolveProfileAvatarDisplayUrl(supabase, res.profile.avatar_url)
          if (resolved) setAvatar(resolved)
        }
      }
      const resolvedLocation = [profileForm.unionName, profileForm.upazila, profileForm.district].filter(Boolean).join(', ')
        || profileLocation.trim()
      if (resolvedLocation) setProfileLocation(resolvedLocation)
      localStorage.setItem('poultry-profile-name', displayName)
      localStorage.setItem('poultry-profile-location', resolvedLocation)
      if (avatar) localStorage.setItem('poultry-profile-avatar', avatar)
      setSettingsMessage(t('profileSaved'))
    } catch {
      setSettingsMessage(t('profileSaveError'))
    } finally {
      setProfileSaving(false)
    }
  }

  function updateFontSize(event) {
    const nextSize = Number(event.target.value)
    setFontSize(nextSize)
    try {
      localStorage.setItem('poultry-font-size', nextSize)
      setSettingsMessage('')
    } catch {
      setSettingsMessage(t('fontSizeSaveError'))
    }
  }

  function updateFontFamily(event) {
    const nextFamily = event.target.value
    setFontFamily(nextFamily)
    try {
      localStorage.setItem('poultry-font-family', nextFamily)
      setSettingsMessage('')
    } catch {
      setSettingsMessage(t('fontSizeSaveError'))
    }
  }

  function retryWeather() {
    setWeather(null)
    setWeatherError('')
    setWeatherLoading(true)
    setWeatherRefresh((refresh) => refresh + 1)
  }

  function handleAvatarChange(event) {
    const file = event.target.files?.[0]
    event.target.value = '' // the same file can be chosen again
    if (!file) return
    if (!file.type.startsWith('image/')) {
      setSettingsMessage(t('imageOnlyError'))
      return
    }
    if (file.size > MAX_SOURCE_BYTES) {
      setSettingsMessage(t('avTooLarge'))
      return
    }
    setSettingsMessage('')
    setAvatarSource(file)
  }

  /** The finished photo is saved at once; `photo` null takes the photo away. */
  async function saveAvatar(photo) {
    setProfileSaving(true)
    const res = isDevGuest ? { ok: true } : await saveProfileAvatar(supabase, profile?.id, photo?.file || null)
    setProfileSaving(false)
    setAvatarSource(null)
    if (!res.ok) {
      setSettingsMessage(t('avFailed'))
      return
    }
    setAvatar(photo?.dataUrl || '')
    try {
      if (photo) localStorage.setItem('poultry-profile-avatar', photo.dataUrl)
      else localStorage.removeItem('poultry-profile-avatar')
    } catch {
      // ignore storage quota
    }
    if (!isDevGuest) updateAuthenticatedProfile({ avatar_url: res.avatarUrl })
    setSettingsMessage(t(photo ? 'avSaved' : 'avRemoved'))
  }

  function saveNotification(key, value) {
    try {
      if (key === 'tips') {
        localStorage.setItem('poultry-notify-tips', String(value))
        setDailyTipsEnabled(value)
      } else {
        localStorage.setItem('poultry-notify-notices', String(value))
        setNoticesEnabled(value)
      }
      setSettingsMessage('')
    } catch {
      setSettingsMessage(t('preferenceSaveError'))
    }
  }

  async function submitFeedback(event) {
    event.preventDefault()
    if (!feedback.trim()) return
    try {
      localStorage.setItem('poultry-feedback-latest', feedback.trim())
      setFeedbackSent(true)
      setFeedback('')
    } catch {
      setFeedbackSent(false)
      setSettingsMessage(t('feedbackSaveError'))
    }
  }

  async function logout() {
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' }) // this browser only, not the person's phone
      if (error) throw error
      onLogout()
    } catch {
      setSettingsMessage(t('logoutError'))
      setSettingsOpen(true)
    }
  }

  // EN / বাংলা switch and the full light / dark / system switch: inside the 3-bar menu and the
  // profile menu, not on the header bar.
  const renderLanguageSwitch = () => (
    <div className="header-menu-setting" role="group" aria-label={t('language')}>
      <span className="header-menu-setting-label"><Globe size={16} strokeWidth={1.8} aria-hidden="true" />{t('language')}</span>
      <span className="header-menu-language-options">
        {[
          ['en', 'EN'],
          ['bn', 'বাংলা'],
        ].map(([code, label]) => (
          <button key={code} type="button" lang={code} className={language === code ? 'is-active' : undefined} aria-pressed={language === code} onClick={() => setLanguage(code)}>
            {label}
          </button>
        ))}
      </span>
    </div>
  )

  const renderThemeSetting = () => (
    <div className="header-menu-setting">
      <span className="header-menu-setting-label"><Icon name="sun" size={16} />{t('themePreference')}</span>
      <ThemeToggle />
    </div>
  )

  // Test builds only: every mode of the app in one tap, on Home.
  const renderDevRoleBar = () => canSwitchDevRole && (
    <div className="dev-role-bar" role="group" aria-label={t('switchDevelopmentRole')}>
      {USER_ROLES.map((key) => (
        <button key={key} type="button" data-dev-role={key} aria-pressed={role === key} onClick={() => setRole(key)}>{t(`pmRole_${key}`)}</button>
      ))}
    </div>
  )

  const renderRoleControl = () => canSwitchDevRole && (
    <label className="role-switcher">
      <span>{t('devRole')}</span>
      <select value={role} onChange={(event) => setRole(event.target.value)} aria-label={t('switchDevelopmentRole')}>
        {USER_ROLES.map((userRole) => <option key={userRole} value={userRole}>{t(`roleOptions.${userRole}`)}</option>)}
      </select>
    </label>
  )

  const renderProfileControl = () => (
    <button className="mobile-profile-control" type="button" onClick={() => { setIsMobileMenuOpen(false); openSettingsModal() }} aria-label={t('profileSettings')}>
      <span className="mobile-profile-avatar">{avatar ? <img src={avatar} alt="" /> : <Icon name="user" size={19} />}</span>
      <span>{t('settings')}</span>
    </button>
  )

  const openAboutUs = () => {
    setIsMobileMenuOpen(false)
    setDesktopProfileMenuOpen(false)
    setActiveView('team')
  }

  const renderAboutUsControl = () => (
    <button className="header-menu-item" type="button" onClick={openAboutUs}>
      <Icon name="users" size={18} />
      <span>{t('aboutUs')}</span>
    </button>
  )

  const renderMenuHistoryControl = () => (showsMenuHistory(role) ? (
    <button className="header-menu-item" type="button" onClick={() => { setIsMobileMenuOpen(false); setDesktopProfileMenuOpen(false); setActiveView('history') }}>
      <Icon name="history" size={18} />
      <span>{t('historyHubKicker')}</span>
    </button>
  ) : null)

  const renderPrivacyControl = () => (
    <button className="header-menu-item" type="button" onClick={() => { setIsMobileMenuOpen(false); setDesktopProfileMenuOpen(false); setActiveView('privacy') }}>
      <Icon name="shield" size={18} />
      <span>{t('privacySecurity')}</span>
    </button>
  )

  const closeProfileMenus = () => {
    setIsMobileMenuOpen(false)
    setDesktopProfileMenuOpen(false)
  }

  const renderProfileActions = () => <>
    {(isSupabaseAdmin || canSwitchDevRole) && (
      <button className="header-menu-item" type="button" role="menuitem" onClick={() => { closeProfileMenus(); setPostGovtNoticeOpen(true) }}>
        <Megaphone size={18} />
        <span>{t('postGovtNoticeBtn')}</span>
      </button>
    )}
    <button className="header-menu-item" type="button" role="menuitem" onClick={() => { closeProfileMenus(); openProfileActionModal('contributions') }}>
      <Icon name="book" size={18} />
      <span>{t('handbookMyContributionsHeading')}</span>
    </button>
    <button className="header-menu-item" type="button" role="menuitem" data-menu="public-credit" onClick={() => { closeProfileMenus(); setPublicCreditOpen(true) }}>
      <UserRoundPen size={18} />
      <span>{t('creditMenuItem')}</span>
    </button>
    <button className="header-menu-item" type="button" role="menuitem" data-menu="leaderboard" onClick={() => { closeProfileMenus(); openLeaderboard() }}>
      <Trophy size={18} />
      <span>{t('walletTopLeaderboard')}</span>
    </button>
    <button className="header-menu-item" type="button" role="menuitem" onClick={() => { closeProfileMenus(); openProfileActionModal('manual') }}>
      <Icon name="book" size={18} />
      <span>{t('userManual')}</span>
    </button>
    <button className="header-menu-item" type="button" role="menuitem" onClick={() => { closeProfileMenus(); shareApp() }}>
      <Icon name="share" size={18} />
      <span>{t('shareApp')}</span>
    </button>
    <button className="header-menu-item" type="button" role="menuitem" onClick={() => { closeProfileMenus(); openProfileActionModal('feedback') }}>
      <Icon name="message" size={18} />
      <span>{t('feedbackTitle')}</span>
    </button>
    <button className="header-menu-item" type="button" role="menuitem" onClick={() => { closeProfileMenus(); logout() }}>
      <Icon name="logout" size={18} />
      <span>{t('signOut')}</span>
    </button>
  </>

  return (
    <main className="dashboard-shell w-full min-w-0 max-w-full md:text-lg bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white">
      <header className={`dashboard-header bg-white dark:bg-gray-900 text-gray-900 dark:text-white dark:border-gray-700${isMobileMenuOpen || showPointsPopup || showNotificationsPopup ? ' is-mobile-menu-open' : ''}`} ref={headerRef}>
        <a className="dashboard-brand" href="#dashboard" aria-label={t('brand')} onClick={() => { setActiveView('home'); setHomeTool(null) }}>
          <img className="dashboard-brand-mark" src="/images/logo.png" alt="" />
          <span>Poultry<span>Medix</span></span>
        </a>
        <div className="dashboard-header-actions flex items-center gap-4">
          {/* Points pill: Home only (docs/ROLE_NAVIGATION_SPEC.md); inner pages keep a clean header. */}
          {showHeaderPoints && (
          <div className="header-points-wrap" ref={pointsPopupRef}>
            <button
              className="header-star-trigger"
              type="button"
              title={`${t(`roleOptions.${role}`)} · ${formatPointsValue(points)} ${t('points')}`}
              aria-label={`${t(`roleOptions.${role}`)} · ${t('points')}: ${formatPointsValue(points)}`}
              aria-expanded={showPointsPopup}
              aria-haspopup="dialog"
              onClick={() => { setIsMobileMenuOpen(false); setDesktopProfileMenuOpen(false); setShowNotificationsPopup(false); setShowPointsPopup((current) => !current) }}
            >
              <Icon name="star" size={18} />
              <span className="header-star-count">{formatPointsCompact(points)}</span>
            </button>
            {showPointsPopup && (
              <div className="points-popover dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-label={t('pointsSummaryTitle')}>
                <div className="points-popover-header">
                  <div className="points-popover-balance">
                    <span className="points-popover-star" aria-hidden="true"><Icon name="star" size={16} /></span>
                    <div>
                      <span className="points-popover-label">{t('pointsSummaryTitle')}</span>
                      <strong>{formatPointsValue(points)} <span>{t('points')}</span></strong>
                    </div>
                  </div>
                  <button
                    className="points-popover-close"
                    type="button"
                    aria-label={t('close')}
                    onClick={() => setShowPointsPopup(false)}
                  >
                    <Icon name="close" size={15} />
                  </button>
                </div>
                <p className="points-popover-rate">{t('pointsRateNote')}</p>
                <div className="points-popover-history">
                  <h4>{t('pointsHistoryHeading')}</h4>
                  {pointsHistory.length === 0 ? (
                    <p className="points-popover-empty">{t('pointsEmptyNote')}</p>
                  ) : (
                    <ul>
                      {pointsHistory.slice(0, 5).map((entry) => {
                        const amt = Number(entry.amount ?? entry.points) || 0
                        return (
                          <li key={entry.id}>
                            <div>
                              <strong>{entry.title || t('bottomContribute')}</strong>
                              {entry.detail && <small>{entry.detail}</small>}
                            </div>
                            <span className={`points-entry-badge${amt < 0 ? ' is-debit' : ''}`}>
                              {amt >= 0 ? `+${amt}` : amt}
                            </span>
                          </li>
                        )
                      })}
                    </ul>
                  )}
                </div>
                <div className="points-popover-actions">
                  <button
                    type="button"
                    className="points-action-primary"
                    onClick={() => { setShowPointsPopup(false); setPointsWalletInitialTab('redeem'); setPointsWalletOpen(true) }}
                  >
                    <Icon name="star" size={14} />
                    <span>{t('pointsOpenWalletBtn')}</span>
                  </button>
                  <button
                    type="button"
                    className="points-action-secondary"
                    onClick={() => { setShowPointsPopup(false); setPointsWalletInitialTab(showVetCircle ? 'challenges' : 'earn'); setPointsWalletOpen(true) }}
                  >
                    <Icon name="brain" size={14} />
                    <span>{showVetCircle ? t('walletTabChallenges') : t('walletTabWaysToEarn')}</span>
                  </button>
                  <button
                    type="button"
                    className="points-action-secondary"
                    data-points="leaderboard"
                    onClick={openLeaderboard}
                  >
                    <Trophy size={14} aria-hidden="true" />
                    <span>{t('walletTopLeaderboard')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          )}

          {/* Right-side cluster, same order on every view and width: points (Home only) · Vet Circle ·
              Handbook · theme · notifications · menu/profile (lib/homeTools.js getHeaderActions).
              Vet Circle: non-farmer roles only; farmers and guests have Free Seminars as a Home card. */}
          {showsHeaderVetCircle(role) && (
          <button
            className={`header-vet-circle-trigger${activeView === 'vet-circle' ? ' is-active' : ''}`}
            type="button"
            title={t('vetCircleHeaderTooltip')}
            aria-label={t('vetCircleHeaderTooltip')}
            aria-pressed={activeView === 'vet-circle'}
            onClick={() => navigateToView('vet-circle')}
          >
            <Users size={18} aria-hidden="true" />
            <span className="header-book-label">{t('vetCircleNavLabel')}</span>
          </button>
          )}

          <button
            className={`header-book-trigger${activeView === 'handbook' ? ' is-active' : ''}`}
            type="button"
            title={t('handbookHeaderTitle')}
            aria-label={t('handbookHeaderTitle')}
            aria-pressed={activeView === 'handbook'}
            onClick={() => navigateToView('handbook')}
          >
            <Icon name="book" size={18} />
            <span className="header-book-label">{t('handbookShortNavLabel')}</span>
          </button>

          <ThemeToggle compact />

          <div className="header-points-wrap" ref={notificationsPopupRef}>
            <button
              className="header-bell-trigger"
              type="button"
              title={t('notificationsCenterTitle')}
              aria-label={`${t('notificationsCenterTitle')} (${unreadNotificationsCount})`}
              aria-expanded={showNotificationsPopup}
              aria-haspopup="dialog"
              onClick={() => { setIsMobileMenuOpen(false); setDesktopProfileMenuOpen(false); setShowPointsPopup(false); setShowNotificationsPopup((current) => !current) }}
            >
              <Icon name="bell" size={18} />
              {unreadNotificationsCount > 0 && (
                <span className="header-bell-badge" aria-hidden="true">
                  {unreadNotificationsCount > 9 ? '9+' : unreadNotificationsCount}
                </span>
              )}
            </button>
            {showNotificationsPopup && (
              <div className="notifications-popover dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700" role="dialog" aria-label={t('notificationsCenterTitle')}>
                <div className="points-popover-header">
                  <div>
                    <span className="points-popover-label">{t('notificationsCenterTitle')}</span>
                    <strong className="notifications-count-sub">
                      {unreadNotificationsCount > 0
                        ? t('notificationsUnreadCount', { count: unreadNotificationsCount })
                        : t('notificationsAllCaughtUp')}
                    </strong>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                    {unreadNotificationsCount > 0 && (
                      <button
                        type="button"
                        className="notifications-mark-read-btn"
                        onClick={() => markAllNotificationsRead(appNotifications.map((n) => n.id))}
                      >
                        {t('notificationsMarkAllRead')}
                      </button>
                    )}
                    <button
                      className="points-popover-close"
                      type="button"
                      aria-label={t('close')}
                      onClick={() => setShowNotificationsPopup(false)}
                    >
                      <Icon name="close" size={15} />
                    </button>
                  </div>
                </div>

                <div className="notifications-filter-row" role="tablist" aria-label={t('notificationsCenterTitle')}>
                  {[
                    ['all', 'notifFilterAll'],
                    ['alerts', 'notifFilterAlerts'],
                    ['telemedicine', 'notifFilterTelemedicine'],
                    ['seminars', 'notifFilterSeminars'],
                  ].map(([fKey, labelKey]) => (
                    <button
                      key={fKey}
                      type="button"
                      role="tab"
                      aria-selected={notificationFilter === fKey}
                      className={notificationFilter === fKey ? 'is-active' : undefined}
                      onClick={() => setNotificationFilter(fKey)}
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>

                <div className="notifications-list-scroll">
                  {filteredNotifications.length === 0 ? (
                    <p className="points-popover-empty">{t('notificationsEmpty')}</p>
                  ) : (
                    <ul>
                      {filteredNotifications.map((item) => (
                        <li key={item.id} className="notifications-item-wrap" data-reminder={item.reminderKey || undefined}>
                          <button
                            type="button"
                            className={`notifications-item-btn is-${item.severity}${item.isRead ? ' is-read' : ''}`}
                            data-action={item.callRoomRef ? 'open-call-room' : undefined}
                            onClick={() => handleOpenNotification(item)}
                          >
                            <div className="notifications-item-top">
                              <span className={`notifications-cat-pill is-${item.category}`}>
                                {t(`notifCategoryLabels.${item.category}`, item.category)}
                              </span>
                              <small>{item.meta}</small>
                            </div>
                            <strong>{item.title}</strong>
                            <p>{item.body}</p>
                          </button>
                          {item.canQuickReviewSponsorship && (
                            <div className="pmx-notif-inline-actions">
                              <button
                                type="button"
                                className="pmx-notif-accept-btn"
                                onClick={() => handleQuickReviewSponsorship(item, 'approved')}
                              >
                                {t('vcAcceptSponsorBtn')}
                              </button>
                              <button
                                type="button"
                                className="pmx-notif-decline-btn"
                                onClick={() => handleQuickReviewSponsorship(item, 'rejected')}
                              >
                                {t('vcDeclineSponsorBtn')}
                              </button>
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="notifications-popover-footer">
                  <button
                    type="button"
                    className="points-action-primary"
                    style={{ width: '100%' }}
                    onClick={() => {
                      setShowNotificationsPopup(false)
                      setActiveView(showVetCircle ? 'vet-circle' : 'seminars')
                    }}
                  >
                    <Icon name={showVetCircle ? 'book' : 'graduationCap'} size={15} />
                    <span>{showVetCircle ? t('notificationsOpenVetCircleBtn') : t('notificationsOpenFreeSeminarsBtn')}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
          <button
            className="mobile-header-menu-trigger block md:hidden"
            type="button"
            aria-label={isMobileMenuOpen ? t('close') : t('profileSettings')}
            aria-expanded={isMobileMenuOpen}
            aria-controls="dashboard-mobile-menu"
            onClick={() => { setShowPointsPopup(false); setShowNotificationsPopup(false); setIsMobileMenuOpen((current) => !current) }}
          >
            {isMobileMenuOpen ? <X size={19} aria-hidden="true" /> : avatar ? <img src={avatar} alt="" onError={() => setAvatar('')} /> : <Icon name="user" size={19} />}
          </button>
          <div className="hidden md:flex items-center gap-x-4 dashboard-desktop-header-controls">
          <div className="desktop-profile-menu-wrap">
            <button className="profile-button" type="button" onClick={() => setDesktopProfileMenuOpen((current) => !current)} aria-label={t('profileSettings')} aria-expanded={desktopProfileMenuOpen}>
              {avatar ? <img src={avatar} alt="" onError={() => setAvatar('')} /> : <Icon name="user" size={19} />}
            </button>
            {desktopProfileMenuOpen && (
              <div className="desktop-profile-menu" role="menu">
                {renderLanguageSwitch()}
                {renderThemeSetting()}
                {renderRoleControl()}
                <button className="header-menu-item" type="button" role="menuitem" onClick={() => { setDesktopProfileMenuOpen(false); openSettingsModal() }}>
                  <Icon name="settings" size={18} />
                  <span>{t('settings')}</span>
                </button>
                {renderMenuHistoryControl()}
                {renderAboutUsControl()}
                {renderPrivacyControl()}
                {renderProfileActions()}
              </div>
            )}
          </div>
          </div>
        </div>
        {isMobileMenuOpen && (
          <div id="dashboard-mobile-menu" className="absolute top-full right-0 w-full bg-white dark:bg-gray-900 p-4 shadow-lg z-[100] flex flex-col gap-4 md:hidden mobile-header-dropdown">
            {renderLanguageSwitch()}
            {renderThemeSetting()}
            {renderRoleControl()}
            {renderProfileControl()}
            {renderMenuHistoryControl()}
            {renderAboutUsControl()}
            {renderPrivacyControl()}
            {renderProfileActions()}
          </div>
        )}
      </header>

      <div key={`content-${role}`} className="dashboard-content w-full min-w-0 max-w-full md:max-w-7xl mx-auto px-4 md:px-8 bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-white" style={isWideDesktop ? { width: 'min(calc(100% - 96px), 1280px)', maxWidth: '1280px', marginInline: 'auto', paddingInline: '32px' } : undefined}>
        {ENABLE_AI_DIAGNOSTIC && <AIChat />}
        {(isDevGuest || isGuestPreview || canSwitchDevRole) && (
          <div className={`guest-mode-banner${canSwitchDevRole ? ' guest-mode-banner--dev' : ''}`}>
            {(isDevGuest || isGuestPreview) && <span>{isDevGuest ? t('devGuestBanner') : t('guestPreviewBanner')}</span>}
            {!isDevGuest && !isGuestPreview && authEmail && (
              <span className="guest-mode-banner__account">{t('accSignedInAs', { email: authEmail, role: t(`pmRole_${toAppUserRole(profile?.role || 'farmer')}`) })}</span>
            )}
            {renderDevRoleBar()}
            {(isDevGuest || isGuestPreview) && (
              <button type="button" className="guest-mode-banner__action" onClick={() => onRequestSignIn?.()}>
                {t('guestSignInAction')}
              </button>
            )}
          </div>
        )}
        {avatarSource && <AvatarCropper file={avatarSource} t={t} onCancel={() => setAvatarSource(null)} onDone={saveAvatar} />}
        {signInPromptOpen && (
          <div className="guest-signin-backdrop" role="presentation" onClick={() => setSignInPromptOpen(false)}>
            <div className="guest-signin-dialog" role="dialog" aria-modal="true" aria-labelledby="guest-signin-title" onClick={(event) => event.stopPropagation()}>
              <h2 id="guest-signin-title">{t('guestSignInTitle')}</h2>
              <p>{t('guestSignInBody')}</p>
              <div className="guest-signin-actions">
                <button type="button" className="guest-signin-secondary" onClick={() => setSignInPromptOpen(false)}>{t('guestKeepBrowsing')}</button>
                <button type="button" className="guest-signin-primary" onClick={() => { setSignInPromptOpen(false); onRequestSignIn?.() }}>{t('guestSignInAction')}</button>
              </div>
            </div>
          </div>
        )}
        {activeView === 'home' ? (homeTool ? (
          <section className="pm-tool-page" aria-label={t(TOOL_TITLES[homeTool])}>
            <button type="button" className="pm-tool-back" onClick={() => setHomeTool(null)}>
              <ChevronLeft size={18} aria-hidden="true" />
              <span>{t('homeToolsBack')}</span>
            </button>
            {homeTool === 'diagnosis' && <DiagnosisHub weatherCity={weather?.city || ''} only="smart" smartOpen />}
            {homeTool === 'rxscan' && <DiagnosisHub weatherCity={weather?.city || ''} only="prescription" prescriptionOpen />}
            {HOME_TOOL_TARGETS[homeTool]?.tool === 'dosecalc' && <DoseWithdrawalCalculator saleDateOnly={!showsMedicineList(role)} initialMedicine={doseMedicine} />}
            {homeTool === 'formulary' && showsMedicineList(role) && <MedicineList onCalculate={(slug) => { setDoseMedicine(slug); openHomeTool('dosecalc') }} />}
            {homeTool === 'sheds' && <ShedFlockManager weather={(awayFromFarm && farmWeather) || weather} isOpen onToggle={() => setHomeTool(null)} />}
            {homeTool === 'vaccines' && <VaccineScheduleTracker isOpen onToggle={() => setHomeTool(null)} />}
          </section>
        ) : <>
        <section className="dashboard-greeting">
          <div>
            <p className="dashboard-kicker">{t('dashboardEyebrow')}</p>
            <h1>{t('hello')} {name.trim() || t(`pmRole_${role}`)}</h1>
          </div>
        </section>

        <section className={`weather-card bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700 weather-card--${weatherTheme}${heatStress ? ' weather-card--alert' : ''}`} aria-labelledby="weather-heading">
          <div className="weather-card-top">
            <div className="weather-location">
              <span className="weather-location-icon"><Icon name="pin" size={15} /></span>
              <div><p>{t(weather?.fromLive ? 'weatherUsingLive' : 'localWeather')}</p><h2 id="weather-heading">{weather ? `${weather.city}${weather.country ? `, ${weather.country}` : ''}` : (savedLocationTitle || t('yourLocation'))}</h2>{weather?.fromFarmPin && <small className="weather-farm-pin-note">{t('weatherUsingFarmPin')}</small>}</div>
            </div>
            <span className={`live-chip${weather?.fromLive ? '' : ' live-chip--saved'}`}><span />{t(weather?.fromLive ? 'liveWeather' : 'weatherFromProfile')}</span>
          </div>
          {weatherLoading ? (
            <div className="weather-loading"><span className="loading-dot" />{t('weatherLoading')}</div>
          ) : weather ? (
            <>
              <div className="weather-main">
                <div className="weather-temperature">
                  <img src={`https://openweathermap.org/img/wn/${weather.icon}@2x.png`} alt={weather.condition} />
                  <strong>{weather.temperature}°</strong><span>C</span>
                </div>
                <div className="weather-condition"><span>{weather.condition}</span><small>{t('feelsLike')}: {weather.feelsLike}°C</small></div>
              </div>
              {weatherDetailsOpen && (
                <div className="weather-metrics" id="weather-metrics">
                  <div><Icon name="droplet" size={17} /><span>{t('humidity')}</span><strong>{weather.humidity}%</strong></div>
                  <div><Icon name="wind" size={17} /><span>{t('wind')}</span><strong>{weather.wind} <small>km/h</small></strong></div>
                  <div><Icon name="sun" size={17} /><span>{t('uvIndex')}</span><strong>{weather.uv === null ? '—' : weather.uv}</strong></div>
                </div>
              )}
              <div
                className={`heat-alert heat-alert--clickable${heatStress ? ' heat-alert--high' : ''}`}
                role="button"
                tabIndex={0}
                onClick={openHeatStressSection}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    openHeatStressSection()
                  }
                }}
                title={language === 'bn' ? 'শেড হিট-স্ট্রেস রিপোর্ট দেখতে ক্লিক করুন' : 'Click to open Shed Heat-Stress Report'}
              >
                <Icon name={heatStress ? 'alert' : 'thermometer'} size={17} />
                {shedThermalSummary ? (
                  <>
                    <span>
                      <strong>
                        {heatStress
                          ? (language === 'bn'
                            ? `${shedThermalSummary.activeAlerts.length}টি শেডে তাপ-পীড়ন সতর্কতা (${shedThermalSummary.highestReport?.shed?.name})`
                            : `${shedThermalSummary.activeAlerts.length} Shed Alert${shedThermalSummary.activeAlerts.length > 1 ? 's' : ''} (${shedThermalSummary.highestReport?.shed?.name})`)
                          : shedThermalSummary.broodingHeatAlerts.length > 0
                          ? (language === 'bn'
                            ? `${shedThermalSummary.broodingHeatAlerts.length}টি শেডে ব্রুডিং তাপ প্রয়োজন`
                            : `${shedThermalSummary.broodingHeatAlerts.length} Shed${shedThermalSummary.broodingHeatAlerts.length > 1 ? 's' : ''} Need Brooding Heat`)
                          : (language === 'bn'
                            ? `সব ${sheds.length}টি শেড আদর্শ তাপমাত্রায় আছে`
                            : `All ${sheds.length} Shed${sheds.length > 1 ? 's' : ''} Within Comfort Targets`)}
                      </strong>
                      <small>
                        {language === 'bn'
                          ? shedThermalSummary.highestReport?.adviceBn
                          : shedThermalSummary.highestReport?.adviceEn}
                      </small>
                    </span>
                    <span className="heat-badge">
                      {language === 'bn'
                        ? shedThermalSummary.highestReport?.severityLabelBn
                        : shedThermalSummary.highestReport?.severityLabelEn}
                    </span>
                  </>
                ) : (
                  <>
                    <span><strong>{heatStress ? t('heatStressAlert') : t('heatStressCheck')}</strong><small>{heatStress ? t('heatStressAdvice') : t('heatStressNormal')}</small></span>
                    <span className="heat-badge">{heatStress ? t('attention') : t('normal')}</span>
                  </>
                )}
              </div>
              <button
                type="button"
                className="pm-weather-details-toggle"
                aria-expanded={weatherDetailsOpen}
                aria-controls="weather-metrics"
                onClick={() => setWeatherDetailsOpen((open) => !open)}
              >
                <ChevronDown size={16} aria-hidden="true" style={{ transform: weatherDetailsOpen ? 'rotate(180deg)' : undefined }} />
                <span>{t('homeWeatherDetails')}</span>
              </button>
            </>
          ) : (
            <div className="weather-error" role="status">
              <Icon name="cloud" size={21} />
              <p className="weather-error-message">{weatherErrorMessage}</p>
              <button type="button" onClick={retryWeather}>{t('retry')}</button>
            </div>
          )}
        </section>

        {careApi && <CareDays api={careApi} cards={care.cards} asking={care.asking} t={t} language={language} onHospitals={() => navigateToView('hospitals')} />}
        <CareCard api={careApi} prompt={care.prompt} nowMs={care.at} t={t} language={language} onBookVet={() => navigateToView('telemedicine')} />

        <h2 className="pm-home-section-title" id="home-tools-heading">{t('homeToolsTitle')}</h2>
        <ToolGrid label={t('homeToolsTitle')} tiles={homeTools} />

        <section className="notices-section" aria-labelledby="notices-heading">
          <div className="section-heading notices-heading">
            <div>
              <span className="section-icon section-icon--sun"><Icon name="bell" size={18} /></span>
              <div>
                <h2 id="notices-heading">{t('noticesTitle')}</h2>
                <p>{t('noticesSubtitle')}</p>
              </div>
            </div>
            <button
              type="button"
              className="pmx-view-all-notices-btn"
              onClick={() => setAllNoticesModalOpen(true)}
            >
              {t('viewAllNoticesTipsBtn')}
            </button>
          </div>
          <div className="notice-list">
            {latestGovtNotice && (
              <article className={`notice-item notice-item--important is-sev-${latestGovtNotice.severity || 'regulatory'}`}>
                <span className="notice-symbol notice-symbol--red"><ShieldAlert size={17} aria-hidden="true" /></span>
                <div className="notice-copy">
                  <div className="pmx-notice-badge-row">
                    <span className="notice-type">{latestGovtNotice.authority || 'DLS / DGDA'}</span>
                    <span className={`pmx-govt-sev-pill is-${latestGovtNotice.severity || 'regulatory'}`}>
                      {t(`noticeSeverity.${latestGovtNotice.severity || 'regulatory'}`, latestGovtNotice.severity)}
                    </span>
                  </div>
                  <h3>{language === 'bn' ? (latestGovtNotice.title_bn || latestGovtNotice.title_en) : latestGovtNotice.title_en}</h3>
                  <p>{language === 'bn' ? (latestGovtNotice.body_bn || latestGovtNotice.body_en) : latestGovtNotice.body_en}</p>
                  {latestGovtNotice.circular_url && (
                    <a className="external-source-badge" href={latestGovtNotice.circular_url} target="_blank" rel="noopener noreferrer">
                      <ExternalLink size={11} style={{ marginRight: 4 }} aria-hidden="true" />
                      {t('openCircularBtn')}
                    </a>
                  )}
                </div>
                <div className="pmx-notice-side-actions">
                  <time>{latestGovtNotice.created_at ? new Date(latestGovtNotice.created_at).toLocaleDateString() : t('latest')}</time>
                  <button
                    type="button"
                    className="pmx-notice-share-btn"
                    onClick={() => handleShareNoticeOrTip(latestGovtNotice, true)}
                    aria-label={t('shareNoticeTipBtn')}
                  >
                    <Share2 size={13} aria-hidden="true" />
                    <span>{t('shareNoticeTipBtn')}</span>
                  </button>
                </div>
              </article>
            )}

            {tipOfTheDayResult?.tip && (
              <article className="notice-item">
                <span className="notice-symbol"><Icon name="leaf" size={17} /></span>
                <div className="notice-copy">
                  <div className="pmx-notice-badge-row">
                    <span className="notice-type">{t('dailyTip')}</span>
                    <span className={`pmx-tip-tag-pill is-${tipOfTheDayResult.tip.tag || 'general'}`}>
                      {t(`tipTagLabels.${tipOfTheDayResult.tip.tag || 'general'}`, tipOfTheDayResult.tip.tag)}
                    </span>
                    {tipOfTheDayResult.isHeatStressPriority && (
                      <span className="pmx-heat-priority-pill">
                        <Flame size={11} aria-hidden="true" />
                        <span>{t('heatStressTipPriorityBadge')}</span>
                      </span>
                    )}
                  </div>
                  <h3>{language === 'bn' ? (tipOfTheDayResult.tip.title_bn || tipOfTheDayResult.tip.title_en) : tipOfTheDayResult.tip.title_en}</h3>
                  <p>{language === 'bn' ? (tipOfTheDayResult.tip.body_bn || tipOfTheDayResult.tip.body_en) : tipOfTheDayResult.tip.body_en}</p>
                </div>
                <div className="pmx-notice-side-actions">
                  <time>{t('today')}</time>
                  <button
                    type="button"
                    className="pmx-notice-share-btn"
                    onClick={() => handleShareNoticeOrTip(tipOfTheDayResult.tip, false)}
                    aria-label={t('shareNoticeTipBtn')}
                  >
                    <Share2 size={13} aria-hidden="true" />
                    <span>{t('shareNoticeTipBtn')}</span>
                  </button>
                </div>
              </article>
            )}
          </div>
          <p className="notice-disclaimer">{t('noticeDisclaimer')}</p>
        </section>

        <footer className="dashboard-footer"><BrandFooter /> <span>{t('dashboardFooter')}</span></footer>
        <PraniFooter />
        </>) : activeView === 'map' ? (
          <Suspense fallback={<div className="p-4 text-center">{t('loadingMap')}</div>}>
            <EpidemiologyMap />
          </Suspense>
        ) : activeView === 'data' ? <DataHub /> : activeView === 'history' ? <ActivityHistory /> : activeView === 'team' ? <TeamPage /> : activeView === 'privacy' ? <PrivacyPolicy /> : activeView === 'telemedicine' || activeView === 'hospitals' ? (
          <>
            <div className="pmx-care-tabs" role="tablist" aria-label={t(role === 'REGISTERED_VET' ? 'patientQueueNav' : 'consultVetNav')}>
              <button type="button" role="tab" aria-selected={activeView === 'telemedicine'} className={activeView === 'telemedicine' ? 'is-active' : ''} onClick={() => setActiveView('telemedicine')}>
                <Icon name="stethoscope" size={16} /> {t(role === 'REGISTERED_VET' ? 'patientQueueNav' : 'careTabTelemedicine')}
              </button>
              <button type="button" role="tab" aria-selected={activeView === 'hospitals'} className={activeView === 'hospitals' ? 'is-active' : ''} onClick={() => setActiveView('hospitals')}>
                <Icon name="pin" size={16} /> {t('careTabHospitals')}
              </button>
            </div>
            {activeView === 'telemedicine' ? <Telemedicine /> : (
              <Suspense fallback={<div className="p-4 text-center">{t('loadingMap')}</div>}>
                <VetHospitalFinder />
              </Suspense>
            )}
          </>
        ) : activeView === 'blueprint' ? (
          <Suspense fallback={<div className="p-4 text-center">{t('pleaseWait')}</div>}>
            <FarmBlueprint liveWeather={awayFromFarm ? farmWeather ?? lastWeather : weather ?? lastWeather} onRefreshWeather={openWeatherApiKey ? retryWeather : undefined} />
          </Suspense>
        ) : activeView === 'seminars' ? (
          <Suspense fallback={<div className="p-4 text-center">{t('pleaseWait')}</div>}>
            <FreeSeminarHub preselectedSeminarId={selectedSeminarId} preselectedTrainingId={selectedTrainingId} onTrainingOpened={clearSelectedTraining} />
          </Suspense>
        ) : activeView === 'vet-circle' ? (
          <Suspense fallback={<div className="p-4 text-center">{t('pleaseWait')}</div>}>
            <VetCircle
              key={`vc-${vetCircleTargetTab}`}
              initialTab={vetCircleTargetTab}
              onOpenSeminars={() => navigateToView('seminars')}
              onOpenHandbookChapter={(diseaseId) => {
                setHandbookTargetChapterId(diseaseId || '')
                setActiveView('handbook')
                window.scrollTo({ top: 0, behavior: 'smooth' })
              }}
            />
          </Suspense>
        ) : activeView === 'handbook' ? (
          <Suspense fallback={<div className="p-4 text-center">{t('pleaseWait')}</div>}>
            <DiseaseHandbook
              key={handbookTargetChapterId || 'handbook-all'}
              initialChapterId={handbookTargetChapterId}
              onConsultVet={() => setActiveView('telemedicine')}
              onSendToRxBuilder={() => {
                setActiveView('telemedicine')
                window.setTimeout(() => {
                  document.getElementById('pmx-unified-vet-workspace')?.scrollIntoView({ behavior: 'smooth', block: 'start' })
                }, 120)
              }}
            />
          </Suspense>
        ) : (
          <Suspense fallback={<div className="p-4 text-center">{t('loadingMap')}</div>}>
            <EpidemiologyMap />
          </Suspense>
        )}
      </div>
      {pointsToast && <div className="points-toast" role="status">{t('pointsEarnedToast')}</div>}
      {shareMessage && <div className="points-toast" role="status">{shareMessage}</div>}
      {/* Doctor-started calls: ringing screen, call room and 15 / 5-minute reminders (signed in or Dev Guest). */}
      <CallCenter />

      {/* Exactly 4 tabs per role (lib/homeTools.js FOOTER_TABS, same as Android), animated dock. */}
      <BottomDock
        key={`dock-${role}`}
        label={t('featureNavigation')}
        tabs={getFooterTabs(role).map(({ view, icon, labelKey }) => ({ view, icon, label: t(labelKey) }))}
        activeIndex={getActiveFooterIndex(role, activeView)}
        onSelect={(view) => navigateToView(view)}
      />

      {settingsOpen && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setSettingsOpen(false) }}>
          <section className="settings-modal fixed bottom-0 left-0 z-50 w-full max-h-[90vh] overflow-y-auto rounded-t-2xl shadow-lg lg:relative lg:inset-auto lg:z-auto lg:w-[min(100%,560px)] lg:max-h-[min(90vh,850px)] lg:overflow-hidden lg:rounded-2xl lg:shadow-[0_25px_80px_rgba(18,43,25,0.23)] bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" role="dialog" aria-modal="true" aria-labelledby="settings-title">
            <div className="settings-header">
              <div><p>{t('settingsEyebrow')}</p><h2 id="settings-title">{t('settings')}</h2></div>
              <button className="icon-button modal-close" type="button" aria-label={t('close')} onClick={() => setSettingsOpen(false)}><Icon name="close" size={20} /></button>
            </div>
            <div className="settings-body">
              {settingsPage && <button className="settings-back" type="button" onClick={() => { setSettingsPage(''); refreshReviewsWaiting().then(setReviewsWaiting) }}><Icon name="arrow" size={16} />{t('pmBack')}</button>}
              {settingsPage === 'roles' ? (
                <AccountRolesPanel service={accountRoles} role={role} supabase={isDevGuest ? null : supabase} initialForm={profileForm} onSwitched={applySwitchedRole} />
              ) : settingsPage === 'reviews' ? (
                <AccountReviewsPanel service={accountRoles} />
              ) : settingsPage === 'profile' ? <>
              <section className="settings-block dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700">
                <div className="settings-block-heading"><span className="settings-icon settings-logo-icon"><img src="/images/logo.png" alt="" /></span><div><h3>{t('profileSettings')}</h3><p>{t('profileDescription')}</p></div></div>
                <div className="profile-photo-row">
                  {avatar ? <img className="profile-avatar-large" src={avatar} alt={t('profilePhoto')} /> : <span className="profile-avatar-large profile-avatar-placeholder"><Icon name="user" size={22} /></span>}
                  <label className="settings-action upload-avatar"><Icon name="upload" size={15} /> {t('uploadPhoto')}<input type="file" accept="image/*" onChange={handleAvatarChange} disabled={profileSaving} /></label>
                  {avatar && <button className="settings-action" type="button" data-avatar="remove" disabled={profileSaving} onClick={() => saveAvatar(null)}>{t('avRemove')}</button>}
                </div>
                <div className="pmx-profile-points-row">
                  <span>{t('finderContributionPoints', { points: formatPointsValue(points) })}</span>
                </div>
                <label className="settings-label">{t('displayName')}<input value={name} onChange={(event) => { setName(event.target.value); setProfileForm((p) => ({ ...p, fullName: event.target.value })) }} placeholder={t('namePlaceholder')} /></label>
                <label className="settings-label">{t('location')}<input value={profileLocation} onChange={(event) => setProfileLocation(event.target.value)} placeholder={t('profileLocationPlaceholder')} /></label>
                <div className="pmx-settings-role-fields">
                  <AuthRoleFields
                    selectedRole={role}
                    values={profileForm}
                    onFieldChange={(field, val) => setProfileForm((prev) => ({ ...prev, [field]: val }))}
                    onFileChange={(field, file) => setProfileForm((prev) => ({ ...prev, [field]: file }))}
                    supervisorsList={profileSupsList}
                    supervisorsLoading={profileSupsLoading}
                    supervisorSearch={supSearchQuery}
                    onSupervisorSearchChange={setSupSearchQuery}
                    showBackupPhone={true}
                    showBackupEmail={true}
                    hideAvatarPicker={true}
                    showVerifyNote={!isDevGuest && ['pending', 'rejected'].includes(verifyStateOf(role, profile))}
                    onPreferredLanguageChange={setLanguage}
                    t={t}
                  />
                </div>
                <button className="save-profile-button" type="button" onClick={saveProfile} disabled={profileSaving}>{profileSaving ? t('pleaseWait') : t('saveProfile')}</button>
                {settingsMessage && <p className="settings-feedback" role="status">{settingsMessage}</p>}
              </section>

              <section className="settings-block dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700">
                <div className="settings-block-heading"><span className="settings-icon"><Icon name="book" size={17} /></span><div><h3>{t('handbookMyContributionsHeading')}</h3><p>{t('handbookMyContributionsSub')}</p></div></div>
                <MyContributionsPanel />
              </section>
              </> : <>
              <button className="settings-profile-card" type="button" data-settings="profile" onClick={() => { setSettingsMessage(''); setSettingsPage('profile') }}>
                <span className="settings-profile-avatar">{avatar ? <img src={avatar} alt="" /> : <Icon name="user" size={24} />}</span>
                <span>
                  <strong>{(!isDevGuest && !isGuestPreview && String(name || '').trim()) || t('pmProfile')}</strong>
                  <small>{isGuestPreview && !isDevGuest ? t('pmAccount') : `${t(`pmRole_${role}`)} · ${t('pmAccount')}`}</small>
                  {!isDevGuest && !isGuestPreview && authEmail && <small className="settings-profile-email">{authEmail}</small>}
                  {(isDevGuest || !isGuestPreview) && <VerifyChip role={role} profile={isDevGuest ? { is_verified: true } : profile} />}
                  {!isDevGuest && !isGuestPreview && verifyProofMissing(role, profile) && <small>{t('pmProofMissing')}</small>}
                  {!isDevGuest && !isGuestPreview && verifyStateOf(role, profile) === 'rejected' && <small>{t('pmRejectedHelp')}</small>}
                </span>
                <Icon name="arrow" size={16} />
              </button>
              {(isDevGuest || isGuestPreview) && (
                <button className="guest-mode-banner__action" type="button" data-settings="sign-in" onClick={() => onRequestSignIn?.()}>{t('guestSignInAction')}</button>
              )}
              {settingsMessage && <p className="settings-feedback" role="status">{settingsMessage}</p>}

              {canUseRoles && (
                <section className="settings-group">
                  <div className="settings-list">
                    <button className="settings-row" type="button" data-settings="open-roles" onClick={() => setSettingsPage('roles')}>
                      <Icon name="users" size={18} /><span>{t('arTitle')}<small>{t('arSub')}</small></span><Icon name="arrow" size={15} />
                    </button>
                    {reviewsWaiting !== null && (
                      <button className="settings-row" type="button" data-settings="open-reviews" onClick={() => setSettingsPage('reviews')}>
                        <Icon name="shield" size={18} /><span>{t('arReviewTitle')}<small>{reviewsWaiting > 0 ? t('arReviewWaiting', { count: reviewsWaiting.toLocaleString(language === 'bn' ? 'bn-BD' : 'en-GB') }) : t('arReviewSub')}</small></span><Icon name="arrow" size={15} />
                      </button>
                    )}
                  </div>
                </section>
              )}

              <section className="settings-group">
                <h3>{t('pmSecApp')}</h3>
                <div className="settings-list">
                  <div className="settings-row settings-row--stack">
                    <Icon name="globe" size={18} /><span>{t('pmLanguage')}</span>
                    <span className="header-menu-language-options">
                      {[['en', 'EN'], ['bn', 'বাংলা']].map(([code, label]) => (
                        <button key={code} type="button" lang={code} className={language === code ? 'is-active' : undefined} aria-pressed={language === code} onClick={() => setLanguage(code)}>{label}</button>
                      ))}
                    </span>
                  </div>
                  <div className="settings-row settings-row--stack"><Icon name="sun" size={18} /><span>{t('pmTheme')}</span><ThemeToggle /></div>
                  <details className="settings-fold">
                    <summary className="settings-row"><Icon name="bell" size={18} /><span>{t('pmNotif')}</span><small>{t(dailyTipsEnabled || noticesEnabled ? 'pmOn' : 'pmOff')}</small><Icon name="chevron" size={16} /></summary>
                    <div className="settings-fold-body">
                      <div className="toggle-row"><span>{t('dailyTipsNotifications')}</span><button type="button" role="switch" aria-checked={dailyTipsEnabled} aria-label={t('dailyTipsNotifications')} className={`toggle-switch${dailyTipsEnabled ? ' is-on' : ''}`} onClick={() => saveNotification('tips', !dailyTipsEnabled)}><span /></button></div>
                      <div className="toggle-row"><span>{t('noticeNotifications')}</span><button type="button" role="switch" aria-checked={noticesEnabled} aria-label={t('noticeNotifications')} className={`toggle-switch${noticesEnabled ? ' is-on' : ''}`} onClick={() => saveNotification('notices', !noticesEnabled)}><span /></button></div>
                    </div>
                  </details>
                  <LiveLocationChoice />
                  <FollowupSwitch t={t} />
                  {(isDevGuest || !isGuestPreview) && <ResearchChoice on={Boolean(profile?.research_consent)} isDevGuest={isDevGuest} onChanged={(on) => updateAuthenticatedProfile({ research_consent: on })} />}
                  <details className="settings-fold">
                    <summary className="settings-row"><Icon name="book" size={18} /><span>{t('pmTextSize')}</span><small>{fontSize}px</small><Icon name="chevron" size={16} /></summary>
                    <div className="settings-fold-body">
                      <label className="settings-label" htmlFor="font-size-range">
                        {t('fontSize')}: <strong>{fontSize}px</strong>
                        <input id="font-size-range" type="range" min="14" max="24" step="1" value={fontSize} onChange={updateFontSize} />
                        <span className="settings-range-labels"><span>14px</span><span>24px</span></span>
                      </label>
                      <label className="settings-label" htmlFor="font-family-select">
                        {t('fontStyleFamily')}
                        <select id="font-family-select" value={fontFamily} onChange={updateFontFamily}>
                          <option value="system">{t('fontDefaultSystem')}</option>
                          <option value="hind-siliguri">Hind Siliguri (English + বাংলা)</option>
                          <option value="noto-bengali">Noto Sans Bengali</option>
                          <option value="inter">Inter</option>
                          <option value="poppins">Poppins</option>
                        </select>
                      </label>
                    </div>
                  </details>
                </div>
              </section>

              <PraniSettings onPrivacy={() => { setSettingsOpen(false); setActiveView('privacy'); window.scrollTo({ top: 0 }) }} />
              </>}
            </div>
          </section>
        </div>
      )}

      {profileAction && (
        <div className="modal-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setProfileAction('') }}>
          <section className="settings-modal fixed bottom-0 left-0 z-50 w-full max-h-[90vh] overflow-y-auto rounded-t-2xl shadow-lg lg:relative lg:inset-auto lg:z-auto lg:w-[min(100%,560px)] lg:max-h-[min(90vh,850px)] lg:overflow-hidden lg:rounded-2xl lg:shadow-[0_25px_80px_rgba(18,43,25,0.23)] bg-white dark:bg-gray-800 text-gray-900 dark:text-white dark:border-gray-700" role="dialog" aria-modal="true" aria-labelledby="profile-action-title">
            <div className="settings-header">
              <div><p>{t('settingsEyebrow')}</p><h2 id="profile-action-title">{profileAction === 'manual' ? t('userManual') : profileAction === 'contributions' ? t('handbookMyContributionsHeading') : t('feedbackTitle')}</h2></div>
              <button className="icon-button modal-close" type="button" aria-label={t('close')} onClick={() => setProfileAction('')}><Icon name="close" size={20} /></button>
            </div>
            <div className="settings-body">
              {profileAction === 'manual' ? (
                <RoleManual t={t} role={role} />
              ) : profileAction === 'contributions' ? (
                <section className="settings-block dark:bg-gray-800 dark:text-gray-100 dark:border-gray-700">
                  <div className="settings-block-heading"><span className="settings-icon"><Icon name="book" size={17} /></span><div><h3>{t('handbookMyContributionsHeading')}</h3><p>{t('handbookMyContributionsSub')}</p></div></div>
                  <MyContributionsPanel />
                </section>
              ) : (
                <section className="settings-block">
                  <div className="settings-block-heading"><span className="settings-icon"><Icon name="message" size={17} /></span><div><h3>{t('feedbackTitle')}</h3><p>{t('feedbackDescription')}</p></div></div>
                  <form className="feedback-form" onSubmit={submitFeedback}>
                    <textarea value={feedback} onChange={(event) => { setFeedback(event.target.value); setFeedbackSent(false) }} placeholder={t('feedbackPlaceholder')} rows="3" />
                    <button type="submit" disabled={!feedback.trim()}>{t('sendFeedback')}</button>
                  </form>
                  {feedbackSent && <p className="settings-feedback" role="status">{t('feedbackThanks')}</p>}
                </section>
              )}
            </div>
          </section>
        </div>
      )}

      {uloModalOpen && (
        <UloDirectoryModal
          key={uloDistrict || savedDistrict || 'all'}
          initialDistrict={uloDistrict || savedDistrict}
          onClose={() => setUloModalOpen(false)}
        />
      )}

      <NoticesTipsArchiveModal
        isOpen={allNoticesModalOpen}
        notices={govtNotices}
        tips={dailyTips}
        isHeatPriority={Boolean(tipOfTheDayResult?.isHeatStressPriority)}
        onShareItem={handleShareNoticeOrTip}
        onClose={() => setAllNoticesModalOpen(false)}
      />

      <PostGovtNoticeModal
        isOpen={postGovtNoticeOpen}
        isDevMode={canSwitchDevRole}
        onPublished={() => {
          setShareMessage(t('govtNoticePublishedToast'))
          fetchActiveGovtNoticesWithFallback(supabase).then(setGovtNotices)
          setNotifRevision((r) => r + 1)
        }}
        onClose={() => setPostGovtNoticeOpen(false)}
      />

      {pointsWalletOpen && (
        <PointsWalletModal
          initialTab={pointsWalletInitialTab}
          onNavigateView={(view, opts) => navigateToView(view, opts)}
          onClose={() => setPointsWalletOpen(false)}
        />
      )}

      {publicCreditOpen && <PublicCreditForm onClose={() => setPublicCreditOpen(false)} />}
    </main>
  )
}

function BrandFooter() {
  return <span className="dashboard-footer-brand"><img className="dashboard-footer-brand-mark" src="/images/logo.png" alt="" /> Poultry<span>Medix</span></span>
}

export default Dashboard
