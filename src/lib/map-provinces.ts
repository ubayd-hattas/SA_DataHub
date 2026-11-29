/**
 * The nine provinces as the map's zoom needs them (docs/plan-map.md, M6), for
 * the server page to pass to MapExplorer. It reads the map index and the
 * municipalities, so it must not be imported by a client component.
 */
import mapIndex from '@/data/geo/map-index.json'
import { getAllMunicipalities } from '@/data/mock'
import type { Bounds, MapProvince } from '@/lib/map-zoom'

/** By name, each with the box it zooms to. */
export function mapProvinces(): MapProvince[] {
  const names = new Map(getAllMunicipalities().map((m) => [m.province as string, m.provinceName]))
  return Object.entries(mapIndex.provinces)
    .map(([code, p]) => {
      const name = names.get(code)
      if (!name) throw new Error(`No municipality names province ${code}`)
      return { code, name, bounds: p.bbox as Bounds }
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'en'))
}
