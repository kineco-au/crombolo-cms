/**
 * Story 852: the site-wide search and sharing values on the remote protocol, for
 * `crombolo seo --profile`: shown, and one changed. docs/remote-protocol.md, "Search settings".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import type { MediaActor } from '@crombolo/content'
import { PROBLEM_TYPE, type ProblemDetails, problemResponse } from '@crombolo/core'
import type { AuditEntryInput, Db } from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { openNamed, type SettingAsked } from './command-place.ts'
import { CommandRefusal, refusalResponse } from './command-refusal.ts'
import type { CromboloConfig } from './config.ts'
import { read, routeTable, write } from './route-table.ts'
import { changeSeo, seoFieldNamed, showSeo } from './seo-changes.ts'
import type { TellOptions } from './without-approval.ts'

/** What a site offers its search settings to the command line under. */
export const SEO_SETTINGS = 'seo-settings'

const NO_STORE = { 'cache-control': 'no-store' }

const problem = (status: number, code: string, title: string) =>
  problemResponse({ type: PROBLEM_TYPE, status, code, title } as ProblemDetails, NO_STORE)

interface Call {
  request: Request
  principal: Principal
}

export interface RemoteSeoHost {
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
}

export function createRemoteSeo(options: {
  db: Db
  config: CromboloConfig
  actorOf(request: Request, principal: Principal): MediaActor
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
  tell: TellOptions
  gated(): boolean
  /** Saved here, so this server reads them again. */
  changed(): void
}): RemoteSeoHost {
  const { db, config } = options

  /** `PUT seo-settings/{field}` with `{ value, workspace?, new? }`: a `null` value removes the saved one. */
  const save = async ({ request, principal }: Call, named: string): Promise<Response> => {
    const field = seoFieldNamed(named)
    const body = (await request.json().catch(() => undefined)) as
      | { value?: unknown; workspace?: unknown; new?: unknown }
      | undefined
    const value = body?.value
    if (value !== null && typeof value !== 'string')
      throw new CommandRefusal('usage', 'Give the value as text, or null to remove it.')
    const from = { source: 'request' as const, ...options.clientAddress(request) }
    const asked: SettingAsked = {
      ...(typeof body?.workspace === 'string' ? { workspace: body.workspace } : {}),
      asker: {
        person: principal,
        ...(body?.new === true
          ? {
              async open(name: string) {
                if (!hasSection(principal, 'site'))
                  throw new CommandRefusal(
                    'refused',
                    'Workspaces are for people who look after content.',
                  )
                const owner = { key: principal.id, name: principal.name }
                return openNamed(db, config, name, owner, from)
              },
            }
          : {}),
      },
      actor: options.actorOf(request, principal),
      gated: options.gated(),
      tell: options.tell,
    }
    const done = await changeSeo(db, config, asked, field, value)
    if (done.changed) {
      options.changed()
      await recordAudit(db, {
        category: 'settings',
        action: 'Save',
        userKey: principal.id,
        userName: principal.name,
        entityType: 'SeoSettings',
        entityKey: field,
        detail: done.workspace,
        ...from,
      })
    }
    return Response.json(done, { headers: NO_STORE })
  }

  const routes = routeTable<Call>([
    read('', async ({ request, principal }) => {
      const workspace = new URL(request.url).searchParams.get('workspace')
      const asked = workspace === null ? {} : { workspace, person: principal }
      return Response.json(await showSeo(db, config, asked), { headers: NO_STORE })
    }),
    // What travels between sites is refused on a locked one inside; the rest is the site's own.
    write('PUT', ':field', 'allowed', (call, { field }) => save(call, field ?? '')),
  ])

  return {
    async handle(request, rest, principal) {
      if (!hasSection(principal, 'settings'))
        return problem(
          403,
          'needs-section',
          "This needs the Settings section, which your groups don't give you.",
        )
      try {
        return (
          (await routes.handle(request, rest, { request, principal })) ??
          problem(404, 'nothing-here', 'There is nothing here')
        )
      } catch (error) {
        if (error instanceof CommandRefusal) return refusalResponse(error)
        throw error
      }
    },
  }
}
