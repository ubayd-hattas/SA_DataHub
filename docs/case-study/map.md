# The /map page: an engineering case study

SA Data Hub's map at `/map` shows all 213 South African municipalities, colours them by one of ten measures, and has a short daily game. This page explains how it was built and what it does and does not prove. Every number here comes from the repository, a pull request record, or a run on 30 November 2026.

**How it was built.** The map was built in eleven tasks (M0 to M10, `docs/plan-map.md`) by AI agents in Claude Code, directed by the owner. Each task was one pull request. A separate agent that had not written the code re-ran the task's test and reviewed it before merging. An AI agent drafted the plan. The owner set the goal, made the product calls (the layers, the game, how pull requests are merged and both changes to the speed line), approved the plan and is the one who will try the map on a real phone (M11).

## Goals

- **Explore:** eight Census 2022 measures and two 2026 local election layers (turnout, and the party with the most list votes) for every municipality.
- **Play:** a short game, the same ten rounds for everyone each day.
- **Light on weak phones**, with written byte budgets that fail the build.
- **Usable without a mouse and without colour:** search, keyboard, a full table, and words for every colour.
- **Honest sources:** every figure shows its publisher, its release date and the date SA Data Hub checked it, as everywhere else on the site.

## Why no map library

The map is 213 fixed shapes that never need tiles, streets or a projection at run time. A map library would add tens of kilobytes of JavaScript to do work that can be done once, at build time. So the shapes are a plain SVG file, and the browser only changes attributes on it.

- `scripts/geo/build_map.mjs` (run by hand, with `mapshaper` as a development tool only) turns the Municipal Demarcation Board's shapes into an equal-area projection, simplifies them while keeping shared borders without gaps, rounds coordinates to whole numbers, and writes `src/data/geo/municipalities.svg` and an index of boxes, label points and neighbours.
- The page fetches the SVG once from a hashed, long-cached address. It is never in the HTML.
- A layer change sets one attribute on the map and one per shape. CSS does the colouring, so React never redraws the 213 paths.
- Zoom is a change of the SVG's `viewBox`, with touch pan and pinch written for this map (`src/components/map/useMapZoom.ts`).

## Boundary honesty

- **Credit and licence.** The Board's dataset allows public use with credit, and not commercial use or passing off a changed version as theirs. The page says "Boundaries: Municipal Demarcation Board (producer and custodian), simplified by SA Data Hub, not the MDB's original". The shapes are excluded from the MIT licence (`LICENSE-boundaries.md`), the raw download is not in git, and there is no geometry download.
- **Which boundaries.** The Board's item is titled 2021, but its service layer is named `LocalMunicipalities2018_Final`. The recorded areas of all 213 shapes match its separate 2019 layer to within one part in a billion. The page says this suggests 2018 or 2019 boundaries and that the Board has not confirmed it.
- **Election layers.** The Board's 2026 set has the same 213 codes, but 115 recorded areas differ, 38 by over 1%. The map places 2026 results by code on the older shapes and says that it has not checked which set the results follow.
- **What the party layer is not.** It shows the party with the most valid list (PR) votes. Next to it, the page says this is not council control and shows no seats, and that the results were not checked against final declared results.

## Byte budgets

Budgets are gzip sizes. The build fails if one is broken (`scripts/map/check-page-budget.mjs`, run after every `npm run build`), and the plan says a budget is never raised to make a task pass. Measured on this branch, 30 November 2026:

| Item | Measured | Limit | Headroom |
|---|---|---|---|
| Shapes SVG | 29 138 B | 60 KB (61 440 B) | 32 302 B |
| `/map` HTML, including page data | 42 943 B | 45 KB (46 080 B) | 3 137 B |
| Map entry JavaScript (beyond the site layout) | 14 927 B | 15 KB (15 360 B) | 433 B |
| Game, loaded only when opened | 7 653 B | 10 KB (10 240 B) | 2 587 B |

The entry JavaScript is the tight one. How it stayed under:

- The election data (about 8 KB gzip) is a static file fetched the first time an election layer is chosen. Keeping it out of the page cost the HTML about 1.1 KB instead.
- The game is its own chunk, requested only when the reader presses "Play a game". The budget script fails if the game lands in an entry chunk.
- The keyboard's "where does each arrow go" table is worked out on the server and sent as a short packed string.

## Speed: a target that was wrong, and a line that moved

The plan's first line was "a layer change takes under 50 ms with the processor slowed six times", measured in headless Edge from the change event to the end of the frame that shows the new colours.

That target was unrealistic, and the measurements showed it. With 6x throttling on this laptop (an i7-8565U with little free memory), the first version took a median of 164 ms at 375 px and 120 ms at 1280 px. The same page with the map removed took 100 ms at 375 px, so even an empty map could not meet 50 ms.

What a CDP trace showed, and what changed:

- Chrome restyles a long `<path>`'s geometry whenever an attribute on it changes: 80 to 100 ms for 213 shapes. Setting the attribute on a wrapping `<g>` instead cost 20 to 30 ms.
- Rewriting the 213-row table forced a full reflow inside the interaction. The table now updates one frame later, after the map and legend have been painted, and `content-visibility: auto` lets the browser skip its layout while it is off screen.
- Tried and dropped because traces showed no effect: `contain: strict`, containment on the legend and panel, fills on the `<g>`, and removing the hover and `vector-effect` rules. The first suspect, non-scaling strokes, made no difference.

After seeing these results, the owner moved the fail line to 100 ms, and then, after one more speed pass (medians of 97 to 112 ms over three passes), to 125 ms. The target stays at 16 ms (one frame at 60 Hz) and is not met. Put plainly: the line was moved to fit the measured result, after an honest attempt to meet the old one. The plan records both changes and the numbers behind them.

The timings are noisy. Single runs on this laptop have ranged from about 50 ms to over 200 ms for the same build, so the check reports the median of nine runs and the spread. Earlier tasks recorded medians from 49 to 123 ms against the 125 ms line.

**M10 run (30 November 2026, this branch, median of nine at 6x):**

_Not recorded yet. The runs on 1 December 2026 were taken while a game was running on the same laptop, so they are not a fair measurement. To be filled from a run on a quiet machine._

## Accessibility decisions

- **The table is the map's equal.** A real 213-row table is in the HTML before any script runs, follows the chosen layer, and has every figure.
- **Colour is never the only signal.** The legend names each colour and counts its places, values are text, and "Tied" is hatched as well as coloured. The colour ramps are tested in both themes for contrast and for the three common kinds of colour blindness (CIEDE2000 under the Machado 2009 simulation, `tests/unit/map-colours.test.ts`).
- **Keyboard.** The map is one tab stop. The arrow keys move to the next place in that direction, chosen from places that share a border. A search box finds any place by name or code. Escape zooms out, Enter opens the profile.
- **Screen readers.** The shapes are hidden from assistive technology. Selections are announced in one polite live region. The map is a group, not an application, so a screen reader stays in its normal reading mode; the instructions say that the arrow keys may need focus mode, and that the search box and the table reach everything.
- **The game** never reads out the place under the keyboard marker, or Find it would become a word game. It says the province and which part of it instead. That makes Find it harder by ear than by eye. Higher or lower is fully playable either way.
- **Touch.** A tap that moves is a scroll and selects nothing. One finger scrolls the page at national view; pan and pinch work only when zoomed. The map's zoom buttons and the game's buttons are at least 44 px tall.

**What is untested.** No real screen reader (NVDA, JAWS, VoiceOver or TalkBack) has been used; the browse-mode reasoning is from how they are documented to behave. No real phone has been used yet: every touch and speed result is from emulation in headless Edge. That is what M11, the owner's phone check, is for. An automated accessibility score is not proof of accessibility.

## Bugs that review and checking caught

Review was done by an agent that had not written the code, and a real-browser check (`scripts/map/check.mjs`, Edge through `playwright-core`, at 375 and 1280 px in light and dark) ran on every task. Some of what they caught:

- A map CSS rule written as `#provinces` looked map-only, but a story page uses the same id, and its text stopped taking clicks. All map CSS now starts from the map's root, and a test enforces it.
- A unit test passed the whole page to the table updater while the real component passed one section, so the source line under the table never changed. The test now asserts what the real component leaves.
- On a phone, a tap fires `pointerup` and then the browser's own `mousedown`. Focus moved on `pointerup` was pulled back to the map. jsdom never sends that `mousedown`; only the touch check caught it.
- Keyboard instructions shown "while focused" also showed for touch users, because a tap focuses the map. They now show only on keyboard focus.
- On phones the site's sticky header covered the search field when it took focus.
- Two municipalities are called Emalahleni. The game now names the province wherever it names one of them.
- The game's daily set was first checked on a few days. Checked over every place at the exact view the game shows, rounded as the map rounds it, 20 places proved too small to ask even zoomed, and are left out.
- In this pass (M10): the map's buttons covered parts of up to 10 Find it targets (28% of one), so during a game they now sit under the map; the browser check's `--only` option could print "Map check passed" for a partial run; the game's Escape key worked from anywhere on the page; and a test assertion that could never fail was replaced.

## Lighthouse

No local run is recorded. The figures that count are from the live page.

### Live site (to fill in after this merges)

_Not yet recorded. The plan's done-test for M10 needs a Lighthouse mobile run on the live, unlinked `/map`, recorded here with real numbers: Accessibility 100 required, Performance target 90, fail below 85._

| Date | Performance | Accessibility | Best practices | LCP | CLS | TBT | Transfer |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## For /how-it-works (for M12 to paste)

> **The map.** `/map` colours all 213 municipalities by a Census 2022 measure or a 2026 election result, with a full table beside it for anyone who cannot or would rather not use a map. It uses no map library: a build script simplifies the Municipal Demarcation Board's shapes into one SVG file, and a layer change only sets an attribute on each shape. The page has written size budgets that fail the build if broken. The election layers show the party with the most list votes, which is not council control, and the page says which boundaries it draws and what it has not checked. It was built by AI agents in Claude Code, directed by the owner, with a separate agent reviewing each step.
