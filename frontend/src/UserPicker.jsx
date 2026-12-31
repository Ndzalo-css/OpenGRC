import { useEffect, useId, useRef, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'

export function UserPicker({ label, people, value, onChange, departments = [], placeholder = 'Search people…', valueKey = 'id', allowClear = false, emptyLabel = 'No person selected' }) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const listId = useId()
  const selected = people.find(person => String(person[valueKey] ?? '') === String(value ?? ''))
  const departmentNamesFor = person => person.department_names?.length ? person.department_names : person.departments?.map(department => department.name).filter(Boolean) || (person.department_ids || []).map(id => departments.find(item => Number(item.id) === Number(id))?.name).filter(Boolean)
  const filtered = people.filter(person => {
    const departmentNames = departmentNamesFor(person)
    return [person.full_name, person.name, person.email, person.job_title, person.department, ...departmentNames].join(' ').toLowerCase().includes(query.trim().toLowerCase())
  })

  useEffect(() => {
    if (!open) return undefined
    inputRef.current?.focus()
    function closeOutside(event) {
      if (!rootRef.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('mousedown', closeOutside)
    return () => document.removeEventListener('mousedown', closeOutside)
  }, [open])

  function openPicker() {
    setQuery('')
    setActiveIndex(0)
    setOpen(true)
  }

  function choose(person) {
    onChange(person ? String(person[valueKey]) : '')
    setQuery('')
    setOpen(false)
  }

  function handleKeyDown(event) {
    if (event.key === 'Escape') {
      event.preventDefault()
      setOpen(false)
    } else if (event.key === 'ArrowDown') {
      event.preventDefault()
      setActiveIndex(index => Math.min(index + 1, filtered.length - 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActiveIndex(index => Math.max(index - 1, 0))
    } else if (event.key === 'Enter' && filtered[activeIndex]) {
      event.preventDefault()
      choose(filtered[activeIndex])
    }
  }

  return <div className="user-picker" ref={rootRef}>
    <span className="user-picker-label">{label}</span>
    <div className={`user-picker-control ${open ? 'is-open' : ''}`}>
      <Search size={15} aria-hidden="true" />
      <input
        ref={inputRef}
        type="text"
        value={open ? query : selected?.full_name || selected?.name || ''}
        placeholder={open ? placeholder : selected?.full_name || selected?.name || placeholder}
        aria-label={label}
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-activedescendant={open && filtered.length ? `${listId}-option-${activeIndex}` : undefined}
        role="combobox"
        onFocus={() => { if (!open) openPicker() }}
        onClick={() => { if (!open) openPicker() }}
        onChange={event => { setQuery(event.target.value); setActiveIndex(0); onChange(''); if (!open) setOpen(true) }}
        onKeyDown={handleKeyDown}
      />
      <button className="user-picker-toggle" type="button" aria-label={open ? 'Close people list' : 'Open people list'} onClick={() => open ? setOpen(false) : openPicker()}><ChevronDown size={15} /></button>
    </div>
    {selected && !open && <div className="user-picker-selected-detail">{selected.job_title || departmentNamesFor(selected).length || selected.department ? `${selected.job_title || 'Position not provided'}${departmentNamesFor(selected).length ? ` · ${departmentNamesFor(selected).join(', ')}` : selected.department ? ` · ${selected.department}` : ''}` : selected.email || ''}</div>}
    {open && <div className="user-picker-menu" id={listId} role="listbox" aria-label={`${label} options`}>
      {allowClear && <button className="user-picker-option user-picker-clear" type="button" role="option" aria-selected={!selected} onClick={() => choose(null)}><span>{emptyLabel}</span></button>}
      {filtered.length ? filtered.map((person, index) => {
        const departmentNames = departmentNamesFor(person)
        const personName = person.full_name || person.name || person.email || 'Unknown person'
        const isSelected = String(person[valueKey] ?? '') === String(value ?? '')
        return <button
          id={`${listId}-option-${index}`}
          className={`user-picker-option ${index === activeIndex ? 'is-active' : ''}`}
          type="button"
          role="option"
          aria-selected={isSelected}
          key={person[valueKey]}
          onMouseEnter={() => setActiveIndex(index)}
          onClick={() => choose(person)}
        >
          <span className="user-picker-option-copy"><strong>{personName}</strong>{(person.job_title || departmentNames.length || person.department) && <small>{person.job_title || 'Position not provided'}{departmentNames.length ? ` · ${departmentNames.join(', ')}` : person.department ? ` · ${person.department}` : ''}</small>}{person.email && <small>{person.email}</small>}</span>
          {isSelected && <Check size={15} aria-hidden="true" />}
        </button>
      }) : <div className="user-picker-empty">No active users match “{query}”.</div>}
    </div>}
  </div>
}
