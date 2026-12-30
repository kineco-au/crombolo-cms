/**
 * Story 1010: the page a blueprint starts is sent with the blueprint's key, so that it is for
 * those who may see the page the blueprint was made from.
 */

export const BLUEPRINT_HEADER = 'Crombolo-Blueprint'

const STARTED =
  /\/workspace\/document\/create\/parent\/[^/]+\/[^/]+\/[^/]+\/blueprint\/([0-9a-f-]{36})(\/|$)/i
const NEW_PAGE = /\/management\/api\/v1\/document(\/create-and-publish)?$/

/** The key of the blueprint a new page is started from, by its editor's address. Pure. */
export const blueprintAt = (at) => STARTED.exec(at ?? '')?.[1]

/** A new page's request, saying the blueprint the address `at` names. Pure but for the request. */
export function saysBlueprint(request, at) {
  const blueprint = blueprintAt(at)
  if (blueprint && request.method === 'POST' && NEW_PAGE.test(new URL(request.url).pathname))
    request.headers.set(BLUEPRINT_HEADER, blueprint)
  return request
}
