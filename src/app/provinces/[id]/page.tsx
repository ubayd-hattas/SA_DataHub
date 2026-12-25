import { notFound } from 'next/navigation'
import type { Metadata } from 'next'
import Link from 'next/link'
import {
  MapPin, ArrowLeft, TrendingUp, TrendingDown, Minus,
  Users, GraduationCap, Home,
  ArrowRight,
} from 'lucide-react'
import { getProvinceById, getProvinceData, getMunicipalitiesByProvince, getStatById } from '@/data/mock'
import type { ProvinceData } from '@/types'
import { cn, getProvinceCodeFromSlug } from '@/lib/utils'
import { formatDecimal, formatPercent } from '@/lib/format'
import { buildPageMetadata } from '@/lib/seo'
import { provinceDescription, provinceTitle } from '@/lib/page-seo'
import { Breadcrumbs } from '@/components/seo/Breadcrumbs'
import { JsonLd } from '@/components/seo/JsonLd'
import { breadcrumbSchema, provincePlaceSchema } from '@/lib/schema'
import { MYPE_SOURCE, provinceStandout } from '@/lib/province-profile'
import { CENSUS_SOURCE } from '@/lib/municipality-profile'
import { formatLongDate } from '@/lib/explainers'

interface ProvincePageProps {
  params: Promise<{ id: string }>
}

const PROVINCE_COLORS: Record<string, string> = {
  'western-cape':   '#22c55e',
  'gauteng':        '#3b82f6',
  'kwazulu-natal':  '#f59e0b',
  'eastern-cape':   '#ef4444',
  'limpopo':        '#8b5cf6',
  'mpumalanga':     '#06b6d4',
  'north-west':     '#f97316',
  'free-state':     '#ec4899',
  'northern-cape':  '#14b8a6',
}

/**
 * The page's opening sentence, built from the province's sourced figures:
 * the 2026 mid-year population estimate, the latest unemployment rate and
 * its rank (QLFS Table E), and the 2025 matric pass rate (NSC 2025 Table 2).
 */
function provinceSummary(p: ProvinceData): string {
  const unem = p.stats.unemployment
  const rank =
    p.unemploymentRank === 1
      ? 'the lowest of the nine provinces'
      : p.unemploymentRank === 9
        ? 'the highest of the nine provinces'
        : `number ${p.unemploymentRank} of nine, from lowest to highest`
  return `${p.name} had an estimated ${formatDecimal(p.population / 1_000_000, 2)} million people in mid-2026, ${formatPercent(p.populationShare)} of South Africa. Its official unemployment rate was ${formatPercent(unem.rate)} in ${unem.period}, ${rank}. ${formatPercent(p.matricPassRate, 2)} of its full-time matric candidates passed in 2025.`
}

export function generateStaticParams() {
  return [
    'western-cape', 'gauteng', 'kwazulu-natal', 'eastern-cape',
    'limpopo', 'mpumalanga', 'north-west', 'free-state', 'northern-cape',
  ].map((id) => ({ id }))
}

export async function generateMetadata({ params }: ProvincePageProps): Promise<Metadata> {
  const { id } = await params
  const province = getProvinceById(id)
  if (!province) return {}
  return buildPageMetadata({
    title: provinceTitle(province),
    description: provinceDescription(province),
    path: `/provinces/${province.id}`,
  })
}

function StatRow({ label, value, sub, highlight }: { label: string; value: string; sub?: string; highlight?: 'good' | 'bad' | 'neutral' }) {
  return (
    <div className="flex items-center justify-between py-2.5 border-b border-slate-100 dark:border-slate-800 last:border-0">
      <span className="min-w-0 text-sm text-slate-600 dark:text-slate-400">{label}</span>
      <div className="shrink-0 pl-3 text-right">
        <span className={cn(
          'font-mono text-sm font-semibold',
          highlight === 'good' ? 'text-green-600 dark:text-green-400' :
          highlight === 'bad' ? 'text-red-500 dark:text-red-400' :
          'text-slate-900 dark:text-white'
        )}>{value}</span>
        {sub && <p className="whitespace-nowrap text-xs text-muted">{sub}</p>}
      </div>
    </div>
  )
}

function StatBlock({ label, value, sub, icon: Icon, color }: {
  label: string; value: string; sub?: string; icon: React.ElementType; color: string
}) {
  return (
    <div className="card p-4">
      <div className="flex items-center gap-2 mb-2">
        <div className={cn('rounded-md p-1.5', color)}>
          <Icon size={14} className="text-white" />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      </div>
      <p className="font-mono text-2xl font-semibold text-slate-900 dark:text-white">{value}</p>
      {sub && <p className="text-xs text-muted mt-0.5">{sub}</p>}
    </div>
  )
}

export default async function ProvincePage({ params }: ProvincePageProps) {
  const { id } = await params
  const province = getProvinceById(id)
  if (!province) return notFound()

  const allProvinces = getProvinceData()
  const color = PROVINCE_COLORS[province.id] ?? '#64748b'
  const description = provinceSummary(province)
  const standout = provinceStandout(province)

  const unem = province.stats.unemployment
  const edu = province.stats.education
  const housing = province.stats.housing
  const pop = province.stats.population

  const trend = unem.trend
  const TrendIcon = trend === 'down' ? TrendingDown : trend === 'up' ? TrendingUp : Minus
  const trendColor = trend === 'down' ? 'text-green-500' : trend === 'up' ? 'text-red-500' : 'text-muted'

  // South Africa's own figures, not an unweighted mean of the nine provinces.
  const nationalUnemployment = getStatById('unemployment-national')!.rawValue
  const nationalMatric = getStatById('matric-pass-rate')!.rawValue

  // Neighbouring provinces for nav (sorted by id for simplicity)
  const sorted = [...allProvinces].sort((a, b) => a.name.localeCompare(b.name))
  const idx = sorted.findIndex(p => p.id === province.id)
  const prev = idx > 0 ? sorted[idx - 1] : sorted[sorted.length - 1]
  const next = idx < sorted.length - 1 ? sorted[idx + 1] : sorted[0]

  const provinceCode = getProvinceCodeFromSlug(province.id)
  const municipalities = provinceCode
    ? [...getMunicipalitiesByProvince(provinceCode)].sort((a, b) => b.population2022 - a.population2022)
    : []

  const breadcrumbs = [
    { name: 'Home', path: '/' },
    { name: 'Provinces', path: '/provinces' },
    { name: province.name, path: `/provinces/${province.id}` },
  ]

  return (
    <div className="container-page py-10 space-y-8">
      <JsonLd
        data={[
          breadcrumbSchema(breadcrumbs),
          provincePlaceSchema(province.name, `/provinces/${province.id}`, description),
        ]}
      />
      {/* Breadcrumb */}
      <Breadcrumbs items={breadcrumbs} />

      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-3 mb-2">
            <div className="h-4 w-4 rounded-full" style={{ backgroundColor: color }} />
            <h1 className="font-display text-3xl font-semibold text-slate-900 dark:text-white">
              {province.name}
            </h1>
          </div>
          <div className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400 mb-3">
            <MapPin size={13} />
            Capital: {province.capital}
          </div>
          {description && (
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
              {description}
            </p>
          )}
        </div>

        {/* Unemployment spotlight */}
        <div className="card p-5 min-w-[180px]">
          <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Official Unemployment Rate (LU1)</p>
          <div className="flex items-baseline gap-2">
            <span className="font-mono text-3xl font-bold text-slate-900 dark:text-white">{unem.rate}%</span>
            <span className={cn('flex items-center gap-0.5 text-sm font-medium', trendColor)}>
              <TrendIcon size={14} />
              {Math.abs(unem.change).toFixed(1)}pp
            </span>
          </div>
          <p className="text-xs text-muted mt-1">{unem.period} · Rank #{province.unemploymentRank} lowest</p>
          {unem.lu3 !== undefined && (
            <div className="mt-2 text-xs text-slate-500">
              Unemployment + potential labour force (LU3): <span className="font-medium text-slate-700 dark:text-slate-300">{unem.lu3}%</span>
            </div>
          )}
          <div className="mt-1 text-xs text-muted">
            South Africa: {formatPercent(nationalUnemployment)}
          </div>
        </div>
      </div>

      {/* What stands out: a short lead built from the figures on this page */}
      <section aria-labelledby="stands-out" className="card p-5">
        <h2 id="stands-out" className="font-semibold text-slate-900 dark:text-white mb-3">What stands out</h2>
        <ul className="max-w-3xl list-disc space-y-2 pl-5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {standout.facts.map((fact) => (
            <li key={fact}>{fact}</li>
          ))}
          {standout.largest && standout.fastest && (
            <li>
              Its largest municipality by Census 2022 population is{' '}
              <Link href={`/municipalities/${standout.largest.id}`} className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-brand-400">
                {standout.largest.name}
              </Link>{' '}
              ({standout.largest.population2022.toLocaleString('en-ZA')} people).{' '}
              {standout.fastest.id === standout.largest.id ? (
                <>It also grew fastest between 2011 and 2022, by {formatDecimal(standout.fastestGrowth ?? 0)}%.</>
              ) : (
                <>
                  The fastest-growing between 2011 and 2022 was{' '}
                  <Link href={`/municipalities/${standout.fastest.id}`} className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-brand-400">
                    {standout.fastest.name}
                  </Link>
                  , {(standout.fastestGrowth ?? 0) >= 0 ? 'up' : 'down'} {formatDecimal(Math.abs(standout.fastestGrowth ?? 0))}%.
                </>
              )}
            </li>
          )}
        </ul>
        <p className="mt-3 text-xs text-muted">
          Population estimate: {MYPE_SOURCE.publisher}, {MYPE_SOURCE.title} ({MYPE_SOURCE.code}), {MYPE_SOURCE.location}, released{' '}
          {formatLongDate(MYPE_SOURCE.releasedOn)}, checked {formatLongDate(MYPE_SOURCE.checkedOn)}. Census figures:{' '}
          {CENSUS_SOURCE.publisher}, {CENSUS_SOURCE.title} ({CENSUS_SOURCE.code}, {CENSUS_SOURCE.edition}), {province.name} pages{' '}
          {standout.personPage}, {housing.pages.housing1} and {housing.pages.housing2}, released {formatLongDate(CENSUS_SOURCE.releasedOn)},
          checked {formatLongDate(CENSUS_SOURCE.checkedOn)}. The national figures are the sum of the nine province rows. Ranks,
          changes and gaps are SA Data Hub&apos;s own calculations.
        </p>
      </section>

      {/* Key stats grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <StatBlock
          label="Population (2026 est.)"
          value={(province.population / 1_000_000).toFixed(2) + 'M'}
          sub={`${province.populationShare}% of SA (MYPE 2026)`}
          icon={Users}
          color="bg-blue-500"
        />
        <StatBlock
          label="Matric Pass"
          value={formatPercent(province.matricPassRate, 2)}
          sub={'2025 · South Africa ' + formatPercent(nationalMatric)}
          icon={GraduationCap}
          color="bg-purple-500"
        />
        <StatBlock
          label="Formal dwelling"
          value={formatPercent(housing.formal[1])}
          sub={'of households, Census 2022 (' + formatPercent(housing.formal[0]) + ' in 2011)'}
          icon={Home}
          color="bg-amber-500"
        />
      </div>

      {/* Detailed stats */}
      <div className="grid gap-6 md:grid-cols-3">
        {/* Labour */}
        <div className="card p-5">
          <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Labour Market</h3>
          <StatRow label="Unemployment (official LU1)" value={unem.rate + '%'} sub={unem.period} highlight={unem.rate > nationalUnemployment ? 'bad' : 'good'} />
          {unem.lu3 !== undefined && (
            <StatRow
              label="Unemployment + potential labour force (LU3)"
              value={unem.lu3 + '%'}
              sub={unem.period}
            />
          )}
          <StatRow label="National rank" value={'#' + province.unemploymentRank + ' lowest'} />
          <StatRow label="Change (qoq)" value={(unem.change > 0 ? '+' : '') + unem.change.toFixed(1) + 'pp'} highlight={unem.change < 0 ? 'good' : unem.change > 0 ? 'bad' : 'neutral'} />
        </div>

        {/* Education */}
        <div className="card p-5">
          <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Education</h3>
          <StatRow label="Matric pass rate" value={formatPercent(edu.matricPassRate, 2)} sub={String(edu.year)} highlight={edu.matricPassRate > nationalMatric ? 'good' : 'neutral'} />
          <StatRow label="South Africa" value={formatPercent(nationalMatric)} sub="2025" />
          <p className="mt-3 text-xs text-muted">
            Source: Department of Basic Education, 2025 NSC Examination Report, Table 2, page 8. Full-time candidates who
            wrote.
          </p>
        </div>

        {/* Housing & Services */}
        <div className="card p-5">
          <h3 className="font-semibold text-slate-900 dark:text-white mb-3">Services & Housing</h3>
          <StatRow label="Formal dwelling" value={formatPercent(housing.formal[1])} sub={'2011: ' + formatPercent(housing.formal[0])} />
          <StatRow label="Water from a regional or local scheme" value={formatPercent(housing.waterScheme[1])} sub={'2011: ' + formatPercent(housing.waterScheme[0])} />
          <StatRow label="Flush toilet" value={formatPercent(housing.flushToilet[1])} sub={'2011: ' + formatPercent(housing.flushToilet[0])} />
          <StatRow label="Cooking with electricity" value={formatPercent(housing.electricityCooking[1])} sub={'2011: ' + formatPercent(housing.electricityCooking[0])} />
          <StatRow label="Urban population" value={pop.urban + '%'} />
          <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
            The four housing rows are shares of households in Census 2022. Source: Stats SA, Census 2022 Provinces at a glance, pages {housing.pages.housing1} and {housing.pages.housing2}.
          </p>
        </div>
      </div>

      {/* National context bar */}
      <div className="card p-5">
        <h3 className="font-semibold text-slate-900 dark:text-white mb-4">Provincial Ranking — Unemployment</h3>
        <div className="space-y-2">
          {[...allProvinces]
            .sort((a, b) => a.unemploymentRate - b.unemploymentRate)
            .map((p) => {
              const pColor = PROVINCE_COLORS[p.id] ?? '#64748b'
              const isThis = p.id === province.id
              return (
                <div key={p.id} className={cn(
                  'flex items-center gap-3 rounded-lg px-3 py-2 transition-colors',
                  isThis ? 'bg-slate-100 dark:bg-slate-800' : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                )}>
                  <Link href={`/provinces/${p.id}`} className="contents">
                    <div className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: pColor }} />
                    <span className={cn(
                      'text-sm flex-1',
                      isThis ? 'font-semibold text-slate-900 dark:text-white' : 'text-slate-600 dark:text-slate-400'
                    )}>
                      {p.name}
                    </span>
                    <div className="flex-1 max-w-[200px]">
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-700">
                        <div
                          className="h-1.5 rounded-full"
                          style={{ width: `${(p.unemploymentRate / 45) * 100}%`, backgroundColor: pColor }}
                        />
                      </div>
                    </div>
                    <span className="font-mono text-sm font-medium text-slate-700 dark:text-slate-300 w-12 text-right">
                      {p.unemploymentRate}%
                    </span>
                  </Link>
                </div>
              )
            })}
        </div>
        <p className="text-xs text-muted mt-3">Source: Stats SA QLFS {province.stats.unemployment.period}</p>
      </div>

      {/* Municipalities in this province */}
      {municipalities.length > 0 && (
        <div className="card p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <div>
              <h3 className="font-semibold text-slate-900 dark:text-white">
                Municipalities in {province.name}
              </h3>
              <p className="text-xs text-muted mt-0.5">Population figures based on Census 2022 baseline</p>
            </div>
            <Link
              href="/municipalities"
              className="text-xs font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
            >
              View all municipalities →
            </Link>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {municipalities.map((m) => (
              <Link
                key={m.id}
                href={`/municipalities/${m.id}`}
                className="flex items-center justify-between rounded-lg border border-slate-100 px-3 py-2.5 text-sm hover:border-brand-300 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-800/50 transition-colors"
              >
                <span className="font-medium text-slate-800 dark:text-slate-200">{m.name}</span>
                <span className="font-mono text-xs text-muted">
                  {m.population2022.toLocaleString('en-ZA')}
                </span>
              </Link>
            ))}
          </div>
        </div>
      )}

      {/* Province navigation */}
      <div className="flex gap-4">
        <Link
          href={`/provinces/${prev.id}`}
          className="flex-1 card p-4 flex items-center gap-3 hover:shadow-md transition-all group"
        >
          <ArrowLeft size={16} className="text-muted group-hover:text-brand-600 transition-colors" />
          <div>
            <p className="text-xs text-muted">Previous</p>
            <p className="text-sm font-medium text-slate-900 dark:text-white">{prev.name}</p>
          </div>
        </Link>
        <Link
          href={`/provinces/${next.id}`}
          className="flex-1 card p-4 flex items-center justify-end gap-3 hover:shadow-md transition-all group text-right"
        >
          <div>
            <p className="text-xs text-muted">Next</p>
            <p className="text-sm font-medium text-slate-900 dark:text-white">{next.name}</p>
          </div>
          <ArrowRight size={16} className="text-muted group-hover:text-brand-600 transition-colors" />
        </Link>
      </div>
    </div>
  )
}
