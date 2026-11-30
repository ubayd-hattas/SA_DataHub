'use client'

/**
 * Find a municipality on the map (docs/plan-map.md, M7): an editable combobox
 * with a list of suggestions, the ARIA 1.2 pattern with automatic selection.
 * Typing highlights the best match, the arrow keys move through the list,
 * Enter or a tap chooses, and Escape closes the list (and only the list, so it
 * does not also zoom the map out). Home and End stay with the text, as in any
 * text field. The names come from the page's table, so nothing more is sent.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { findPlaces, placeEntries, type PlaceName } from '@/lib/map-keys'
import { normalise, type SearchEntry } from '@/lib/search-match'

const LIST_ID = 'map-search-list'
const optionId = (i: number) => `map-search-option-${i}`

/** Space the list may take below the field, in px, inside what the reader can see (a phone keyboard shrinks it). */
function roomBelow(field: HTMLElement | null): number | undefined {
  const viewport = window.visualViewport
  if (!field || !viewport) return undefined
  const bottom = viewport.offsetTop + viewport.height
  return Math.max(132, bottom - field.getBoundingClientRect().bottom - 8)
}

export function MapSearch({ places, onChoose }: { places: PlaceName[] | null; onChoose: (code: string) => void }) {
  const entries = useMemo(() => (places ? placeEntries(places) : []), [places])
  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [maxHeight, setMaxHeight] = useState<number | undefined>(undefined)
  const field = useRef<HTMLInputElement>(null)
  const wrapper = useRef<HTMLDivElement>(null)

  const results = useMemo(() => findPlaces(entries, query), [entries, query])
  const typed = normalise(query).length > 0
  const expanded = open && results.length > 0
  const current = expanded && active < results.length ? active : -1
  const noMatch = open && typed && !!places && results.length === 0

  // The highlighted option stays in sight as the arrows move through a long list.
  useEffect(() => {
    if (current >= 0) document.getElementById(optionId(current))?.scrollIntoView?.({ block: 'nearest' })
  }, [current])

  // The list fits above a phone's keyboard, and follows it as it opens.
  useEffect(() => {
    if (!expanded) return
    const fit = () => setMaxHeight(roomBelow(field.current))
    fit()
    window.visualViewport?.addEventListener('resize', fit)
    window.visualViewport?.addEventListener('scroll', fit)
    return () => {
      window.visualViewport?.removeEventListener('resize', fit)
      window.visualViewport?.removeEventListener('scroll', fit)
    }
  }, [expanded])

  const choose = (entry: SearchEntry) => {
    setQuery(entry.title)
    setOpen(false)
    setActive(-1)
    onChoose(entry.href)
  }

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    // Keys while an input method is composing a word are its own: Enter ends the word, not the search.
    if (e.nativeEvent.isComposing) return
    const n = results.length
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      if (!n) return
      e.preventDefault()
      const down = e.key === 'ArrowDown'
      if (!expanded) {
        setOpen(true)
        setActive(down ? 0 : n - 1)
      } else if (down) setActive((current + 1) % n)
      else setActive(current <= 0 ? n - 1 : current - 1)
    } else if (e.key === 'Enter') {
      if (current >= 0) {
        e.preventDefault()
        choose(results[current])
      }
    } else if (e.key === 'Escape') {
      // Close the list and stop there. With the list closed, Escape goes on to the map, which zooms out.
      if (expanded || noMatch) {
        e.preventDefault()
        e.stopPropagation()
        setOpen(false)
        setActive(-1)
      }
    } else if (e.key === 'Home' || e.key === 'End') {
      // The caret moves in the text, and the highlight goes back to the field.
      setActive(-1)
    }
  }

  return (
    <div
      ref={wrapper}
      className="relative mb-4 scroll-mt-[8.5rem] md:scroll-mt-20"
      onBlur={(e) => {
        if (!wrapper.current?.contains(e.relatedTarget as Node | null)) setOpen(false)
      }}
    >
      <label htmlFor="map-search" className="mb-1 block text-small font-semibold text-ink">
        Find a municipality
      </label>
      <input
        ref={field}
        id="map-search"
        type="text"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={expanded}
        aria-controls={LIST_ID}
        aria-activedescendant={current >= 0 ? optionId(current) : undefined}
        aria-describedby="map-search-status"
        autoComplete="off"
        autoCorrect="off"
        autoCapitalize="none"
        spellCheck={false}
        enterKeyHint="search"
        placeholder="Name or code, such as Polokwane or CPT"
        disabled={!places}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value)
          setOpen(true)
          setActive(0)
        }}
        onFocus={() => {
          // On a phone the keyboard takes half the screen: lift the field to the top so the list has room.
          const box = wrapper.current?.getBoundingClientRect()
          if (box && window.matchMedia?.('(pointer: coarse)').matches && box.top > window.innerHeight * 0.3) {
            wrapper.current!.scrollIntoView({ block: 'start' })
          }
        }}
        onKeyDown={onKeyDown}
        className="h-11 w-full scroll-mt-40 rounded-sm border border-rule bg-paper px-3 text-small md:scroll-mt-28 text-ink placeholder:text-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:opacity-70 sm:max-w-md lg:max-w-none"
      />
      <ul
        id={LIST_ID}
        role="listbox"
        aria-label="Municipalities that match"
        hidden={!expanded}
        style={{ maxHeight }}
        className="absolute inset-x-0 top-full z-30 mt-1 max-h-[22rem] overflow-y-auto rounded-sm border border-rule bg-paper py-1 shadow-lg sm:max-w-md lg:max-w-none"
      >
        {expanded &&
          results.map((r, i) => (
            <li
              key={r.href}
              id={optionId(i)}
              role="option"
              aria-selected={i === current}
              data-code={r.href}
              onMouseDown={(e) => e.preventDefault()}
              onMouseMove={() => i !== current && setActive(i)}
              onClick={() => choose(r)}
              className={`flex min-h-11 cursor-pointer flex-col justify-center border-l-4 px-3 py-1.5 ${i === current ? 'border-accent bg-subtle' : 'border-transparent'}`}
            >
              <span className="text-small text-ink">{r.title}</span>
              <span className="text-caption text-muted">{r.detail}</span>
            </li>
          ))}
      </ul>
      <p
        id="map-search-status"
        role="status"
        className={noMatch ? 'absolute inset-x-0 top-full z-30 mt-1 rounded-sm border border-rule bg-paper px-3 py-2 text-small text-ink shadow-lg sm:max-w-md lg:max-w-none' : 'sr-only'}
      >
        {noMatch ? `No municipality matches “${query.trim()}”. Try part of a name, or a code such as CPT.` : ''}
      </p>
    </div>
  )
}
