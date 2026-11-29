/**
 * The nine provinces as the map's zoom needs them (docs/plan-map.md, M6), for
 * the server page to pass to MapExplorer, and the arrow keys' compass (M7).
 * It reads the map index and the municipalities, so it must not be imported
 * by a client component.
 */
import mapIndex from '@/data/geo/map-index.json'
import { getAllMunicipalities } from '@/data/mock'
import type { Bounds, MapProvince } from '@/lib/map-zoom'
import { keyboardCompass, packCompass, type CompassPlace } from '@/lib/map-compass'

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

/**
 * Where each arrow key goes, packed for the browser in the order of `ids`
 * (the order of ClientMapData.ids). See map-compass.ts.
 */
export function mapCompass(ids: string[]): string {
  return packCompass(keyboardCompass(mapIndex.places as Record<string, CompassPlace>), ids)
}
