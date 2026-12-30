/**
 * Public access: which documents are protected, and by what.
 *
 * A rule names member groups **or** individual members, never both — Umbraco
 * calls the mixture ambiguous and refuses it, and so do we, because the two are
 * different intentions and the editor offers them as a choice. The rules are
 * `publicAccessRuleBreak`'s, which the command line keeps too.
 */
import type { DocumentOperations } from '@crombolo/content'
import { userActor } from '@crombolo/content/rules'
import { coveredProblem, notFound, problemDetails, problemResponse } from '@crombolo/core'
import type { PublicAccessPort, PublicAccessStatus } from '../ports-members.ts'
import { absentFromRule, publicAccessRuleBreak } from '../public-access-rules.ts'
import type { ManagementApiRouter, RequestContext } from '../router.ts'
import { readBody } from './document.ts'

const refId = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null
  const id = (value as Record<string, unknown>).id
  return typeof id === 'string' && id ? id : null
}

const names = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === 'string' && v.trim() !== '')
    : []

/** Umbraco's `PublicAccessOperationStatus`, as the problem details the client reads. */
function statusResponse(
  status: PublicAccessStatus | 'forbidden' | 'covered',
  ok: () => Response,
): Response {
  switch (status) {
    case 'ok':
      return ok()
    case 'covered':
      return problemResponse(
        problemDetails({ title: 'Could not change public access', status: 409 }),
      )
    case 'forbidden':
      return problemResponse(
        problemDetails({ title: 'Could not change public access', status: 403 }),
      )
    case 'content-not-found':
      return problemResponse(notFound('The document could not be found'))
    case 'login-node-not-found':
      return problemResponse(notFound('The login page could not be found'))
    case 'error-node-not-found':
      return problemResponse(notFound('The error page could not be found'))
    default:
      return problemResponse(
        problemDetails({
          title: 'Entry not found',
          detail: 'The specified entry was not found.',
          status: 404,
        }),
      )
  }
}

export function registerPublicAccessHandlers(
  router: ManagementApiRouter,
  port: PublicAccessPort,
  /** Writes go through these when present, so they are announced as any document write is (story 170). */
  operations?: DocumentOperations,
): void {
  const actorOf = (ctx: RequestContext) =>
    userActor(ctx.principal as NonNullable<typeof ctx.principal>, ctx.client ?? {})
  router.handle('GetDocumentByIdPublicAccess', async (ctx) => {
    const result = await port.entry(
      ctx.params.id as string,
      ctx.url.searchParams.get('includeAncestors') === 'true',
    )
    if (result.status !== 'ok' || !result.entry)
      return statusResponse(result.status, () => new Response(null, { status: 404 }))
    return Response.json(result.entry)
  })

  /** Story 669: a page a workflow covers is changed in a workspace, its access included. */
  const covered = async (ctx: RequestContext) => {
    const refusal = await operations?.coveredRefusal(actorOf(ctx), {
      key: ctx.params.id as string,
      does: 'change',
    })
    return refusal?.covered
      ? problemResponse(coveredProblem(refusal.covered, refusal.reason))
      : undefined
  }

  const answer = async (
    ctx: RequestContext,
    status: PublicAccessStatus | 'forbidden' | 'covered' | 'in-bin',
    ok: () => Response,
  ) =>
    status === 'in-bin'
      ? problemResponse(
          problemDetails({
            title: 'Could not change public access',
            detail: await operations?.inBinWords(actorOf(ctx), ctx.params.id as string),
            status: 409,
          }),
        )
      : statusResponse(status, ok)

  const write = async (ctx: RequestContext, ok: () => Response, change: 'added' | 'set') => {
    const refused = await covered(ctx)
    if (refused) return refused
    const body = await readBody(ctx)
    const login = refId(body.loginDocument)
    const error = refId(body.errorDocument)
    const memberGroupNames = names(body.memberGroupNames)
    const memberUserNames = names(body.memberUserNames)
    switch (
      publicAccessRuleBreak({
        loginDocumentKey: login,
        errorDocumentKey: error,
        memberGroupNames,
        memberUserNames,
      })
    ) {
      case 'no-login-page':
        return problemResponse(notFound('The login page could not be found'))
      case 'no-error-page':
        return problemResponse(notFound('The error page could not be found'))
      case 'no-one':
        return problemResponse(
          problemDetails({
            title: 'No allowed entities given',
            detail: 'Both MemberGroups and Members were empty, thus no entities can be allowed.',
            status: 400,
          }),
        )
      case 'ambiguous':
        return problemResponse(
          problemDetails({
            title: 'Ambiguous Rule',
            detail:
              'The specified rule is ambiguous, because both member groups and member names were given.',
            status: 400,
          }),
        )
    }
    const { absent, ...found } = await port.named({ memberGroupNames, memberUserNames })
    const missing = absentFromRule(absent)
    if (missing)
      return problemResponse(
        problemDetails({ title: 'Could not change public access', detail: missing, status: 400 }),
      )
    const input = {
      loginDocumentKey: login as string,
      errorDocumentKey: error as string,
      ...found,
    }
    const status = operations
      ? await operations.setPublicAccess(actorOf(ctx), ctx.params.id as string, input, change)
      : await port.save(ctx.params.id as string, input)
    return answer(ctx, status, ok)
  }

  router.handle('PostDocumentByIdPublicAccess', (ctx) =>
    write(ctx, () => new Response(null, { status: 201 }), 'added'),
  )
  router.handle('PutDocumentByIdPublicAccess', (ctx) =>
    write(ctx, () => new Response(null, { status: 200 }), 'set'),
  )

  router.handle(
    'DeleteDocumentByIdPublicAccess',
    async (ctx) =>
      (await covered(ctx)) ??
      answer(
        ctx,
        operations
          ? await operations.removePublicAccess(actorOf(ctx), ctx.params.id as string)
          : await port.remove(ctx.params.id as string),
        () => new Response(null, { status: 200 }),
      ),
  )
}
