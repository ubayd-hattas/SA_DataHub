/**
 * The two 2026 election layers of the map (docs/plan-map.md, M8). Server only:
 * it reads the election dataset. The browser gets the result as one static
 * file, /map/elections.json, the first time a reader chooses an election
 * layer, so the page itself carries none of it.
 */
import { formatCount, formatDecimal, formatPercent } from '@/lib/format'
import { ELECTION_SOURCE, ELECTIONS_PATH, allMunicipalElections, partyFullName, partyLabel, prLeader, type MunicipalElection, type PartyVotes } from '@/lib/elections'
import { binBreaks, binIndex, buildBins } from '@/lib/map-layers'
import type { ElectionPayload } from '@/lib/map-explore'

export type ElectionRow = MunicipalElection & { code: string }

/** The categorical bins after the named parties (docs/DESIGN.md, Map colours). */
export const NAMED_PARTIES = 4
export const OTHER_BIN = NAMED_PARTIES
export const TIED_BIN = NAMED_PARTIES + 1

/**
 * What was read from the Municipal Demarcation Board's ArcGIS items on 29
 * November 2026: the 2026 item's summary, and the Shape__Area of all 213
 * features in its layer and in the layer this map draws. "Differ" means by
 * more than one part in a million. src/data/geo/map-index.json records the
 * same comparison, made the day before.
 */
export const BOUNDARIES_2026 = {
  url: 'https://www.arcgis.com/home/item.html?id=82c7a6d178454ddcb4dc1ef6bf2a4303',
  effective: '4 November 2026',
  differ: 115,
  differByOverOnePercent: 38,
  checked: '29 November 2026',
} as const

/** Short, because it sits above the map on a phone. */
export const BOUNDARY_NOTE =
  'Results are drawn by code on the older shapes the census layers use. The Municipal Demarcation Board\u2019s 2026 set ' +
  `(due, it says, from ${BOUNDARIES_2026.effective}) has the same 213 codes, but ${BOUNDARIES_2026.differ} recorded areas differ, ` +
  `${BOUNDARIES_2026.differByOverOnePercent} by over 1%. We have not checked which set the results follow.`

export const NOT_CONTROL = 'This is not who controls the council. No seats are shown.'

/** The four parties that come first in the most municipalities, in that order. Equal counts go by name. */
export function namedParties(rows: ElectionRow[]): { party: string; count: number }[] {
  const counts = new Map<string, number>()
  for (const e of rows) {
    const leader = prLeader(e)
    if (leader) counts.set(leader.party, (counts.get(leader.party) ?? 0) + 1)
  }
  return [...counts]
    .map(([party, count]) => ({ party, count }))
    .sort((a, b) => b.count - a.count || (a.party < b.party ? -1 : 1))
    .slice(0, NAMED_PARTIES)
}

const parties = (e: ElectionRow): PartyVotes[] => e.prVotes.filter((p) => p.party !== 'Other parties')

const list = (names: string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`)

/** What one place says on the party layer. The leader is prLeader's; a tie has no leader and no runner-up. */
export function leaderWords(e: ElectionRow) {
  const leader = prLeader(e)
  if (leader) {
    const second = parties(e)[1]
    return {
      cell: partyLabel(leader.party),
      note: formatPercent(leader.pct),
      value: partyFullName(leader.party),
      share: formatPercent(leader.pct),
      votes: formatCount(leader.votes),
      runnerUp: second ? `${partyFullName(second.party)}, ${formatPercent(second.pct)}` : 'No other party',
    }
  }
  const level = parties(e).filter((p) => p.votes === parties(e)[0].votes)
  return {
    cell: 'Tied',
    note: `${list(level.map((p) => partyLabel(p.party)))}, ${formatPercent(level[0].pct)} each`,
    value: `Tied: ${list(level.map((p) => partyFullName(p.party)))}`,
    share: `${formatPercent(level[0].pct)} each`,
    votes: `${formatCount(level[0].votes)} each`,
    runnerUp: 'None: the top parties are level',
  }
}

/** Both layers, with every list in the order of the sorted codes. */
export function electionPayload(input: ElectionRow[] = allMunicipalElections()): ElectionPayload {
  const rows = [...input].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))
  const turnout = rows.map((e) => Number(e.turnoutPct.toFixed(1)))
  const turnoutBins = buildBins(turnout, binBreaks(turnout, 'seq', 1), 'seq', '%', 0)
  const breaks = turnoutBins.slice(1).map((b) => b.from!)
  const named = namedParties(rows)
  if (named.length !== NAMED_PARTIES) throw new Error(`Fewer than ${NAMED_PARTIES} parties come first anywhere`)
  const words = rows.map(leaderWords)
  const partyBins = rows.map((e) => {
    const leader = prLeader(e)
    if (!leader) return TIED_BIN
    const slot = named.findIndex((n) => n.party === leader.party)
    return slot < 0 ? OTHER_BIN : slot
  })
  // The last of the IEC file notes: the results were not checked against final declared results.
  const notFinal = ELECTION_SOURCE.notes[ELECTION_SOURCE.notes.length - 1]
  return {
    ids: rows.map((e) => e.code).join(','),
    source: {
      publisher: ELECTION_SOURCE.publisher,
      title: ELECTION_SOURCE.title,
      releasedOn: ELECTION_SOURCE.releasedOn,
      downloadedOn: ELECTION_SOURCE.downloadedOn,
      checkedOn: ELECTION_SOURCE.checkedOn,
    },
    resultsPath: ELECTIONS_PATH,
    boundaryNote: BOUNDARY_NOTE,
    boundaryUrl: BOUNDARIES_2026.url,
    boundaryChecked: BOUNDARIES_2026.checked,
    layers: [
      {
        id: 'turnout',
        kind: 'seq',
        label: 'Turnout in the 2026 local election',
        column: 'Turnout 2026',
        top: 'the highest turnout',
        measures: ELECTION_SOURCE.notes[0],
        caveat: notFinal,
        binLabels: turnoutBins.map((b) => b.label),
        bins: turnout.map((v) => binIndex(v, breaks)).join(''),
        values: turnout.map((v) => formatDecimal(v)),
        facts: [
          ['PR ballots cast, valid plus spoilt', rows.map((e) => formatCount(e.ballots.PR!.cast))],
          ['Registered voters', rows.map((e) => formatCount(e.registeredVoters))],
        ],
      },
      {
        id: 'pr-leader',
        kind: 'cat',
        label: 'Party with the most PR votes, 2026',
        column: 'Most PR votes, and share',
        top: '',
        measures:
          'The party with the most valid votes on the PR (party list) ballot in the 2026 local government election. ' +
          'The four parties that come first in the most municipalities have a colour each, in that order. ' +
          'These are not party colours, and no colour means good or bad.',
        caveat: `${NOT_CONTROL} ${notFinal}`,
        binLabels: [...named.map((n) => partyFullName(n.party)), 'Other: any other party', 'Tied for the most PR votes'],
        bins: partyBins.join(''),
        values: words.map((w) => w.cell),
        notes: words.map((w) => w.note),
        panel: words.map((w) => w.value),
        facts: [
          // Labels that read right for one party and for a tie ("Most PR votes: 5 000 each").
          ['Largest share of valid PR votes', words.map((w) => w.share)],
          ['Most PR votes', words.map((w) => w.votes)],
          ['Runner-up, share of valid PR votes', words.map((w) => w.runnerUp)],
          ['Turnout, from PR ballots cast', rows.map((e) => formatPercent(e.turnoutPct))],
        ],
      },
    ],
  }
}
