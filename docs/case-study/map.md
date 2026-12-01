# The /map page: an engineering case study

SA Data Hub's map at `/map` shows all 213 South African municipalities, colours them by one of ten measures, and has a short daily game. This page explains how it was built and what it does and does not prove. The numbers come from the repository, pull request records, and runs on the dates given.

**How it was built.** The map was built in tasks M0 to M10 (`docs/plan-map.md`) by AI agents in Claude Code, directed by the owner, with one pull request per task. Before a build task merged, the coordinating AI session re-ran its test and a reviewer agent that had not written the code reviewed it. The coordinating session also made some small fixes itself. An AI agent drafted the plan. The owner set the goal, made the product calls (the layers, the game, how pull requests are merged and both changes to the speed line), approved the plan and is the one who will try the map on a real phone (M11).

## Goals

- **Explore:** eight Census 2022 measures and two 2026 local election layers (turnout, and the party with the most list votes) for every municipality.
- **Play:** a short game, the same ten rounds for everyone each day.
- **Light on weak phones**, with written byte budgets that fail the build.
- **Usable without a mouse and without colour:** search, keyboard, a full table, and words for every colour.
- **Honest sources:** the map's figures show their publisher, release date and the date SA Data Hub checked them.

## Why no map library

The map is 213 fixed shapes that never need tiles, streets or a projection at run time. A map library would add tens of kilobytes of JavaScript to do work that can be done once, at build time. So the shapes are a plain SVG file, and the browser only changes attributes on it.

- `scripts/geo/build_map.mjs` (run by hand, with `mapshaper` as a development tool only) turns the Municipal Demarcation Board's shapes into an equal-area projection, simplifies them while keeping shared borders without gaps, rounds coordinates to whole numbers, and writes `src/data/geo/municipalities.svg` and an index of boxes, label points and neighbours.
- The page fetches the SVG once from a hashed, long-cached address. It is never in the HTML.
- A layer change sets two attributes on the map and one on a wrapper around each shape. CSS does the colouring, so React never redraws the 213 paths.
- Zoom is a change of the SVG's `viewBox`, with touch pan and pinch written for this map (`src/components/map/useMapZoom.ts`).

## Boundary honesty

- **Credit and licence.** The Board's dataset allows public use with credit, and not commercial use or passing off a changed version as theirs. The page says "Boundaries: Municipal Demarcation Board (producer and custodian), simplified by SA Data Hub, not the MDB's original". The shapes are excluded from the MIT licence (`LICENSE-boundaries.md`) and the raw download is not in git. The site offers no dataset download or API for the geometry, but the simplified files are public in the repository and are sent to browsers to draw the map. Whether a site that accepts donations counts as commercial use has not been confirmed with the Board.
- **Which boundaries.** The Board's item is titled 2021, but its service layer is named `LocalMunicipalities2018_Final`. The recorded areas of all 213 shapes match its separate 2019 layer to within one part in a billion. The page says this suggests 2018 or 2019 boundaries and that the Board has not confirmed it.
- **Election layers.** The Board's 2026 set has the same 213 codes, but 115 recorded areas differ, 38 by over 1%. The map places 2026 results by code on the older shapes and says that it has not checked which set the results follow.
- **What the party layer is not.** It shows the party with the most valid list (PR) votes. Next to it, the page says this is not council control and shows no seats, and that the results were not checked against final declared results.

## Byte budgets

Budgets are gzip sizes. A script run after `npm run build` (`scripts/map/check-page-budget.mjs`) fails local and CI builds if the HTML, entry JavaScript or game limit is broken; on Vercel it skips a check whose build file is not there. A unit test (`tests/unit/map-geo.test.ts`) holds the SVG limit. The plan says a byte budget is never raised to make a task pass. Measured on this branch, 1 December 2026:

| Item | Measured | Limit | Headroom |
|---|---|---|---|
| Shapes SVG | 29 138 B | 60 KB (61 440 B) | 32 302 B |
| `/map` HTML, including page data | 42 946 B | 45 KB (46 080 B) | 3 134 B |
| Map entry JavaScript (beyond the site layout) | 14 977 B | 15 KB (15 360 B) | 383 B |
| Game, loaded only when opened | 7 653 B | 10 KB (10 240 B) | 2 587 B |

The entry JavaScript is the tight one. What keeps the page and its code under:

- The election data (about 8 KB gzip) is a static file fetched the first time an election layer is chosen. Keeping it out of the page cost the HTML about 1.1 KB instead.
- The game is its own chunk, requested only when the reader presses "Play a game" or opens a `?game=` link. The budget script fails if the game lands in an entry chunk.
- The keyboard's "where does each arrow go" table is worked out on the server and sent as a short packed string.

## Speed: a target that was missed, and a line that moved

The plan's first line was "a layer change takes under 50 ms with the processor slowed six times", measured in headless Edge from the change event to the end of the frame that shows the new colours.

The first interactive version (M5) missed it badly: medians of 164 ms at 375 px and 120 ms at 1280 px on this laptop (an i7-8565U with little free memory). It already had two fixes in it, found by tracing: Chrome restyles a long `<path>`'s geometry whenever an attribute on it changes (80 to 100 ms for 213 shapes, against 20 to 30 ms on a wrapping `<g>`), and rewriting the table inside the interaction forced a reflow, so the table update was deferred.

The same page with the map removed was then measured. At 375 px it took 85 to 103 ms in one set of runs and 100 ms before the speed pass, so at that width 50 ms was out of reach even with no map. At 1280 px the figure without a map was lower (48 to 57 ms, and 57.5 ms before the pass). A canvas version was tried in a throwaway test. It was not clearly faster, and was much slower in most runs without a graphics chip, so the SVG stayed. The owner moved the fail line to 100 ms.

One speed pass followed. It made two changes:

- **The legend, panel and screen reader message now update one frame after the colours, and the table after them.** This takes them out of the timed window. **The 125 ms line therefore covers the map's colours only, not the whole update.**
- `content-visibility: auto` lets the browser skip the table's layout while it is off screen.

Other ideas (`contain`, filling the `<g>`, removing the hover and `vector-effect` rules) showed no effect in traces and were dropped. After the pass, three runs gave medians of 97 to 113 ms, still not reliably under 100. **After seeing those results, the owner moved the line to 125 ms.** Put plainly: the line was moved to fit what was measured, after an attempt to meet the old one. The target stays at 16 ms (one frame at 60 Hz) and is not met.

### How noisy the timings are

This laptop is a poor timing instrument. Single runs recorded across the map's pull requests range from 21 to 969 ms, and the check reports the median of nine runs with the spread. Passing medians have varied from about 40 to 124 ms. There have also been failures after the line was set:

- While the game was being built (M9), one full run had medians of 135 ms at 375 px and 249 and 186 ms at 1280 px, and a build of the previous version failed too in the same session. A later run of the same game code passed all eight timings.
- On 1 December 2026 a full run made while a video game was running on the laptop failed seven of eight timings (150 to 184 ms for most; the lowest failure was 134 ms).
- Two timing-only runs on the quiet laptop that day had every median under 125 ms, but both runs ended as failed because closing the browser took more than 30 seconds. No stray browser was left behind. The cause is not known.

**Final M10 run:** 1 December 2026, quiet laptop, full browser check (93 checks, none failed). Medians of nine at 6x. The colour column is what the 125 ms line tests; the other two show when the rest caught up.

| Width | Layer change | Map colours | Legend and panel | Table |
|---|---|---|---|---|
| 375 px | Census to census | 110 ms | 142 ms | 392 ms |
| 375 px | Zoomed to Gauteng | 102 ms | 183 ms | 693 ms |
| 375 px | Between the election layers | 108 ms | 142 ms | 730 ms |
| 375 px | Census to party layer | 100 ms | 136 ms | 384 ms |
| 1280 px | Census to census | 107 ms | 142 ms | 417 ms |
| 1280 px | Zoomed to Gauteng | 117 ms | 149 ms | 690 ms |
| 1280 px | Between the election layers | 106 ms | 137 ms | 674 ms |
| 1280 px | Census to party layer | 90 ms | 132 ms | 556 ms |

These are slowed-down lab figures. How the map feels on a real phone has not been measured.

## Accessibility decisions

- **A table backs up the map.** A real 213-row table sits below it, with every municipality's figure for the chosen layer. It is in the HTML before any script runs; without JavaScript it shows one census measure only. It does not hold everything in the panel, such as population counts or vote counts.
- **Colour is never the only signal.** The legend names each colour and counts its places, values are text, and "Tied" is hatched as well as coloured. The colour ramps are tested in both themes for contrast and under simulations of three kinds of colour blindness (CIEDE2000 under the Machado 2009 simulation, `tests/unit/map-colours.test.ts`).
- **Keyboard.** The map is one tab stop. The arrow keys move to the next place in that direction, chosen from places that share a border. A search box finds any place by name or code. Escape zooms out, Enter opens the profile.
- **Screen readers.** The shapes are hidden from assistive technology. Selections are announced in one polite live region. The map is a group, not an application, so a screen reader stays in its normal reading mode; the instructions say that the arrow keys may need focus mode, and that the search box and the table reach everything.
- **The game** never reads out the place under the keyboard marker, or Find it would become a word game. It says the province and which part of it instead. That makes Find it harder by ear than by eye. Higher or lower is designed to be fully playable either way. Neither claim has been tested with a screen reader.
- **Touch.** A tap that moves is a scroll and selects nothing. One finger scrolls the page at national view; pan and pinch work only when zoomed. The map's zoom buttons and the game's buttons are at least 44 px tall.

**What is untested.** No real screen reader (NVDA, JAWS, VoiceOver or TalkBack) has been used; the browse-mode reasoning is from how they are documented to behave. No real phone has been used yet: every touch and speed result is from emulation in headless Edge. That is what M11, the owner's phone check, is for. An automated accessibility score is not proof of accessibility.

## Bugs that review and checking caught

Review was done by an agent that had not written the code. From M5, when it was written, a real-browser check (`scripts/map/check.mjs`, Edge through `playwright-core`, at 375 and 1280 px in light and dark) ran as well. Some of what review, tests and the check caught:

- A map CSS rule written as `#provinces` looked map-only, but a story page uses the same id, and its text stopped taking clicks. All map CSS now starts from the map's root, and a test enforces it.
- A unit test passed the whole page to the table updater while the real component passed one section, so the source line under the table never changed. The test now asserts what the real component leaves.
- On a phone, a tap fires `pointerup` and then the browser's own `mousedown`. Focus moved on `pointerup` was pulled back to the map. jsdom never sends that `mousedown`; only the touch check caught it.
- Keyboard instructions shown "while focused" also showed for touch users, because a tap focuses the map. They now show only on keyboard focus.
- On phones the site's sticky header covered the search field when it took focus.
- Two municipalities are called Emalahleni. The game now names the province wherever it names one of them.
- The game's daily set was first checked on a few days. Checked over every place at the exact view the game shows, rounded as the map rounds it, 20 places proved too small to ask even zoomed, and are left out.
- In this pass (M10): the map's buttons covered parts of some Find it targets, so during a game they now sit under the map; the browser check's `--only` option could print "Map check passed" for a partial run; the game's Escape key worked from anywhere on the page; and a test assertion that could never fail was replaced.

## Lighthouse

No local run is recorded. The figures that count are from the live page.

### Live site (to fill in after this merges)

_Not yet recorded. The plan's done-test for M10 needs a Lighthouse mobile run on the live, unlinked `/map`, recorded here with real numbers: Accessibility 100 required, Performance target 90, fail below 85._

| Date | Performance | Accessibility | Best practices | LCP | CLS | TBT | Transfer |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## For /how-it-works (for M12 to paste)

> **The map.** `/map` colours all 213 municipalities by a Census 2022 measure or a 2026 election result, with a table below it for anyone who cannot or would rather not use a map. It uses no map library: a build script simplifies the Municipal Demarcation Board's shapes into one SVG file, and a layer change recolours the shapes by setting attributes, without redrawing them. The page has written size budgets that fail the build if broken. The election layers show the party with the most list votes, which is not council control, and the page says which boundaries it draws and what it has not checked. It was built by AI agents in Claude Code, directed by the owner, with a separate agent reviewing each step.
