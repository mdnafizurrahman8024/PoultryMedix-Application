import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, ChevronDown, ListFilter, Search, X } from 'lucide-react'

export default function SearchableSelect({
  id,
  value = '',
  onChange,
  options = [],
  placeholder = 'Select...',
  searchPlaceholder = 'Search...',
  disabled = false,
  required = false,
  icon = null,
  allowCustom = false,
  otherOptionLabel = 'Other / Custom',
  customInputPlaceholder = 'Enter custom value...',
  backToListLabel = 'Choose from list',
  emptyText = 'No matches found',
}) {
  const containerRef = useRef(null)
  const searchInputRef = useRef(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [forceCustomMode, setForceCustomMode] = useState(false)

  const normalizedOptions = useMemo(() => (
    (Array.isArray(options) ? options : []).map((opt) => (
      typeof opt === 'string'
        ? { value: opt, label: opt, searchText: opt.toLowerCase() }
        : {
            value: String(opt.value ?? ''),
            label: String(opt.label ?? opt.value ?? ''),
            searchText: `${opt.label ?? ''} ${opt.searchText ?? ''} ${opt.value ?? ''}`.toLowerCase(),
          }
    ))
  ), [options])

  const selectedOption = useMemo(
    () => normalizedOptions.find((opt) => opt.value === value) || null,
    [normalizedOptions, value]
  )

  const isCustomActive = allowCustom && (forceCustomMode || (Boolean(value) && !selectedOption))

  const filteredOptions = useMemo(() => {
    const cleanQ = query.trim().toLowerCase()
    if (!cleanQ) return normalizedOptions
    return normalizedOptions.filter((opt) => opt.searchText.includes(cleanQ))
  }, [normalizedOptions, query])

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

  if (isCustomActive) {
    return (
      <div className="pmx-custom-fallback-wrap" ref={containerRef}>
        <div className="input-wrap">
          {icon}
          <input
            className="dark:bg-gray-900 dark:text-white dark:border-gray-600 dark:placeholder-gray-400"
            id={id}
            type="text"
            required={required}
            maxLength={140}
            placeholder={customInputPlaceholder}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            disabled={disabled}
          />
        </div>
        {normalizedOptions.length > 0 && (
          <button
            type="button"
            className="pmx-custom-fallback-back"
            onClick={() => {
              setForceCustomMode(false)
              onChange('')
              setOpen(true)
            }}
          >
            <ListFilter size={13} aria-hidden="true" />
            {backToListLabel}
          </button>
        )}
      </div>
    )
  }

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
          <span className={`pmx-ss-value${selectedOption ? '' : ' is-placeholder'}`}>
            {selectedOption ? selectedOption.label : placeholder}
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
            {filteredOptions.length > 0 ? (
              filteredOptions.map((opt) => {
                const isSelected = opt.value === value
                return (
                  <button
                    key={opt.value}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    className={`pmx-ss-option${isSelected ? ' is-selected' : ''}`}
                    onClick={() => {
                      setForceCustomMode(false)
                      onChange(opt.value)
                      setOpen(false)
                      setQuery('')
                    }}
                  >
                    <span>{opt.label}</span>
                    {isSelected && <Check size={14} aria-hidden="true" />}
                  </button>
                )
              })
            ) : (
              <div className="pmx-ss-empty">{emptyText}</div>
            )}

            {allowCustom && (
              <button
                type="button"
                className="pmx-ss-option pmx-ss-other-option"
                onClick={() => {
                  setOpen(false)
                  setQuery('')
                  setForceCustomMode(true)
                  onChange('')
                }}
              >
                <span>{otherOptionLabel}</span>
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  )
}
