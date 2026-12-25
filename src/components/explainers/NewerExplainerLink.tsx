import Link from 'next/link'
import { linkClass } from '@/components/editorial/Section'
import { newerExplainer } from '@/data/explainers'
import type { Explainer } from '@/lib/explainers'

/** On an older explainer, a link to the newest one of the same kind. */
export function NewerExplainerLink({ explainer }: { explainer: Explainer }) {
  const newer = newerExplainer(explainer)
  if (!newer) return null
  return (
    <p className="mt-6 text-base">
      There is a newer release:{' '}
      <Link href={`/explainers/${newer.slug}`} className={linkClass}>
        {newer.title}
      </Link>
      .
    </p>
  )
}
