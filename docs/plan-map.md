# Plan: the SA Data Hub map

Approved by the owner on 28 November 2026. The merge rule is in `CLAUDE.md`.

## Context
Data-refresh work (fuel, CPI, MPC, O2, O5) is on hold. One focus now: an interactive map of the 213 municipalities that people can explore and play. It must be clear, easy to use, light on weak phones and a strong portfolio piece. It uses only data already in the repo. It replaces W1 and W4 from the December plan.

**Goal:** `/map` lets anyone explore census and 2026 election layers and play a short game.
**Done when:** the byte budgets pass as tests, the real-browser check passes at 375 px and 1280 px in light and dark, a Lighthouse mobile result is recorded, and the owner has tried it on a real phone.

## Owner's decisions
- Explore plus a game. No guided tour.
- Census layers, 2026 turnout, and the party with the most list (PR) votes.
- Agents merge every map PR once the gate passes.

## What existing maps teach
From pages read on 28 November 2026. The live tools were not used hands-on. The ONS map page returned only "Loading...".

| Source | Lesson | What we do |
|---|---|---|
| [Municipal Money](https://municipalmoney.gov.za/) | Search and map click as ways in. Its panels showed "Loading..." to a non-browser reader | Search, tap and keyboard. The page works as a table before any script runs |
| [Wazimap](https://wazimap.co.za/), [OpenUp](https://openup.org.za/blog/how-south-africas-population-has-changed-since-1996) | Links to places by code | Shareable `/map?layer=&place=` links |
| [ONS guidance](https://service-manual.ons.gov.uk/data-visualisation/chart-types/choropleth-maps) | About five classes, standardised measures | Five classes. No raw-count layer |
| [Datawrapper](https://www.datawrapper.de/academy/what-to-consider-when-creating-choropleth-maps) | Rates, not counts. Colour-safe palettes. Tiny areas need another route | Tested palettes, zoom, search and a table |

Our edge: every colour traces to a publisher, a table and a page. It is also light, works from the keyboard and has a game.

## Boundaries: the licence allows it
- Source: [MDB Local Municipalities 2021](https://dataportal-mdb-sa.opendata.arcgis.com/datasets/27bbdd5b041b4ba6b5707dfed5aa3923_0/about). On 28 November 2026 its codes matched all 213 site IDs exactly.
- The dataset's licence says public use is allowed, including in applications. The MDB must be credited. The data must not be sold or taken for commercial use, and a changed version must not be passed on as the MDB's.
- So: credit "Boundaries: Municipal Demarcation Board, simplified by SA Data Hub, not the MDB's original". Add `LICENSE-boundaries.md`, exclude the geometry from the MIT licence, offer no geometry download, and don't commit the raw file.
- A rough server-side simplification was 69 to 107 KB gzip. The target is 60 KB or less.
- **Two things to know.** The service layer is named `LocalMunicipalities2018_Final` although the item is titled 2021. M1 checks and records this. The site also invites sponsorship. The map stays free with no ads or sponsor mention, but whether donations count as "commercial use" is the owner's call. M1 drafts a short email to the MDB for the owner to send. It doesn't block the build.

## Design
**No map library.** A hand-run build script uses `mapshaper` (development only) to turn MDB shapes into compact SVG paths: an equal-area projection, simplification that keeps shared borders without gaps, whole-number coordinates, and province outlines. It writes:
- `src/data/geo/municipalities.svg`: the only copy of the shapes, imported so it gets a hashed, long-cached address (M1 confirms this works).
- `src/data/geo/map-index.json`: province boxes, label points, on-screen sizes and neighbours.

**Page** (`src/app/map/page.tsx`, server): heading, a small province-outline preview, a real 213-row table, sources and credits. The full shapes stay out of the HTML, so they aren't sent twice.

**Map** (`MapExplorer.tsx`, one client component): fetches the SVG once. A layer change only sets one attribute per shape and CSS does the colouring, so React never redraws 213 paths. Bins and ranks are worked out at build time (`src/lib/map-layers.ts`, reusing `rankAmong`, `censusPage`, `percentChange`, `MunicipalElection` and `src/lib/format.ts`).

**On a phone**
- No hover. Tap selects and opens a panel below the map: value, rank, province, source and a profile link.
- A tap that moves (a scroll) selects nothing.
- Tapping a target too small to hit zooms to its province. There is also a Gauteng button.
- One finger scrolls the page at national view. Pan and pinch work only when zoomed, with "Back to South Africa" always visible.
- Zoom animates cheaply, then redraws sharp. No animation if reduced motion is set.

**Access:** a search box with suggestions; the map is one tab stop with arrow keys moving to neighbours; Enter opens the profile and Escape zooms out; selections are announced; a native layer menu; the table. Colour is never the only signal: the legend has words and counts, and values are text.

**Look:** existing design tokens and editorial components (`docs/DESIGN.md`), light and dark. New colour ramps are tested for contrast and the common kinds of colour blindness.

### Layers (10)
- **Census, from the four checked tables:** population change 2011 to 2022, people per household, aged 15 to 34, aged 60 and over, formal dwellings, flush toilets, water from a scheme, electricity for cooking.
- **Election:** turnout, with the IEC file caveats. "Party with the most PR votes. This is not council control. No seats shown."
- **Choices:** parties get a neutral palette, not party colours; the top four are named, then "Other" and "Tied". No good or bad colouring.
- **Left out:** density and area (untraced in the data), transfers, the yearly growth rate, and a raw population layer (counts mislead on maps; the number is in the panel). No undercount figure is quoted. The panel links to methodology.

### Game (downloads only when opened)
- **Find it:** 10 places a day, the same for everyone. Exact scores 2, a neighbour scores 1. Small places are asked with their province already zoomed, including all of Gauteng.
- **Higher or lower:** 10 pairs on one layer, never with equal printed values. Sources shown after each answer.
- **Share:** a text score and link, using the phone's share menu or copy. Nothing is stored or sent.

### Budgets (compressed)
| Item | Limit |
|---|---|
| Shapes SVG | 60 KB |
| `/map` HTML including page data | 45 KB |
| Map's own JavaScript | 15 KB |
| Game, loaded on demand | 10 KB |
| Layer change, 6x slowed processor | Target 16 ms. Fail above 125 ms, at 375 and 1280 px. On 29 November 2026 the owner moved this from 50 to 100 ms, after measurements showed the page missed 50 ms even with no map, and then to 125 ms. The 125 ms line was chosen after seeing the results of one speed pass (97 to 112 ms in three passes); medians before the pass were 113 to 170 ms |
| Lighthouse mobile | Accessibility 100. Performance target 90, fail below 85 |

If a budget can't be met, the worker stops and reports. It does not raise the limit.

## Files
| File | Change |
|---|---|
| `docs/plan-map.md`, `CLAUDE.md`, `docs/plan-2026-12.md` | Task table, merge rule, map rules; mark W1 and W4 as replaced |
| `scripts/geo/build_map.mjs`, `src/data/geo/*`, `LICENSE-boundaries.md`, `LICENSE` | Boundary build and licence |
| `src/lib/map-layers.ts` | Layers, bins, sources |
| `src/app/globals.css` | Map colour tokens |
| `src/app/map/page.tsx`, `MapExplorer.tsx`, small helpers in `src/lib/map-*.ts` | Page and interaction |
| `src/components/map/` | Panel, legend, search, game |
| `scripts/map/check.mjs` | Real-browser check in the installed Edge |
| Navigation, home, sitemap, search index, `llms.txt`, `/how-it-works` | Launch links and the engineering write-up |

## Tasks
Each task is one PR with small commits. The agent that re-runs M1 also looks at the rendered picture. Every code PR also passes typecheck, lint, tests, validate and build. "Check" means the script from M5.

| ID | Task | After | Model | Done-test |
|---|---|---|---|---|
| M0 | Plan file and rules | none | main | Checks pass, no reviewer blocker |
| M1 | Boundary build, licence files, MDB email draft | M0 | opus | `map-geo.test.ts`: path IDs equal the 213 dataset IDs; neighbours are symmetric; 60 KB limit; removed parts (such as far offshore islands) are listed; no raw file tracked. A rendered picture is checked by eye for gaps |
| M2 | Census layers, bins, ranks | M0 | sonnet | All 213 have a value, table and page per layer; untraced fields never referenced; equal printed values share a bin; empty bins fail; each layer carries its source, release date and checked date |
| M3 | Colour ramps and the neutral party palette, including "Other" and "Tied" | M2 | sonnet | Contrast and colour-blindness tests pass in both themes for every ramp and the party palette |
| M4 | Server page: preview, table, sources, `noindex`, not linked | M1, M3 | sonnet | 213 rows; each source shows its release date and checked date; no shape paths in HTML; HTML budget; axe passes |
| M5 | Draw, recolour, tap, panel, legend, shareable links, and the browser check script | M4 | opus | jsdom tests; Check at 375 and 1280 px in both themes with screenshots, no console errors, layer-change time recorded; JavaScript budget; the panel shows the source with both dates |
| M6 | Province zoom, small targets, pan and pinch | M5 | opus | Tests for the zoom rules; Check drives touch input: scrolling doesn't select, tapping Gauteng zooms |
| M7 | Search and keyboard | M6 | opus | Check completes find, select and open profile by keyboard only; axe passes |
| M8 | Election layers | M5 | sonnet | Ties and "Other" correct; caveat text and IEC dates present; 10 places match the existing election data; the panel shows the source with both dates |
| M9 | Game | M7, M8 | opus | Same date gives the same rounds; targets obey the size rule; no equal pairs; budget; no storage or network calls; Check plays one full round of each; each answer shows its source with both dates |
| M10 | Performance pass and write-up (`docs/case-study/map.md`, `/how-it-works`) | M9 | opus | All budgets pass; Lighthouse run on the live, unlinked `/map` and recorded with real numbers |
| M11 | **Owner:** 10 minutes on a real phone | M10 | you | You say it's good, or list what isn't |
| M12 | Launch: remove `noindex`, link from menu, home, sitemap, search and `llms.txt`; add an `/updates` entry | M11 | sonnet | Navigation, sitemap and SEO tests; live `/map` has no `noindex` and is in `sitemap.xml` |

**Why M11 comes before M12:** all code can merge without you, but the page stays unlinked and unindexed until a real phone has run it. Emulation can't prove touch or speed on real hardware. The loop stops there and gives you a short checklist: scroll past the map, tap Gauteng, pinch, change layers, play a round, try dark mode.

## Running it with loop and conduct
1. M0 is done first and merged.
2. Then run `/loop /conduct docs/plan-map.md local 1`.
3. **Workers:** `claude --bg` has not started workers on this laptop before, and `claude agents --json` hung on 27 November. The conductor therefore uses worker subagents in separate git worktrees, one at a time, with the model in each row. A different agent re-runs the done-test and reviews.
4. Each worker reads `CLAUDE.md`, `docs/plan-map.md` and `docs/agent-lessons.md`. Lessons are added after each task.
5. Two failed gates on one task stops it for you. A failed deploy stops all merging.

All packages are free.

## Tests and verification
- New unit tests for the geometry, layers, colours, page, interaction, game and budgets. `/map` joins the accessibility and bundle tests.
- `scripts/map/check.mjs` uses `playwright-core` with the installed Edge, so there is no browser download. It covers real layout, touch, themes, screenshots and timing. This covers the 375 px and dark-mode checks that the December run missed. It runs locally, not in CI.
- New development packages: `mapshaper` and `playwright-core`. Nothing new ships to visitors.

## Risks
- **The size budget may not hold** once borders look right. M1 proves it before anything is built on it.
- **Boundary vintage:** census figures use 2021 boundaries. The layer's 2018 name, and whether 2026 election boundaries differ, are unverified. M1 records what it finds, and the page states which boundaries it draws.
- **Election results** are not final declared results. The caveat shows with both election layers.
- **Weak phones:** an emulated test is only a proxy, hence M11.
- **Production:** merges deploy automatically. Until M12 the page is unlinked and unindexed. M12 can be reverted in one commit.
- Nothing destructive: no data changes, history rewrites or deleted URLs.

## Out of scope
Data refreshes, guided tour, ward-level map, street basemap, "use my location", embeds, geometry downloads or API, offline mode, fixing the two inconsistent undercount sentences elsewhere on the site (noted for later), the methodology page's World Bank listing (still worth a check), and the other open PRs.
