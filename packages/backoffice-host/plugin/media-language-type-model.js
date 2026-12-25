/** Story 581: a media type's *When a language has no file*, carried through Umbraco's requests. */
export const FIELD = 'leaveOutWhereMissing'
const TYPES = /\/media-type(?:\/([0-9a-f-]{36}))?$/

/** What each type answered with, and what one being saved is to send, by its id. */
export const answered = new Map()
export const sending = new Map()

/** A save's request, with what is to be sent beside what Umbraco puts in it. */
export async function withField(request, waiting = sending) {
  if (waiting.size === 0 || !['POST', 'PUT'].includes(request.method)) return request
  const [path, id] = TYPES.exec(new URL(request.url).pathname) ?? []
  if (!path) return request
  const body = await request.clone().json()
  const value = waiting.get(id ?? body.id)
  return value === undefined
    ? request
    : new Request(request, { body: JSON.stringify({ ...body, [FIELD]: value }) })
}

/** Keeps what an answer about one type says of it. */
export async function keepField(response, known = answered) {
  if (!response.ok || !TYPES.exec(new URL(response.url).pathname)?.[1]) return response
  const type = await response
    .clone()
    .json()
    .catch(() => undefined)
  if (type?.id && typeof type[FIELD] === 'boolean') known.set(type.id, type[FIELD])
  return response
}
