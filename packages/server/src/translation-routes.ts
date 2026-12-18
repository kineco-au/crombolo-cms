/** Translation over HTTP (story 585): one table, for the back office and the remote protocol. */
import type { Principal } from '@crombolo/api-management/domain'
import type { RemoteContext } from './remote-context.ts'
import { read, routeTable, write } from './route-table.ts'
import {
  type SendRequest,
  type ShareRef,
  TranslationRefusal,
  type Translations,
} from './translation.ts'

/** The capability a site offers translation under, over the remote protocol. */
export const TRANSLATION = 'translation'

/** Story 640: a job found by its page and language, and a file taken back by the job it names. */
export const TRANSLATION_NAMED = 'translation-named'

/** Story 600: jobs sent through a translation service, collected now, and the service's languages. */
export const TRANSLATION_SERVICE = 'translation-service'

export interface TranslationRouteOptions {
  translations: Translations
  problem(status: number, body: { code: string; title: string }): Response
  /** A refusal when the site's remote access level takes no changes to content. */
  levelRefusal?(): Response | undefined
}

const CODES: Record<number, string> = {
  400: 'invalid',
  403: 'forbidden',
  404: 'not-found',
  409: 'conflict',
  503: 'unavailable',
}

type Body = Record<string, unknown>

const strings = (value: unknown, what: string): string[] => {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string' || !v.trim()))
    throw new TranslationRefusal(400, `${what} must be a list.`)
  return value as string[]
}

const shares = (value: unknown): ShareRef[] => {
  const one = (v: unknown): ShareRef => {
    if (typeof v === 'string' && v.trim()) return v
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      const { user, group } = v as Record<string, unknown>
      if (typeof user === 'string' && user.trim() && group === undefined) return { user }
      if (typeof group === 'string' && group.trim() && user === undefined) return { group }
    }
    throw new TranslationRefusal(400, 'share must be a list of people and user groups.')
  }
  if (!Array.isArray(value))
    throw new TranslationRefusal(400, 'share must be a list of people and user groups.')
  return value.map(one)
}

function sendRequest(body: Body): SendRequest {
  return {
    pages: strings(body.pages, 'pages'),
    descendants: body.descendants === true,
    dictionary: strings(body.dictionary, 'dictionary'),
    allDictionary: body.allDictionary === true,
    to: strings(body.to, 'to'),
    all: body.all === true,
    ...(typeof body.from === 'string' ? { from: body.from } : {}),
    ...(typeof body.name === 'string' ? { name: body.name } : {}),
    ...(body.via === 'service' || body.via === 'file' ? { via: body.via } : {}),
    ...(body.share !== undefined ? { share: shares(body.share) } : {}),
  }
}

export function createTranslationRoutes({
  translations,
  problem,
  levelRefusal,
}: TranslationRouteOptions) {
  const answer =
    (
      run: (principal: Principal, context: RemoteContext, id: string) => Promise<object>,
      writes = false,
    ) =>
    async (context: RemoteContext, params: Record<string, string>): Promise<Response> => {
      if (context.principal.ci)
        return problem(403, { code: 'needs-person', title: 'Translation needs a person' })
      const level = writes ? levelRefusal?.() : undefined
      if (level) return level
      try {
        const answered = await run(context.principal, context, params.id ?? '')
        return answered instanceof Response
          ? answered
          : Response.json(answered, { headers: { 'cache-control': 'no-store' } })
      } catch (error) {
        if (!(error instanceof TranslationRefusal)) throw error
        return problem(error.status, {
          code: CODES[error.status] ?? 'refused',
          title: error.message,
        })
      }
    }
  const bodyOf = async (request: Request): Promise<Body> => {
    const body = await request.json().catch(() => undefined)
    return body && typeof body === 'object' && !Array.isArray(body) ? (body as Body) : {}
  }
  const named = (value: unknown, what: string): string => {
    if (typeof value !== 'string' || !value.trim())
      throw new TranslationRefusal(400, `Name the ${what}.`)
    return value
  }

  return routeTable<RemoteContext>([
    read(
      'translation/page',
      answer((principal, { url }) =>
        translations.status(principal, named(url.searchParams.get('page'), 'page')),
      ),
    ),
    write(
      'POST',
      'translation/page/mark',
      'content',
      answer(async (principal, { request }) => {
        const body = await bodyOf(request)
        return translations.mark(
          principal,
          named(body.page, 'page'),
          named(body.language, 'language'),
        )
      }, true),
    ),
    read(
      'translation/service',
      answer((principal) => translations.service(principal)),
    ),
    read(
      'translation/jobs',
      answer((principal) => translations.list(principal)),
    ),
    write(
      'POST',
      'translation/jobs',
      'content',
      answer(
        async (principal, { request }) =>
          translations.send(principal, sendRequest(await bodyOf(request))),
        true,
      ),
    ),
    read(
      'translation/job',
      answer((principal, { url }) =>
        translations.showFor(
          principal,
          named(url.searchParams.get('page'), 'page'),
          named(url.searchParams.get('language'), 'language'),
        ),
      ),
    ),
    write(
      'POST',
      'translation/file',
      'content',
      answer(
        async (principal, { request }) =>
          translations.takeFile(principal, named((await bodyOf(request)).file, 'file')),
        true,
      ),
    ),
    read(
      'translation/jobs/:id',
      answer((principal, _, id) => translations.show(principal, id)),
    ),
    read(
      'translation/jobs/:id/file',
      answer(async (principal, _, id) => {
        const { name, text } = await translations.file(principal, id)
        return new Response(text, {
          headers: {
            'content-type': 'application/xliff+xml; charset=utf-8',
            'content-disposition': `attachment; filename="${name.replace(/[^\x20-\x7e]/g, '_')}"`,
            'cache-control': 'no-store',
          },
        })
      }),
    ),
    write(
      'POST',
      'translation/jobs/:id/file',
      'content',
      answer(
        async (principal, { request }, id) =>
          translations.take(principal, id, named((await bodyOf(request)).file, 'file')),
        true,
      ),
    ),
    write(
      'POST',
      'translation/jobs/:id/collect',
      'content',
      answer(
        async (principal, { request }, id) =>
          translations.collect(principal, id, { wait: (await bodyOf(request)).wait === true }),
        true,
      ),
    ),
    write(
      'POST',
      'translation/jobs/:id/cancel',
      'content',
      answer((principal, _, id) => translations.cancel(principal, id), true),
    ),
  ])
}
