/**
 * src/data/scroll-stories.ts
 *
 * Phase 2 / Phase 3 — Scroll Story Data
 *
 * ScrollStory objects for stories that use the new scroll-driven layout.
 * Each entry's `slug` matches an existing STORIES entry in src/data/stories.ts,
 * so URLs, metadata, and related-story logic all remain unchanged.
 *
 * RULES:
 *  - Do NOT hardcode stat values. The body text may reference real numbers from
 *    the dataset but the live stat callout and chart come from the provider.
 *  - Every statId must exist in a dataset JSON file or the database.
 *  - citationStatIds powers the source attribution row beneath each chapter.
 *
 * To add a new scroll story:
 *  1. Add a ScrollStory object to SCROLL_STORIES.
 *  2. Ensure the slug matches an entry in src/data/stories.ts.
 *  3. Reference real stat IDs in visualization.statId / statCalloutId.
 */

import type { ScrollStory } from '@/types/scroll-story'

// ─── Unemployment Crisis ───────────────────────────────────────────────────────
// Slug: 'south-africa-unemployment-crisis'
// Data: unemployment.json, youth-unemployment.json, labour-force.json
//
// Every figure is from Stats SA P0211, Quarter 3: 2026 (Table A, page 1; Table 2.2,
// pages 26 and 27; Table 7b, page 82), the same as the story in stories.ts.
// Update both when the next release is entered.

const unemploymentCrisisStory: ScrollStory = {
  slug: 'south-africa-unemployment-crisis',
  chapters: [
    {
      id: 'scale',
      heading: 'One in three in the labour force',
      body: 'The official unemployment rate was 33.7% from July to September 2026. That is 8 578 000 people without work in a labour force of 25 418 000.\n\nThe figures come from the Quarterly Labour Force Survey, a household survey by Stats SA. The official rate counts people aged 15 to 64 who had no work, looked for it in the past four weeks and could start.',
      statCalloutId: 'unemployment-national',
      visualization: {
        type: 'line',
        statId: 'unemployment-national',
        height: 300,
        note: 'Official unemployment rate, Q1 2022 to Q3 2026',
      },
      citationStatIds: ['unemployment-national'],
    },
    {
      id: 'expanded',
      heading: 'The wider measure',
      body: 'The official rate leaves out people who want work but did not look for it, or could not start yet. Stats SA calls them the potential labour force. There were 4 640 000 of them, including 3 735 000 discouraged job-seekers.\n\nAdding them gives a rate called LU3, which was 44.0%.',
      highlight: 'With the potential labour force included, the rate was 44.0% in Q3 2026.',
      visualization: {
        type: 'line',
        statId: 'unemployment-national',
        highlightPeriod: 'Q1 2022',
        height: 300,
        note: 'The highest point in this series is 34.5%, in Q1 2022',
      },
      citationStatIds: ['unemployment-national'],
    },
    {
      id: 'youth',
      heading: 'Ages 15 to 34',
      body: 'For people aged 15 to 34, the unemployment rate was 47.3%. Stats SA prints the counts for ages 15 to 24 and 25 to 34, and SA Data Hub adds them: 4 973 000 unemployed in a labour force of 10 520 000.',
      statCalloutId: 'youth-unemployment-narrow',
      highlight: 'Close to half of the labour force aged 15 to 34 had no work.',
      visualization: {
        type: 'line',
        statId: 'youth-unemployment-narrow',
        height: 300,
        note: 'Unemployment rate, ages 15 to 34, by quarter',
      },
      citationStatIds: ['youth-unemployment-narrow'],
    },
    {
      id: 'youth-1524',
      heading: 'Ages 15 to 24',
      body: 'For people aged 15 to 24 the rate was 63.6%, up from 62.8% in the second quarter.\n\nMany people this age are studying and are not in the labour force, so a second measure helps: the share who are not in employment, education or training. It was 35.7%, against 33.9% a year earlier.',
      statCalloutId: 'youth-unemployment-1524',
      visualization: {
        type: 'line',
        statId: 'youth-unemployment-1524',
        height: 300,
        note: 'Unemployment rate, ages 15 to 24, by quarter',
      },
      citationStatIds: ['youth-unemployment-1524', 'youth-neet-rate'],
    },
    {
      id: 'lfpr',
      heading: 'Who is in the labour force?',
      body: 'The labour force participation rate is the share of people aged 15 to 64 who have work or are looking for it. It was 59.9%, up from 59.6% in the second quarter.\n\nWhen more people start looking, the unemployment rate can rise even if more people have jobs. That happened this quarter: 101 000 more people were employed and 97 000 more were unemployed.',
      statCalloutId: 'lfpr-overall',
      visualization: {
        type: 'line',
        statId: 'lfpr-overall',
        height: 300,
        note: 'Labour force participation rate, Q1 2020 to Q3 2026',
      },
      citationStatIds: ['lfpr-overall'],
    },
    {
      id: 'today',
      heading: 'Compared with a year ago',
      body: 'A year earlier, from July to September 2025, the unemployment rate was 31.9%. Since then the number of people aged 15 to 64 has grown by 478 000 and the number employed has fallen by 215 000, to 16 840 000.\n\nThe lowest rate in this series is 31.4%, in the fourth quarter of 2025.',
      statCalloutId: 'unemployment-national',
      highlight: 'The rate was 33.7% in Q3 2026, against 31.9% a year earlier.',
      visualization: {
        type: 'line',
        statId: 'unemployment-national',
        highlightPeriod: 'Q3 2026',
        height: 300,
        note: 'Q3 2026: 33.7%',
      },
      citationStatIds: ['unemployment-national', 'lfpr-overall'],
    },
  ],
}

// ─── Registry ─────────────────────────────────────────────────────────────────

export const SCROLL_STORIES: ScrollStory[] = [unemploymentCrisisStory]

export function getScrollStoryBySlug(slug: string): ScrollStory | undefined {
  return SCROLL_STORIES.find((s) => s.slug === slug)
}

/**
 * Returns all stat IDs referenced across a ScrollStory's chapters.
 * Used by the server component to prefetch all needed statistics in one call.
 */
export function getScrollStoryStatIds(story: ScrollStory): string[] {
  const ids = new Set<string>()
  for (const chapter of story.chapters) {
    if (chapter.visualization?.statId) ids.add(chapter.visualization.statId)
    if (chapter.statCalloutId) ids.add(chapter.statCalloutId)
    for (const id of chapter.citationStatIds ?? []) ids.add(id)
  }
  return Array.from(ids)
}
