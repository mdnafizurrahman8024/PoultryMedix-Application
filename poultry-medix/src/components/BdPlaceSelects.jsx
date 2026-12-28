import SearchableSelect from './SearchableSelect.jsx'
import { getDistrictOptions, getUpazilaOptions } from '../data/bangladeshLocations.js'

const toOption = (row, bn, value, searchText) => ({
  value,
  label: bn ? row.nameBn : row.nameEn,
  sublabel: bn ? row.nameEn : row.nameBn,
  searchText,
})

/** All 64 districts, searchable in English or Bangla. */
export function DistrictSelect({ id, value, onChange, language, t }) {
  const bn = language === 'bn'
  return (
    <SearchableSelect
      id={id}
      value={value}
      options={getDistrictOptions().map((row) => toOption(row, bn, row.id, `${row.nameEn} ${row.officialNameEn} ${row.nameBn}`))}
      placeholder={t('authDistrictPlaceholder')}
      searchPlaceholder={t('authSearchDistrictPlaceholder')}
      emptyText={t('authNoMatchesFound')}
      onChange={onChange}
    />
  )
}

/** The upazilas and city thanas of one district. */
export function UpazilaSelect({ id, district, value, onChange, language, t }) {
  const bn = language === 'bn'
  return (
    <SearchableSelect
      id={id}
      value={value}
      options={getUpazilaOptions(district).map((row) => toOption(row, bn, row.nameEn, row.searchText))}
      disabled={!district}
      placeholder={t('authUpazilaPlaceholder')}
      searchPlaceholder={t('authSearchUpazilaPlaceholder')}
      emptyText={t('authNoMatchesFound')}
      onChange={onChange}
    />
  )
}
