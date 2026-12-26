/**
 * Story 857: whether one person has everything another has. Each thing a group gives is
 * compared where it applies: areas, permissions, languages, start nodes, page exceptions
 * that add or take away, field permissions, and what being in a group gives besides.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import type { Principal } from '@crombolo/api-management/domain'
import type { GroupGrant, SchemaWorkflow } from '@crombolo/core'
import { UserGroupRepository, writeWorkflows } from '@crombolo/data'
import { createNodeLookup, createUserPorts, MediaFileStore, mediaStoreFor } from '@crombolo/server'
import {
  guardProfile,
  onInit,
  SIGN_IN_ACTIONS,
  SIGN_IN_CONDITION,
  signInAsker,
} from '../packages/backoffice-host/plugin/user-sign-in.js'
import { type Access, coversAccess, type Places } from '../packages/server/src/access-compared.ts'
import { type AccessSite, accessSite } from './support/access-site.ts'
import { V1 } from './support/harness.ts'

const READ = 'Umb.Document.Read'
const PUBLISH = 'Umb.Document.Publish'
const NONE = { root: false, keys: [] }
const ALL = { root: true, keys: [] }

const grant = (
  defaults: string[],
  granular: Record<string, string[]> = {},
  more: Partial<GroupGrant> = {},
): GroupGrant => ({
  key: 'g',
  alias: 'g',
  defaults,
  granular: new Map(Object.entries(granular)),
  properties: new Map(),
  sharedFields: false,
  ...more,
})

const access = (groups: GroupGrant[], more: Partial<Access> = {}): Access => ({
  allowedSections: ['Umb.Section.Users'],
  permissions: [...new Set(groups.flatMap((g) => g.defaults))],
  hasAccessToAllLanguages: false,
  languages: ['en-US'],
  startNodes: { document: ALL, media: NONE, element: NONE, blueprint: NONE },
  groups,
  standing: new Set(),
  ...more,
})

// home > about > team, and news beside about
const at = (...chain: string[]) => ({ chain, trashed: false })
const places: Places = {
  document: new Map([
    ['home', at('home')],
    ['about', at('home', 'about')],
    ['team', at('home', 'about', 'team')],
    ['news', at('home', 'news')],
  ]),
  media: new Map([['photos', at('photos')]]),
  element: new Map(),
  blueprint: new Map(),
}
const starting = (...keys: string[]) => ({
  startNodes: { document: { root: false, keys }, media: NONE, element: NONE, blueprint: NONE },
})
const covers = (mine: Access, theirs: Access) => coversAccess(mine, theirs, places)

describe('having everything someone has', () => {
  const plain = access([grant([READ])])

  test('the same is enough, and so is more', () => {
    expect(covers(plain, plain)).toBe(true)
    expect(covers(access([grant([READ, PUBLISH])]), plain)).toBe(true)
  })

  test.each<[string, Partial<Access>]>([
    ['an area', { allowedSections: ['Umb.Section.Users', 'Crombolo.Section.Code'] }],
    ['a permission', { permissions: [READ, 'Crombolo.Tokens.Create'] }],
    ['a language', { languages: ['en-US', 'da-DK'] }],
    ['every language', { hasAccessToAllLanguages: true, languages: [] }],
    ['a group to hand out', { standing: new Set(['owns developers']) }],
    ['what every language shares', { groups: [grant([READ], {}, { sharedFields: true })] }],
    ['sensitive data', { groups: [grant([READ]), grant([], {}, { alias: 'sensitiveData' })] }],
    [
      'a media folder',
      { startNodes: { ...plain.startNodes, media: { root: false, keys: ['photos'] } } },
    ],
    ['all blueprints', { startNodes: { ...plain.startNodes, blueprint: ALL } }],
  ])('%s more is not covered, and covers', (_, more) => {
    const other = access([grant([READ])], more)
    expect(covers(plain, other)).toBe(false)
    expect(covers(other, plain)).toBe(true)
  })

  test('someone limited to one part has less than someone who is not', () => {
    const part = access([grant([READ])], starting('about'))
    expect(covers(part, plain)).toBe(false)
    expect(covers(plain, part)).toBe(true)
    const below = access([grant([READ])], starting('team'))
    expect(covers(part, below)).toBe(true)
    expect(covers(below, part)).toBe(false)
    expect(covers(part, access([grant([READ])], starting('news')))).toBe(false)
  })

  test('an exception may add to what they have, or take from what you have', () => {
    const adds = access([grant([READ], { team: [READ, PUBLISH] })])
    const takes = access([grant([READ], { team: [] })])
    expect(covers(plain, adds)).toBe(false)
    expect(covers(adds, plain)).toBe(true)
    expect(covers(takes, plain)).toBe(false)
    expect(covers(plain, takes)).toBe(true)
    expect(covers(takes, takes)).toBe(true)
  })

  test('an exception above a page counts below it, unless one nearer says otherwise', () => {
    const mine = access([grant([READ], { about: [], team: [READ] })])
    expect(covers(mine, access([grant([READ])], starting('about')))).toBe(false)
    expect(covers(mine, access([grant([READ])], starting('team')))).toBe(true)
  })

  test('an exception outside where they work counts for nothing', () => {
    const mine = access([grant([READ], { news: [] })])
    expect(covers(mine, access([grant([READ])], starting('about')))).toBe(true)
  })

  test('an exception on a page that is not here is compared, not passed over', () => {
    expect(covers(plain, access([grant([READ], { gone: [PUBLISH] })]))).toBe(false)
    expect(
      covers(access([grant([READ], { gone: [] })]), access([grant([READ])], starting('about'))),
    ).toBe(false)
  })

  test('a field one may write and the other may not', () => {
    const write = 'Umb.Document.PropertyValue.Write'
    const all = access([grant([READ, write])])
    const kept = access([grant([READ, write], {}, { properties: new Map([['price', []]]) })])
    expect(covers(kept, all)).toBe(false)
    expect(covers(all, kept)).toBe(true)
  })
})

describe('on a site', () => {
  let s: AccessSite
  beforeAll(async () => {
    s = await accessSite()
  }, 60_000)
  afterAll(async () => {
    await s.h.db.close()
    rmSync(s.root, { recursive: true, force: true })
  })

  const made = async (path: string, body: unknown) => {
    const response = await s.h.post(`${V1}${path}`, body)
    if (response.status !== 201) throw new Error(await response.text())
    return response.headers.get('umb-generated-resource') as string
  }
  const group = (alias: string, more: Record<string, unknown> = {}) =>
    made('/user-group', {
      name: alias,
      alias,
      sections: ['Umb.Section.Content', 'Crombolo.Section.Pages', 'Umb.Section.Users'].concat(
        'Umb.Section.Settings',
      ),
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [READ],
      permissions: [],
      ...more,
    })
  const person = (name: string, groups: string[]) =>
    made('/user', {
      kind: 'Default',
      email: `${name}@example.com`,
      userName: `${name}@example.com`,
      name,
      userGroupIds: groups.map((id) => ({ id })),
    })
  const ports = async () =>
    createUserPorts(s.h.server.db, {
      config: s.h.server.config,
      mediaFiles: new MediaFileStore(await mediaStoreFor(s.h.server.config)),
      nodes: createNodeLookup(s.h.server.db),
      endSessions: async () => {},
    }).users
  /** The person as they ask, with whatever narrows them. */
  const asking = async (key: string, narrowed: Partial<Principal> = {}) => {
    const { principalOf } = await import('../packages/server/src/principal.ts')
    const { AuthService, AuthStore } = await import('@crombolo/auth')
    const row = await s.h.server.db.q
      .selectFrom('user_account')
      .select('id')
      .where('key', '=', key)
      .executeTakeFirstOrThrow()
    const identity = await new AuthService(new AuthStore(s.h.server.db)).identityOf(Number(row.id))
    if (!identity) throw new Error('nobody')
    return { ...(await principalOf(s.h.server.db, identity)), ...narrowed }
  }
  const may = async (by: Principal, key: string) =>
    (await (await ports()).mayChangeSignIn?.(by, key)) ?? false

  test('start nodes and page exceptions are read from the pages as they are', async () => {
    const below = await s.page('Below', s.members)
    const everywhere = await group('everywhere')
    const limited = await group('limited', {
      documentRootAccess: false,
      documentStartNode: { id: s.members },
    })
    const lower = await group('lower', {
      documentRootAccess: false,
      documentStartNode: { id: below },
      permissions: [
        { $type: 'DocumentPermissionPresentationModel', document: { id: s.login }, verbs: [] },
      ],
    })
    const [ada, bo, cy] = [
      await person('ada', [everywhere]),
      await person('bo', [limited]),
      await person('cy', [lower]),
    ]
    expect(await may(await asking(ada), bo)).toBe(true)
    expect(await may(await asking(bo), ada)).toBe(false)
    expect(await may(await asking(bo), cy)).toBe(true)
    expect(await may(await asking(cy), bo)).toBe(false)
  })

  test('someone who may hand out a group, or approve a stage, has more', async () => {
    const { db } = s.h.server
    const a = await group('leads')
    const b = await group('others')
    const lead = await person('lead', [a])
    const other = await person('other', [b])
    const by = await asking(other)
    expect(await may(by, lead)).toBe(true)
    const groups = new UserGroupRepository(db)
    await groups.setOwners((await groups.byAlias('writer'))?.key as string, [a])
    expect(await may(by, lead)).toBe(false)
    await groups.setOwners((await groups.byAlias('writer'))?.key as string, [])
    expect(await may(by, lead)).toBe(true)
    const workflow = {
      alias: 'review',
      name: 'Review',
      appliesTo: { branches: [], contentTypes: [] },
      publishersMaySkip: false,
      selfApproval: 'refused',
      comments: 'optional',
      unpublish: false,
      onChange: 'keep',
      stages: [{ alias: 'check', approvers: ['leads'], required: 1, next: [], sendBack: 'editor' }],
    } as SchemaWorkflow
    await writeWorkflows(db, [{ workflow, version: '1' }])
    expect(await may(by, lead)).toBe(false)
    await writeWorkflows(db, [])
  })

  test('someone asking with less than their own rights is held to those', async () => {
    const both = await group('both')
    const dee = await person('dee', [both])
    const eli = await person('eli', [both])
    expect(await may(await asking(dee), eli)).toBe(true)
    const narrow = await asking(dee, { allowedSections: ['Umb.Section.Users'] })
    expect(await may(narrow, eli)).toBe(false)
    expect((await (await ports()).resetPassword(narrow, dee)).status).toBe('HasMoreAccess')
    const ci = await asking(dee, { ci: { rule: 'r', claims: {} } })
    expect(await may(ci, eli)).toBe(false)
  })
})

describe('in the back office', () => {
  test('the actions that change a sign-in wait for the answer', () => {
    const registered: unknown[] = []
    const conditions: Record<string, unknown> = {}
    onInit(null, {
      register: (manifest: unknown) => registered.push(manifest),
      appendCondition: (alias: string, condition: unknown) => {
        conditions[alias] = condition
      },
    })
    expect(registered).toEqual([SIGN_IN_CONDITION])
    expect(Object.keys(conditions)).toEqual(SIGN_IN_ACTIONS)
    expect(Object.values(conditions)).toEqual(
      SIGN_IN_ACTIONS.map(() => ({ alias: SIGN_IN_CONDITION.alias })),
    )
  })

  test('people asked for together are one call, and no answer is a no', async () => {
    const calls: string[] = []
    const ask = signInAsker(async (url: string) => {
      calls.push(url)
      return Response.json({ signIn: ['a'] })
    })
    expect(await Promise.all([ask('a'), ask('b'), ask('a')])).toEqual([true, false, true])
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEndWith('/users-managed?signIn=a&signIn=b')
    expect(await ask('a')).toBe(true)
    expect(calls).toHaveLength(2)
    const broken = signInAsker(async () => new Response(null, { status: 500 }))
    expect(await broken('a')).toBe(false)
  })

  test('the e-mail address and user name are read only until it may be changed', async () => {
    const profile = () => {
      const inputs = [{ readonly: false }, { readonly: false }]
      class Profile {
        _user?: { unique: string }
        renderRoot = { querySelectorAll: () => inputs }
        updated(_changed?: unknown) {}
      }
      return { Profile, inputs }
    }
    for (const allowed of [true, false]) {
      const { Profile, inputs } = profile()
      let asked = 0
      guardProfile(Profile, async () => {
        asked += 1
        return allowed
      })
      const element = new Profile()
      element._user = { unique: 'a' }
      element.updated()
      expect(inputs).toEqual([{ readonly: true }, { readonly: true }])
      await Bun.sleep(0)
      element.updated()
      expect(inputs).toEqual([{ readonly: !allowed }, { readonly: !allowed }])
      expect(asked).toBe(1)
    }
  })
})
