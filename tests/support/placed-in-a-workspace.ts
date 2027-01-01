/** Stories 1021 and 1024: a tree of items moved, binned, deleted and made in, in a workspace and in Main. */
import { expect } from 'bun:test'
import { children, reasonOf, stateOf } from './operation-rules.ts'
import { type Name, type SequenceSite, sequenceSite, type Tree } from './operation-site.ts'
import { deletedOut, takenOut } from './out-of-the-bin.ts'
import { expectUndamaged } from './undamaged.ts'

/** Above holds Item, which holds Below, which holds Deep; and Target and Spare stand beside it. */
export async function using(
  tree: Tree,
  act: (t: ReturnType<typeof trying>) => Promise<void>,
  /** Opens the workspace: an import is staged in one of its own. */
  open: (s: SequenceSite) => Promise<string> = (s) => s.opened('Here'),
) {
  const s = await sequenceSite(tree)
  try {
    await act(trying(s, tree, await open(s)))
    await expectUndamaged(s.h)
  } finally {
    await s.close()
  }
}
function trying(s: SequenceSite, tree: Tree, here: string) {
  const of = ({ pages: 'document', media: 'media', library: 'element' } as const)[tree]
  const key = (name: string) => s.keys[name as Name] ?? name
  /** The Library's folders are Main's, and Deep is an item in one. */
  const at = (name: string) =>
    of === 'element' && name !== 'deep' && name in s.keys ? `${of}/folder` : of
  const send = (method: string, name: string, act: string, body?: unknown, workspace?: string) =>
    s.send(method, `/${at(name)}/${key(name)}${act}`, body, workspace)
  const done = async (answer: Promise<Response>) =>
    expect(await answer.then(async (a) => (a.ok ? '' : reasonOf(a)))).toBe('')
  const into = (to: string | null) => ({ target: to && { id: key(to) } })
  const places = (where?: string) => ({
    /** The answer to each, for what is refused. */
    tries: {
      make: (name: string, parent: string) =>
        s.send('POST', `/${of}`, s.body(of, name, key(parent)), where),
      move: (name: string, to: string | null) => send('PUT', name, '/move', into(to), where),
      copy: (name: string, to: string | null) => send('POST', name, '/copy', into(to), where),
      sort: (names: readonly string[], parent: string | null) =>
        s.send(
          'PUT',
          `/${of}/sort`,
          {
            parent: parent && { id: key(parent) },
            sorting: names.map((name, sortOrder) => ({ id: key(name), sortOrder })),
          },
          where,
        ),
    },
    make: (name: string, parent: string) => s.make(of, name, key(parent), where),
    move: (name: string, to: string | null) => done(send('PUT', name, '/move', into(to), where)),
    bin: (name: string) => done(send('PUT', name, '/move-to-recycle-bin', undefined, where)),
    remove: (name: string) => done(send('DELETE', name, '', undefined, where)),
  })
  /** What an item is in, `bin` for the recycle bin itself, or `gone`. */
  const isIn = async (name: string, where?: string) => {
    const item = (await stateOf(s, where)).get(key(name))
    if (!item) return 'gone'
    if (item.parent === null) return item.binned ? 'bin' : 'top'
    const parent = Object.entries(s.keys).find(([, each]) => each === item.parent)?.[0]
    return `${item.binned ? 'binned in ' : ''}${parent ?? item.parent}`
  }
  const changes = async () =>
    (
      await s.read<{ items: Array<{ key: string; kind: string }> }>(
        `${s.workspaces}/${here}/changes`,
      )
    ).items
  /** What is directly in one, in its order. */
  const order = async (parent: string, where?: string) =>
    children(await stateOf(s, where), key(parent)).map(
      (item) => Object.entries(s.keys).find(([, each]) => each === item.key)?.[0] ?? item.key,
    )
  return {
    s,
    order,
    /** Sets one to go live with the workspace, answering why not. */
    goLive: async (name: string) => {
      const answer = await s.send('POST', s.bringBack, { page: key(name) }, here)
      const { outcome, reasons } = (await answer.json()) as { outcome: string; reasons?: string[] }
      return outcome === 'done' ? 'done' : (reasons ?? []).join(' ')
    },
    of,
    here,
    key,
    there: places(here),
    /** What a workspace of 0.117.0 did to what is in the bin, which nobody can since story 1150. */
    earlier: {
      out: (name: string, to: string | null) => takenOut(s.db, of, key(name), to && key(to), here),
      remove: (name: string) => deletedOut(s.db, of, key(name), here),
    },
    main: {
      ...places(),
      /** Deletes one that is in Main's bin, which no workspace has. */
      removeBinned: (name: string) =>
        done(s.send('DELETE', `/recycle-bin/${at(name)}/${key(name)}`)),
    },
    isIn,
    changes,
    restore: (name: string, to: string | null) =>
      done(s.send('PUT', `/recycle-bin/${at(name)}/${key(name)}/restore`, into(to))),
    undo: (name: string) =>
      s.send('DELETE', `${s.workspaces}/${here}/changes`, { page: key(name) }),
    publish: () => s.publishing(here),
    refusal: async () => reasonOf(await s.send('POST', `${s.workspaces}/${here}/publish`, {})),
    /** Whether a list of the workspace’s shows it. */
    listed: async (name: string, parent: string | null) => {
      const path = parent ? `children?parentId=${key(parent)}&` : 'root?'
      const { items } = await s.read<{ items: Array<{ id: string }> }>(
        `/tree/${of}/${path}skip=0&take=100`,
        here,
      )
      return items.some(({ id }) => id === key(name))
    },
  }
}
