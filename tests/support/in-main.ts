/** What a test needs in Main, put there as a site puts it: made in a workspace that is published (story 1126). */
import { BACKOFFICE, type Harness } from './harness.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

export interface InMainOptions {
  /** The losses accepted as it is published, by id; `all` for whatever it asks about. */
  accept?: readonly string[] | 'all'
  /** Published without approval, saying why: for a site whose workflow covers what is made. */
  reason?: string
  /** What the workspace is called, for a test that reads it: "Set up" otherwise. */
  name?: string
}

/** `h`, each request of whose is made in the workspace. */
export function inWorkspace(h: Harness, workspace: string): Harness {
  const call = (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    headers.set('crombolo-workspace', workspace)
    return h.call(path, { ...init, headers })
  }
  const withBody = (method: string) => (path: string, body: unknown) =>
    call(path, {
      method,
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
  return {
    ...h,
    call,
    async json<T>(path: string, init?: RequestInit): Promise<T> {
      const response = await call(path, init)
      if (!response.ok)
        throw new Error(`${path} responded ${response.status}: ${await response.text()}`)
      return (await response.json()) as T
    },
    post: withBody('POST'),
    put: withBody('PUT'),
    del: (path) => call(path, { method: 'DELETE' }),
  }
}

const done = async (response: Response, what: string): Promise<Response> => {
  if (response.ok) return response
  throw new Error(`${what} was refused with ${response.status}: ${await response.text()}`)
}

/**
 * Runs `make` with a client that works in one new workspace, then publishes it. What `make`
 * makes is live once this returns, so it asks for no publish of its own.
 */
export async function inMain<T>(
  h: Harness,
  make: (main: Harness) => Promise<T>,
  options: InMainOptions = {},
): Promise<T> {
  const opened = await done(
    await h.post(WORKSPACES, { name: options.name ?? 'Set up' }),
    'Opening the workspace of a set-up',
  )
  const { key } = (await opened.json()) as { key: string }
  const made = await make(inWorkspace(h, key))
  const accept =
    options.accept === 'all'
      ? (
          await h.json<{ toAccept: Array<{ id: string }> }>(`${WORKSPACES}/${key}/publish`)
        ).toAccept.map((loss) => loss.id)
      : (options.accept ?? [])
  await done(
    options.reason === undefined
      ? await h.post(`${WORKSPACES}/${key}/publish`, { accept })
      : await h.post(`${WORKSPACES}/${key}/without-approval`, { accept, reason: options.reason }),
    'Publishing the workspace of a set-up',
  )
  return made
}
