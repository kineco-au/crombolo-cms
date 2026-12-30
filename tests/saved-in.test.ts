/**
 * Story 792: "Saved to <workspace>". Which publishing answers leave a change in a workspace,
 * where *Open* leads, the success toasts it takes the place of, and the tab told once it has
 * moved, a page that reloads on the way included.
 */
import { describe, expect, test } from 'bun:test'
import { coveredPrompt } from '../packages/backoffice-host/plugin/covered-prompt-model.js'
import {
  openedIn,
  openThereAddress,
  pageAddress,
} from '../packages/backoffice-host/plugin/open-in.js'
import {
  keptBy,
  moveAndSay,
  openPageIn,
  SAVED_IN_WORDS,
  savedToasts,
  savesAnItem,
  savesSaid,
  sayKept,
} from '../packages/backoffice-host/plugin/saved-in-model.js'

const SPRING = { key: 'spring', name: 'Spring campaign' }

const memory = () => {
  const held = new Map<string, string>()
  return {
    getItem: (k: string) => held.get(k) ?? null,
    setItem: (k: string, v: string) => void held.set(k, v),
    removeItem: (k: string) => void held.delete(k),
    size: () => held.size,
  }
}

describe('where a call left its change', () => {
  test('sent, kept unsent, kept by a refusal and a draft saved into one', () => {
    expect(SAVED_IN_WORDS.savedTo(SPRING.name)).toBe('Saved to Spring campaign')
    expect(keptBy('publish', { outcome: 'sent', workspace: SPRING })).toEqual(SPRING)
    expect(keptBy('unpublish', { outcome: 'needs-approval', workspace: SPRING })).toEqual(SPRING)
    expect(keptBy('publish', { outcome: 'refused', keptIn: SPRING })).toEqual(SPRING)
    expect(
      keptBy('save-draft', { outcome: 'done', route: 'workspace', workspace: SPRING }),
    ).toEqual(SPRING)
  })

  test('live, saved in Main, refused with nothing kept, a dry run and a workspace published are not', () => {
    for (const [action, answer] of [
      ['publish', { outcome: 'done', route: 'to-main', workspace: SPRING }],
      ['save-draft', { outcome: 'done', route: 'main', workspace: null }],
      ['publish', { outcome: 'refused', keptIn: null }],
      ['publish', { outcome: 'sent', workspace: null, dryRun: true }],
      ['workspace', { outcome: 'sent', workspace: SPRING }],
      ['publish', undefined],
    ] as const)
      expect(keptBy(action, answer)).toBeUndefined()
  })

  test('an item opens in that workspace, in a tab of its own', () => {
    const page = 'https://site.test/crombolo/section/content/workspace/document/edit/page-key'
    const media = 'https://site.test/crombolo/section/media/workspace/media/edit/m/view/info'
    expect(pageAddress('https://site.test/crombolo/', 'page-key')).toBe(page)
    for (const href of [page, media]) {
      const address = openThereAddress(href, SPRING)
      expect(address).toStartWith(`${href}?`)
      expect(openedIn(address)).toEqual({ workspace: SPRING, href })
    }
    expect(openedIn('https://site.test/crombolo/section/content')).toBeUndefined()
  })

  test('Open leads to the page in that workspace', () => {
    const href = openPageIn('http://site.test/crombolo/', 'p1', SPRING) as string
    expect(openedIn(href)).toEqual({
      workspace: SPRING,
      href: 'http://site.test/crombolo/section/content/workspace/document/edit/p1',
    })
    expect(openPageIn('http://site.test/crombolo/', undefined, SPRING)).toBeUndefined()
  })
})

/** Toasts as the notification context lists them: one closed leaves the list. */
function shownBy(toasts: ReturnType<typeof savedToasts>) {
  let list: Array<{ says: string; color: string; element: EventTarget }> = []
  return {
    peek(color: string, says: string) {
      const toast = { says, color, element: new EventTarget() }
      toast.element.addEventListener('closed', () => {
        list = list.filter((t) => t !== toast)
        toasts.watch(list)
      })
      list = [...list, toast]
      toasts.watch(list)
    },
    says: () => list.map((t) => t.says),
  }
}
const turn = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('the toasts it takes the place of', () => {
  test('a success said while the change is saved goes; warnings, earlier ones and its own stay', async () => {
    const toasts = savedToasts()
    const shown = shownBy(toasts)
    shown.peek('positive', 'Earlier')
    await toasts.quietly(async () => {
      shown.peek('positive', 'Document saved')
      shown.peek('warning', 'A name is taken')
      shown.peek('danger', 'Not published')
      await turn()
      toasts.say(() => shown.peek('positive', 'Saved to Spring campaign'))
    })
    await turn()
    expect(shown.says()).toEqual([
      'Earlier',
      'A name is taken',
      'Not published',
      'Saved to Spring campaign',
    ])
  })

  test('a plain save says what it did, after one that failed too', async () => {
    const toasts = savedToasts()
    const shown = shownBy(toasts)
    await toasts.quietly(() => Promise.reject(new Error('offline'))).catch(() => {})
    shown.peek('positive', 'Document saved')
    await turn()
    expect(shown.says()).toEqual(['Document saved'])
  })

  test('what else is to be said waits until the save is done', async () => {
    const toasts = savedToasts()
    await toasts.free()
    let done = () => {}
    const saving = toasts.quietly(() => new Promise<void>((resolve) => (done = resolve)))
    let free = false
    const waiting = toasts.free().then(() => (free = true))
    await turn()
    expect(free).toBe(false)
    done()
    await Promise.all([saving, waiting])
    expect(free).toBe(true)
  })
})

describe('told once the tab has moved', () => {
  const address = 'http://site.test/crombolo/section/content/workspace/document/edit/p1'

  test('moved, it is said once with no Open, and nothing is left to say', async () => {
    const did: unknown[] = []
    const storage = memory()
    await moveAndSay(SPRING, {
      switchTo: async (key: string) => did.push(`to ${key}`),
      say: (workspace: { name: string }, href?: string) => did.push([workspace.name, href]),
      address,
      storage,
    })
    expect(did).toEqual(['to spring', ['Spring campaign', undefined]])
    expect(storage.size()).toBe(0)
  })

  test('a tab that could not move is told, with Open', async () => {
    const said: Array<string | undefined> = []
    await moveAndSay(SPRING, {
      switchTo: () => Promise.reject(new Error('offline')),
      say: (_: unknown, href?: string) => said.push(href),
      address,
      storage: memory(),
    })
    expect(said).toHaveLength(1)
    expect(openedIn(said[0] as string)).toEqual({ workspace: SPRING, href: address })
  })

  test('a page that reloads on the way says it after, once, and only in that workspace', () => {
    for (const [current, expected] of [
      [SPRING, ['Spring campaign']],
      [null, []],
    ] as const) {
      const storage = memory()
      // Never answers: the page went first.
      void moveAndSay(SPRING, {
        switchTo: () => new Promise(() => {}),
        say: () => {},
        address,
        storage,
      })
      const said: string[] = []
      const say = (workspace: { name: string }) => said.push(workspace.name)
      sayKept({ storage, current, say })
      sayKept({ storage, current, say })
      expect(said).toEqual([...expected])
    }
  })
})

describe('a change kept through the prompt', () => {
  const API = 'http://site.test/admin/management/api/v1/document/abc'
  const refusal = () =>
    Response.json(
      { operationStatus: 'Covered', covered: { workflow: 'Sign-off', page: 'Terms' } },
      { status: 409 },
    )
  const asked = async (name: string | undefined, status = 200) => {
    const did: string[] = []
    const prompt = coveredPrompt({
      ask: async () => name,
      open: async (given: string) => ({ key: 'k', name: given }),
      send: async () => new Response(null, { status }),
      switchTo: async (key: string, to: string) => void did.push(`${key}: ${to}`),
      chosen: () => null,
      settle: async () => {},
      quietly: async (run: () => Promise<unknown>) => {
        did.push('quiet')
        await run()
      },
    })
    await prompt.onResponse(refusal(), prompt.onRequest(new Request(API, { method: 'PUT' })))
    await turn()
    return did
  }

  test('names the workspace moved to; cancelled or refused there, it says nothing', async () => {
    expect(await asked('Terms changes')).toEqual(['quiet', 'k: Terms changes'])
    expect(await asked(undefined)).toEqual([])
    expect(await asked('Terms changes', 400)).toEqual([])
  })
})

describe('a save made in a workspace (story 1115)', () => {
  const API = 'http://site.test/crombolo/management/api/v1'
  const OWN = 'http://site.test/crombolo/crombolo/api'
  const KEY = '0b6f7a52-6f0a-4d1e-9f5b-1c2d3e4f5a6b'

  test('a page, a media item, a type, a template and a setting are; what is done to one is not', () => {
    for (const [method, url] of [
      ['PUT', `${API}/document/${KEY}`],
      ['POST', `${API}/document`],
      ['PUT', `${API}/media/${KEY}`],
      ['PUT', `${API}/element/${KEY}`],
      ['PUT', `${API}/document-type/${KEY}`],
      ['PUT', `${API}/template/${KEY}`],
      ['PUT', `${API}/stylesheet/%2Fsite.css`],
      ['PUT', `${OWN}/types/${KEY}/template`],
      ['PUT', `${OWN}/seo/settings`],
      ['POST', `${OWN}/synonyms`],
    ] as const)
      expect([url, savesAnItem(method, url)]).toEqual([url, true])
    for (const [method, url] of [
      ['GET', `${API}/document/${KEY}`],
      ['PUT', `${API}/document/${KEY}/validate`],
      ['PUT', `${API}/document/${KEY}/move`],
      ['PUT', `${API}/document/${KEY}/unpublish`],
      ['PUT', `${API}/media/${KEY}/move-to-recycle-bin`],
      ['DELETE', `${API}/document-type/${KEY}`],
      ['POST', `${API}/document-version/${KEY}/rollback`],
      ['PUT', `${API}/user/${KEY}`],
      ['POST', `${OWN}/types/${KEY}/template/check`],
      ['POST', `${OWN}/history/content/versions/${KEY}/rollback`],
      ['DELETE', `${OWN}/synonyms/1`],
    ] as const)
      expect([url, savesAnItem(method, url)]).toEqual([url, false])
  })

  function office(at: { key: string; name: string } | null = SPRING) {
    const toasts = savedToasts()
    const shown = shownBy(toasts)
    const saves = savesSaid({
      current: () => at,
      quietly: toasts.quietly,
      say: (to: { name: string }) =>
        toasts.say(() => shown.peek('positive', SAVED_IN_WORDS.savedTo(to.name))),
      settle: () => Bun.sleep(5),
    })
    const put = (path: string) => new Request(`${API}/${path}`, { method: 'PUT', body: '{}' })
    const save = async (path: string, status = 200) => {
      const request = put(path)
      saves.onRequest(request)
      await turn()
      saves.onResponse(new Response(null, { status }), request)
      if (status < 300) shown.peek('positive', 'Document saved')
      else shown.peek('danger', 'A name is taken')
    }
    return { saves, shown, save, put, said: () => Bun.sleep(40).then(shown.says) }
  }

  test('says where once, in place of the screen’s own words', async () => {
    const { save, said } = office()
    await save(`document/${KEY}`)
    expect(await said()).toEqual(['Saved to Spring campaign'])
    await save(`media/${KEY}`)
    expect(await said()).toEqual(['Saved to Spring campaign', 'Saved to Spring campaign'])
  })

  test('a type and its file, saved together, say it once', async () => {
    const { saves, save, said } = office()
    await saves.together(async () => {
      await save(`document-type/${KEY}`)
      await Bun.sleep(20)
      await save(`template/${KEY}`)
    })
    expect(await said()).toEqual(['Saved to Spring campaign'])
  })

  test('one that fails says why and nothing else, refused or never answered', async () => {
    const { saves, save, put, shown, said } = office()
    await save(`document/${KEY}`, 400)
    expect(await said()).toEqual(['A name is taken'])
    const request = put(`document/${KEY}`)
    saves.onRequest(request)
    saves.onError(new Error('offline'), undefined, request)
    shown.peek('danger', 'Connection lost')
    expect(await said()).toEqual(['A name is taken', 'Connection lost'])
    // A type saved whose template then was not.
    await saves
      .together(async () => {
        await save(`document-type/${KEY}`)
        throw new Error('The template was not saved.')
      })
      .catch(() => {})
    expect(await said()).toEqual(['A name is taken', 'Connection lost'])
  })

  test('in Main the screen says it itself', async () => {
    const { save, said } = office(null)
    await save(`user/${KEY}`)
    expect(await said()).toEqual(['Document saved'])
  })
})
