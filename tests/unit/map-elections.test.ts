// @vitest-environment jsdom
/**
 * The map's two election layers (docs/plan-map.md, M8). What each place should
 * show is worked out here from elections-2026.json itself, from the raw vote
 * counts, not with the code under test.
 */
import { describe, it, expect, afterEach, vi } from 'vitest'
import { act, createElement, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import MapPage from '@/app/map/page'
import { MapExplorer } from '@/app/map/MapExplorer'
import { GET } from '@/app/map/elections.json/route'
import { MapLegend } from '@/components/map/MapLegend'
import { MapPanel, announcement } from '@/components/map/MapPanel'
import { getAllMunicipalities } from '@/data/mock'
import { partyFullName, type MunicipalElection } from '@/lib/elections'
import { ELECTION_OPTIONS, findLayer, layerFromParam, legendRows, placeFacts, unpack, unpackElections } from '@/lib/map-explore'
import { censusLayers, toClientData } from '@/lib/map-layers'
import { BOUNDARIES_2026, OTHER_BIN, TIED_BIN, electionPayload, leaderWords, namedParties, type ElectionRow } from '@/lib/map-elections'
import { mapCompass, mapProvinces } from '@/lib/map-provinces'
import mapIndex from '@/data/geo/map-index.json'

vi.mock('next/link', () => ({
  default: ({ href, children, prefetch: _prefetch, ...rest }: { href: string; children: ReactNode; prefetch?: boolean }) =>
    createElement('a', { href, ...rest }, children),
}))

// ─── The data, read and worked out without the code under test ──────────────

const FILE = JSON.parse(readFileSync(join(process.cwd(), 'src/data/datasets/elections-2026.json'), 'utf8')) as {
  _meta: { source: string; publication: string; last_verified: string; generated_to: string; notes: string[] }
  municipalities: Record<string, MunicipalElection>
}
const RAW = Object.entries(FILE.municipalities).map(([code, e]) => ({ code, ...e }))

/** One decimal, as the site prints it, from the file's own two-decimal figure. */
const one = (v: number) => v.toFixed(1)

/** The named parties with the most PR votes in a place: one, or more than one when they are level. */
function top(e: MunicipalElection) {
  const parties = e.prVotes.filter((p) => p.party !== 'Other parties')
  const most = Math.max(...parties.map((p) => p.votes))
  return { leaders: parties.filter((p) => p.votes === most), parties }
}

const SHORT: Record<string, string> = {
  'AFRICAN NATIONAL CONGRESS': 'ANC',
  'DEMOCRATIC ALLIANCE': 'DA',
  'UMKHONTO WESIZWE PARTY': 'MK Party',
  'INKATHA FREEDOM PARTY': 'IFP',
  'ECONOMIC FREEDOM FIGHTERS': 'EFF',
  'PATRIOTIC ALLIANCE': 'Patriotic Alliance',
  ACTIONSA: 'ActionSA',
}
const BIG_FOUR = ['AFRICAN NATIONAL CONGRESS', 'DEMOCRATIC ALLIANCE', 'UMKHONTO WESIZWE PARTY', 'INKATHA FREEDOM PARTY']

const packed = toClientData(censusLayers())
const data = unpack(packed)
const payload = electionPayload()
const [turnout, leader] = unpackElections(payload, data.ids)
const names = new Map(getAllMunicipalities().map((m) => [m.id, { name: m.name, province: m.provinceName }]))
const text = (el: Element | null) => el!.textContent!.replace(/\s+/g, ' ').trim()
const spaced = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, '\u00a0')

/** Ten places: three metros, the highest and lowest turnout, each named party and two "Other" places. */
const byTurnout = [...RAW].sort((a, b) => a.turnoutPct - b.turnoutPct)
const firstLedBy = (party: string, skip: string[]) => RAW.find((e) => top(e).leaders[0].party === party && !skip.includes(e.code))!.code
const SAMPLE = (() => {
  const codes = ['CPT', 'JHB', 'ETH', byTurnout[0].code, byTurnout[byTurnout.length - 1].code]
  for (const party of BIG_FOUR.slice(2)) codes.push(firstLedBy(party, codes))
  for (const e of RAW) if (codes.length < 10 && !BIG_FOUR.includes(top(e).leaders[0].party) && !codes.includes(e.code)) codes.push(e.code)
  return codes
})()

// ─── The rules ──────────────────────────────────────────────────────────────

describe('the party layer', () => {
  it('names the four parties that come first in the most municipalities, counted from the file', () => {
    const counts = new Map<string, number>()
    for (const e of RAW) if (top(e).leaders.length === 1) counts.set(top(e).leaders[0].party, (counts.get(top(e).leaders[0].party) ?? 0) + 1)
    const order = [...counts].sort((a, b) => b[1] - a[1])
    expect(order.slice(0, 4)).toEqual([
      [BIG_FOUR[0], 131],
      [BIG_FOUR[1], 36],
      [BIG_FOUR[2], 22],
      [BIG_FOUR[3], 19],
    ])
    // No tie in counts at the boundary between the fourth party and "Other".
    expect(order[3][1]).toBeGreaterThan(order[4][1])
    expect(namedParties(RAW).map((n) => [n.party, n.count])).toEqual(order.slice(0, 4))
    expect(leader.binLabels).toEqual([
      'African National Congress (ANC)',
      'Democratic Alliance (DA)',
      'Umkhonto Wesizwe Party (MK Party)',
      'Inkatha Freedom Party (IFP)',
      'Other: any other party',
      'Tied for the most PR votes',
    ])
  })

  it('puts every place in its class: a named party, "Other" or "Tied"', () => {
    data.ids.forEach((code, i) => {
      const { leaders } = top(FILE.municipalities[code])
      const slot = BIG_FOUR.indexOf(leaders[0].party)
      const expected = leaders.length > 1 ? TIED_BIN : slot < 0 ? OTHER_BIN : slot
      expect(Number(leader.bins[i]), code).toBe(expected)
    })
    expect(leader.counts).toEqual([131, 36, 22, 19, 5, 0])
  })

  it('has no tied municipality in the real data, and says "Tied" for a made-up one', () => {
    expect(RAW.filter((e) => top(e).leaders.length > 1).map((e) => e.code)).toEqual([])
    const made: ElectionRow[] = RAW.map((e) => {
      if (e.code !== 'CPT') return e
      const [a, b, ...rest] = e.prVotes
      return { ...e, prVotes: [{ ...a, votes: 5000, pct: 40 }, { ...b, votes: 5000, pct: 40 }, ...rest.map((p) => ({ ...p, votes: 10 }))] }
    })
    const [a, b] = made.find((e) => e.code === 'CPT')!.prVotes
    const words = leaderWords(made.find((e) => e.code === 'CPT')!)
    expect(words.cell).toBe('Tied')
    expect(words.value).toBe(`Tied: ${partyFullName(a.party)} and ${partyFullName(b.party)}`)
    expect(words.share).toBe('40.0% each')
    expect(words.votes).toBe('5\u00a0000 each')
    expect(words.runnerUp).toBe('None: the top parties are level')
    const tied = unpackElections(electionPayload(made), data.ids)[1]
    const i = data.index.get('CPT')!
    expect(Number(tied.bins[i])).toBe(TIED_BIN)
    expect(tied.counts[TIED_BIN]).toBe(1)
    expect(tied.counts.reduce((x, y) => x + y, 0)).toBe(213)
    expect(tied.values[i]).toBe('Tied')
    // The panel's labels fit two parties as well as one: no "Its share ... each".
    const facts = placeFacts(data, tied, 'CPT')!
    expect(facts.more.slice(0, 2)).toEqual([
      ['Largest share of valid PR votes', '40.0% each'],
      ['Most PR votes', '5 000 each'],
    ])
    for (const [label] of facts.more) expect(label).not.toMatch(/\b(its|it)\b/i)
  })

  it('does not call three level parties a leader and two followers', () => {
    const e = RAW.find((r) => r.code === 'JHB')!
    const level = { ...e, prVotes: e.prVotes.map((p, i) => (i < 3 ? { ...p, votes: 900, pct: 30 } : { ...p, votes: 1 })) }
    expect(leaderWords(level).note).toMatch(/^.+, .+ and .+, 30\.0% each$/)
  })

  it('has no ranks', () => {
    expect(leader.ranks).toEqual([])
    expect(placeFacts(data, leader, 'CPT')!.rank).toBe('')
  })

  it('writes full party names, with a short form only where the site already has one', () => {
    expect(partyFullName('SERVICE DELIVERY PARTY')).toBe('Service Delivery Party')
    expect(partyFullName('ACTIONSA')).toBe('ActionSA')
    expect(partyFullName('INDEPENDENT CIVIC ORGANISATION OF SOUTH AFRICA')).toBe('Independent Civic Organisation of South Africa')
  })
})

describe('both election layers', () => {
  it('are in the menu under the labels their data carries, and open from a link', () => {
    expect(ELECTION_OPTIONS).toEqual(payload.layers.map(({ id, label }) => ({ id, label })))
    expect(layerFromParam('turnout', data)).toBe('turnout')
    expect(layerFromParam('pr-leader', data)).toBe('pr-leader')
  })

  it('have legend counts that add up to 213, with a word label for every class', () => {
    for (const layer of [turnout, leader]) {
      expect(legendRows(layer).reduce((sum, r) => sum + r.count, 0), layer.id).toBe(213)
      const legend = new DOMParser().parseFromString(renderToStaticMarkup(createElement(MapLegend, { layer })), 'text/html')
      expect([...legend.querySelectorAll('[data-count]')].reduce((sum, td) => sum + Number(td.textContent), 0)).toBe(213)
      expect([...legend.querySelectorAll('tbody tr')].map((tr) => text(tr.querySelector('td')))).toEqual(layer.binLabels)
    }
  })

  it('hatch the "Tied" swatch', () => {
    expect(renderToStaticMarkup(createElement(MapLegend, { layer: leader }))).toContain('repeating-linear-gradient')
  })

  it('give the caveats as the IEC file notes say them, and say this is not council control', () => {
    const [turnoutNote] = FILE._meta.notes
    const finalNote = FILE._meta.notes[FILE._meta.notes.length - 1]
    expect(turnoutNote).toContain('Turnout is votes cast on the PR ballot (valid plus spoilt) as a share of registered voters')
    expect(turnoutNote).toContain('the two can differ slightly')
    expect(finalNote).toContain('not checked against final declared results')
    const turnoutLegend = renderToStaticMarkup(createElement(MapLegend, { layer: turnout }))
    expect(turnoutLegend).toContain(turnoutNote.replace(/'/g, '&#x27;'))
    expect(turnoutLegend).toContain(finalNote)
    const leaderLegend = renderToStaticMarkup(createElement(MapLegend, { layer: leader }))
    expect(leaderLegend).toContain('This is not who controls the council. No seats are shown.')
    expect(leaderLegend).toContain(finalNote)
  })

  it('state about the 2026 boundaries only what was recorded, and not that the election used them', () => {
    const recorded = mapIndex.source.vintage.verified.join(' ')
    expect(recorded).toContain(`${BOUNDARIES_2026.differ} of the 213 Shape__Area values differ`)
    expect(recorded).toContain(`${BOUNDARIES_2026.differByOverOnePercent} by over 1%`)
    expect(BOUNDARIES_2026.url).toContain('82c7a6d1')
    expect(payload.boundaryNote).toContain('(due, it says, from 4 November 2026)')
    expect(payload.boundaryNote).toContain('We have not checked which set the results follow.')
    expect(payload.boundaryNote).not.toMatch(/election (used|uses)/)
    expect(payload.boundaryChecked).toBe('29 November 2026')
    // Short, because it sits above the map on a phone (318 characters before M10).
    expect(payload.boundaryNote.length).toBeLessThan(290)
  })

  it('are served as one static file that is not indexed', async () => {
    const response = GET()
    expect(response.headers.get('x-robots-tag')).toBe('noindex')
    expect(await response.json()).toEqual(JSON.parse(JSON.stringify(payload)))
  })

  it('refuse a file whose places are not the page’s', () => {
    expect(() => unpackElections({ ...payload, ids: payload.ids.replace('CPT', 'XXX') }, data.ids)).toThrow(/does not match/)
  })

  it.each(SAMPLE)('match the election file for %s', (code) => {
    expect(SAMPLE).toHaveLength(10)
    const e = FILE.municipalities[code]
    const cast = e.ballots.PR!.cast
    // From the raw counts.
    const turnoutHere = one(Math.round((cast / e.registeredVoters) * 10000) / 100)
    const { leaders, parties } = top(e)
    const valid = e.ballots.PR!.valid
    const share = (votes: number) => `${one(Math.round((votes / valid) * 10000) / 100)}%`
    const second = parties.filter((p) => p !== leaders[0]).sort((a, b) => b.votes - a.votes)[0]

    const a = placeFacts(data, turnout, code)!
    expect(a.value).toBe(`${turnoutHere}%`)
    expect(a.more.map(([, v]) => v)).toEqual([spaced(cast), spaced(e.registeredVoters)])
    const higher = RAW.filter((r) => Number(one(r.turnoutPct)) > Number(turnoutHere)).length
    expect(a.rank.startsWith(`${higher + 1} of 213`)).toBe(true)

    const b = placeFacts(data, leader, code)!
    expect(b.value.toUpperCase()).toContain(leaders[0].party)
    const [shareShown, votesShown, runnerShown, turnoutShown] = b.more.map(([, v]) => v)
    expect(shareShown).toBe(share(leaders[0].votes))
    expect(votesShown).toBe(spaced(leaders[0].votes))
    expect(runnerShown.toUpperCase()).toContain(second.party)
    expect(runnerShown.endsWith(`, ${share(second.votes)}`)).toBe(true)
    expect(turnoutShown).toBe(`${turnoutHere}%`)
    const cell = leader.values[data.index.get(code)!]
    if (SHORT[leaders[0].party]) expect(cell).toBe(SHORT[leaders[0].party])
    else expect(cell.toUpperCase()).toBe(leaders[0].party)
  })

  it('show in the panel the source with both dates, the caveat and both links, and no census words', () => {
    for (const layer of [turnout, leader]) {
      const place = { facts: placeFacts(data, layer, 'CPT')!, ...names.get('CPT')! }
      const panel = new DOMParser().parseFromString(
        renderToStaticMarkup(createElement(MapPanel, { layer, place, empty: '', onClear: () => {} })),
        'text/html',
      )
      const source = panel.querySelector('[data-fact="source"]')!
      expect(text(source)).toBe(
        `Source: ${FILE._meta.source}, ${FILE._meta.publication}. Source released 7 November 2026. Checked on SA Data Hub 7 November 2026.`,
      )
      expect([...source.querySelectorAll('time')].map((t) => t.getAttribute('datetime') ?? t.getAttribute('dateTime'))).toEqual([
        FILE._meta.generated_to.slice(0, 10),
        FILE._meta.last_verified,
      ])
      expect(text(panel.querySelector('[data-fact="caveat"]'))).toContain('not checked against final declared results')
      expect(panel.querySelector('a[href="/municipalities/CPT"][data-profile]')).not.toBeNull()
      expect(panel.querySelector('a[href="/elections-2026"]')).not.toBeNull()
      expect(panel.body.textContent).not.toMatch(/census|People counted/i)
      expect(panel.querySelector('[data-fact="rank"]') === null).toBe(layer.id === 'pr-leader')
    }
    const spoken = announcement(leader, { facts: placeFacts(data, leader, 'CPT')!, ...names.get('CPT')! })
    expect(spoken).toContain('This is not who controls the council.')
    expect(spoken).not.toMatch(/rank|people counted/i)
  })

  it('are not in the server page: no election data in the HTML', () => {
    const html = renderToStaticMarkup(createElement(MapPage))
    // Words and figures that only the election file holds. Each is checked to be in the file, so none can pass by never existing.
    const sent = JSON.stringify(payload)
    const onlyInFile = [
      payload.boundaryNote,
      payload.layers[1].measures,
      ...payload.layers.flatMap((l) => [l.bins, ...l.facts.map(([label]) => label)]),
    ]
    for (const words of onlyInFile) {
      expect(sent).toContain(JSON.stringify(words).slice(1, -1))
      expect(html, words.slice(0, 60)).not.toContain(words)
    }
    expect(html).toContain('Without JavaScript this page shows one census measure only.')
  })
})

// ─── Through the real explorer ──────────────────────────────────────────────

describe('the explorer on the election layers', () => {
  const SVG = readFileSync(join(process.cwd(), 'src/data/geo/municipalities.svg'), 'utf8')
  let root: Root | null = null
  let electionResponses: (() => Response)[] = []
  const fetched: string[] = []
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      fetched.push(url)
      if (url !== '/map/elections.json') return new Response(SVG, { status: 200 })
      return electionResponses.shift()?.() ?? new Response(JSON.stringify(payload), { status: 200 })
    }),
  )

  afterEach(() => {
    act(() => root?.unmount())
    root = null
    electionResponses = []
    fetched.length = 0
    document.body.innerHTML = ''
    window.history.replaceState(null, '', '/map')
  })

  const wait = (ms = 80) => act(async () => new Promise((r) => setTimeout(r, ms)))

  /** The server page, with the live explorer in place of its own server copy. */
  async function mount(search = '') {
    window.history.replaceState(null, '', `/map${search}`)
    document.body.innerHTML = renderToStaticMarkup(createElement(MapPage))
    const slot = document.createElement('div')
    document.body.prepend(slot)
    document.getElementById('map-layer')!.closest('.mb-10')!.remove()
    root = createRoot(slot)
    await act(async () => {
      root!.render(
        createElement(MapExplorer, {
          data: packed,
          shapesUrl: '/shapes.svg',
          electionsUrl: '/map/elections.json',
          viewBox: '-4 -4 1008 879',
          provinces: mapProvinces(),
          compass: mapCompass(data.ids),
          tableId: 'map-table',
          preview: null,
        }),
      )
    })
    await wait()
    await wait()
    return slot
  }

  async function choose(slot: Element, id: string) {
    const select = slot.querySelector('select')!
    await act(async () => {
      select.value = id
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
    await wait()
    await wait()
  }

  const sourceShown = () => ({
    census: !document.querySelector<HTMLElement>('[data-map-source="census"]')!.hidden,
    election: !document.querySelector<HTMLElement>('[data-map-source="election"]')!.hidden,
  })
  const rows = () => [...document.querySelectorAll<HTMLTableRowElement>('#map-table tbody tr')]

  it('fetches the election file only when an election layer is chosen, and only once', async () => {
    const slot = await mount()
    await choose(slot, 'pop-change')
    expect(fetched.filter((u) => u.endsWith('.json'))).toEqual([])
    await choose(slot, 'turnout')
    await choose(slot, 'pr-leader')
    await choose(slot, 'turnout')
    expect(fetched.filter((u) => u.endsWith('.json'))).toEqual(['/map/elections.json'])
  })

  it('changes the source under the table from census to election and back', async () => {
    const slot = await mount()
    expect(sourceShown()).toEqual({ census: true, election: false })
    const serverLocation = document.querySelector('[data-map-text="location"]')!.textContent

    await choose(slot, 'turnout')
    expect(sourceShown()).toEqual({ census: false, election: true })
    const election = document.querySelector('[data-map-source="election"]')!
    expect(text(election)).toContain(`Source: ${FILE._meta.source}, ${FILE._meta.publication}.`)
    expect(text(election)).toContain('Source released 7 November 2026.')
    expect(text(election)).toContain('Checked on SA Data Hub 7 November 2026.')
    expect(text(election)).toContain(FILE._meta.notes[0])
    expect(election.querySelector('a[href="/elections-2026"]')).not.toBeNull()

    await choose(slot, 'pr-leader')
    expect(sourceShown()).toEqual({ census: false, election: true })

    await choose(slot, 'pop-change')
    expect(sourceShown()).toEqual({ census: true, election: false })
    const popLocation = document.querySelector('[data-map-text="location"]')!.textContent
    expect(popLocation).toContain('table "Person indicators per municipality"')
    await choose(slot, 'formal-dwelling')
    expect(document.querySelector('[data-map-text="location"]')!.textContent).toBe(serverLocation)
  })

  it('ranks the table for turnout, and drops the rank column for the party layer', async () => {
    const slot = await mount()
    await choose(slot, 'turnout')
    expect(rows()[0].dataset.id).toBe(byTurnout[byTurnout.length - 1].code)
    expect(rows()[0].querySelector('[data-cell="value"]')!.textContent).toBe(`${one(byTurnout[byTurnout.length - 1].turnoutPct)}%`)
    expect(document.querySelector('[data-map-text="rank-note"]')!.textContent).toMatch(/^Rank 1 is the highest turnout\. Results are as the IEC/)

    await choose(slot, 'pr-leader')
    const header = document.querySelector<HTMLElement>('#map-table thead th')!
    expect(header.hidden).toBe(true)
    expect(rows().every((r) => r.querySelector<HTMLElement>('[data-cell="rank"]')!.hidden)).toBe(true)
    const shown = rows().map((r) => r.querySelector('th')!.textContent!)
    expect(shown).toEqual([...shown].sort((a, b) => a.localeCompare(b, 'en')))
    expect(document.querySelector('[data-map-text="column"]')!.textContent).toBe('Most PR votes, and share')
    expect(text(document.querySelector('#rank-note'))).toContain('No ranks: the rows are in order of name. This is not who controls the council. No seats are shown.')
    expect(document.querySelector<HTMLElement>('#rank-note [data-map-ranked]')!.hidden).toBe(true)
    expect(document.querySelector('#map-table caption')!.textContent).toBe('Party with the most PR votes, 2026: all 213 municipalities, in order of name')
    // The sample places in the table, against the file.
    for (const code of SAMPLE) {
      const { leaders } = top(FILE.municipalities[code])
      const cell = document.querySelector(`#map-table tr[data-id="${code}"] [data-cell="value"]`)!
      expect(cell.firstChild!.textContent!.toUpperCase(), code).toBe((SHORT[leaders[0].party] ?? leaders[0].party).toUpperCase())
      expect(cell.querySelector('span')!.textContent, code).toBe(`${one(leaders[0].pct)}%`)
    }

    await choose(slot, 'age-60-plus')
    expect(header.hidden).toBe(false)
    expect(rows()[0].querySelector<HTMLElement>('[data-cell="rank"]')!.hidden).toBe(false)
    expect(rows()[0].querySelector('[data-cell="rank"]')!.firstChild!.textContent).toBe('1')
    expect(rows()[0].querySelector('[data-cell="value"]')!.querySelector('span')).toBeNull()
    expect(rows()[0].querySelector('[data-cell="value"]')!.classList.contains('whitespace-nowrap')).toBe(true)
  })

  it('colours 213 shapes and shows the note, the legend and the panel for a shared link', async () => {
    const slot = await mount('?layer=turnout&place=cpt')
    expect(slot.querySelector('select')!.value).toBe('turnout')
    const map = slot.querySelector('[data-map-root]')!
    expect(map.getAttribute('data-layer')).toBe('turnout')
    expect([...map.querySelectorAll('g[data-b]')].map((g) => g.getAttribute('data-b')).join('')).toBe(turnout.bins)
    expect(slot.querySelector('[data-legend]')!.getAttribute('data-legend')).toBe('turnout')
    expect(slot.querySelector('[data-panel]')!.getAttribute('data-panel')).toBe('CPT')
    expect(slot.querySelector('[data-fact="value"]')!.textContent).toBe(`${one(FILE.municipalities.CPT.turnoutPct)}%`)
    expect(text(slot.querySelector('[data-boundary-note]'))).toContain('115 recorded areas differ, 38 by over 1%')
    expect(window.location.search).toContain('layer=turnout')

    await choose(slot, 'pr-leader')
    expect(map.getAttribute('data-ramp')).toBe('cat')
    expect([...map.querySelectorAll('g[data-b]')].map((g) => g.getAttribute('data-b')).join('')).toBe(leader.bins)
    expect(text(slot.querySelector('[data-boundary-note]'))).toMatch(/^Not council control\. No seats shown\./)
    expect(window.location.search).toBe('?layer=pr-leader&place=CPT')

    await choose(slot, 'formal-dwelling')
    expect(slot.querySelector('[data-boundary-note]')).toBeNull()
  })

  it('says it is loading, keeps the census map, and recovers from a failure', async () => {
    let release = () => {}
    const slot = await mount()
    await choose(slot, 'pop-change')
    vi.mocked(fetch).mockImplementationOnce(() => new Promise((done) => (release = () => done(new Response('no', { status: 500 })))))
    await choose(slot, 'turnout')
    expect(text(slot.querySelector('[data-elections="loading"]'))).toBe(
      'Loading the 2026 election results. The map still shows: Population change, 2011 to 2022.',
    )
    expect(slot.querySelector('[data-map-root]')!.getAttribute('data-layer')).toBe('pop-change')
    expect(slot.querySelector('[data-boundary-note]')).toBeNull()
    expect(window.location.search).toBe('?layer=turnout')

    await act(async () => release())
    await wait()
    const failed = slot.querySelector('[data-elections="error"]')!
    expect(text(failed)).toContain('The 2026 election results could not load.')
    expect(failed.querySelector('a[href="/elections-2026"]')).not.toBeNull()
    expect(slot.querySelector('[data-map-root]')!.getAttribute('data-layer')).toBe('pop-change')
    expect(sourceShown()).toEqual({ census: true, election: false })

    const retry = failed.querySelector('button')!
    retry.focus()
    await act(async () => retry.click())
    await wait()
    await wait()
    expect(slot.querySelector('[data-elections]')).toBeNull()
    expect(slot.querySelector('[data-map-root]')!.getAttribute('data-layer')).toBe('turnout')
    expect(document.activeElement).toBe(slot.querySelector('select'))
  })

  it('tries again when a layer is chosen after a failure', async () => {
    electionResponses = [() => new Response('{}', { status: 200 })] // not the election file
    const slot = await mount('?layer=turnout')
    expect(slot.querySelector('[data-elections="error"]')).not.toBeNull()
    expect(slot.querySelector('[data-map-root]')!.getAttribute('data-layer')).toBe('formal-dwelling')
    await choose(slot, 'pr-leader')
    expect(slot.querySelector('[data-elections]')).toBeNull()
    expect(slot.querySelector('[data-map-root]')!.getAttribute('data-layer')).toBe('pr-leader')
  })

  it('still finds, arrows to and opens a place on an election layer', async () => {
    const slot = await mount('?layer=pr-leader&place=CPT')
    const map = slot.querySelector('[data-map-root]')!
    await act(async () => {
      map.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    })
    await wait()
    const code = slot.querySelector('[data-panel]')!.getAttribute('data-panel')!
    expect(code).not.toBe('CPT')
    expect(slot.querySelector('[data-fact="value"]')!.textContent).toBe(placeFacts(data, leader, code)!.value)
    expect(slot.querySelector(`a[data-profile][href="/municipalities/${code}"]`)).not.toBeNull()
    expect(findLayer(data, 'pr-leader').id).toBe('formal-dwelling') // election layers are never census layers
  })
})
