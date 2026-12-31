/**
 * Story 1049: a second site that takes each change of a first, by the requests a person's site
 * makes, and is compared with it after each. docs/testing.md, "Carried to a second site".
 */
import { normaliseUuid } from '@crombolo/core'
import { ChangeRepository, type DialectName } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import type { ChangeBundle } from '@crombolo/transfer'
import { giveAdminsInstallCode, ORIGIN, V1 } from './harness.ts'
import { breaks, type Fault, type Labels } from './operation-rules.ts'
import { CONFIG, closeChanges, savedStart, type Written } from './operation-site.ts'
import { untar } from './tar.ts'
import { apart, type Difference, type Whole, wholeSite } from './whole-site.ts'
import { ACCEPT, type OperationsSite, operationsSite, WORKSPACES } from './workspace-operations.ts'

const JSON_TYPE = { 'content-type': 'application/json' }

const remote = (s: OperationsSite, path: string, init: RequestInit = {}) =>
  s.h.server
    .fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        ...init,
        headers: { cookie: s.h.cookie(), ...(init.headers as Record<string, string>) },
      }),
    )
    .catch((error: unknown) => new Response(String(error), { status: 500 }))

/** Asks a site for what another was asked, what it makes under the same key. */
async function ask(s: OperationsSite, { method, path, body, made }: Written): Promise<string[]> {
  const isText = typeof body === 'string'
  const sent = made && isText ? JSON.stringify({ ...JSON.parse(body), id: made }) : body
  const answer = await s.h.call(path, {
    method,
    ...(isText ? { headers: JSON_TYPE } : {}),
    ...(sent === undefined ? {} : { body: sent }),
  })
  return answer.ok
    ? []
    : [`done by hand there too, it was refused: ${answer.status} ${await answer.text()}`]
}

/**
 * The start of the second: what the first began with, made in another order, so that its items,
 * types and languages have other ids and are read otherwise; with things of its own in its bin.
 */
export interface SecondStart {
  /** Tells one start from another; the second of a name is made once for each process. */
  name: string
  from: OperationsSite
  writes: readonly Written[]
  /** Type files of its own. */
  files?: Record<string, string>
  /** Once it has its languages and nothing in them. */
  languages?(s: OperationsSite): Promise<void>
  /** What it does before and after it is filled. */
  before?(s: OperationsSite): Promise<void>
  after?(s: OperationsSite): Promise<void>
}

const folderOf = (file = '') => /\/media\/([0-9a-f]{8})\//.exec(file)?.[1]

/** A file made goes in a folder named by the start of a new id: here it is the one it has elsewhere. */
async function withFolder(folder: string, make: () => Promise<void>): Promise<void> {
  const { randomUUID } = crypto
  crypto.randomUUID = (() => `${folder}${randomUUID.call(crypto).slice(8)}`) as typeof randomUUID
  try {
    await make()
  } finally {
    crypto.randomUUID = randomUUID
  }
}

const ITEM_MADE = new RegExp(`^${V1}/(document|media|element|element/folder)$`)

async function filled(s: OperationsSite, { writes, from, languages }: SecondStart): Promise<void> {
  const ok = async (write: Written) => {
    const refused = await ask(s, write)
    if (refused.length > 0) throw new Error(`${write.method} ${write.path}: ${refused.join()}`)
  }
  const makes = writes.filter((w) => w.made && ITEM_MADE.test(w.path))
  const rest = writes.filter((w) => !makes.includes(w))
  const its = (w: Written) => makes.some(({ made }) => w.path.includes(made as string))
  const isLanguage = (w: Written) => w.path === `${V1}/language`
  for (const write of rest.filter(isLanguage)) await ok(write)
  await languages?.(s)
  for (const write of rest.filter((w) => !its(w) && !isLanguage(w))) await ok(write)
  type Made = { parent?: { id: string } | null }
  const parentOf = (w: Written) => (JSON.parse(w.body as string) as Made).parent?.id ?? null
  const under = (parent: string | null) => makes.filter((w) => parentOf(w) === parent)
  const began = await wholeSite(from)
  const make = async (parent: string | null): Promise<void> => {
    for (const each of under(parent).reverse()) {
      const folder = folderOf(began.get(`item ${each.made}`)?.get('umbracoFile'))
      await (folder ? withFolder(folder, () => ok(each)) : ok(each))
      await make(each.made as string)
    }
  }
  await make(null)
  for (const write of rest.filter(its)) await ok(write)
  for (const kind of ['document', 'media'])
    for (const parent of [null, ...makes.map((w) => w.made as string)]) {
      const own = under(parent).filter((w) => w.path === `${V1}/${kind}`)
      if (own.length < 2) continue
      const sorting = own.map(({ made: id }, sortOrder) => ({ id, sortOrder }))
      const body = JSON.stringify({ parent: parent ? { id: parent } : null, sorting })
      await ok({ method: 'PUT', path: `${V1}/${kind}/sort`, body })
    }
  // As a copy does, it holds the changes its source holds (731).
  const run = await s.db.q.selectFrom('content_transfer_run').select('id').executeTakeFirst()
  if (run)
    await new ChangeRepository(s.db).heldWith(
      await new ChangeRepository(from.db).heldKeys(),
      String(run.id),
    )
}

/** What was said of the change a comparison follows, and the sites as they were before it. */
export interface Taking {
  was: { first: Whole; second: Whole }
  now: { first: Whole; second: Whole }
  /** What the answer named as left out. */
  left: readonly string[]
}

export interface MayDiffer {
  /** The story that decided it. */
  story: number
  why: string
  allows(difference: Difference, taking: Taking): boolean
}

const part = (whole: Whole, thing: string, of: string) => whole.get(thing)?.get(of)
const isText = (of: string) => !/^(there|kind|type|in|bin|for|time|live|file|order)\b/.test(of)

/**
 * What a second site may have otherwise than the first, each decided by a story. A fault never
 * goes here: it waits in `operation-pairs-waiting.ts`.
 */
export const MAY_DIFFER: readonly MayDiffer[] = [
  {
    story: 430,
    why: 'a change destroys nothing: what is deleted for good arrives in the bin',
    allows: ({ thing, part: of, first, second }, { was }) =>
      thing.startsWith('item ') &&
      of === 'there' &&
      first === undefined &&
      second === 'in the bin' &&
      was.first.has(thing),
  },
  {
    story: 1043,
    why: 'what a change edits and bins goes as a deletion: the other bin has the text from before',
    allows: ({ thing, part: of, second }, { was, now }) =>
      isText(of) &&
      part(now.first, thing, 'bin') === 'in the bin' &&
      part(now.second, thing, 'bin') === 'in the bin' &&
      part(was.first, thing, 'bin') === 'out of the bin' &&
      second === part(was.second, thing, of),
  },
  {
    story: 793,
    why: 'a draft of what is live there is left where it was written, and the answer names it',
    allows: ({ thing, part: of, second }, { was, now, left }) => {
      const names = [...(now.first.get(thing) ?? [])].flatMap(([each, says]) =>
        /^name\b/.test(each) ? [`"${says}"`] : [],
      )
      // In a language that isn't live there, nothing is left: a draft of it arrives (1044).
      const culture = / in (\S+)$/.exec(of)?.[1]
      const isLive = [...(was.second.get(thing)?.keys() ?? [])].some((each) =>
        culture ? each === `live name in ${culture}` : /^live name\b/.test(each),
      )
      return (
        isText(of) &&
        isLive &&
        second === part(was.second, thing, of) &&
        left.some((says) => / is left /.test(says) && names.some((name) => says.includes(name)))
      )
    },
  },
  {
    story: 1204,
    why: 'a member type is the site’s own setting, so none is taken, and the answer names it',
    allows: ({ thing }, { left }) => {
      const [, path] = /^file (schema\/member-types\/.+)$/.exec(thing) ?? []
      return path !== undefined && left.some((says) => says.includes(`"${path}"`))
    },
  },
  {
    story: 927,
    why: 'the version of a site’s definitions is its own',
    allows: ({ thing, first = '', second = '' }) => {
      const bare = (says: string) => says.replace(/version: '[^']*'/, '')
      return thing === 'file schema/schema.ts' && bare(first) === bare(second)
    },
  },
]

/**
 * Why the second may refuse a change whole, saying so, each decided by a story. The two part there,
 * so the sequence ends.
 */
export interface MayRefuse {
  story: number
  why: string
  allows(says: string, now: Whole): boolean
}
const USED = /"([^"]+)" is still used here by /
export const MAY_REFUSE: readonly MayRefuse[] = [
  {
    story: 1043,
    why: 'what is still used is not deleted: the first took it away all the same, and is still using it',
    allows(says, now) {
      const name = USED.exec(says)?.[1]
      const out = [...now].filter(([thing]) => thing.startsWith('item '))
      const gone = (key: string) => now.get(`item ${key}`)?.get('bin') !== 'out of the bin'
      return (
        name !== undefined &&
        out.some(
          ([, parts]) =>
            parts.get('bin') === 'out of the bin' &&
            [...parts].some(([of, value]) => isText(of) && keysIn(value).some(gone)),
        )
      )
    },
  },
]
const keysIn = (value: string) =>
  [...value.matchAll(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/g)].map(
    ([key]) => normaliseUuid(key),
  )

const idOf = ({ thing, part: of }: Difference) => `${thing}|${of}`

/** What differs and may not: nothing allows it, and it wasn't so already. */
export function notAllowed(
  differences: readonly Difference[],
  taking: Taking,
  allowed: Map<string, Difference>,
): Difference[] {
  const before = new Map(allowed)
  allowed.clear()
  return differences.filter((each) => {
    const was = before.get(idOf(each))
    const same = was && was.first === each.first && was.second === each.second
    if (!same && !MAY_DIFFER.some((rule) => rule.allows(each, taking))) return true
    allowed.set(idOf(each), each)
    return false
  })
}

const shown = (says: string | undefined) => (says === undefined ? 'nothing' : `“${says}”`)

function said(
  { thing, part: of, first, second }: Difference,
  labels: Labels,
  ...sites: readonly Whole[]
): string {
  const [what, ...named] = thing.split(' ')
  const key = named.join(' ')
  const called = (each: string) => {
    const its = sites.map((site) => site.get(`item ${each}`)).find(Boolean)
    const [, name] = [...(its ?? [])].find(([word]) => /^name\b/.test(word)) ?? []
    return labels.get(each) ?? (name ? `<${name}>` : each)
  }
  const name = what === 'item' ? called(key) : thing
  const keys = (list = '') => list.split(',').map(called)
  if (of === 'there')
    return second === undefined ? `${name} is not there` : `${name} is there, ${second}`
  if (of === 'order')
    return `in ${called(key)} the order is ${keys(second).join(', ')}, not ${keys(first).join(', ')}`
  return `${name}: ${of} is ${shown(second)}, not ${shown(first)}`
}

export interface SecondSite {
  s: OperationsSite
  /** Takes an open workspace of the first, which is published there next. */
  takeOpen(workspace: string): Promise<void>
  /** Takes what the first site's Main did last, and compares the two. Without a change, by hand. */
  follow(did: { changes: readonly string[]; writes: readonly Written[] }): Promise<Fault[]>
  steps: string[]
  /** Set once it refused a change for a reason a story decided: the two are not compared after. */
  parted: boolean
  close(): Promise<void>
}

export async function secondSite(
  first: OperationsSite,
  start: SecondStart,
  labels: Labels,
  dialect?: DialectName,
): Promise<SecondSite> {
  const on = dialect ? { dialect } : {}
  const { saved } = await savedStart(`${start.name}, the second on ${dialect}`, async () => {
    const s = await operationsSite({
      writesMain: '1124',
      config: CONFIG,
      ...on,
      ...(start.files ? { files: start.files } : {}),
    })
    await giveAdminsInstallCode(s.h)
    await start.before?.(s)
    await filled(s, start)
    await start.after?.(s)
    await closeChanges(s)
    return { s, more: undefined }
  })
  const s = await operationsSite({ writesMain: '1124', from: saved, config: CONFIG, ...on })
  let was = { first: await wholeSite(first), second: await wholeSite(s) }
  /** What differs for a reason, and what is the second's own from the start. */
  const allowed = new Map<string, Difference>()
  const begins = apart(was.first, was.second)
  for (const each of begins)
    if (each.first === undefined && each.part === 'there') allowed.set(idOf(each), each)
    else
      throw new Error(
        `The second site begins otherwise: ${said(each, labels, was.first, was.second)}`,
      )
  const steps: string[] = []

  /** Whether a conflict is over what an item says, and not its address or its place. */
  const ofText = (says: string) => /changed here since|not as the change found it/.test(says)
  /** What the second had of an item a conflict names, where that says why. */
  const draftOf = (pages: readonly string[]): string => {
    if ([...allowed.keys()].some((id) => pages.some((key) => id.startsWith(`item ${key}|`))))
      return ', over what was left there'
    const drafted = pages.some((key) => {
      const its = was.second.get(`item ${key}`) ?? new Map<string, string>()
      return [...its].some(
        ([of, says]) => its.has('live name') && isText(of) && its.get(`live ${of}`) !== says,
      )
    })
    return drafted ? ', over a draft both had' : ''
  }

  /** Stages a change and publishes it: what it left out, or why it was not taken. */
  const take = async (from: string): Promise<{ left: string[]; faults: string[] }> => {
    const refused = (says: string) => ({ left: [], faults: [says] })
    const given = await remote(first, from)
    if (!given.ok) return refused(`the change was not given: ${await given.text()}`)
    const bytes = new Uint8Array(await given.arrayBuffer())
    const bundle = JSON.parse(
      new TextDecoder().decode(untar(bytes).get('change.json')),
    ) as ChangeBundle
    const staged = await remote(s, 'changes?stage=true', {
      method: 'PUT',
      body: bytes,
      headers: {
        'crombolo-sha256': given.headers.get('crombolo-sha256') as string,
        'content-type': 'application/gzip',
      },
    })
    const text = await staged.text()
    if (staged.status >= 500) return refused(`it was not staged: ${staged.status} ${text}`)
    const answer = JSON.parse(text) as {
      workspace?: string
      conflicts?: Array<{ says: string; page?: string }>
      notes?: Array<{ says: string }>
    }
    const pagesOf = (says: string) =>
      bundle.pages
        .filter(({ before, after }) =>
          [before, after].some((state) => state && says.includes(`"${state.name}"`)),
        )
        .map(({ key }) => key)
    const conflicts = (answer.conflicts ?? []).map(
      ({ says, page }) =>
        `it has a conflict${ofText(says) ? draftOf(page ? [page] : pagesOf(says)) : ''}: ${says}`,
    )
    if (conflicts.length > 0) return { left: [], faults: conflicts }
    if (!staged.ok) return refused(`it was not staged: ${staged.status} ${text}`)
    const left = (answer.notes ?? []).map(({ says }) => says)
    steps.push(
      `the other site takes it: ${bundle.pages.length} items, ${bundle.files.length} files${left.length > 0 ? ` (${left.join(' ')})` : ''}`,
    )
    if (!answer.workspace) return { left, faults: [] }
    const at = `${WORKSPACES}/${answer.workspace}/publish`
    const plan = (await (await s.send('GET', at)).json()) as { findings: Array<{ id: string }> }
    const published = await s.send('POST', at, {
      accept: [...ACCEPT, ...plan.findings.map((f) => f.id)],
    })
    if (!published.ok) return refused(`it was not published there: ${await published.text()}`)
    await published.text()
    return { left, faults: [] }
  }

  /** What came of the open workspace it took. */
  let open: Awaited<ReturnType<typeof take>> | undefined
  const site: SecondSite = {
    s,
    steps,
    parted: false,
    async takeOpen(workspace) {
      if (!site.parted) open = await take(`workspaces/${workspace}/change?files=true`)
    },
    async follow({ changes, writes }) {
      if (site.parted) return []
      const left: string[] = []
      const faults: string[] = []
      for (const change of changes) {
        const taken = open ?? (await take(`changes/${change}/bundle?files=true`))
        open = undefined
        if (taken.faults.length > 0) {
          const now = await wholeSite(first)
          const decided = (says: string) => MAY_REFUSE.some((rule) => rule.allows(says, now))
          if (taken.faults.every(decided)) {
            steps.push(`the other site refuses it: ${taken.faults.join(' ')}`)
            site.parted = true
            return []
          }
        }
        left.push(...taken.left)
        faults.push(...taken.faults)
      }
      if (changes.length === 0)
        for (const write of writes) {
          // Emptying a bin is told to nobody (430).
          if (/\/recycle-bin\//.test(write.path) && write.method === 'DELETE') continue
          const its = (await wholeSite(first)).get(`item ${write.path.split('/').at(-1)}`)
          const folder = folderOf(its?.get('umbracoFile'))
          const asked = async () => void faults.push(...(await ask(s, write)))
          await (folder ? withFolder(folder, asked) : asked())
        }
      await closeChanges(s)
      const now = { first: await wholeSite(first), second: await wholeSite(s) }
      const differences = notAllowed(apart(now.first, now.second), { was, now, left }, allowed)
      was = now
      faults.push(...differences.map((each) => said(each, labels, now.first, now.second)))
      return breaks('carried', faults)
    },
    close: () => s.close(),
  }
  return site
}
