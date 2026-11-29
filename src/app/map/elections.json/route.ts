/**
 * The data of the map's two election layers, written once when the site is
 * built. The map fetches it only when a reader chooses one of them. It is not
 * a page, so it is not indexed.
 */
import { electionPayload } from '@/lib/map-elections'

export const dynamic = 'force-static'

export function GET() {
  return Response.json(electionPayload(), { headers: { 'X-Robots-Tag': 'noindex' } })
}
