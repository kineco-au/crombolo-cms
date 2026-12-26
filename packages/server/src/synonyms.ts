/**
 * Words that mean the same in site search (story 596), read and changed where the request
 * works, for the back office and the remote protocol alike. docs/search.md, "Synonyms".
 */
import type { Principal } from '@crombolo/api-management/domain'
import { hasSection } from '@crombolo/api-management/domain'
import { normaliseUuid, type SynonymGroup } from '@crombolo/core'
import {
  type AuditEntryInput,
  type Db,
  groupWith,
  LanguageRepository,
  Locks,
  SETTINGS_SYNONYMS_FILE,
  searchProvidersOf,
  synonymsToSend,
  synonymWord,
} from '@crombolo/data'
import { recordAudit } from './adapters/audit.ts'
import { workspaceLanguages } from './adapters/workspace-languages-read.ts'
import { type CromboloConfig, contentLocked } from './config.ts'
import { type Gate, read, routeTable, write } from './route-table.ts'
import { inSettingsPlace, type SettingsScope, settingsPlace } from './settings-edits.ts'
import { readSynonyms, writeSynonyms } from './settings-files.ts'
import { currentWorkspace } from './workspaces.ts'

/** What a site offers its synonyms to another, or the command line, under. */
export const SYNONYMS = 'synonyms'

export const LONGEST_SYNONYM = 100
export const MOST_SYNONYMS = 50

const NO_STORE = { 'cache-control': 'no-store' }

const refuse = (status: number, code: string, title: string) =>
  Response.json({ title, code, status, detail: title }, { status, headers: NO_STORE })

/** The words asked for, tidied and without repeats, or why they are refused. Pure. */
export function synonymWords(given: unknown): string[] | string {
  if (!Array.isArray(given) || given.some((word) => typeof word !== 'string'))
    return 'Give the words as a list.'
  const words = new Map<string, string>()
  for (const typed of given as string[]) {
    const word = typed.normalize('NFC').replace(/\s+/g, ' ').trim()
    const folded = synonymWord(word)
    if (!folded) return `“${word}” has no letters or numbers to search for.`
    if ([...word].length > LONGEST_SYNONYM)
      return `A word or phrase is at most ${LONGEST_SYNONYM} characters.`
    if (!words.has(folded)) words.set(folded, word)
  }
  if (words.size < 2) return 'Give two words or more that mean the same.'
  if (words.size > MOST_SYNONYMS) return `At most ${MOST_SYNONYMS} words go together.`
  return [...words.values()]
}

/** Said of a word another group has. Pure. */
export function takenSays(word: string, group: SynonymGroup): string {
  const others = group.words.filter((other) => synonymWord(other) !== synonymWord(word))
  return `“${word}” is already with ${others.join(', ')}.`
}

const listed = (groups: readonly SynonymGroup[]) =>
  [...groups].sort((a, b) => (a.words[0] ?? '').localeCompare(b.words[0] ?? ''))

interface Call {
  request: Request
  principal: Principal
}

export interface SynonymsHost {
  /** Answers below `synonyms`: the list, `check`, a new group, and one group's change or removal. */
  handle(request: Request, rest: string, principal: Principal): Promise<Response>
}

export function createSynonyms(options: {
  db: Db
  config: CromboloConfig
  gate?: Gate
  settingsScope: SettingsScope
  clientAddress(request: Request): Partial<Pick<AuditEntryInput, 'ipAddress' | 'forwardedFor'>>
  /** Main's synonyms changed, so what answers site search is to be told. */
  changed?: () => void
}): SynonymsHost {
  const { db, config } = options
  const provider = () => searchProvidersOf(db).site
  const place = () => settingsPlace(db, SETTINGS_SYNONYMS_FILE)

  /** The languages of where the request works: the workspace's own, else Main's. */
  const languagesHere = async (): Promise<string[]> => {
    const workspace = currentWorkspace()
    const own = workspace && (await workspaceLanguages(db, workspace.id))
    return (own ?? (await new LanguageRepository(db).all())).map((l) => l.isoCode)
  }

  const answering = async () => {
    const { health } = provider()
    if (!health) return true
    return health.call(provider()).then(
      (found) => found.ok,
      () => false,
    )
  }

  const audit = ({ request, principal }: Call, action: string, group: SynonymGroup) =>
    recordAudit(db, {
      category: 'settings',
      action,
      source: 'request',
      userKey: principal.id,
      userName: principal.name,
      entityType: 'Synonyms',
      entityKey: group.id,
      entityName: group.words.join(', '),
      detail: [group.culture, currentWorkspace()?.name].filter(Boolean).join(' · ') || null,
      ...options.clientAddress(request),
    })

  async function list(): Promise<Response> {
    if (!provider().synonyms) return Response.json({ takes: false }, { headers: NO_STORE })
    const [text, up, languages] = await Promise.all([place().read(), answering(), languagesHere()])
    return Response.json(
      {
        takes: true,
        answering: up,
        locked: contentLocked(config),
        languages,
        items: listed(readSynonyms(text)),
      },
      { headers: NO_STORE },
    )
  }

  /** What the request asks a group to be, given what it is, or why it is refused. */
  async function wanted(
    call: Call,
    groups: readonly SynonymGroup[],
    was?: SynonymGroup,
  ): Promise<SynonymGroup | Response> {
    const body = (await call.request.json().catch(() => undefined)) as
      | { words?: unknown; culture?: unknown }
      | undefined
    if (!body || typeof body !== 'object') return refuse(400, 'bad-query', 'Give the words.')
    const words = synonymWords(body.words ?? was?.words)
    if (typeof words === 'string') return refuse(400, 'bad-query', words)
    let culture = was?.culture ?? null
    if (body.culture !== undefined && body.culture !== was?.culture) {
      const named = body.culture === null ? null : String(body.culture)
      const languages = await languagesHere()
      const found = languages.find((iso) => iso.toLowerCase() === named?.toLowerCase())
      if (named !== null && !found)
        return refuse(
          400,
          'bad-query',
          `The site has no language “${named}”: it has ${languages.join(', ')}.`,
        )
      culture = found ?? null
    }
    for (const word of words) {
      const other = groupWith(groups, word, was?.id)
      if (other) return refuse(409, 'word-taken', takenSays(word, other))
    }
    return { id: was?.id ?? normaliseUuid(crypto.randomUUID()), words, culture }
  }

  /** Reads the groups, and saves what `change` makes of them, one request at a time. */
  async function changing(
    call: Call,
    action: string,
    change: (
      groups: SynonymGroup[],
    ) => Promise<{ groups: SynonymGroup[]; group: SynonymGroup } | Response>,
  ): Promise<Response> {
    if (!provider().synonyms)
      return refuse(400, 'no-synonyms', 'Site search on this site does not take synonyms.')
    const outcome = await db.locks.withLock(Locks.KeyValues, async () => {
      const at = place()
      const result = await change(readSynonyms(await at.read()))
      if (result instanceof Response) return result
      const refused = await at.write(writeSynonyms(result.groups), call.principal.id)
      return refused ? refuse(400, 'too-large', refused) : result.group
    })
    if (outcome instanceof Response) return outcome
    await audit(call, action, outcome)
    if (!currentWorkspace()) options.changed?.()
    return Response.json(outcome, { headers: NO_STORE })
  }

  const gone = () => refuse(404, 'not-found', 'These synonyms are no longer here.')
  const same = (id: string | undefined) => (group: SynonymGroup) => group.id === id?.toLowerCase()

  async function check(): Promise<Response> {
    const { synonymsDiffer, synonyms } = provider()
    if (!synonyms || !synonymsDiffer)
      return refuse(400, 'no-synonyms', 'Site search on this site does not take synonyms.')
    const { groups, cultures } = await synonymsToSend(db)
    try {
      const { missing, extra } = await synonymsDiffer.call(provider(), groups, cultures)
      return Response.json(
        {
          provider: provider().name,
          same: missing.length === 0 && extra.length === 0,
          missing: listed(groups.filter((group) => missing.includes(group.id))),
          extra: extra.length,
        },
        { headers: NO_STORE },
      )
    } catch {
      return refuse(503, 'search-unavailable', 'Site search is not answering now.')
    }
  }

  const routes = routeTable<Call>([
    read('', list),
    read('check', check),
    write('POST', '', 'content', (call) =>
      changing(call, 'Add', async (groups) => {
        const group = await wanted(call, groups)
        return group instanceof Response ? group : { groups: [...groups, group], group }
      }),
    ),
    write('PUT', ':id', 'content', (call, { id }) =>
      changing(call, 'Save', async (groups) => {
        const was = groups.find(same(id))
        if (!was) return gone()
        const group = await wanted(call, groups, was)
        if (group instanceof Response) return group
        return { groups: groups.map((other) => (other === was ? group : other)), group }
      }),
    ),
    write('DELETE', ':id', 'content', (call, { id }) =>
      changing(call, 'Remove', async (groups) => {
        const group = groups.find(same(id))
        return group ? { groups: groups.filter((other) => other !== group), group } : gone()
      }),
    ),
  ])

  return {
    async handle(request, rest, principal) {
      if (!hasSection(principal, 'settings'))
        return refuse(403, 'forbidden', 'You may not see or change synonyms here')
      return inSettingsPlace(
        options.settingsScope,
        request,
        principal as unknown as Parameters<SettingsScope>[1],
        async () =>
          (await routes.handle(request, rest, { request, principal }, options.gate)) ??
          refuse(404, 'not-found', 'Nothing here'),
      )
    },
  }
}
