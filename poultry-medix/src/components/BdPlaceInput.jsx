import { useState } from 'react'
import SuggestInput from './SuggestInput.jsx'
import { bdPlaceLabel, searchBdPlaces } from '../data/bangladeshLocations.js'

/**
 * District and upazila in one field: type either name in English or Bangla and pick from the list.
 * A place that is not in the list stays as typed (kept in upazila). onChange({ district, upazila }).
 */
export default function BdPlaceInput({ district, upazila, onChange, language, placeholder, disabled, inputProps }) {
  // The text while typing; null shows the chosen place in the reader's language.
  const [draft, setDraft] = useState(null)
  const bn = language === 'bn'

  function suggest(text) {
    return searchBdPlaces(text).map((place) => ({
      ...place,
      key: `${place.district}/${place.upazila}`,
      label: bn ? place.nameBn : place.nameEn,
      sub: bn ? place.nameEn : place.nameBn,
    }))
  }

  return (
    <SuggestInput
      value={draft ?? bdPlaceLabel(district, upazila, language)}
      onText={(text) => { setDraft(text); onChange({ district: '', upazila: text.trim() }) }}
      onPick={(place) => { setDraft(null); onChange({ district: place.district, upazila: place.upazila }) }}
      suggest={draft === null ? () => [] : suggest}
      placeholder={placeholder}
      disabled={disabled}
      inputProps={{ ...inputProps, onBlur: () => setDraft(null) }}
    />
  )
}
