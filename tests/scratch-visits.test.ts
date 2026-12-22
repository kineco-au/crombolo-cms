/**
 * Story 726: a tester's visit is a signed cookie, set by the first write a wrapped action
 * keeps; a page the visit's store holds is drawn from a node made of what the store has.
 * Story 734: what a post keeps is the back-office person's posting, none for a link's holder.
 */
import { describe, expect, test } from 'bun:test'
import { route } from '@crombolo/common'
import { createJobRunner } from '@crombolo/server'
import { createRoutes, type DeclaredRoute } from '../packages/server/src/routes.ts'
import {
  carriesVisit,
  createScratch,
  readVisit,
  SCRATCH_COOKIE,
  type Scratch,
  signVisit,
} from '../packages/server/src/scratch.ts'
import {
  madeUrl,
  revivedNode,
  sameAddress,
  scratchNode,
} from '../packages/server/src/scratch-pages.ts'
import type { ScratchPage } from '../packages/server/src/site-content.ts'
import { migratedDb } from './support/db.ts'

const SECRET = 'a-form-secret'
const VISIT = '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0726'

const withCookie = (cookie: string) => new Request('http://site.test/', { headers: { cookie } })

describe("a visit's cookie", () => {
  test('names its visit only when the signature holds', () => {
    const value = signVisit(SECRET, VISIT)
    expect(readVisit(SECRET, value)).toBe(VISIT)
    expect(readVisit('another-secret', value)).toBeUndefined()
    expect(readVisit(SECRET, `${VISIT}.forged`)).toBeUndefined()
    expect(readVisit(SECRET, 'not-a-visit.x')).toBeUndefined()
    expect(readVisit(SECRET, undefined)).toBeUndefined()
  })

  test('a request without one is told so before anything is read', () => {
    expect(carriesVisit(new Request('http://site.test/'))).toBe(false)
    expect(carriesVisit(withCookie('other=1'))).toBe(false)
    expect(carriesVisit(withCookie(`${SCRATCH_COOKIE}=x`))).toBe(true)
  })

  test('is set on the answer of the post that started a visit, and only that one', async () => {
    const scratch = createScratch({ db: undefined as never, secret: SECRET, secure: true })
    const request = new Request('http://site.test/crombolo/actions/a', { method: 'POST' })
    expect(scratch.here(true)).toBeUndefined()
    const quiet = await scratch.within(request, 'spring', async () => {
      expect(scratch.here(false)).toBeUndefined()
      return new Response('ok')
    })
    expect(quiet.headers.getSetCookie()).toEqual([])
    let started: string | undefined
    const wrote = await scratch.within(request, 'spring', async () => {
      started = scratch.here(true)?.visit
      expect(scratch.here(false)).toEqual({
        visit: started as string,
        workspace: 'spring',
        person: null,
      })
      return new Response('ok', { headers: { 'set-cookie': 'other=1' } })
    })
    const cookies = wrote.headers.getSetCookie()
    expect(cookies[0]).toBe('other=1')
    expect(cookies[1]).toStartWith(`${SCRATCH_COOKIE}=${started}.`)
    expect(cookies[1]).toContain('HttpOnly')
    expect(cookies[1]).toContain('Secure')
    expect(cookies[1]).not.toContain('Max-Age')
  })

  test('a visit it names is the one a later post writes in', async () => {
    const scratch = createScratch({ db: undefined as never, secret: SECRET, secure: false })
    const request = withCookie(`${SCRATCH_COOKIE}=${signVisit(SECRET, VISIT)}`)
    const answer = await scratch.within(request, '', async () => {
      expect(scratch.here(true)).toEqual({ visit: VISIT, workspace: '', person: null })
      return new Response('ok')
    })
    expect(answer.headers.getSetCookie()).toEqual([])
  })

  test('what a post keeps is the person posting’s (story 734)', async () => {
    const scratch = createScratch({ db: undefined as never, secret: SECRET, secure: false })
    const request = new Request('http://site.test/crombolo/actions/a', { method: 'POST' })
    const person = 'aaaa0000-0000-4000-8000-000000000734'
    await scratch.within(
      request,
      'spring',
      async () => {
        expect(scratch.here(true)).toMatchObject({ workspace: 'spring', person })
        return new Response('ok')
      },
      person,
    )
  })
})

describe('who a visit is anything to (story 733)', () => {
  const VISITING = { visit: VISIT, workspace: 'spring', person: null }
  const visit = (run: (scratch: Scratch) => Promise<Response>, live = false) => {
    const scratch = createScratch({ db: undefined as never, secret: SECRET, secure: false })
    const request = withCookie(`${SCRATCH_COOKIE}=${signVisit(SECRET, VISIT)}`)
    return scratch.within(request, 'spring', () => run(scratch), null, live)
  }

  test('the request off the live site it names, and never the live site', async () => {
    await visit(async (scratch) => {
      expect(scratch.visiting()).toEqual(VISITING)
      return new Response('ok')
    })
    await visit(async (scratch) => {
      expect(scratch.visiting()).toBeUndefined()
      // A developer's rule may still intercept there, and keep what it wrote.
      expect(scratch.here(false)).toEqual(VISITING)
      return new Response('ok')
    }, true)
    const none = createScratch({ db: undefined as never, secret: SECRET, secure: false })
    expect(none.visiting()).toBeUndefined()
  })

  test("the site's own routes and actions, and never a bundle's", async () => {
    const asked: Record<string, unknown> = {}
    const declared = (owner: string): DeclaredRoute => ({
      owner,
      route: route(`/${owner.replaceAll(' ', '-')}`, { GET: async () => new Response('ok') }),
    })
    for (const owner of ['the site', 'the action shop.pay', 'visits'])
      await visit(async (scratch) => {
        const entry = declared(owner)
        const routes = createRoutes([entry], {
          backOfficePath: '/umbraco',
          timeoutMs: 0,
          defaultPerMinute: 1000,
          siteFor: () => () => ({}),
          session: async () => {
            asked[owner] = scratch.visiting()
            return undefined
          },
          callerAddress: () => 'peer',
          statusPage: async () => new Response(null),
          logError: () => {},
          showDetails: false,
        })
        const url = new URL(entry.route.path, 'http://site.test')
        return routes.invoke(entry, new Request(url), url, {})
      })
    expect(asked).toEqual({
      'the site': VISITING,
      'the action shop.pay': VISITING,
      visits: undefined,
    })
  })

  test('nothing to a job a request of it woke', async () => {
    const db = await migratedDb()
    let seen: unknown = 'not run'
    const scratch = createScratch({ db, secret: SECRET, secure: false })
    const runner = createJobRunner({
      db,
      nodeId: 'a',
      owners: () => [
        {
          id: 'site',
          handlers: new Map([
            [
              'shop.pay',
              async () => {
                seen = [scratch.visiting(), scratch.here(true)]
              },
            ],
          ]),
          schedules: [],
          context: () => ({}),
          on: () => true,
        },
      ],
    })
    const request = withCookie(`${SCRATCH_COOKIE}=${signVisit(SECRET, VISIT)}`)
    await scratch.within(request, 'spring', async () => {
      await runner.jobsFor('site', null).enqueue('shop.pay')
      await runner.runDue()
      return new Response('ok')
    })
    expect(seen).toEqual([undefined, undefined])
    await db.close()
  })
})

const PAGE: ScratchPage = {
  made: true,
  published: true,
  deleted: false,
  contentType: 'listing',
  contentTypeKey: 'type-key',
  parent: 'parent-key',
  variants: [{ culture: null, segment: null, name: 'Old Barn' }],
  values: [
    { alias: 'price', culture: null, segment: null, value: '90', editorAlias: 'Umbraco.TextBox' },
  ],
}

const PARENT = {
  key: 'parent-key',
  id: 1061,
  parentId: -1,
  level: 1,
  path: '-1,1061',
  sortOrder: 0,
  name: 'Home',
  contentTypeAlias: 'listing',
  createDate: new Date(0),
  updateDate: new Date(0),
  cultures: [],
  properties: [],
}

describe('a page the store holds', () => {
  test('one it made is placed beneath its parent, at an id no real page has', () => {
    const node = scratchNode('0B6C1E2A-9F3D-4C5E-8A7B-1C2D3E4F0726', PAGE, undefined, PARENT)
    expect(node).toMatchObject({
      key: '0b6c1e2a-9f3d-4c5e-8a7b-1c2d3e4f0726',
      parentId: 1061,
      level: 2,
      name: 'Old Barn',
      contentTypeAlias: 'listing',
      properties: [{ alias: 'price', value: '90', editorAlias: 'Umbraco.TextBox' }],
    })
    expect(node.id).toBeLessThan(0)
    expect(node.path).toBe(`-1,1061,${node.id}`)
    expect(revivedNode(JSON.parse(JSON.stringify(node))).createDate).toBeInstanceOf(Date)
  })

  test('one it changed keeps the live page’s place, and takes the store’s names and values', () => {
    const live = { ...PARENT, id: 7, name: 'Barn', properties: [] }
    expect(scratchNode('k', { ...PAGE, made: false }, live, undefined)).toMatchObject({
      id: 7,
      path: '-1,1061',
      name: 'Old Barn',
      properties: [{ alias: 'price', value: '90' }],
    })
  })

  test('its address is beneath its parent’s, a trailing slash or not', () => {
    expect(madeUrl(PAGE, '/', null)).toBe('/old-barn')
    expect(madeUrl(PAGE, '/farms', null)).toBe('/farms/old-barn')
    expect(madeUrl(PAGE, undefined, null)).toBe('/old-barn')
    expect(sameAddress('/farms/old-barn/', '/Farms/old-barn')).toBe(true)
    expect(sameAddress('/', '')).toBe(true)
    expect(sameAddress('/farms', '/farms/old-barn')).toBe(false)
  })
})
