/**
 * Story 553: back-office code reads and chooses the person's workspace. What the tab keeps
 * and what `@crombolo/crombolo/workspace` answers from it; a choice handed to the back
 * office's switch by an event; the switch's in-place flow: checked, asked of an editor with
 * unsaved changes, kept, told, and the open section opened again unless it follows the
 * workspace itself; and that the subpath imports nothing a browser bundle can't hold.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  choiceFor,
  followsWorkspace,
  mayLeave,
  sectionAt,
  workspaceSwitcher,
} from '../packages/backoffice-host/plugin/workspace-choosing.js'
import {
  CHOICE_WORDS,
  CHOOSE_WORKSPACE,
  CHOSEN_KEY,
  chooseWorkspace,
  currentWorkspace,
  OWN_KEY,
  readStored,
  shownWorkspace,
  WORKSPACE_CHOSEN,
  writeStored,
} from '../packages/backoffice-host/plugin/workspace-contract.js'

const memory = () => {
  const map = new Map<string, string>()
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  } as unknown as Storage
}

const SALE = { key: 'a1', name: 'Sale' }
const OWN = { key: 'o1', name: 'Ada’s workspace' }

describe('what the tab keeps, as a section’s script reads it', () => {
  test('the workspace chosen, Main, the person’s own where one is required, nothing on the live side', () => {
    const storage = memory()
    // Nothing chosen and none required: Main.
    expect(currentWorkspace({ storage, side: 'here' })).toEqual({ key: 'main', name: 'Main' })
    // Required: the person's own, as the switch shows it.
    writeStored(OWN_KEY, OWN, storage)
    expect(currentWorkspace({ storage, side: 'here' })).toEqual(OWN)
    // Main chosen where one is required.
    writeStored(CHOSEN_KEY, { key: 'main', name: 'Main' }, storage)
    expect(currentWorkspace({ storage, side: 'here' })).toEqual({ key: 'main', name: 'Main' })
    writeStored(CHOSEN_KEY, SALE, storage)
    expect(currentWorkspace({ storage, side: 'here' })).toEqual(SALE)
    expect(currentWorkspace({ storage, side: 'live' })).toBeUndefined()
  })

  test('the stored format is JSON `{ key, name }`; anything else reads as none', () => {
    const storage = memory()
    writeStored(CHOSEN_KEY, { ...SALE, colour: '#fff' } as never, storage)
    expect(storage.getItem(CHOSEN_KEY)).toBe(JSON.stringify(SALE))
    for (const raw of ['not json', '{}', '{"key":""}', '[]']) {
      storage.setItem(CHOSEN_KEY, raw)
      expect([raw, readStored(CHOSEN_KEY, storage)]).toEqual([raw, undefined])
    }
    writeStored(CHOSEN_KEY, null, storage)
    expect(storage.getItem(CHOSEN_KEY)).toBeNull()
    // A storage that throws (a locked-down browser) reads as none.
    const broken = {
      getItem: () => {
        throw new Error('denied')
      },
    } as unknown as Storage
    expect(readStored(CHOSEN_KEY, broken)).toBeUndefined()
    expect(shownWorkspace(undefined, undefined)).toEqual({ key: 'main', name: 'Main' })
  })

  test('the names in the contract stay as documented', () => {
    expect([CHOSEN_KEY, OWN_KEY, WORKSPACE_CHOSEN, CHOOSE_WORKSPACE]).toEqual([
      'crombolo.workspace',
      'crombolo.workspace.own',
      'crombolo:workspace-chosen',
      'crombolo:choose-workspace',
    ])
  })
})

describe('choosing from a section’s script', () => {
  test('is handed to the back office by an event, and answered by it', async () => {
    const target = new EventTarget()
    target.addEventListener(CHOOSE_WORKSPACE, (event) => {
      const { key, resolve, reject } = (event as CustomEvent).detail
      event.preventDefault()
      if (key === SALE.key) resolve(SALE)
      else reject(new Error(CHOICE_WORDS.lookOnly))
    })
    expect(await chooseWorkspace(SALE.key, target)).toEqual(SALE)
    await expect(chooseWorkspace('theirs', target)).rejects.toThrow(CHOICE_WORDS.lookOnly)
  })

  test('with nothing to take it, workspaces are off', async () => {
    await expect(chooseWorkspace(SALE.key, new EventTarget())).rejects.toThrow(CHOICE_WORDS.off)
  })
})

describe('what may be chosen', () => {
  const workspaces = [
    { key: 'A1', name: 'Sale', state: 'open', member: true },
    { key: 'b1', name: 'Theirs', state: 'open', member: false },
    { key: 'c1', name: 'Merged', state: 'merged', member: true },
  ]
  test('an open workspace the person is in, whatever its key’s case; Main; none', () => {
    expect(choiceFor('a1', { mine: {}, workspaces })).toEqual({ kept: { key: 'A1', name: 'Sale' } })
    expect(choiceFor('main', { mine: { required: false }, workspaces })).toEqual({ kept: null })
    expect(choiceFor('main', { mine: { required: true }, workspaces })).toEqual({
      kept: { key: 'main', name: 'Main' },
    })
    expect(choiceFor(null, { mine: { required: true }, workspaces })).toEqual({ kept: null })
  })
  test('refuses, in the switch’s words, one to look at only, and one not open', () => {
    expect(choiceFor('b1', { mine: {}, workspaces })).toEqual({ refused: CHOICE_WORDS.lookOnly })
    expect(choiceFor('c1', { mine: {}, workspaces })).toEqual({ refused: CHOICE_WORDS.unknown })
    expect(choiceFor('zz', { mine: {}, workspaces })).toEqual({ refused: CHOICE_WORDS.unknown })
  })
  test('one waiting on the person’s decision is looked round (story 667)', () => {
    const waiting = [{ key: 'd1', name: 'Spring', state: 'open', member: false, reviewing: true }]
    expect(choiceFor('d1', { mine: {}, workspaces: waiting })).toEqual({
      kept: { key: 'd1', name: 'Spring', reviewing: true },
    })
  })
})

describe('the section a switch reopens', () => {
  const sections = [
    { alias: 'Umb.Section.Content', meta: { pathname: 'content' } },
    { alias: 'Crombolo.Section.Workspaces', meta: { pathname: 'content/workspaces' } },
    {
      alias: 'Site.Section.tasks',
      meta: { pathname: 'tasks', cromboloFollowsWorkspace: true },
    },
  ]
  test('is the longest pathname holding the address, on either side', () => {
    expect(sectionAt('section/content/workspace/document/edit/1', sections)?.alias).toBe(
      'Umb.Section.Content',
    )
    expect(sectionAt('section/content/workspaces', sections)?.alias).toBe(
      'Crombolo.Section.Workspaces',
    )
    expect(sectionAt('live/section/tasks/list', sections)?.alias).toBe('Site.Section.tasks')
    expect(sectionAt('section/contented', sections)).toBeUndefined()
    expect(sectionAt('home', sections)).toBeUndefined()
  })
  test('is left open where its manifest says it follows the workspace itself', () => {
    expect(followsWorkspace(sections[2])).toBe(true)
    expect(followsWorkspace(sections[0])).toBe(false)
    expect(followsWorkspace(undefined)).toBe(false)
  })
})

/** A switcher over fakes, recording what it tells and does. */
function switcher(
  options: {
    required?: boolean
    enabled?: boolean
    side?: 'here' | 'live'
    path?: string
    leave?: boolean
  } = {},
) {
  const storage = memory()
  const target = new EventTarget()
  const chosen: unknown[] = []
  target.addEventListener(WORKSPACE_CHOSEN, (event) => chosen.push((event as CustomEvent).detail))
  const did = { reopened: 0, told: 0, asked: 0 }
  const made = workspaceSwitcher({
    mine: async () => ({
      enabled: options.enabled ?? true,
      required: options.required ?? false,
      workspace: OWN,
    }),
    list: async () => ({
      items: [
        { ...SALE, state: 'open', member: true },
        { key: 'b1', name: 'Theirs', state: 'open', member: false },
        { ...OWN, state: 'open', member: true },
      ],
    }),
    side: () => options.side ?? 'here',
    path: () => options.path ?? 'section/content/workspace/document/edit/1',
    sections: () => [
      { alias: 'Umb.Section.Content', meta: { pathname: 'content' } },
      { alias: 'Site.Section.tasks', meta: { pathname: 'tasks', cromboloFollowsWorkspace: true } },
    ],
    mayLeave: async () => {
      did.asked += 1
      return options.leave ?? true
    },
    reopen: () => {
      did.reopened += 1
    },
    storage,
    target: target as Window & typeof globalThis,
    told: () => {
      did.told += 1
      return true
    },
  })
  return { made, storage, target, chosen, did }
}

describe('switching in place', () => {
  test('keeps the choice, tells what follows the workspace, and opens the section again', async () => {
    const { made, storage, chosen, did } = switcher()
    expect(await made.switchTo(SALE.key)).toEqual(SALE)
    expect(readStored(CHOSEN_KEY, storage)).toEqual(SALE)
    expect(chosen).toEqual([SALE])
    expect(did).toEqual({ reopened: 1, told: 1, asked: 1 })
    // Back to Main: nothing kept where none is required.
    expect(await made.switchTo('main')).toEqual({ key: 'main', name: 'Main' })
    expect(storage.getItem(CHOSEN_KEY)).toBeNull()
    expect(chosen).toEqual([SALE, { key: 'main', name: 'Main' }])
  })

  test('where one is required, the person’s own is kept for scripts to read, and Main is chosen apart', async () => {
    const { made, storage, chosen } = switcher({ required: true })
    expect(await made.switchTo('main')).toEqual({ key: 'main', name: 'Main' })
    expect(readStored(OWN_KEY, storage)).toEqual(OWN)
    expect(readStored(CHOSEN_KEY, storage)).toEqual({ key: 'main', name: 'Main' })
    expect(await made.switchTo(null)).toEqual(OWN)
    expect(chosen).toEqual([{ key: 'main', name: 'Main' }, OWN])
  })

  test('the workspace it is in already changes nothing and fires nothing', async () => {
    const { made, chosen, did } = switcher()
    expect(await made.switchTo('main')).toEqual({ key: 'main', name: 'Main' })
    expect(chosen).toEqual([])
    expect(did).toEqual({ reopened: 0, told: 0, asked: 0 })
  })

  test('staying on unsaved changes leaves the workspace as it was, with no event', async () => {
    const { made, storage, chosen, did } = switcher({ leave: false })
    await expect(made.switchTo(SALE.key)).rejects.toThrow(CHOICE_WORDS.stayed)
    await made.switchTo('main').catch(() => {})
    expect(storage.getItem(CHOSEN_KEY)).toBeNull()
    expect(chosen).toEqual([])
    expect(did.reopened + did.told).toBe(0)
  })

  test('a workspace that is gone is left without asking; one on the Workspaces page stays open', async () => {
    const { made, storage, did } = switcher({ leave: false })
    writeStored(CHOSEN_KEY, SALE, storage)
    await made.switchTo(null, { force: true, reopen: false })
    expect(storage.getItem(CHOSEN_KEY)).toBeNull()
    expect(did).toEqual({ reopened: 0, told: 1, asked: 0 })
  })

  test('a section that follows the workspace is left open, unasked, and gets the event', async () => {
    const { made, chosen, did } = switcher({ path: 'section/tasks/board/all', leave: false })
    expect(await made.switchTo(SALE.key)).toEqual(SALE)
    expect(chosen).toEqual([SALE])
    expect(did).toEqual({ reopened: 0, told: 1, asked: 0 })
  })

  test('refuses one the person may not use, on the live side, and with workspaces off', async () => {
    await expect(switcher().made.switchTo('b1')).rejects.toThrow(CHOICE_WORDS.lookOnly)
    await expect(switcher().made.switchTo('nope')).rejects.toThrow(CHOICE_WORDS.unknown)
    await expect(switcher({ side: 'live' }).made.switchTo(SALE.key)).rejects.toThrow(
      CHOICE_WORDS.live,
    )
    await expect(switcher({ enabled: false }).made.switchTo(SALE.key)).rejects.toThrow(
      CHOICE_WORDS.off,
    )
  })

  test('a script’s chooseWorkspace goes through the same switch, and is answered by it', async () => {
    const { made, target, storage, did } = switcher()
    made.listen()
    expect(await chooseWorkspace(SALE.key, target)).toEqual(SALE)
    expect(readStored(CHOSEN_KEY, storage)).toEqual(SALE)
    expect(did.reopened).toBe(1)
    await expect(chooseWorkspace('b1', target)).rejects.toThrow(CHOICE_WORDS.lookOnly)
  })
})

describe('asking an editor with unsaved changes', () => {
  const away = '/umbraco/crombolo-switching-workspace'
  /** A guard as Umbraco's: it cancels while changed, and after Discard navigates to the URL itself. */
  const guarded = (changed: boolean) => {
    const target = new EventTarget()
    const navigated: string[] = []
    let discard: (yes: boolean) => void = () => {}
    target.addEventListener('willchangestate', (event) => {
      const { url } = (event as CustomEvent).detail
      if (!changed) return
      event.preventDefault()
      discard = (yes) => {
        if (!yes) return
        changed = false
        const again = new CustomEvent('willchangestate', {
          cancelable: true,
          detail: { url, eventName: 'pushstate' },
        })
        if (target.dispatchEvent(again)) navigated.push(url)
      }
    })
    return { target, navigated, answer: (yes: boolean) => discard(yes) }
  }
  const prompt = () => {
    let open: () => void = () => {}
    let answer: (yes: boolean) => void = () => {}
    const watching = {
      opened: new Promise<void>((r) => {
        open = r
      }),
      answer: new Promise<boolean>((r) => {
        answer = r
      }),
      stopped: false,
      stop() {
        watching.stopped = true
      },
    }
    return { watching, open: () => open(), answer: (yes: boolean) => answer(yes) }
  }

  test('nothing unsaved: it may leave, unasked', async () => {
    const { target } = guarded(false)
    const p = prompt()
    expect(await mayLeave({ target, away, watchDiscard: async () => p.watching })).toBe(true)
    expect(p.watching.stopped).toBe(true)
  })

  test('Discard: it may, and the guard’s own navigation is held back so the address stays', async () => {
    const g = guarded(true)
    const p = prompt()
    const leaving = mayLeave({
      target: g.target,
      away,
      watchDiscard: async () => p.watching,
      settleMs: 50,
    })
    await Bun.sleep(0)
    p.open()
    p.answer(true)
    await Bun.sleep(0)
    g.answer(true)
    expect(await leaving).toBe(true)
    expect(g.navigated).toEqual([])
  })

  test('Stay: it may not', async () => {
    const g = guarded(true)
    const p = prompt()
    const leaving = mayLeave({ target: g.target, away, watchDiscard: async () => p.watching })
    await Bun.sleep(0)
    p.open()
    p.answer(false)
    expect(await leaving).toBe(false)
  })

  test('cancelled with no prompt to answer: it may not', async () => {
    const g = guarded(true)
    const p = prompt()
    expect(
      await mayLeave({
        target: g.target,
        away,
        watchDiscard: async () => p.watching,
        appearMs: 10,
      }),
    ).toBe(false)
  })
})

describe('what importing @crombolo/crombolo/workspace costs', () => {
  const root = join(import.meta.dir, '..')
  const source = (...path: string[]) => readFileSync(join(root, ...path), 'utf8')
  const importsOf = (code: string) =>
    [...code.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/from '([^']+)'/g)].map((m) => m[1])

  test('it reaches the contract by its subpath, which imports only the pure sides', () => {
    expect(importsOf(source('packages', 'crombolo', 'src', 'workspace.ts'))).toEqual([
      '@crombolo/backoffice-host/workspace',
    ])
    expect(
      importsOf(source('packages', 'backoffice-host', 'plugin', 'workspace-contract.js')),
    ).toEqual(['./sides.js'])
    expect(importsOf(source('packages', 'backoffice-host', 'plugin', 'sides.js'))).toEqual([])
  })

  test('both packages declare the subpath', () => {
    const exports = (name: string) =>
      (JSON.parse(source('packages', name, 'package.json')) as { exports: Record<string, string> })
        .exports['./workspace']
    expect(exports('crombolo')).toBe('./src/workspace.ts')
    expect(exports('backoffice-host')).toBe('./plugin/workspace-contract.js')
  })

  test('it builds for the browser with nothing left to import', async () => {
    const built = await Bun.build({
      entrypoints: [join(root, 'packages', 'crombolo', 'src', 'workspace.ts')],
      target: 'browser',
    })
    expect(built.success).toBe(true)
    const code = await (built.outputs[0] as Blob).text()
    expect(code).toContain(CHOOSE_WORKSPACE)
    expect(code).not.toMatch(/\bimport\b[^;]*from\s*["']/)
  })
})
