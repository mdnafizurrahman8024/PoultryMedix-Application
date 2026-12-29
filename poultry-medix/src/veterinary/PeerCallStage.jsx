import { useCallback, useEffect, useRef, useState } from 'react'
import { Mic, MicOff, MonitorUp, PhoneOff, RefreshCw, SwitchCamera, User, Video, VideoOff, Volume2 } from 'lucide-react'
import { SLOW_JOIN_MS, callPhase, createPeerCall } from '../lib/peerCall.js'
import { toLocaleDigits } from '../lib/doctorsStore.js'

const SOUND = { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
const PICTURE = { width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24, max: 30 } }

function clock(ms, language) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return toLocaleDigits(`${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`, language)
}

/** One other person: the picture, or a face when the camera is off. The sound plays either way. */
function Person({ person, name, t, sink, onSilent }) {
  const ref = useRef(null)
  useEffect(() => {
    const el = ref.current
    if (!el || el.srcObject === person.stream) return
    el.srcObject = person.stream
    el.play().catch((error) => { if (error?.name === 'NotAllowedError') onSilent() })
  }, [person.stream, onSilent])
  useEffect(() => { if (sink) ref.current?.setSinkId?.(sink).catch(() => {}) }, [sink])
  return (
    <div className="pmx-peer-tile" data-peer-role={person.role} data-peer-state={person.state}>
      <video ref={ref} autoPlay playsInline className={person.cam ? '' : 'is-off'} data-peer-video={person.role} />
      {!person.cam && <span className="pmx-peer-face"><User size={42} aria-hidden="true" /></span>}
      <span className="pmx-peer-name">
        {!person.mic && <MicOff size={13} aria-label={t('pcMicOffNote', { name })} />}
        {name}
      </span>
    </div>
  )
}

/**
 * The call itself: our own sound and picture between the people of one consultation (lib/peerCall.js),
 * with microphone, camera, camera change, loudspeaker choice, screen and hang up.
 */
export default function PeerCallStage({ line, role, name, otherName, peopleNames = {}, audioOnly = false, ringing = false, t, language, onHangUp, onLeave, onBackup, hangUpKey = 'pcHangUp' }) {
  const [state, setState] = useState({ people: [], left: '', backup: false, moved: false })
  const [mic, setMic] = useState(true)
  const [cam, setCam] = useState(false)
  const [sharing, setSharing] = useState(false)
  const [problem, setProblem] = useState('')
  const [silent, setSilent] = useState(false)
  const [devices, setDevices] = useState({ cameras: [], speakers: [] })
  const [sink, setSink] = useState('')
  const [mine, setMine] = useState(null)
  const [times, setTimes] = useState({ joined: 0, waitingSince: 0, now: 0 })
  const callRef = useRef(null)
  const tracksRef = useRef({ audio: null, video: null })
  const myVideoRef = useRef(null)
  const rootRef = useRef(null)

  const listDevices = useCallback(async () => {
    const all = await navigator.mediaDevices?.enumerateDevices?.().catch(() => []) || []
    const speakers = 'setSinkId' in HTMLMediaElement.prototype ? all.filter((d) => d.kind === 'audiooutput' && d.deviceId) : []
    setDevices({ cameras: all.filter((d) => d.kind === 'videoinput'), speakers })
  }, [])

  const sendVideo = useCallback(async (track) => {
    const old = tracksRef.current.video
    tracksRef.current.video = track
    setMine(track ? new MediaStream([track]) : null)
    setCam(Boolean(track))
    await callRef.current?.setTrack('video', track)
    if (old && old !== track) old.stop()
  }, [])

  const openCamera = useCallback(async (more = { facingMode: 'user' }) => {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { ...PICTURE, ...more } })
      setProblem((p) => (p === 'pcNoCam' ? '' : p))
      return stream.getVideoTracks()[0]
    } catch {
      setProblem((p) => p || 'pcNoCam')
      return null
    }
  }, [])

  useEffect(() => {
    let gone = false
    let call = null
    const tracks = tracksRef.current
    const online = () => call?.networkChanged()
    // A moment later: React opens a screen twice while developing, and one join is enough.
    const timer = setTimeout(async () => {
      setTimes({ joined: 0, waitingSince: Date.now(), now: Date.now() })
      call = createPeerCall({
        signal: line.signal(),
        me: { role, name },
        getIceServers: line.getIceServers,
        onChange: (next) => { if (!gone) setState(next) },
      })
      callRef.current = call
      try {
        const sound = await navigator.mediaDevices.getUserMedia({ audio: SOUND })
        tracks.audio = sound.getAudioTracks()[0]
      } catch {
        setProblem('pcNoMic')
        setMic(false)
      }
      if (gone) { tracks.audio?.stop(); return }
      await call.setTrack('audio', tracks.audio)
      if (!audioOnly) {
        const picture = await openCamera()
        if (gone) { picture?.stop(); return }
        if (picture) await sendVideo(picture)
      }
      call.setState({ mic: Boolean(tracks.audio), cam: Boolean(tracks.video) })
      listDevices()
      if (!gone) await call.start()
    }, 60)
    const tick = setInterval(() => setTimes((x) => ({ ...x, now: Date.now() })), 1000)
    window.addEventListener('online', online)
    const leave = () => call?.close()
    window.addEventListener('pagehide', leave)
    return () => {
      gone = true
      clearTimeout(timer)
      clearInterval(tick)
      window.removeEventListener('online', online)
      window.removeEventListener('pagehide', leave)
      call?.close()
      callRef.current = null
      tracks.audio?.stop()
      tracks.video?.stop()
      tracks.audio = null
      tracks.video = null
    }
    // One join per opened stage: the parent gives a new key for a new call.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => { callRef.current?.setState({ mic: mic && !problem.includes('NoMic'), cam }) }, [mic, cam, problem])
  useEffect(() => { if (myVideoRef.current) myVideoRef.current.srcObject = mine }, [mine])

  const phase = callPhase({ people: state.people, ringing })
  const joined = phase === 'connected' || phase === 'reconnecting'
  if (phase === 'connected' && !times.joined && times.now) setTimes((x) => ({ ...x, joined: x.now }))
  if (!joined && ringing && times.waitingSince !== times.now) setTimes((x) => ({ ...x, waitingSince: x.now }))
  const slow = state.people.length > 0 && !joined && times.now - times.waitingSince > SLOW_JOIN_MS

  async function toggleMic() {
    if (!tracksRef.current.audio) {
      try {
        const sound = await navigator.mediaDevices.getUserMedia({ audio: SOUND })
        tracksRef.current.audio = sound.getAudioTracks()[0]
        await callRef.current?.setTrack('audio', tracksRef.current.audio)
        setProblem('')
        setMic(true)
      } catch {
        setProblem('pcNoMic')
      }
      return
    }
    tracksRef.current.audio.enabled = !mic
    setMic(!mic)
  }

  async function toggleCamera() {
    setSharing(false)
    if (cam) return sendVideo(null)
    const track = await openCamera()
    if (track) await sendVideo(track)
    listDevices()
  }

  async function nextCamera() {
    const now = tracksRef.current.video?.getSettings?.().deviceId
    const list = devices.cameras
    const next = list[(list.findIndex((d) => d.deviceId === now) + 1) % list.length]
    if (!next) return
    tracksRef.current.video?.stop() // many phones open one camera at a time
    await sendVideo(await openCamera({ deviceId: { exact: next.deviceId } }))
  }

  async function share() {
    if (sharing) {
      setSharing(false)
      return sendVideo(audioOnly ? null : await openCamera())
    }
    try {
      const track = (await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { max: 12 } } })).getVideoTracks()[0]
      track.onended = () => { setSharing(false); if (tracksRef.current.video === track) sendVideo(null) }
      await sendVideo(track)
      setSharing(true)
    } catch {
      // the person closed the choice
    }
  }

  function nextSpeaker() {
    const list = devices.speakers
    setSink(list[(list.findIndex((d) => d.deviceId === (sink || 'default')) + 1) % list.length]?.deviceId || '')
  }

  function soundOn() {
    setSilent(false)
    rootRef.current?.querySelectorAll('video[data-peer-video]').forEach((v) => v.play().catch(() => setSilent(true)))
  }

  const status = phase === 'connected' ? clock(times.now - times.joined, language)
    : phase === 'reconnecting' ? t('pcReconnecting')
      : phase === 'connecting' ? t('pcConnecting')
        : state.left ? t('pcLeft', { name: otherName })
          : phase === 'ringing' ? t('pcRinging', { name: otherName }) : t('pcWaiting', { name: otherName })
  const speakerName = devices.speakers.find((d) => d.deviceId === sink)?.label
  const canShare = Boolean(navigator.mediaDevices?.getDisplayMedia) && window.matchMedia('(pointer: fine)').matches

  if (state.moved) {
    return (
      <div className="pmx-peer" data-peer-phase="moved">
        <p className="pmx-peer-moved" role="status">{t('pcMoved')}</p>
        <div className="pmx-peer-controls"><button type="button" className="pmx-call-btn is-ghost" onClick={onLeave}>{t('close')}</button></div>
      </div>
    )
  }

  return (
    <div className="pmx-peer" ref={rootRef} data-peer-phase={phase}>
      <div className={`pmx-peer-view is-${Math.max(1, state.people.length)}`}>
        {state.people.map((p) => <Person key={p.id} person={p} name={peopleNames[p.role] || p.name || otherName} t={t} sink={sink} onSilent={() => setSilent(true)} />)}
        {state.people.length === 0 && (
          <div className="pmx-peer-tile"><span className="pmx-peer-face"><User size={42} aria-hidden="true" /></span><span className="pmx-peer-name">{otherName}</span></div>
        )}
        <span className={`pmx-peer-status is-${phase}`} role="status" data-peer-status>
          {phase === 'reconnecting' && <RefreshCw size={13} aria-hidden="true" />}{status}
        </span>
        {cam && <video ref={myVideoRef} className={`pmx-peer-me${sharing ? ' is-screen' : ''}`} autoPlay playsInline muted aria-label={t('pcYou')} />}
        {silent && <button type="button" className="pmx-call-btn is-primary pmx-peer-sound" onClick={soundOn}><Volume2 size={16} aria-hidden="true" />{t('pcTapSound')}</button>}
      </div>

      {problem && <p className="pmx-call-note is-error" role="alert" data-peer-problem={problem}>{t(problem)}</p>}
      {(slow || state.backup) && onBackup && (
        <div className="pmx-peer-backup">
          <p className="pmx-call-note">{t(state.backup ? 'pcOtherBackup' : 'pcSlow', { name: otherName })}</p>
          <button type="button" className="pmx-call-btn is-ghost" data-action="backup-line" onClick={() => { if (!state.backup) callRef.current?.askBackup(); onBackup() }}>{t('pcBackup')}</button>
        </div>
      )}

      <div className="pmx-peer-controls">
        <button type="button" className={mic ? '' : 'is-off'} data-action="mic" aria-pressed={!mic} onClick={toggleMic}>
          {mic ? <Mic size={20} aria-hidden="true" /> : <MicOff size={20} aria-hidden="true" />}<span>{t(mic ? 'pcMute' : 'pcUnmute')}</span>
        </button>
        <button type="button" className={cam ? '' : 'is-off'} data-action="camera" aria-pressed={!cam} onClick={toggleCamera}>
          {cam ? <Video size={20} aria-hidden="true" /> : <VideoOff size={20} aria-hidden="true" />}<span>{t(cam ? 'pcCamOff' : 'pcCamOn')}</span>
        </button>
        {cam && !sharing && devices.cameras.length > 1 && (
          <button type="button" data-action="switch-camera" onClick={nextCamera}><SwitchCamera size={20} aria-hidden="true" /><span>{t('pcSwitchCam')}</span></button>
        )}
        {devices.speakers.length > 1 && (
          <button type="button" data-action="speaker" title={speakerName} onClick={nextSpeaker}><Volume2 size={20} aria-hidden="true" /><span>{t('pcSpeaker')}</span></button>
        )}
        {canShare && (
          <button type="button" className={sharing ? 'is-on' : ''} data-action="share-screen" aria-pressed={sharing} onClick={share}><MonitorUp size={20} aria-hidden="true" /><span>{t(sharing ? 'pcStopShare' : 'pcShare')}</span></button>
        )}
        <button type="button" className="is-end" data-action="hang-up" onClick={onHangUp}><PhoneOff size={20} aria-hidden="true" /><span>{t(hangUpKey)}</span></button>
      </div>
      {speakerName && <small className="pmx-peer-speaker">{speakerName}</small>}
    </div>
  )
}
