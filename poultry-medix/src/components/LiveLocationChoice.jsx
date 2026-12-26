import Icon from './Icon.jsx'
import { useLanguage } from '../context/useLanguage.js'
import { bdPlaceLabel } from '../data/bangladeshLocations.js'
import { setLiveLocation, useLiveLocation } from '../lib/liveLocation.js'

/** Settings row: follow this device's place, or use the address and pin saved in the profile. */
export default function LiveLocationChoice() {
  const { t, language } = useLanguage()
  const live = useLiveLocation()
  const place = live.point?.district ? bdPlaceLabel(live.point.district, live.point.upazila, language) : ''
  const note = live.status === 'live'
    ? (place ? t('liveLocNow', { place }) : t('liveLocOn'))
    : t({ off: 'liveLocOff', denied: 'liveLocDenied', rough: 'liveLocRough', unavailable: 'liveLocUnavailable' }[live.status] || 'liveLocWaiting')
  return (
    <div className="settings-row" data-settings="live-location">
      <Icon name="pin" size={18} />
      <span>{t('liveLoc')}<small>{t('liveLocSub')}</small><small role="status">{note}</small></span>
      <button type="button" role="switch" aria-checked={live.on} aria-label={t('liveLoc')} className={`toggle-switch${live.on ? ' is-on' : ''}`} onClick={() => setLiveLocation(!live.on)}><span /></button>
    </div>
  )
}
