import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, Plus, Search, X } from 'lucide-react'
import { normalizeBilingualSearchText } from '../data/bangladeshLocations.js'

export default function SearchableSelect({
  id,
  value = '',
  onChange,
  options = [],
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  disabled = false,
  icon = null,
  allowCustom = false,
  useCustomTemplate = 'Use "{value}"',
  customTypeHint = 'Type a village, mahalla, or ward to add it directly.',
  emptyText = 'No matches found',
}) {
  const containerRef = useRef(null)
  const searchInputRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')

  const normalizedOptions = useMemo(() => (
    (Array.isArray(options) ? options : []).map((opt) => {
      if (typeof opt === 'string') {
        return {
          value: opt,
          label: opt,
          sublabel: '',
          normSearch: normalizeBilingualSearchText(opt),
          normValue: normalizeBilingualSearchText(opt),
          normLabel: normalizeBilingualSearchText(opt),
          normSublabel: '',
        }
      }
      const valStr = String(opt.value ?? '')
      const lblStr = String(opt.label ?? opt.value ?? '')
      const subStr = String(opt.sublabel ?? '')
      return {
        value: valStr,
        label: lblStr,
        sublabel: subStr,
        normSearch: normalizeBilingualSearchText(`${lblStr} ${subStr} ${opt.searchText ?? ''} ${valStr}`),
        normValue: normalizeBilingualSearchText(valStr),
        normLabel: normalizeBilingualSearchText(lblStr),
        normSublabel: normalizeBilingualSearchText(subStr),
      }
    })
  ), [options])

  const selectedOption = useMemo(() => {
    if (!value) return null
    const normVal = normalizeBilingualSearchText(value)
    return (
      normalizedOptions.find((opt) => opt.value === value) ||
      normalizedOptions.find((opt) => opt.normValue === normVal || opt.normLabel === normVal || opt.normSublabel === normVal) ||
      null
    )
  }, [normalizedOptions, value])

  const trimmedQuery = query.trim()
  const normQuery = normalizeBilingualSearchText(trimmedQuery)

  const filteredOptions = useMemo(() => {
    if (!normQuery) return normalizedOptions
    const found = normalizedOptions.filter((opt) => opt.normSearch.includes(normQuery))
    // Names that match come before matches by another spelling or a nearby place.
    const byName = (opt) => opt.normLabel.includes(normQuery) || opt.normSublabel.includes(normQuery)
    return [...found.filter(byName), ...found.filter((opt) => !byName(opt))]
  }, [normalizedOptions, normQuery])

  const hasExactMatch = useMemo(() => {
    if (!normQuery) return true
    return normalizedOptions.some(
      (opt) => opt.normValue === normQuery || opt.normLabel === normQuery || opt.normSublabel === normQuery
    )
  }, [normalizedOptions, normQuery])

  const showInlineCustomUse = allowCustom && Boolean(trimmedQuery) && !hasExactMatch

  useEffect(() => {
    if (!open) return undefined
    function handleOutside(event) {
      if (containerRef.current && !containerRef.current.contains(event.target)) {
        setOpen(false)
      }
    }
    function handleEscape(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', handleOutside)
    document.addEventListener('keydown', handleEscape)
    return () => {
      document.removeEventListener('mousedown', handleOutside)
      document.removeEventListener('keydown', handleEscape)
    }
  }, [open])

  useEffect(() => {
    if (open) {
      requestAnimationFrame(() => searchInputRef.current?.focus())
    }
  }, [open])

  function commitSelection(nextValue) {
    onChange(nextValue)
    setOpen(false)
    setQuery('')
  }

  function handleSearchKeyDown(event) {
    if (event.key !== 'Enter') return
    event.preventDefault()
    if (filteredOptions.length === 1 && !showInlineCustomUse) {
      commitSelection(filteredOptions[0].value)
      return
    }
    if (allowCustom && trimmedQuery && (filteredOptions.length === 0 || showInlineCustomUse)) {
      commitSelection(trimmedQuery)
      return
    }
    if (filteredOptions.length > 0) {
      commitSelection(filteredOptions[0].value)
    }
  }

  const displayTriggerText = selectedOption
    ? selectedOption.label
    : (value ? String(value) : placeholder)

  return (
    <div className={`pmx-searchable-select${disabled ? ' is-disabled' : ''}`} ref={containerRef}>
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="pmx-ss-trigger dark:bg-gray-900 dark:text-white dark:border-gray-600"
        onClick={() => {
          if (disabled) return
          setOpen((prev) => !prev)
          setQuery('')
        }}
      >
        <span className="pmx-ss-trigger-left">
          {icon}
          <span className={`pmx-ss-value${selectedOption || value ? '' : ' is-placeholder'}`}>
            {displayTriggerText}
          </span>
        </span>
        <ChevronDown size={16} className={`pmx-ss-chevron${open ? ' is-open' : ''}`} aria-hidden="true" />
      </button>

      {open && (
        <div className="pmx-ss-popover dark:bg-gray-900 dark:border-gray-700" role="dialog" aria-label={placeholder}>
          <div className="pmx-ss-search-row dark:bg-gray-800 dark:border-gray-700">
            <Search size={14} className="pmx-ss-search-icon" aria-hidden="true" />
            <input
              ref={searchInputRef}
              type="text"
              className="pmx-ss-search-input dark:text-white"
              placeholder={searchPlaceholder}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={handleSearchKeyDown}
            />
            {query && (
              <button
                type="button"
                className="pmx-ss-clear-btn"
                aria-label="Clear search"
                onClick={() => setQuery('')}
              >
                <X size={13} />
              </button>
            )}
          </div>

          <div className="pmx-ss-list" role="listbox">
            {showInlineCustomUse && (
              <button
                type="button"
                className="pmx-ss-option pmx-ss-other-option"
                onClick={() => commitSelection(trimmedQuery)}
              >
                <span className="pmx-ss-opt-copy">
                  <span className="pmx-ss-opt-primary pmx-ss-use-inline">
                    <Plus size={14} aria-hidden="true" />
                    <span>{useCustomTemplate.replace('{value}', trimmedQuery)}</span>
                  </span>
                </span>
              </button>
            )}

            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => {
                const isSelected = selectedOption ? opt.value === selectedOption.value : opt.value === value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`pmx-ss-option${isSelected ? ' is-selected' : ''}`}
                    onClick={() => commitSelection(opt.value)}
                  >
                    <span className="pmx-ss-opt-copy">
                      <span className="pmx-ss-opt-primary">{opt.label}</span>
                      {opt.sublabel && opt.sublabel !== opt.label && (
                        <span className="pmx-ss-opt-sub">{opt.sublabel}</span>
                      )}
                    </span>
                    {isSelected && <Check size={14} aria-hidden="true" />}
                  </button>
                )
              })
            ) : (
              !showInlineCustomUse && (
                <div className="pmx-ss-empty">
                  {allowCustom && !trimmedQuery ? customTypeHint : emptyText}
                </div>
              )
            )}
          </div>
        </div>
      )}
    </div>
  )
}
