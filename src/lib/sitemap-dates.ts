/**
 * When each page template last changed in a way a reader would see.
 *
 * A sitemap URL's lastModified is the later of its data date and its template
 * date. Without the template date, 213 municipality pages said 4 June 2026
 * (the data date) for months after their text and layout changed, so Google
 * had no reason to crawl them again.
 *
 * Bump the constant here, to the day the change goes live, whenever you change
 * what a template shows: new sections, new sentences, new links. Do not bump it
 * for styling or refactors, and never set it to the build date: a sitemap that
 * changes on every deploy teaches crawlers to ignore the field.
 */
export const TEMPLATE_CHANGED_ON = {
  /** src/app/municipalities/[code]/page.tsx and src/lib/municipality-profile.ts: "What stands out" lead. */
  municipality: '2026-12-18',
  /** src/app/provinces/[id]/page.tsx: "What stands out" lead. */
  province: '2026-12-18',
  /** src/app/series/[id]/page.tsx: related series and stories. */
  series: '2026-12-18',
  /** src/app/category/[slug]/page.tsx. */
  category: '2026-11-27',
  /** src/app/answers/[slug]/page.tsx and the answers index. */
  answer: '2026-10-28',
  /** src/app/insights/[slug]/page.tsx. */
  insight: '2026-11-10',
} as const

export type TemplateName = keyof typeof TEMPLATE_CHANGED_ON

/**
 * The latest valid date among the data dates and the template's own date.
 * Invalid or missing data dates are ignored; the template date always counts.
 */
export function pageLastModified(template: TemplateName, dataDates: (string | undefined)[]): Date {
  const times = [...dataDates, TEMPLATE_CHANGED_ON[template]]
    .map((v) => (v ? new Date(v).getTime() : NaN))
    .filter((t) => Number.isFinite(t))
  return new Date(Math.max(...times))
}
