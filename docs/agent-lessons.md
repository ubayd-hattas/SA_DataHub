# Agent lessons

Read before starting a task.

## 27 November 2026

- Piping `npm test` into `grep` hides its exit code. Use `set -o pipefail` before chaining a commit onto tests. (S5: CI caught a failing commit.)
- After merging, the checkout is back on `main`. Check the branch before editing or testing. (W2, W3)
- Public claims about what a check covers need to match where it is called. The sourcing check runs only for some pages. (W3, caught in review)
- A count named after a town covers the whole municipality. Say so in titles. (S3, caught in review)
- The guard hook blocks any command whose text names the command-line production deploy, even inside a file being written. (T0)
- Delete `.next` after removing a route, or the type check reports the old one. (O3)
- Stop a local server on port 3111 before starting another, or you test the old one. (O1)

## Map build

- Parallel agents share one scratchpad; use your own subfolder (M1 and M2 overwrote a file).
- On this 8 GB laptop an install was stopped for low memory; agent worktrees inside the repo can use the parent node_modules, so avoid npm ci there.
- In agent worktrees, Bash commands mixing git with heredocs or long chains can be refused; run git commands plainly.
- An SVG pattern takes its CSS variables from where it is defined.
- Measure before optimising: on /map a layer change was slow because Chrome restyles a long `<path>` when an attribute on it changes, and because rewriting the 213-row table forced a full reflow. Profile with a CDP trace, not guesses. (M5)
- With 6x CPU throttling on this laptop (i7-8565U, little free memory), timings vary by 2x between runs. Report medians and the spread. (M5)
- Do not A/B a CSS change by toggling a `<style>` on and off in one page: a rule that matched nothing "saved" 45 ms that way. Compare whole builds measured back to back, or the parts of a CDP trace (style, layout, prepaint, paint) per frame. (M5 speed pass)
- `content-visibility: auto` on a `<section>` does nothing if its `id` is on the heading inside it. Check that a selector matches before measuring it. (M5 speed pass)
- A test that passes a wider scope than the component does can hide a bug. The `updateTable` test passed the whole page while `MapExplorer` passed one section, so the source line never changed. Assert what the real component leaves in the page. (M5 review)
- The site sets `scroll-behavior: smooth`, so `window.scrollTo(0, y)` in a browser check is still moving when the next tap lands. Pass `behavior: 'instant'`. A tap check that fails one run in two is usually a moving page. (M6)
- jsdom lays nothing out: `clientWidth` is 0 and there is no `getBBox`. Keep the geometry in pure functions over numbers (map-zoom.ts reads boxes from the path text) and give the frame a width in the test. (M6)
- New global CSS must be scoped to its component. `#provinces` in globals.css looked map-only, but story sections on /insights use `id="provinces"` too, and their text stopped taking the pointer. Start every map rule from `[data-map-root]` or `[data-ramp]`; `tests/unit/map-css.test.ts` enforces it. (M6 gate)
- When a component keeps a "current" label (the province shown), clear it on every other way the state can change: pan, pinch, buttons, keys. Test each path, not only the one that sets it. (M6 gate)
- Making a pointer target focusable (tabindex) means a tap or click focuses it too. Anything shown "while focused" (keyboard instructions) then shows for touch users and moves the page under the next tap. Gate it on `:focus-visible`, and check a tap in the browser check. (M7)
- On phones the site's sticky header is two rows (about 121 px below md). Focus scrolling and `scrollIntoView` put a field under it unless it has a `scroll-margin-top` that large. Check with `elementFromPoint`, not by eye. (M7)
- A view chosen to pass a size rule exactly can fail it once the viewBox is rounded to 0.01. Pick new views with a small margin. (M7)
- A browser check that reads `scrollY` right after a Tab reads a smooth scroll in progress. Wait until it stops. (M7)
- Data that only some readers want can be a static route handler (`force-static`) fetched on demand. The two election layers cost the /map HTML about 1.1 KB gzip this way. (M8)
- A passing browser check did not show that a note was far too long for a phone. Read the screenshots, then put the limit in the check. (M8)
- A class the real data never uses (no municipality is tied) can still be checked in the browser: change the fetched file with `page.route`. (M8)
- On a phone, a tap fires pointerup, then the browser's own mousedown. A handler on pointerup that moves focus (to a Next button) loses it to the tapped element a moment later. The browser check caught it; jsdom never sends that mousedown. (M9)
- React state set in the same effect pass is not visible to a later effect in that pass. Reading `zoom.province` right after a ?zoom= link set it gave null; a ref-backed getter fixed it. (M9)
- A generated game set must be checked at the exact view the game shows, rounded as the map rounds it, over every possible target, not just the days you happen to look at. 20 of 213 places were too small even with their province zoomed and are left out. (M9)
- Two municipalities share a name (Emalahleni). Anything that asks for a place by name must say which. (M9)
- To show a new test fails without its fix, commit first, then check out the old source with `git checkout HEAD~1 -- <files>` and back with `git checkout HEAD -- <files>`. A `git checkout -- src` on uncommitted work loses it. (M10)
- A live region ignores a note set to the same text twice. Add or drop a trailing no-break space so the repeat is read. (M10)
- A test that looks for "the first polite live region" breaks when a new one is added above it. Select the region you mean. (M10)
- Buttons laid over a map can hide what a game asks for. Moving them under the map while playing was simpler and safer than insetting every view. (M10)

## Search Console fixes, 18 December 2026

- A test that rebuilds the expected value with the code's own expression passes when both are wrong. The title regex held literal backspace bytes where `\b` was meant, and the test copied the same bytes, so ten metro titles read "City of Cape Town Municipality" for weeks. Assert at least one literal, known-good output. `grep -rlP "[\x00-\x08]" src tests` finds such bytes.
- A sitemap date that only follows the data date hides template changes from crawlers. Bump `src/lib/sitemap-dates.ts` when a template changes what readers see.

## December 2026 data refresh

- A test that pins a value proves the value has not moved, not that it is right. The wrong annual murder figures were pinned as correct. Pin values with the document and page they came from.
- `scroll-stories.ts` replaces the sections in `stories.ts` for the same slug. Update both, or the live page keeps the old text.
- One publisher document can print two totals for one thing (SAPS Annual Report 2025/26, pages 131 and 133). Pick one series, say which, and say the other exists.
- Publisher tables switch between decimal points and decimal commas (DMPR, December 2026). Check that the parts add up to the published price before saving.
- In a git worktree without its own `node_modules`, Turbopack cannot find Next.js. A local preview needs `npx next build --webpack` with type checking off; delete `.next` afterwards or the commit hook fails on its types. CI runs the normal build.

## Ward population search, 26 December 2026

- Every word of a search has to match, so a broad word in an entry's `terms` can make it the only result for an unrelated question. With "south africa" in its terms, the ward estimates were the only answer to "south africa population 2022". Test one query an entry must not answer.

## Methodology and data audit, 26 December 2026

- A field in a page's data is not always on the page. The methodology entries hold a `unit` that nothing renders, so its wrong CPI base month was never shown. Test the rendered page, not the source text.
- WebFetch cannot read most government PDFs, but it saves them. Run `pdftotext -layout` on the saved copy, and check a chart's years against its values by position.
- A citation that names a real release proves nothing about the value. The urban share and the literacy rate named the Census 2022 release for months, and neither value is in it. Open the page before accepting the citation. Withhold what is not there with the record's `withheld` field.
- A gazette or yearbook table read with `pdftotext` can shift years between columns. Check that the parts add up to the total in each year.
