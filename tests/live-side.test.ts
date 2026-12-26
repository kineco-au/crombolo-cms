/**
 * Story 545: a back office whose site names its live site shows it as a second side. Which
 * side an address is on, the sections each side lists and their addresses, where an old
 * address of a section now on the live side opens, what the switcher offers and says, the
 * one page in place of a live-side section, the line under the header, and the live side
 * sending no workspace. Story 829: what is shown read again, and what asks for it. Story 830:
 * the badge after this site's name.
 */
import { describe, expect, test } from 'bun:test'
import { linkTarget } from '../packages/backoffice-host/plugin/extension-screen-model.js'
import {
  CHECK_SHARED_MS,
  checkLiveSite,
  keepCurrent,
  liveSiteState,
  PUBLISHED_EVENT_SOURCE,
  readAgain,
  readLiveSite,
  sidesHooks,
} from '../packages/backoffice-host/plugin/live-site.js'
import { AT_MOST_EVERY_MS } from '../packages/backoffice-host/plugin/live-site-asks-model.js'
import {
  attentionBadge,
  awayHeadline,
  below,
  forwardedPath,
  holds,
  isOn,
  liveLine,
  liveMark,
  openable,
  opensFor,
  SIDE_HEADER,
  sectionPath,
  sidedSections,
  sideEntries,
  sideHeaders,
  sideOf,
  sidesOf,
  stateWords,
  switchPaths,
  withSide,
} from '../packages/backoffice-host/plugin/sides.js'
import {
  declaredSection,
  locate,
  screenPath,
} from '../packages/backoffice-host/plugin/site-section-model.js'
import {
  chooseWorkspace,
  inWorkspace,
  WORKSPACE_HEADER,
  workspaceHeaders,
} from '../packages/backoffice-host/plugin/workspace-client.js'
import { LIVE_SITE_CHANGED } from '../packages/backoffice-host/plugin/workspace-contract.js'
import { testClock } from './support/test-clock.ts'

const section = (alias: string, pathname: string, cromboloSide?: string, allowedWith?: string) => ({
  type: 'section',
  alias,
  meta: {
    pathname,
    ...(cromboloSide ? { cromboloSide } : {}),
    ...(allowedWith ? { allowedWith } : {}),
  },
})

const CONTENT = section('Umb.Section.Content', 'content')
const MEDIA = section('Umb.Section.Media', 'content/media')
const MEMBERS = section('Umb.Section.Members', 'member-management', 'live')
const INBOX = section('Acme.Section.Inbox', 'inbox', 'both')
const SECTIONS = [CONTENT, MEDIA, MEMBERS, INBOX]

describe('the side an address is on', () => {
  test('live/section/… is the live side, anything else this one', () => {
    expect(sideOf('live/section/member-management')).toBe('live')
    expect(sideOf('live/section/member-management/workspace/member/edit/1')).toBe('live')
    expect(sideOf('live/section')).toBe('live')
    expect(sideOf('section/content')).toBe('here')
    expect(sideOf('section/live/content')).toBe('here')
    expect(sideOf('live/sectionish')).toBe('here')
    expect(sideOf('')).toBe('here')
  })

  test('the path below the back office, whatever its own path', () => {
    expect(below('/crombolo/live/section/inbox', '/crombolo/')).toBe('live/section/inbox')
    expect(below('/admin/section/content', '/admin')).toBe('section/content')
    expect(below('/elsewhere', '/crombolo/')).toBe('')
  })
})

describe('the sections each side lists', () => {
  test('a section is this side’s unless it says live or both', () => {
    expect(sidesOf(CONTENT)).toEqual(['here'])
    expect(sidesOf(section('X', 'x', 'nonsense'))).toEqual(['here'])
    expect(sidesOf(MEMBERS)).toEqual(['live'])
    expect(sidesOf(INBOX)).toEqual(['here', 'live'])
    expect(SECTIONS.filter((s) => isOn(s, 'here')).map((s) => s.alias)).toEqual([
      'Umb.Section.Content',
      'Umb.Section.Media',
      'Acme.Section.Inbox',
    ])
    expect(SECTIONS.filter((s) => isOn(s, 'live')).map((s) => s.alias)).toEqual([
      'Umb.Section.Members',
      'Acme.Section.Inbox',
    ])
  })

  test('each side’s address: the live side’s under live/', () => {
    expect(sectionPath(CONTENT, 'here')).toBe('section/content')
    expect(sectionPath(MEMBERS, 'live')).toBe('live/section/member-management')
    expect(sectionPath(INBOX, 'here')).toBe('section/inbox')
    expect(sectionPath(INBOX, 'live')).toBe('live/section/inbox')
  })

  test('who may open a side’s sections: their own grant, or the one a section comes with', () => {
    const groups = section(
      'Umb.Section.MemberGroups',
      'member-groups',
      'live',
      'Umb.Section.Members',
    )
    expect(
      openable([...SECTIONS, groups], ['Umb.Section.Members'], 'live').map((s) => s.alias),
    ).toEqual(['Umb.Section.Members', 'Umb.Section.MemberGroups'])
    expect(openable(SECTIONS, ['Umb.Section.Content'], 'live')).toEqual([])
    expect(openable(SECTIONS, undefined, 'live')).toEqual([])
  })
})

describe('old addresses of a section now on the live side', () => {
  test('open it there, with the rest of the address', () => {
    expect(forwardedPath('section/member-management', SECTIONS)).toBe(
      'live/section/member-management',
    )
    expect(forwardedPath('section/member-management/workspace/member/edit/1', SECTIONS)).toBe(
      'live/section/member-management/workspace/member/edit/1',
    )
  })

  test('a section still on this side, or on both, stays where it is', () => {
    expect(forwardedPath('section/content', SECTIONS)).toBeUndefined()
    expect(forwardedPath('section/content/media/workspace/media/edit/1', SECTIONS)).toBeUndefined()
    expect(forwardedPath('section/inbox', SECTIONS)).toBeUndefined()
    expect(forwardedPath('section/member-managementish', SECTIONS)).toBeUndefined()
    expect(forwardedPath('live/section/member-management', SECTIONS)).toBeUndefined()
  })

  test('the longest pathname holding the address is its section', () => {
    const away = section('Acme.Section.Away', 'content/away', 'live')
    expect(forwardedPath('section/content/away/list', [CONTENT, away])).toBe(
      'live/section/content/away/list',
    )
    expect(forwardedPath('section/content/pages', [CONTENT, away])).toBeUndefined()
  })
})

describe('the two sides as the fork asks for them', () => {
  const hooks = (state: string) =>
    sidesHooks(
      () => SECTIONS,
      () => '/crombolo/',
      async () => 'the page' as unknown as HTMLElement,
      async () => ({ state }),
    )

  test('the side and the forward read the page’s address below the back office', () => {
    const sides = hooks('answering')
    expect(sides.sideOf('/crombolo/live/section/inbox')).toBe('live')
    expect(sides.sideOf('/crombolo/section/inbox')).toBe('here')
    expect(sides.forward('/crombolo/section/member-management/view/list', '?q=1')).toBe(
      '/crombolo/live/section/member-management/view/list?q=1',
    )
    expect(sides.forward('/crombolo/section/content', '')).toBeUndefined()
    // Member types are this site's own, so their editor stays on this side (story 633).
    expect(
      sides.forward('/crombolo/section/member-management/workspace/member-type/edit/k', ''),
    ).toBe('/crombolo/section/settings/workspace/member-type/edit/k')
    expect(sides.forward('/crombolo/section/member-management/workspace/member/edit/k', '')).toBe(
      '/crombolo/live/section/member-management/workspace/member/edit/k',
    )
  })

  test('a live-side section opens only once the live site is known to answer', async () => {
    expect(await hooks('answering').away(MEMBERS)).toBeUndefined()
    for (const state of ['not-answering', 'refused', 'unknown'])
      expect(await hooks(state).away(MEMBERS)).toBe('the page' as unknown as HTMLElement)
    expect(opensFor(null)).toBe(false)
  })
})

describe('the switcher', () => {
  test('back where the person last was on each side, or this side’s start and their first live section', () => {
    const allowed = ['Umb.Section.Content', 'Umb.Section.Members']
    expect(switchPaths({ sections: SECTIONS, allowed })).toEqual({
      here: '',
      live: 'live/section/member-management',
    })
    expect(
      switchPaths({
        sections: SECTIONS,
        allowed,
        last: { here: 'section/content/media', live: 'live/section/member-management/view/x' },
      }),
    ).toEqual({ here: 'section/content/media', live: 'live/section/member-management/view/x' })
  })

  test('shows to no one who may open nothing on the live side', () => {
    expect(switchPaths({ sections: SECTIONS, allowed: ['Umb.Section.Content'] })).toBeUndefined()
    expect(switchPaths({ sections: SECTIONS, allowed: ['Acme.Section.Inbox'] })?.live).toBe(
      'live/section/inbox',
    )
  })

  test('says the state last learned, and nothing before one is', () => {
    expect(stateWords('answering')).toBe('Answering')
    expect(stateWords('not-answering')).toBe('Not answering')
    expect(stateWords('refused')).toBe('Refused')
    expect(stateWords('unknown')).toBeUndefined()
    expect(stateWords(undefined)).toBeUndefined()
  })

  test('marks the live entry with the entries waiting there, while it answers and above 0 (547)', () => {
    expect(liveMark({ state: 'answering', toReview: 3 })).toEqual({
      count: '3',
      label: '3 to review',
    })
    expect(liveMark({ state: 'answering', toReview: 0 })).toBeUndefined()
    expect(liveMark({ state: 'answering' })).toBeUndefined()
    expect(liveMark({ state: 'not-answering', toReview: 3 })).toBeUndefined()
    expect(liveMark(null)).toBeUndefined()
  })

  test('Approvals is on the live side only for who holds Form entries (547)', () => {
    const approvals = {
      type: 'section',
      alias: 'Crombolo.Section.Approvals',
      weight: 950,
      meta: {
        pathname: 'inbox',
        cromboloSide: 'both',
        cromboloLiveNeeds: 'Crombolo.FormEntry.Read',
      },
    }
    const sections = [CONTENT, approvals]
    const allowed = ['Crombolo.Section.Approvals']
    expect(switchPaths({ sections, allowed })).toBeUndefined()
    expect(
      switchPaths({
        sections,
        allowed,
        may: holds({ fallbackPermissions: ['Crombolo.FormEntry.Read'] }),
      })?.live,
    ).toBe('live/section/inbox')
    expect(switchPaths({ sections, allowed, may: holds({ isAdmin: true }) })?.live).toBe(
      'live/section/inbox',
    )
    expect(openable(sections, allowed, 'here').map((s) => s.alias)).toEqual([
      'Crombolo.Section.Approvals',
    ])
  })

  test('the badge after this site’s name says its message, goes only where a link may, and is nothing without one (830)', () => {
    const target = (href: string) => linkTarget(href, '/crombolo/')
    const names = { here: 'Studio', live: 'Live' }
    expect(
      attentionBadge(
        { names, attention: { label: '1 needs attention', href: 'section/settings' } },
        target,
      ),
    ).toEqual({
      label: '1 needs attention',
      href: '/crombolo/section/settings',
      said: 'Studio: 1 needs attention',
    })
    expect(
      attentionBadge({ names, attention: { label: 'Pay', href: 'javascript:alert(1)' } }, target),
    ).toBeUndefined()
    expect(attentionBadge({ names, attention: { label: '', href: '/a' } }, target)).toBeUndefined()
    expect(
      attentionBadge({ names, between: { label: '3 waiting', href: '/a' } } as never, target),
    ).toBeUndefined()
    expect(attentionBadge(null, target)).toBeUndefined()
  })

  test('an extension’s link between the entries goes only where a link may', () => {
    expect(linkTarget('live/section/inbox', '/crombolo/')).toBe('/crombolo/live/section/inbox')
    expect(linkTarget('javascript:alert(1)', '/crombolo/')).toBeUndefined()
  })
})

describe('the page in place of a live-side section, and the line under the header', () => {
  test('names the live site, and says when it turned this site away', () => {
    const names = { here: 'Staging', live: 'Shop' }
    expect(awayHeadline({ names, state: 'not-answering' })).toBe("Shop isn't answering")
    expect(awayHeadline({ names, state: 'refused' })).toBe('Shop turned this site away')
    expect(awayHeadline(undefined)).toBe("The live site isn't answering")
  })

  test('the line names this side', () => {
    const line = liveLine({ here: 'This site' })
    expect(`${line.before}${line.here}${line.after}`).toBe(
      'Changes here take effect at once. Pages, media and settings are changed on This site.',
    )
    expect(liveLine(undefined).here).toBe('This site')
  })
})

describe('what is asked of this site', () => {
  const answer = { names: { here: 'This site', live: 'Live site' }, state: 'unknown' }

  test('loading reads what is known, and none is named where it answers 404', async () => {
    const asked: Array<[string, string | undefined]> = []
    const fetcher = (async (url: string, init?: RequestInit) => {
      asked.push([url, init?.method])
      return Response.json(answer)
    }) as unknown as typeof fetch
    expect(await readLiveSite(fetcher)).toEqual(answer)
    expect(asked).toEqual([['/umbraco/crombolo/api/live-site', undefined]])
    const missing = (async () => new Response('', { status: 404 })) as unknown as typeof fetch
    expect(await readLiveSite(missing)).toBeNull()
  })

  test('one check is shared by what opens together; Try again checks afresh', async () => {
    const methods: Array<string | undefined> = []
    let state = 'not-answering'
    const fetcher = (async (url: string, init?: RequestInit) => {
      methods.push(`${init?.method} ${url}`)
      return Response.json({ ...answer, state })
    }) as unknown as typeof fetch
    const seen: unknown[] = []
    const stop = liveSiteState.subscribe((a: { state?: string } | null) => seen.push(a?.state))
    try {
      await Promise.all([
        checkLiveSite({ fetcher, fresh: true }),
        checkLiveSite({ fetcher }),
        checkLiveSite({ fetcher }),
      ])
      expect(methods).toEqual(['POST /umbraco/crombolo/api/live-site/check'])
      state = 'answering'
      expect((await checkLiveSite({ fetcher, fresh: true }))?.state).toBe('answering')
      expect(methods).toHaveLength(2)
      expect(seen).toEqual(['not-answering', 'answering'])
      expect(CHECK_SHARED_MS).toBe(2000)
    } finally {
      stop()
    }
  })

  test('a check this site does not answer counts as the live site not answering', async () => {
    const failing = (async () => new Response('', { status: 502 })) as unknown as typeof fetch
    liveSiteState.set(answer)
    expect(await checkLiveSite({ fetcher: failing, fresh: true })).toEqual({
      ...answer,
      state: 'not-answering',
    })
  })
})

describe('what is shown is read again (story 829)', () => {
  const answer = { names: { here: 'This site', live: 'Live site' }, state: 'answering' }
  const answering = (body: unknown, asked: string[] = []) =>
    (async (url: string, init?: RequestInit) => {
      asked.push(`${init?.method ?? 'GET'} ${url}`)
      return Response.json(body)
    }) as unknown as typeof fetch

  const following = () => {
    const seen: unknown[] = []
    const stop = liveSiteState.subscribe((a: unknown) => seen.push(a))
    return { seen, stop }
  }

  test('a read shows its answer to all that follow it, and asks only what is known', async () => {
    liveSiteState.set(answer)
    const asked: string[] = []
    const { seen, stop } = following()
    try {
      const later = { ...answer, between: { label: '2 waiting', href: 'section/changes' } }
      await readAgain(answering(later, asked))
      expect(asked).toEqual(['GET /umbraco/crombolo/api/live-site'])
      expect(liveSiteState.get()).toEqual(later)
      expect(seen).toEqual([later])
      await readAgain(answering(later, asked))
      expect(seen).toHaveLength(1)
    } finally {
      stop()
    }
  })

  test('the badge after this site’s name appears, changes and goes as it is read again (830)', async () => {
    liveSiteState.set(answer)
    const { seen, stop } = following()
    try {
      const full = { ...answer, attention: { label: 'Storage full', href: 'https://h.example/s' } }
      const nearly = { ...full, attention: { ...full.attention, label: 'Storage 90% full' } }
      for (const read of [full, nearly, answer]) await readAgain(answering(read))
      const target = (href: string) => linkTarget(href, '/crombolo/')
      expect(seen.map((a) => attentionBadge(a as never, target)?.said)).toEqual([
        'This site: Storage full',
        'This site: Storage 90% full',
        undefined,
      ])
    } finally {
      stop()
    }
  })

  test('a read that fails or answers nothing leaves what is shown', async () => {
    liveSiteState.set(answer)
    const { seen, stop } = following()
    try {
      await readAgain((async () => new Response('', { status: 502 })) as unknown as typeof fetch)
      await readAgain((async () => new Response('', { status: 404 })) as unknown as typeof fetch)
      await readAgain((async () => {
        throw new Error('offline')
      }) as unknown as typeof fetch)
      expect(liveSiteState.get()).toEqual(answer)
      expect(seen).toEqual([])
    } finally {
      stop()
    }
  })

  test('a read overtaken by a newer answer leaves the newer one', async () => {
    liveSiteState.set(answer)
    let answerFirst = (_: Response) => {}
    const slow = (() =>
      new Promise<Response>((resolve) => {
        answerFirst = resolve
      })) as unknown as typeof fetch
    const first = readAgain(slow)
    const checked = { ...answer, state: 'not-answering' }
    liveSiteState.set(checked)
    answerFirst(Response.json({ ...answer, between: { label: 'old', href: '/' } }))
    await first
    expect(liveSiteState.get()).toEqual(checked)

    const second = readAgain(slow)
    const resolveSecond = answerFirst
    const fresh = { ...answer, between: { label: 'new', href: '/' } }
    await readAgain(answering(fresh))
    resolveSecond(Response.json({ ...answer, between: { label: 'old', href: '/' } }))
    await second
    expect(liveSiteState.get()).toEqual(fresh)
  })

  const setUp = () => {
    const win = new EventTarget() as EventTarget & { location: { pathname: string } }
    win.location = { pathname: '/section/content' }
    const doc = new EventTarget() as EventTarget & { hidden: boolean }
    doc.hidden = false
    const clock = testClock()
    const reads: number[] = []
    const kept = keepCurrent(win, doc, () => reads.push(clock.now()), clock)
    const stop = () => kept.stop()
    const after = (ms: number, name: string, target: EventTarget = win) => {
      clock.advance(ms)
      target.dispatchEvent(new Event(name))
    }
    return { win, doc, clock, reads, stop, after, ask: kept.ask }
  }

  test('publishing, the Inbox and the tab shown again each ask, 30 seconds apart', () => {
    const { doc, reads, stop, after } = setUp()
    try {
      after(AT_MOST_EVERY_MS, 'crombolo:published')
      after(AT_MOST_EVERY_MS, 'crombolo:inbox-changed')
      after(AT_MOST_EVERY_MS, 'visibilitychange', doc)
      expect(reads).toEqual([30_000, 60_000, 90_000])
    } finally {
      stop()
    }
  })

  test('an extension saying it changed is read within 2 seconds, and the Inbox as before', () => {
    const { clock, reads, stop, after } = setUp()
    try {
      after(10_000, 'crombolo:inbox-changed')
      for (let i = 0; i < 20; i++) after(0, LIVE_SITE_CHANGED)
      clock.advance(0)
      expect(reads).toEqual([10_000])
      after(500, LIVE_SITE_CHANGED)
      clock.advance(1_500)
      expect(reads).toEqual([10_000, 12_000])
      after(0, 'crombolo:inbox-changed')
      clock.advance(29_999)
      expect(reads).toEqual([10_000, 12_000])
      clock.advance(1)
      expect(reads).toEqual([10_000, 12_000, 42_000])
    } finally {
      stop()
    }
    after(AT_MOST_EVERY_MS, LIVE_SITE_CHANGED)
    clock.advance(0)
    expect(reads).toHaveLength(3)
  })

  test("the server's word that anyone published asks, as the others do", () => {
    expect(PUBLISHED_EVENT_SOURCE).toBe('Crombolo:Published')
    const { clock, reads, stop, ask } = setUp()
    try {
      clock.advance(10_000)
      ask()
      ask()
      expect(reads).toEqual([])
      clock.advance(20_000)
      expect(reads).toEqual([30_000])
    } finally {
      stop()
    }
  })

  test('moving to another section asks, moving within one does not', () => {
    const { win, reads, stop, after } = setUp()
    try {
      win.location.pathname = '/section/content/workspace/document/edit/1'
      after(AT_MOST_EVERY_MS, 'navigationend')
      expect(reads).toEqual([])
      win.location.pathname = '/live/section/content'
      after(0, 'navigationend')
      expect(reads).toEqual([30_000])
    } finally {
      stop()
    }
  })

  test('a hidden tab asks nothing, and once stopped nothing asks', () => {
    const { doc, reads, stop, after } = setUp()
    doc.hidden = true
    after(0, 'visibilitychange', doc)
    after(AT_MOST_EVERY_MS, 'crombolo:published')
    after(AT_MOST_EVERY_MS, 'crombolo:inbox-changed')
    expect(reads).toEqual([])
    stop()
    doc.hidden = false
    after(0, 'visibilitychange', doc)
    after(AT_MOST_EVERY_MS, 'crombolo:published')
    expect(reads).toEqual([])
  })
})

describe('the live side is in no workspace', () => {
  const memory = () => {
    const store = new Map<string, string>()
    return {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    } as unknown as Storage
  }

  test('no request from it carries the workspace header', () => {
    const storage = memory()
    chooseWorkspace({ key: 'abc', name: 'Sale' }, storage)
    const api = 'http://local/umbraco/management/api/v1/member/x'
    expect(workspaceHeaders(storage, 'here')).toEqual({ [WORKSPACE_HEADER]: 'abc' })
    expect(workspaceHeaders(storage, 'live')).toEqual({})
    expect(inWorkspace(storage, () => 'here')(new Request(api)).headers.has(WORKSPACE_HEADER)).toBe(
      true,
    )
    expect(inWorkspace(storage, () => 'live')(new Request(api)).headers.has(WORKSPACE_HEADER)).toBe(
      false,
    )
  })

  test('an extension’s screen there is told its side', () => {
    expect(SIDE_HEADER).toBe('Crombolo-Side')
    expect(sideHeaders('live')).toEqual({ 'Crombolo-Side': 'live' })
    expect(sideHeaders('here')).toEqual({})
  })
})

describe('a section declared on the live side', () => {
  const places = [{ alias: 'orders', label: 'Orders', menu: [{ alias: 'list', label: 'List' }] }]
  type Declared = NonNullable<ReturnType<typeof declaredSection>>
  const shop = declaredSection({
    alias: 'Acme.Section.Shop',
    meta: { pathname: 'shop', label: 'Shop', cromboloPlaces: places, cromboloSide: 'live' },
  }) as Declared
  const both = declaredSection({
    alias: 'Acme.Section.Inbox',
    meta: { pathname: 'inbox', label: 'Inbox', cromboloPlaces: places, cromboloSide: 'both' },
  }) as Declared

  test('is found at its live address only, and a both section on either side', () => {
    expect(locate('live/section/shop/orders/list', [shop])).toMatchObject({ side: 'live' })
    expect(locate('section/shop/orders/list', [shop])).toBeUndefined()
    expect(locate('live/section/inbox', [both])).toMatchObject({ side: 'live' })
    expect(locate('section/inbox', [both])).toMatchObject({ side: 'here' })
  })

  test('its screens’ addresses are on the side it is open on', () => {
    const [place] = places as [(typeof places)[number]]
    expect(screenPath(shop, place, undefined, 'live')).toBe('live/section/shop/orders/list')
    expect(screenPath(both, place)).toBe('section/inbox/orders/list')
  })
})

describe('Members, registered in code, on the live side', () => {
  const UMB_MEMBERS = {
    type: 'section',
    alias: 'Umb.Section.Members',
    meta: { pathname: 'member-management' },
  }
  const ENTRY = {
    type: 'cromboloSectionSide',
    alias: 'Crombolo.SectionSide.Umb.Section.Members',
    forSection: 'Umb.Section.Members',
    meta: { cromboloSide: 'live' },
  }

  test('takes its side from the entry the server serves for it', () => {
    expect(sideEntries([UMB_MEMBERS, ENTRY, CONTENT])).toEqual({ 'Umb.Section.Members': 'live' })
    expect(withSide(UMB_MEMBERS, {})).toBe(UMB_MEMBERS)
    expect(sidedSections([UMB_MEMBERS, ENTRY]).map((s) => sidesOf(s))).toEqual([['live']])
  })

  test('the fork is told it is live-only, and its old address forwards there', () => {
    const sides = sidesHooks(
      () => [CONTENT, UMB_MEMBERS, ENTRY],
      () => '/crombolo/',
      async () => 'the page' as unknown as HTMLElement,
    )
    expect(sides.sidesOf(UMB_MEMBERS)).toEqual(['live'])
    expect(sides.sidesOf(CONTENT)).toEqual(['here'])
    expect(sides.forward('/crombolo/section/member-management/workspace/member/edit/1', '')).toBe(
      '/crombolo/live/section/member-management/workspace/member/edit/1',
    )
  })

  test('without the entry, Members stays on this side', () => {
    const sides = sidesHooks(
      () => [CONTENT, UMB_MEMBERS],
      () => '/crombolo/',
      async () => 'the page' as unknown as HTMLElement,
    )
    expect(sides.sidesOf(UMB_MEMBERS)).toEqual(['here'])
    expect(sides.forward('/crombolo/section/member-management', '')).toBeUndefined()
  })
})
