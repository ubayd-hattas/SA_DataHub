# SA Data Hub design system

The site should read like a statistics publication: calm, typographic and trustworthy. Numbers and their sources are the content. Everything else stays out of the way.

The explainer page (`/explainers/cpi-2026-09`) is the reference implementation. Shared pieces live in `src/components/editorial/`.

## Rules

1. Light theme by default. Dark is an option (the toggle in the navbar). The theme is set by the `dark` class, and every colour is a CSS variable in `src/app/globals.css`.
2. One accent colour, neutrals, and one colour each for a good and a bad change.
3. No gradients, glows, orbs, glass effects, badges or decorative icons. Icons are only for actions: search, download, share, menu.
4. Sections are separated by whitespace and a thin rule. Cards (a border or a background) are only for something you can click.
5. Colour is never the only signal. A change always says "up" or "down" in words.

## Colour

Tailwind names map to CSS variables, so a class such as `text-muted` follows the theme.

| Token | Light | Dark | Use |
| --- | --- | --- | --- |
| `paper` | `#faf9f6` | `#131412` | Page background |
| `subtle` | `#f2f0ea` | `#1c1d1a` | Quiet fills, bar tracks |
| `ink` | `#1b1b19` | `#eceae3` | Text and headings |
| `muted` | `#595853` | `#a6a59d` | Labels, source lines |
| `rule` | `#e3e1da` | `#2c2d2a` | Thin dividers and gridlines |
| `accent` | `#0f6e56` | `#4fc8a2` | Links, chart line, selected tab |
| `good` | `#1d5fa8` | `#8ab4f0` | A change in the good direction |
| `bad` | `#b42318` | `#f08a80` | A change in the bad direction |
| `warn` | `#8a5a00` | `#e6b450` | A caution: a figure that may be stale, or an estimate |

The accent is the logo's green. The logo itself uses `#198e70` (`--brand-green`), which is only 3.9:1 on `paper`, so text and lines use a darker shade of the same hue in light mode and a lighter one in dark mode. "Good" is blue rather than green so a good change does not look like a link.

Text tokens (`ink`, `muted`, `accent`, `good`, `bad`, `warn`) meet WCAG AA (4.5:1) on `paper` and on `subtle` in both themes. `tests/unit/design-system.test.ts` reads the values from `globals.css` and fails if any pair drops below 4.5:1. `rule` is a divider and is not used for text.

| Token | Light on `paper` | Dark on `paper` |
| --- | --- | --- |
| `ink` | 16.4:1 | 15.4:1 |
| `muted` | 6.8:1 | 7.5:1 |
| `accent` | 5.9:1 | 8.9:1 |
| `good` | 6.1:1 | 8.7:1 |
| `bad` | 6.2:1 | 7.6:1 |
| `warn` | 5.6:1 | 9.7:1 |

## Logo

`public/brand/logo-mark.svg` is the mark in the navbar, the footer and the browser tab. `BrandMark` crops its viewBox to the tile. PNG fallbacks in `public/brand/`: `icon-32.png` (favicon), `icon-192.png` and `icon-512.png` (manifest), `apple-touch-icon.png` (180 px, on a `paper` background because iOS fills transparency with black).

Whether a move is good or bad comes from `judgeMove()` in `src/lib/utils.ts`, which uses the per-statistic direction table. A statistic with no direction gets no colour.

## Map colours

Tokens are in `src/app/globals.css`. `tests/unit/map-colours.test.ts` reads them from there.

| Tokens | Use |
| --- | --- |
| `--map-s1` to `--map-s5` | Sequential, lowest bin first. Light theme runs pale to dark, dark theme dim to bright |
| `--map-d1` to `--map-d5` | Population change. `d1` is "fell" (warm brown). `d2` to `d5` are four sizes of rise (blue-violet), smallest first |
| `--map-p1` to `--map-p4`, `--map-p-other`, `--map-p-tied` | The four named parties, "Other" and "Tied" |
| `--map-border`, `--map-selected`, `--map-hatch` | Shape edges, the selected outline, the "Tied" hatch |

The scale for population change is not symmetric because the data has one bin of falls and four of rises. If a data update changes that split, this ramp has to change with it.

**How to use them.** Set `data-ramp="seq"`, `"div"` or `"cat"` on the map root and `data-b` on each municipality path. For `cat`, `data-b` 0 to 3 are the named parties, 4 is "Other" and 5 is "Tied". Paths with no `data-b` are not touched. Legend swatches in HTML use the variables directly.

`data-b` may instead sit on a `<g>` whose child is the path (`[data-b] > path` has the same rules). The map on `/map` does this: in Chrome, changing an attribute on a long `<path>` restyles its geometry, which made a layer change about three times slower.

**Tied** has a second signal besides colour: diagonal hatching. The page defines this pattern once, inside the inline SVG. If it is missing, the shape gets the plain `--map-p-tied` colour. The legend swatch needs the same hatch, and the panel and table say "Tied" in words.

```html
<pattern id="map-tied-hatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)">
  <rect class="map-hatch-ground" width="6" height="6" />
  <line class="map-hatch-line" x1="3" y1="0" x2="3" y2="6" />
</pattern>
```

The pattern takes its colours from where it is defined, not from where it is used, so it must sit under the same theme class as the map (on this site `dark` is on `<html>`, so any place on the page works). The pattern's size is in the SVG's own units, so the page has to set `width`, `height` and the line width to suit the map's viewBox and zoom.

**Selected shape.** Add `data-selected` to the path. SVG paints in document order, so move that path to the end, or draw a copy of it last with `data-selected` and no `data-b`.

**Party colours.** They are not party brand colours, and they avoid strong green, yellow, red and bright blue. This was judged by eye: no official brand values were compared. Which party gets which slot must come from a neutral rule such as the order of the data, then be checked so that no party lands near its own colour. No colour means good or bad.

On `/map` (`namedParties` in `src/lib/map-elections.ts`), `p1` to `p4` go to the four parties that come first on PR votes in the most municipalities, most first, with equal counts by name. On 29 November 2026 each colour was compared with its party's colour as Wikipedia's [`{{party color}}` template](https://en.wikipedia.org/wiki/Template:Party_color) gives it (not an official value): ANC `#006600`, DA `#005BA6`, MK `#56AA48`, IFP `#FF0000`. The smallest difference, in either theme, was 28 (CIEDE2000, DA in dark), so no slot was moved. If a data update changes the order, compare again.

**What the test enforces, in both themes**

- Every pair of classes within a ramp or palette differs by at least 10 (CIEDE2000) with normal vision and with simulated protanopia, deuteranopia and tritanopia. The simulation is [Machado, Oliveira and Fernandes (2009)](https://www.inf.ufrgs.br/~oliveira/pubs_files/CVD_Simulation/CVD_Simulation.html), severity 1.0, applied to linear RGB. The difference formula is checked against reference pairs from [Sharma, Wu and Dalal (2005)](https://hajim.rochester.edu/ece/sites/gsharma/ciede2000/).
- Lightness moves one way along the sequential ramp and along the four rises, by at least 5 CIELAB units a step, under all four.
- "Fell" is at least 90 degrees of hue from every rise.
- The selected outline (black in light, white in dark) is at least 3:1 against every fill and against `paper`. This limits how dark light-theme fills and how bright dark-theme fills can be.
- The border is at least 3:1 against `paper`. Fills are not held to 3:1 against the page: there is no room for that alongside the two rules above. So every map shape must keep its border. Every fill still differs from `paper` by at least 7 (CIEDE2000).
- The hatch is at least 3:1 against the "Tied" colour.

The colour-blind checks simulate in linear RGB. A tool that simulates on gamma-encoded values will show the sequential ramp near 7 where this test finds 10 or more.

Not enforced: 3:1 between neighbouring fills, or between the border and each fill. The legend, the panel and the table give every value in words. A simulation is a model, not a test with colour-blind readers.

## Type

- Headings: Source Serif 4 (`font-display`).
- Body, labels and numbers: Inter (`font-sans`).
- Numbers use tabular figures (`tabular-nums`) wherever they line up or change.

Fixed scale. Use these names and no other sizes in new work.

| Class | Size | Use |
| --- | --- | --- |
| `text-caption` | 13 px | Source lines, notes |
| `text-small` | 15 px | Labels, table cells, controls |
| `text-body` | 17 px | Running text |
| `text-lede` | 20 px | Standfirst under the headline |
| `text-h3` | 22 px | Chart and table titles |
| `text-h2` | 28 px | Section headings |
| `text-h1` | 40 px | Page headline (32 px on phones) |
| `text-figure` | 64 px | The big number (48 px on phones) |

## Spacing

Use steps of the Tailwind scale: 1, 2, 3, 4, 6, 8, 10, 12, 16 (4 px to 64 px). Sections have `py-10` and a top rule. Text columns are 44 rem wide, centred, with a 16 px gutter on phones.

## Components

All in `src/components/editorial/`.

- `Column`, `PageHeader`, `Section`, `Prose`: the page frame. A headline, a standfirst, then sections divided by rules.
- `NumberBlock`: label, big value, one line of plain English, then a small source line. Use `Change` inside the meaning line for a good or bad move.
- `SourceLine`: "Source: ... Source released ... Checked on SA Data Hub ...". Goes under every number, table and chart.
- `ChartFigure`: the chart frame (see below).

## Charts

- The title is a sentence that states the takeaway ("Inflation was highest at 13.7% in 1986..."), worked out from the data shown, not a description of the chart.
- Label the line directly, at the points that matter. A single series has no legend. With two or more series, label each line at its end and add a legend only if that is not possible.
- Gridlines are thin and light (`text-rule`), horizontal only. No axis lines or tick marks.
- The line is `text-accent`, 2 px. No fills, shadows or animation.
- The source line sits under the chart. A table view of the numbers is one click away.

## Numbers

One format everywhere, from `src/lib/format.ts`:

- A decimal point, not a comma.
- One decimal place: `4.5%`, `1.5 points`, `118.3`.
- A non-breaking space between thousands: `1 234 567`.
- Counts of people and things have no decimals: `formatCount`.
- Headline rand results are whole rands (`R1 045`). Cents appear only inside a worked calculation (`R1 045.45`).
- Policy rates set in quarter points (the repo rate, prime) keep the source's two decimals: `7.25%`, not `7.3%`.
- Large counts read as millions with one decimal: `63.5 million people`.

## Not yet moved to this system

The navbar, footer, homepage, category pages and the province detail pages (`/provinces/[id]`) still use the old look. The municipality pages, `/municipalities` and `/provinces` use this system, with `BarList` for short bar charts. They are moved in later pull requests. Until then the old `card`, `brand-*` and `slate-*` classes remain, but new work does not use them.
