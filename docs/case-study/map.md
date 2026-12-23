# The /map page: an engineering case study

SA Data Hub's map at `/map` shows all 213 South African municipalities, colours them by one of ten measures, and has a short daily game. This page explains how it was built and what it does and does not prove. The numbers come from the repository, pull request records, and runs on the dates given.

**How it was built.** The map was built in tasks M0 to M10 (`docs/plan-map.md`) by AI agents in Claude Code, directed by the owner, with one pull request per task. Before a build task merged, the coordinating AI session re-ran its test and a reviewer agent that had not written the code reviewed it. The coordinating session also made some small fixes itself. An AI agent drafted the plan. The owner set the goal, made the product calls (the layers, the game, how pull requests are merged and both changes to the speed line), approved the plan and tried the map on a real phone before launch (M11).

## Goals

- **Explore:** eight Census 2022 measures and two 2026 local election layers (turnout, and the party with the most list votes) for every municipality.
- **Play:** a short game, the same ten rounds for everyone each day.
- **Light on weak phones**, with written byte budgets checked automatically in tests and CI builds.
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
| `/map` HTML, including page data | 42 960 B | 45 KB (46 080 B) | 3 120 B |
| Map entry JavaScript (beyond the site layout) | 14 981 B | 15 KB (15 360 B) | 379 B |
| Game, loaded only when opened | 7 653 B | 10 KB (10 240 B) | 2 587 B |

The entry JavaScript is the tight one. What keeps the page and its code under budget:

- The election data (about 8 KB gzip) is a static file fetched the first time an election layer is chosen. Keeping it out of the page cost the HTML about 1.1 KB instead.
- The game is its own chunk, requested only when the reader presses "Play a game" or opens a `?game=` link. The budget script fails if the game lands in an entry chunk.
- The keyboard's "where does each arrow go" table is worked out on the server and sent as a short packed string.

## Speed: a target that was missed, and a line that moved

The plan's first line read "Target 16 ms. Fail above 50 ms" for a layer change with the processor slowed six times. It is measured in headless Edge from the change event to the end of the frame that shows the new colours.

The first interactive version (M5) missed it badly: medians of 164 ms at 375 px and 120 ms at 1280 px on this laptop (an i7-8565U with little free memory). That was already after three fixes. Two came from tracing: Chrome restyles a long `<path>`'s geometry whenever an attribute on it changes (80 to 100 ms for 213 shapes, against 20 to 30 ms on a wrapping `<g>`), and rewriting the table inside the interaction forced a reflow, so the table update was deferred. The third deferred rewriting the address.

The same page with the map removed was then measured. At 375 px it took 85 to 103 ms in one set of runs and 100.1 ms before the speed pass, so at that width 50 ms was out of reach even with no map. At 1280 px the figure without a map was lower (48 to 57 ms, and 57.5 ms before the pass). A canvas version was tried in a throwaway test. With a graphics chip its best versions were faster than the SVG at 375 px (93 to 108 ms against 123 to 162 ms) but still far from 50 ms. Without one they were much slower in most runs (176 to 576 ms against 143 ms for the SVG). These are limited measurements: a stuck browser process affected some runs, the three runs with a graphics chip were not repeated after it was stopped, and the test without one was a single pass. The SVG stayed. These measurements are recorded in pull request 149. The owner moved the fail line to 100 ms.

One speed pass followed. It made two changes:

- **The legend, panel and screen reader message now update one frame after the colours, and the table after them.** This takes them out of the timed window. **The 125 ms line therefore covers the map's colours only, not the whole update.**
- `content-visibility: auto` lets the browser skip the table's layout while it is off screen.

Other ideas (`contain`, filling the `<g>`, removing the hover and `vector-effect` rules) showed no effect in traces and were dropped. After the pass, three runs gave medians of 97 to 112 ms, still not reliably under 100. **After seeing those results, the owner moved the line to 125 ms.** Put plainly: the line was moved to fit what was measured, after an attempt to meet the old one. The target stays at 16 ms (one frame at 60 Hz) and is not met.

### How noisy the timings are

This laptop is a poor timing instrument. Single runs recorded in the map's pull requests range from 21 to 969 ms, and the check reports the median of nine runs with the spread. There have also been failures after the line was set:

- While the game was being built (M9), the builder could not get one run with all eight timings under 125 ms. The first full run failed five. A build of the previous version also failed at 375 px (141 ms) but was faster at 1280 px, so the game's CSS was moved out of the global stylesheet. A later timings-only run failed one (135 ms at 375 px). The builder's final full run passed all four at 375 px and failed two at 1280 px (249 and 186 ms). The re-run before merging, on 30 November 2026, passed all eight (87 to 109 ms), recorded in pull request 149.
- On 1 December 2026 a full run made while a video game was running on the laptop failed seven of eight timings (medians of 134 to 184 ms).
- Also that day, two timing-only runs and three full runs had every check and every median pass, but closing the test browser then took more than 30 seconds. The first four of those runs ended as failed for that reason alone. Other full runs closed normally. In a separate test, Edge showing a blank page once took 15 seconds to close, so the check now reports a slow close, after all checks have finished, as a warning. The cause is not known.

**Final M10 run:** 1 December 2026, quiet laptop, full browser check on the final code: 93 passed, none failed, with the slow-close warning. Medians of nine at 6x. The colour column is what the 125 ms line tests; the other two show when the rest caught up.

| Width | Layer change | Map colours | Legend and panel | Table |
|---|---|---|---|---|
| 375 px | Census to census | 69 ms | 87 ms | 390 ms |
| 375 px | Zoomed to Gauteng | 53 ms | 81 ms | 237 ms |
| 375 px | Between the election layers | 55 ms | 79 ms | 392 ms |
| 375 px | Census to party layer | 51 ms | 85 ms | 394 ms |
| 1280 px | Census to census | 84 ms | 110 ms | 211 ms |
| 1280 px | Zoomed to Gauteng | 57 ms | 84 ms | 174 ms |
| 1280 px | Between the election layers | 57 ms | 100 ms | 381 ms |
| 1280 px | Census to party layer | 49 ms | 82 ms | 375 ms |

These are slowed-down lab figures. No timing has been taken on a real phone.

## Accessibility decisions

- **A table backs up the map.** A real 213-row table sits below it, with every municipality's figure for the chosen layer. It is in the HTML before any script runs; without JavaScript it shows one census measure only. It does not hold everything in the panel, such as population counts or vote counts.
- **Colour is never the only signal.** The legend names each colour and counts its places, values are text, and "Tied" is hatched as well as coloured. The colour ramps are tested in both themes for contrast and under simulations of three kinds of colour blindness (CIEDE2000 under the Machado 2009 simulation, `tests/unit/map-colours.test.ts`).
- **Keyboard.** The map is one tab stop. The arrow keys move to the next place in that direction, chosen from places that share a border. A search box finds any place by name or code. Escape zooms out, Enter opens the profile.
- **Screen readers.** The shapes are hidden from assistive technology. Selections are announced in one polite live region. The map is a group, not an application, so a screen reader stays in its normal reading mode; the instructions say that the arrow keys may need focus mode, and that the search box and the table reach everything.
- **The game** never reads out the place under the keyboard marker, or Find it would become a word game. It says the province and which part of it instead. That makes Find it harder by ear than by eye. Higher or lower is designed to be fully playable either way. Neither claim has been tested with a screen reader.
- **Touch.** A tap that moves is a scroll and selects nothing. One finger scrolls the page at national view; pan and pinch work only when zoomed. The map's zoom buttons and the game's buttons are at least 44 px tall.

**What is untested.** No real screen reader (NVDA, JAWS, VoiceOver or TalkBack) has been used; the browse-mode reasoning is from how they are documented to behave. Every touch and speed result here is from emulation in headless Edge. The owner tried the map on a real phone and reported it good on 22 December 2026 (M11), but took no timings. An automated accessibility score is not proof of accessibility.

## Bugs that review and checking caught

Review was done by an agent that had not written the code, alongside the coordinating session's own checks. From M5, when it was written, a real-browser check (`scripts/map/check.mjs`, Edge through `playwright-core`, at 375 and 1280 px in light and dark) ran as well. Some of what review, tests and the check caught:

- A map CSS rule written as `#provinces` looked map-only, but a story page uses the same id, and its text stopped taking clicks. All map CSS now starts from the map's root, and a test enforces it.
- A unit test passed the whole page to the table updater while the real component passed one section, so the source line under the table never changed. The test now asserts what the real component leaves.
- On a phone, a tap fires `pointerup` and then the browser's own `mousedown`. Focus moved on `pointerup` was pulled back to the map. jsdom never sends that `mousedown`; only the touch check caught it.
- Keyboard instructions shown "while focused" also showed for touch users, because a tap focuses the map. They now show only on keyboard focus.
- On phones the site's sticky header covered the search field when it took focus.
- Two municipalities are called Emalahleni. The game now names the province wherever it names one of them.
- The game's daily set was first checked on a few days. Checked over every place at the exact view the game shows, rounded as the map rounds it, 20 places proved too small to ask even zoomed, and are left out.
- In this pass (M10): the map's buttons covered parts of some Find it targets, so during a game they now sit under the map; the browser check's `--only` option could print "Map check passed" for a partial run; the game's Escape key worked from anywhere on the page; and a test assertion that could never fail was replaced.

## Lighthouse

Lighthouse 13.6.0 on the live, unlinked `/map`, default mobile settings (simulated slow phone and network), headless Microsoft Edge on the development laptop, 1 December 2026, 19:07 to 19:09 UTC. Three runs in a row, all shown.

| Run | Performance | Accessibility | Best practices | LCP | CLS | TBT | Transfer |
|---|---|---|---|---|---|---|---|
| 1 | 97 | 100 | 100 | 1.1 s | 0 | 200 ms | 399 KiB |
| 2 | 85 | 100 | 100 | 1.3 s | 0 | 580 ms | 399 KiB |
| 3 | 95 | 100 | 100 | 1.2 s | 0 | 260 ms | 399 KiB |

The plan asked for Accessibility 100 and a Performance target of 90, failing below 85. The median Performance score is 95. The lowest run, 85, is exactly on the fail line, and the difference between runs is almost all Total Blocking Time. SEO scored 63 in every run for one reason: the page was `noindex` until launch, on purpose. These are lab figures, not what visitors measured, and an Accessibility score of 100 does not show that a page is fully accessible.

## For /how-it-works (published at launch, lightly edited)

> **The map.** `/map` colours all 213 municipalities by a Census 2022 measure or a 2026 election result, with a table below it for anyone who cannot or would rather not use a map. It uses no map library: a build script simplifies the Municipal Demarcation Board's shapes into one SVG file, and a layer change recolours the shapes by setting attributes, without creating them again. The page has written size budgets that are checked automatically in tests and CI builds. One election layer shows turnout. The other shows the party with the most list votes, which is not council control. The page says which boundaries it draws and what it has not checked. It was built by AI agents in Claude Code, directed by the owner, with a separate agent reviewing the build tasks.
