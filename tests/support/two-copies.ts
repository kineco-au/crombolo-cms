/**
 * Two copies of one site, each change of the first taken by the second as a person's site takes
 * it. The bundle may be rewritten on its way, as an older release would have made it.
 */
import { ChangeRepository } from '@crombolo/data'
import { REMOTE_API_PATH } from '@crombolo/server'
import { type ChangeBundle, revertRun } from '@crombolo/transfer'
import { besideRevert, placesBack, readUndo } from '../../packages/server/src/change-undo.ts'
import { packChange } from '../../packages/server/src/remote-changes.ts'
import { someone } from './content-site.ts'
import { type Harness, ORIGIN } from './harness.ts'
import { DA, EN, startOn } from './operation-mixed.ts'
import {
  CONFIG,
  changesOf,
  closeChanges,
  reverted,
  savedStart,
  startOf,
  waitingPublished,
  waitingUndo,
} from './operation-site.ts'
import { untar } from './tar.ts'
import {
  ACCEPT,
  type ContentKind,
  type OperationsSite,
  operationsSite,
  type SavedSite,
  WORKSPACES,
} from './workspace-operations.ts'

export { DA, EN }

type Rewrite = (change: ChangeBundle) => void

export interface Taken {
  status: number
  conflicts: string[]
  notes: string[]
  /** What its publish there said besides. */
  warnings: string[]
  change: ChangeBundle
  /** The workspace it was staged in, which stays open where something was in the way. */
  workspace?: string
}

/** What is done on its way: to the bundle, or in the second site between staging and publish. */
interface Way {
  rewrite?: Rewrite
  staged?: (workspace: string) => Promise<unknown>
}

interface Read {
  isTrashed: boolean
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; name: string; state: string }>
}

const remote = (s: OperationsSite, path: string, init: RequestInit = {}, as: Harness = s.h) =>
  s.h.server.fetch(
    new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
      ...init,
      headers: { cookie: as.cookie(), ...(init.headers as Record<string, string>) },
    }),
  )

export const live = (...cultures: Array<string | null>) => ({
  publishSchedules: cultures.map((culture) => ({ culture })),
})

/** Edits an item as a person does: read, changed and saved. */
export async function edited(
  s: OperationsSite,
  kind: ContentKind,
  key: string,
  values: Record<string, unknown>,
  { culture = null, workspace }: { culture?: string | null; workspace?: string } = {},
) {
  const now = await s.read<Read>(`/${kind}/${key}`, workspace)
  for (const [alias, value] of Object.entries(values)) {
    const own = now.values.find((v) => v.alias === alias && v.culture === culture)
    if (own) own.value = value
    else now.values.push({ alias, culture, segment: null, value })
  }
  return s.ok('PUT', `/${kind}/${key}`, now, workspace)
}

export async function publishedThere(s: OperationsSite, workspace: string) {
  const at = `${WORKSPACES}/${workspace}/publish`
  const plan = (await (await s.send('GET', at)).json()) as { findings: Array<{ id: string }> }
  return s.send('POST', at, { accept: [...ACCEPT, ...plan.findings.map(({ id }) => id)] })
}

type Start = 'mixed' | 'pages' | 'library'

/** The same site as an earlier release left it, on `pages` with a newer draft and a page never published. */
const withDrafts = (site: Start, saved: SavedSite, keys: ReadonlyMap<string, string>) =>
  savedStart(`${site} with drafts in Main`, async () => {
    const s = await operationsSite({ writesMain: '1123', from: saved, config: CONFIG })
    const more = new Map(keys)
    if (site === 'pages') {
      await s.change('document', keys.get('Newer') as string, 'Newer draft')
      more.set('Never', await s.make('document', 'Never made', keys.get('Item') as string))
    }
    await closeChanges(s)
    return { s, more }
  })

/** With `drafts`, what is asked of either's Main is written there and may be left unpublished. */
export async function twoCopies(site: Start = 'mixed', { drafts = false } = {}) {
  const begun = async () => {
    if (site === 'mixed') {
      const { saved, more } = await startOn()
      return { saved, keys: more.keys }
    }
    const { saved, more } = await startOf(site)
    return { saved, keys: new Map([...more.labels].map(([key, name]) => [name, key])) }
  }
  const start = await begun()
  const left = drafts ? await withDrafts(site, start.saved, start.keys) : undefined
  const { saved, keys } = left ? { saved: left.saved, keys: left.more } : start
  const writes = drafts ? { writesMain: '1123' } : {}
  const first = await operationsSite({ ...writes, from: saved, config: CONFIG })
  const second = await operationsSite({ ...writes, from: saved, config: CONFIG })

  const given = async (from: string) => {
    const response = await remote(first, from)
    if (!response.ok) throw new Error(`${from} was not given: ${await response.text()}`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const change = new TextDecoder().decode(untar(bytes).get('change.json'))
    return { bytes, change: JSON.parse(change) as ChangeBundle }
  }

  const sent = async (
    from: string,
    how: 'stage' | 'check',
    rewrite?: Rewrite,
    as?: Harness,
    into?: string,
  ) => {
    const { change, bytes: whole } = await given(from)
    let bytes = whole
    if (rewrite) {
      rewrite(change)
      bytes = packChange(change, new Map()) as Uint8Array<ArrayBuffer>
    }
    const init = {
      method: 'PUT',
      body: bytes,
      headers: {
        'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
        'content-type': 'application/gzip',
      },
    }
    return {
      change,
      answer: await remote(second, `changes?${how}=true${into ? `&into=${into}` : ''}`, init, as),
    }
  }

  const take = async (from: string, way: Rewrite | Way = {}): Promise<Taken> => {
    const { rewrite, staged: between } = typeof way === 'function' ? { rewrite: way } : way
    const { change, answer: staged } = await sent(from, 'stage', rewrite)
    const answer = JSON.parse(await staged.text()) as {
      workspace?: string
      conflicts?: Array<{ says: string }>
      notes?: Array<{ says: string }>
    }
    const says = (list: Array<{ says: string }> = []) => list.map((each) => each.says)
    const conflicts = says(answer.conflicts)
    const warnings: string[] = []
    if (staged.ok && conflicts.length === 0 && answer.workspace) {
      await between?.(answer.workspace)
      const published = await publishedThere(second, answer.workspace)
      if (!published.ok) conflicts.push(await published.text())
      else warnings.push(...(((await published.json()) as { warnings?: string[] }).warnings ?? []))
      await closeChanges(second)
    }
    const { workspace } = answer
    const notes = says(answer.notes)
    return { status: staged.status, conflicts, notes, warnings, change, workspace }
  }

  return {
    first,
    second,
    key(name: string): string {
      const key = keys.get(name)
      if (!key) throw new Error(`The site has no ${name}`)
      return key
    },
    /** Does something in the first site's Main, or publishes there, and takes what it recorded. */
    async carried(act: () => Promise<unknown>, way?: Rewrite | Way): Promise<Taken[]> {
      const held = new Set(await changesOf(first))
      const did = await act()
      if (did instanceof Response && !did.ok) throw new Error(await did.text())
      await closeChanges(first)
      const made = (await changesOf(first)).filter((id) => !held.has(id)).reverse()
      const taken: Taken[] = []
      for (const id of made) taken.push(await take(`changes/${id}/bundle`, way))
      return taken
    },
    /** Works in a workspace of the first, which the second takes while it is open. */
    async carriedOpen(work: (workspace: string) => Promise<unknown>, rewrite?: Rewrite) {
      const workspace = await first.opened(first.fresh('Open'))
      const did = await work(workspace)
      if (did instanceof Response && !did.ok) throw new Error(await did.text())
      const taken = await take(`workspaces/${workspace}/change`, rewrite)
      const published = await publishedThere(first, workspace)
      if (!published.ok) throw new Error(await published.text())
      await closeChanges(first)
      return taken
    },
    /** Works in a workspace of the first and publishes it there. */
    async published(work: (workspace: string) => Promise<unknown>) {
      const workspace = await first.opened(first.fresh('Work'))
      await work(workspace)
      const did = await publishedThere(first, workspace)
      if (!did.ok) throw new Error(await did.text())
    },
    /** Closes the first site's change, for the next thing done to be another. */
    closed: () => closeChanges(first),
    /** Takes one of the first site's changes, the last of them first. */
    take: async (n = 0, rewrite?: Rewrite) =>
      take(`changes/${(await changesOf(first))[n]}/bundle`, rewrite),
    /** Stages the first site's changes in one workspace of the second, oldest first, and leaves it open. */
    async stagedTogether(ids: readonly string[]) {
      let workspace: string | undefined
      const conflicts: string[] = []
      for (const id of ids) {
        const { answer } = await sent(
          `changes/${id}/bundle`,
          'stage',
          undefined,
          undefined,
          workspace,
        )
        const said = (await answer.json()) as {
          workspace?: string
          conflicts?: Array<{ says: string }>
        }
        workspace ??= said.workspace
        conflicts.push(...(said.conflicts ?? []).map(({ says }) => says))
      }
      return { workspace: workspace as string, conflicts }
    },
    /** What the second says one of the first's changes would do, to its administrator or `as`. */
    async checked(n = 0, rewrite?: Rewrite, as?: Harness) {
      const from = `changes/${(await changesOf(first))[n]}/bundle`
      return (await sent(from, 'check', rewrite, as)).answer
    },
    /** Takes what the first site answers at a path of the remote protocol. */
    takeFrom: take,
    /** Every change the first site has, as it gives them now. */
    async again(): Promise<ChangeBundle[]> {
      const out: ChangeBundle[] = []
      for (const id of await changesOf(first))
        out.push((await given(`changes/${id}/bundle`)).change)
      return out
    },
    /** Undoes one of the first site's changes, and publishes what that makes. */
    async undone(n = 0) {
      const undone = await reverted(first, (await changesOf(first))[n] as string)
      const waits = await waitingUndo(undone)
      return waits ? waitingPublished(first, waits) : undone
    },
    /** Undoes its last change in one step, as a release before 0.118.0 did: with the draft beside it. */
    async undoneAtOnce() {
      const key = (await changesOf(first))[0] as string
      const { id } = await first.read<{ id: string }>('/user/current')
      await first.db.transaction(async (tx) => {
        const record = new ChangeRepository(tx)
        const change = await record.byId(key)
        if (!change) throw new Error(`There is no change ${key}`)
        const undo = await readUndo(
          tx,
          change,
          { ...someone({ id }), isAdmin: true },
          async () => true,
        )
        const places = placesBack(tx, undo)
        await places.out()
        const { runId, check } = await revertRun(tx, key, { beside: besideRevert(undo) })
        if (!runId) throw new Error(check.outstanding.map(({ message }) => message).join(' '))
        await tx.q
          .updateTable('content_transfer_run')
          .set({ change_kind: 'revert', name: 'Revert', change_key: runId })
          .where('id', '=', runId)
          .execute()
        await record.items(runId, await places.rest(runId))
      })
      await first.h.server.poll()
    },
    async close() {
      await first.close()
      await second.close()
    },
  }
}

export type TwoCopies = Awaited<ReturnType<typeof twoCopies>>

/** An item's names and texts, and in which languages it is live, as an editor reads it. */
export async function stands(s: OperationsSite, kind: ContentKind, key: string) {
  const response = await s.send('GET', `/${kind}/${key}`)
  if (!response.ok) return undefined
  const { isTrashed, variants, values } = (await response.json()) as Read
  const text = (alias: string, culture: string | null = null) =>
    values.find((v) => v.alias === alias && v.culture === culture)?.value
  const by = <T>(list: readonly T[], as: (each: T) => string) => list.map(as).sort()
  return {
    binned: isTrashed,
    states: by(variants, (v) => `${v.culture ?? 'all'} ${v.name}: ${v.state}`),
    values: by(values, (v) => `${v.alias} ${v.culture ?? 'all'}: ${JSON.stringify(v.value)}`),
    text,
  }
}

/** Who may see a page by a rule of its own; undefined where it has none. */
export async function ruleOf(s: OperationsSite, key: string) {
  const response = await s.send('GET', `/document/${key}/public-access`)
  if (!response.ok) return undefined
  const { groups, loginDocument, errorDocument } = (await response.json()) as {
    groups: Array<{ name: string }>
    loginDocument: { id: string }
    errorDocument: { id: string }
  }
  return {
    groups: groups.map(({ name }) => name),
    login: loginDocument.id,
    error: errorDocument.id,
  }
}

/** What a visitor is served of an item: its names and texts, as sorted words; none where it is down. */
export async function servedOf(s: OperationsSite, kind: 'document' | 'element', key: string) {
  const now = await stands(s, kind, key)
  const response = await s.send('GET', `/${kind}/${key}/published`)
  if (!now || !response.ok) return []
  const { values } = (await response.json()) as Read
  return values.map((v) => `${v.alias} ${v.culture ?? 'all'}: ${v.value}`).sort()
}
