/**
 * The remote protocol's routes for the site's schema files (story 374): `schema`
 * reads them, and `schema/edits` writes and removes them by the definition and
 * applies the change at once, as a type saved in the back office is. Reading
 * takes Pull; changing takes Push and ApplyTypes, at the `content` level.
 * `definitions` is every definition of the site, and `definitions/edits` sets its member types and
 * workflows, for an administrator alone (story 1256).
 */

import type { Principal } from '@crombolo/api-management/domain'
import { RemotePermissions, type RemoteVerb } from '@crombolo/core'
import type { AnswersLost } from '@crombolo/data'
import { GROUPS_NEED_ADMINISTRATOR, isGroupFile, mayChangeGroups } from './group-files.ts'
import type { RequestGate } from './kinds-in-main.ts'
import type { RemoteContext } from './remote-context.ts'
import { any, type Gate, routeTable } from './route-table.ts'
import {
  type createSchemaTransfer,
  type SchemaEdit,
  type SchemaOutcome,
  type SchemaWrites,
  schemaPathOf,
} from './schema-transfer.ts'

interface Problem {
  code: string
  title: string
  detail?: string
  items?: string[]
  lost?: readonly AnswersLost[]
}

/** Story 1256: what a site offers for each, from the command line. */
export const MEMBER_TYPE_EDITS = 'member-type-edits'
export const WORKFLOW_EDITS = 'workflow-edits'

export interface SchemaRouteOptions {
  transfer: () => Pick<
    ReturnType<typeof createSchemaTransfer>,
    'files' | 'edit' | 'definitions' | 'workflowsNow'
  >
  problem(status: number, body: Problem): Response
  /** Whether the site's remote access level is at least this. */
  atLeast(level: 'read' | 'content'): boolean
  /** A refusal naming the level a thing needs. */
  notAtLevel(level: 'read' | 'content', what: string): Response
  may(principal: Principal, verb: RemoteVerb): boolean
  /** Push, and PushProtected where the environment is protected. */
  mayChange(principal: Principal): boolean
  /** Asked before a route that may write runs (story 543). */
  gate?: Gate
  /** Story 684: the gate a workflow naming types and code or settings holds Main's files by. */
  kindsInMain?(
    request: Request,
    principal: Principal,
    paths: Record<string, unknown>,
  ): Promise<RequestGate>
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/** An edit as a request names it, or undefined when it is not one. */
export function schemaEditOf(asked: unknown): SchemaEdit | undefined {
  if (!isRecord(asked) || !isRecord(asked.edits)) return undefined
  const edits: SchemaWrites = {}
  for (const [path, text] of Object.entries(asked.edits)) {
    if (typeof text !== 'string' && text !== null) return undefined
    edits[path] = text
  }
  let base: Record<string, string | null> | undefined
  if (asked.base !== undefined) {
    if (!isRecord(asked.base)) return undefined
    base = {}
    for (const [path, hash] of Object.entries(asked.base)) {
      if (typeof hash !== 'string' && hash !== null) return undefined
      base[path] = hash
    }
  }
  const accept = asked.accept
  if (
    accept !== undefined &&
    !(Array.isArray(accept) && accept.every((id) => typeof id === 'string'))
  )
    return undefined
  return {
    edits,
    ...(base ? { base } : {}),
    ...(accept ? { accept: accept as string[] } : {}),
    retire: asked.retire === true,
    force: asked.force === true,
    dryRun: asked.dryRun === true,
  }
}

const NEEDS_ADMINISTRATOR = {
  code: 'needs-administrator',
  title: 'Only an administrator, signed in, changes member types and workflows here',
  detail:
    'They are the whole site’s, so they are taken only from an administrator signed in as themselves, never from CI, an API client or a tool acting for a person.',
}

/** Paths as the site keeps them, `schema/member-types/…`, by those an edit takes. */
const withoutPrefix = <T>(paths: Readonly<Record<string, T>>): Record<string, T> =>
  Object.fromEntries(
    Object.entries(paths).map(([path, text]) => [path.replace(/^schema\//, ''), text]),
  )

export function createSchemaRoutes(options: SchemaRouteOptions) {
  const { problem, atLeast, notAtLevel, may, mayChange } = options

  const refusal = (outcome: Extract<SchemaOutcome, { ok: false }>) =>
    problem(outcome.status, {
      code: outcome.code ?? 'refused',
      title: outcome.message,
      ...(outcome.problems ? { items: outcome.problems } : {}),
      ...(outcome.lost ? { lost: outcome.lost } : {}),
    })

  const routes = routeTable<RemoteContext>([
    any('schema', 'allowed', ({ request, principal }) => {
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      if (!atLeast('read')) return notAtLevel('read', 'reading the schema')
      if (!may(principal, RemotePermissions.Pull))
        return problem(403, { code: 'forbidden', title: 'You may not read this site’s schema' })
      return Response.json(options.transfer().files(), {
        headers: { 'cache-control': 'private, no-store' },
      })
    }),
    any('schema/edits', 'content', async ({ request, principal }) => {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!atLeast('content')) return notAtLevel('content', 'changes to the schema')
      if (!mayChange(principal))
        return problem(403, { code: 'forbidden', title: 'You may not change this environment' })
      if (!may(principal, RemotePermissions.ApplyTypes))
        return problem(403, {
          code: 'forbidden-structure',
          title: 'You may not change this site’s schema',
          detail: 'Changing content types and data types needs Crombolo.Remote.ApplyTypes.',
        })
      const asked = schemaEditOf(await request.json().catch(() => undefined))
      if (!asked)
        return problem(400, {
          code: 'bad-request',
          title: 'That is not a schema edit',
          detail: 'Send { edits: { <path>: <text> | null }, base?, retire?, force?, dryRun? }.',
        })
      // Story 482: a group's rights arrive only from an administrator, signed in.
      if (!mayChangeGroups(principal)) {
        const here = options.transfer().files().files
        const groups = Object.entries(asked.edits)
          .filter(([path, text]) => {
            const at = path.replaceAll('\\', '/').replace(/^(\.?\/)*(schema\/)?/, '')
            return isGroupFile(at) && text !== null && here[schemaPathOf(at) ?? at] !== text
          })
          .map(([path]) => path)
        if (groups.length > 0) return problem(403, { ...GROUPS_NEED_ADMINISTRATOR, items: groups })
      }
      const gated = await options.kindsInMain?.(
        request,
        principal,
        Object.fromEntries(
          Object.entries(asked.edits).map(([path, text]) => {
            const at = path.replaceAll('\\', '/').replace(/^(\.?\/)*(schema\/)?/, '')
            return [`schema/${schemaPathOf(at) ?? at}`, text]
          }),
        ),
      )
      if (gated instanceof Response) return gated
      const outcome = await options.transfer().edit(
        { id: principal.id, name: principal.name, ipAddress: null },
        // Only an administrator removes what an open workspace changed (story 376).
        { ...asked, force: asked.force === true && principal.isAdmin === true },
      )
      if (outcome.ok) {
        if (gated && !asked.dryRun) await gated.after()
        const { ok: _, ...result } = outcome
        return Response.json(result)
      }
      return refusal(outcome)
    }),
    any('definitions', 'allowed', async ({ request, principal }) => {
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      if (!atLeast('read')) return notAtLevel('read', 'reading the definitions')
      if (!mayChangeGroups(principal)) return problem(403, NEEDS_ADMINISTRATOR)
      return Response.json(await options.transfer().definitions(), {
        headers: { 'cache-control': 'private, no-store' },
      })
    }),
    any('definitions/workflows', 'allowed', async ({ request, principal }) => {
      if (request.method !== 'GET') return new Response(null, { status: 405 })
      if (!atLeast('read')) return notAtLevel('read', 'reading the workflows')
      if (!mayChangeGroups(principal)) return problem(403, NEEDS_ADMINISTRATOR)
      return Response.json(await options.transfer().workflowsNow(), {
        headers: { 'cache-control': 'private, no-store' },
      })
    }),
    any('definitions/edits', 'content', async ({ request, principal }) => {
      if (request.method !== 'POST') return new Response(null, { status: 405 })
      if (!atLeast('content')) return notAtLevel('content', 'changes to the definitions')
      if (!mayChangeGroups(principal)) return problem(403, NEEDS_ADMINISTRATOR)
      if (!mayChange(principal))
        return problem(403, { code: 'forbidden', title: 'You may not change this environment' })
      const sent = schemaEditOf(await request.json().catch(() => undefined))
      if (!sent)
        return problem(400, {
          code: 'bad-request',
          title: 'That is not an edit of the definitions',
          detail: 'Send { edits: { <path>: <text> | null }, base?, accept?, retire?, dryRun? }.',
        })
      const asked = {
        ...sent,
        edits: withoutPrefix(sent.edits),
        ...(sent.base ? { base: withoutPrefix(sent.base) } : {}),
        force: false,
      }
      const gated = await options.kindsInMain?.(request, principal, sent.edits)
      if (gated instanceof Response) return gated
      const outcome = await options
        .transfer()
        .edit({ id: principal.id, name: principal.name, ipAddress: null }, asked, 'administrator')
      if (!outcome.ok) return refusal(outcome)
      if (gated && !asked.dryRun) await gated.after()
      const { ok: _, ...result } = outcome
      return Response.json(result)
    }),
  ])

  return {
    /** The capabilities these routes add to discovery, at the site's level. */
    capabilities(): string[] {
      return [
        ...(atLeast('read') ? ['schema-files'] : []),
        ...(atLeast('content') ? ['schema-edit', MEMBER_TYPE_EDITS, WORKFLOW_EDITS] : []),
      ]
    },

    /** Whether the person may change the schema here. */
    mayEdit(principal: Principal): boolean {
      return (
        atLeast('content') && mayChange(principal) && may(principal, RemotePermissions.ApplyTypes)
      )
    },

    routes,

    /** Answers one of these routes, or undefined when `what` is none of them. */
    handle(request: Request, principal: Principal, what: string): Promise<Response | undefined> {
      return routes.handle(
        request,
        what,
        { request, url: new URL(request.url), principal },
        options.gate,
      )
    },
  }
}
