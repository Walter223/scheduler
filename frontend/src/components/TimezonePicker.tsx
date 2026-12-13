import { useId, useRef, useState } from 'react'
import FieldHelp from './FieldHelp'
import type { TimezoneCatalog } from './useTimezones'
import './timezone-picker.css'

const popular = new Map([
  ['America/New_York', 'Eastern · New York'],
  ['America/Chicago', 'Central · Chicago'],
  ['America/Denver', 'Mountain · Denver'],
  ['America/Phoenix', 'Arizona · Phoenix'],
  ['America/Los_Angeles', 'Pacific · Los Angeles'],
  ['America/Anchorage', 'Alaska · Anchorage'],
  ['Pacific/Honolulu', 'Hawaii · Honolulu'],
])

function name(zone: string) {
  return popular.get(zone) || zone.split('/').reverse().join(' · ').replaceAll('_', ' ')
}
function search(value: string) {
  return value.toLowerCase().replaceAll(/[_/ ]+/g, ' ').trim()
}

type Props = {
  catalog: TimezoneCatalog
  value: string
  onChange: (zone:string) => void
  label?: string
  helpText?: string
  error?: string
  optional?: boolean
}
export default function TimezonePicker({catalog, value, onChange, label='Shop timezone', helpText, error, optional}: Props) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const initial = useRef(value)
  const [query, setQuery] = useState<string | null>(null)
  const [active, setActive] = useState(-1)
  const {zones, failed, retry} = catalog
  const open = query !== null && !!zones.length
  // Never filter by an existing selection on open. Only an explicit search narrows the list.
  const term = search(query || '')
  const options = open ? [
    ...Array.from(popular.keys()).filter(z => zones.includes(z)),
    ...zones.filter(z => !popular.has(z)),
  ].filter(z => search(z).includes(term) || search(name(z)).includes(term)) : []

  function show() {
    if (!open) initial.current = value
    setQuery('')
    setActive(-1)
    input.current?.select()
  }
  function close() {
    setQuery(null)
    setActive(-1)
  }
  function choose(zone: string) {
    onChange(zone)
    input.current?.focus()
    close()
  }
  function highlight(index: number) {
    setActive(index)
    document.getElementById(id + '-' + index)?.scrollIntoView?.({block:'nearest'})
  }
  return <>
    <div className="signup-field-heading">
      <label htmlFor={id}>{label}</label>
      <FieldHelp label={label}>Choose the location’s local time. Daylight saving rules depend on the city. A change in Setup stays in your private plan.</FieldHelp>
    </div>
    <div className="zone-control" onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) close()
    }}>
      <input id={id} ref={input} role="combobox" aria-autocomplete="list" autoComplete="off"
        aria-expanded={open} aria-controls={open ? id + '-options' : undefined}
        aria-activedescendant={open && active >= 0 ? id + '-' + active : undefined}
        required={!optional} maxLength={255} aria-invalid={!!error} aria-describedby={id + (error ? '-error' : '-help')}
        placeholder={optional ? 'No shared timezone' : 'Search city or region'} value={value}
        onFocus={show} onClick={() => { if (!open || !query) show() }}
        onChange={event => {
          const text = event.target.value
          if (!open) initial.current = value
          onChange(text)
          setQuery(zones.includes(text) ? null : text)
          setActive(-1)
        }}
        onKeyDown={event => {
          if (event.key === 'Escape' && open) {
            event.preventDefault()
            if (value !== initial.current) onChange(initial.current)
            close()
          } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault()
            if (!open) show()
            else if (options.length) highlight(event.key === 'ArrowDown'
              ? Math.min(active + 1, options.length - 1) : active <= 0 ? options.length - 1 : active - 1)
          } else if (event.key === 'Enter' && open && !event.nativeEvent.isComposing) {
            event.preventDefault()
            const selected = options[active] || options.find(z => z === value) || (options.length === 1 ? options[0] : '')
            if (selected) choose(selected)
          }
        }} />
      <button type="button" tabIndex={-1} aria-label={`Show all options for ${label}`} disabled={!zones.length}
        onMouseDown={event => event.preventDefault()} onClick={() => {
          input.current?.focus()
          if (open && !term) close()
          else show()
        }}>⌄</button>
      {open && <div id={id + '-options'} className="zone-options" role="listbox" aria-label={label}
        onMouseDown={event => event.preventDefault()}>
        {options.map((zone,index) => <div key={zone} id={id + '-' + index}
          role="option" aria-selected={zone === value} data-active={index === active}
          onClick={() => choose(zone)}>
            <strong>{name(zone)}</strong><small>{zone}</small>
        </div>)}
      </div>}
    </div>
    {error && <small className="field-error" id={id + '-error'}>{error}</small>}
    <small id={id + '-help'} className="zone-help" aria-live="polite">
      {failed ? 'Timezone suggestions are unavailable. Retry or type a full identifier such as America/New_York.'
        : !zones.length ? 'Loading timezones…'
        : open && !options.length ? 'No matches. Try a city or region.'
        : open ? `${options.length} options. Use arrow keys and Enter to select.`
        : helpText || 'Search by city or region, such as New York.'}
    </small>
    {failed && <button type="button" className="admin-button" onClick={retry}>Retry timezones</button>}
  </>
}
