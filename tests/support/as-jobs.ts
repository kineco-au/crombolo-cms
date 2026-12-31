/**
 * With `CROMBOLO_CHANGES_AS_JOBS` set, what the tests' client publishes, undoes and stages is asked
 * for as a job and waited for (story 1257), so that any test may be run both ways.
 */
import { changeJobKind, type ServerHandle } from '@crombolo/server'

interface Shown {
  state: string
  stage: string | null
  answer?: { status: number; body: unknown }
}

const kindOf = (request: Request) => {
  const { pathname, searchParams } = new URL(request.url)
  const path = /\/(?:crombolo\/api|environments\/[^/]+)\/(.*)$/.exec(pathname)?.[1]
  return path && changeJobKind(request.method, path, searchParams)
}

/** With `key`, asked for as the job of that key whatever is set. */
export async function answeredBy(
  server: ServerHandle,
  request: Request,
  key?: string,
): Promise<Response> {
  const asks = key !== undefined || Bun.env.CROMBOLO_CHANGES_AS_JOBS
  if (!asks || request.headers.has('prefer') || !kindOf(request)) return server.fetch(request)
  const headers = new Headers(request.headers)
  headers.set('prefer', 'respond-async')
  if (key) headers.set('crombolo-job', key)
  const begun = await server.fetch(new Request(request, { headers }))
  if (begun.status !== 202) return begun
  const at = new URL(begun.headers.get('location') as string, request.url)
  const who = new Headers()
  for (const name of ['cookie', 'authorization']) {
    const value = request.headers.get(name)
    if (value) who.set(name, value)
  }
  for (;;) {
    const looked = await server.fetch(new Request(at, { headers: who }))
    if (!looked.ok) return looked
    const job = (await looked.json()) as Shown
    if (job.answer) return Response.json(job.answer.body, { status: job.answer.status })
    if (job.state !== 'running' && job.stage !== 'finishing')
      throw new Error(`The job ended with no answer: ${JSON.stringify(job)}`)
    await Bun.sleep(20)
  }
}
