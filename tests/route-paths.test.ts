/**
 * Story 767: which of two routes answers an address both match, whatever order they are in, and
 * which pairs are refused because neither is more exact.
 */
import { describe, expect, test } from 'bun:test'
import { ok, route } from '@crombolo/common'
import { type DeclaredRoute, siteRouteProblems } from '@crombolo/server'
import { compareRoutePaths, routePath } from '../packages/server/src/route-paths.ts'
import { routeMatcher } from '../packages/server/src/routes.ts'

const stand = (a: string, b: string) => compareRoutePaths(routePath(a), routePath(b))

const entry = (path: string, file?: string, name = 'get'): DeclaredRoute => ({
  route: route(path, { GET: () => ok(path) }),
  owner: file ? 'the site' : 'the bundle shop',
  ...(file ? { file, name } : {}),
})

describe('which path is more exact', () => {
  test.each([
    ['/api/records/new', '/api/records/:id'],
    ['/api/records/:id', '/api/records/:rest*'],
    ['/api/records/new', '/api/:rest*'],
    ['/api/:type/:id', '/api/:rest*'],
    ['/files/:name.json', '/files/:name'],
    ['/files/a.json', '/files/:name.json'],
    ['/items/:id(\\d+)', '/items/:id'],
    ['/items/12', '/items/:id(\\d+)'],
    ['/api/records', '/api/records/:rest*'],
    ['/api/records/:id', '/api/records/*'],
    ['/a/:x/c/:rest*', '/a/:rest*'],
  ])('%s before %s', (exact, loose) => {
    expect(stand(exact, loose)).toBe('first')
    expect(stand(loose, exact)).toBe('second')
  })

  test.each([
    ['/api/records', '/api/orders'],
    ['/api/:type/new', '/api/records/old'],
    ['/api/:id', '/api/:id/lines'],
    ['/files/:name.json', '/files/:name.xml'],
    ['/items/abc', '/items/:id(\\d+)'],
  ])('%s and %s never meet', (a, b) => {
    expect(stand(a, b)).toBe('apart')
    expect(stand(b, a)).toBe('apart')
  })

  test.each([
    ['/api/:type/new', '/api/records/:id'],
    ['/:lang/about', '/en/:page'],
    ['/a/:rest*/z', '/a/b/:rest*'],
  ])('%s and %s: neither', (a, b) => {
    expect(stand(a, b)).toBe('neither')
    expect(stand(b, a)).toBe('neither')
  })

  test('one path by other names is the same', () => {
    expect(stand('/api/:id', '/api/:key')).toBe('same')
    expect(stand('/api/:rest*', '/api/:all*')).toBe('same')
    expect(stand('/x/:id(\\d+)', '/x/:n(\\d+)')).toBe('same')
  })
})

describe('the routes matched', () => {
  test('the more exact answers, in any order of declaring', () => {
    const paths = ['/api/:rest*', '/api/records/:id', '/api/records/new', '/api/orders/:id']
    for (const list of [paths, [...paths].reverse(), [...paths].sort()]) {
      const match = routeMatcher(list.map((path) => entry(path, 'components/routes/a.ts')))
      expect(match('/api/records/new')?.entry.route.path).toBe('/api/records/new')
      expect(match('/api/records/7')).toMatchObject({
        entry: { route: { path: '/api/records/:id' } },
        params: { id: '7' },
      })
      expect(match('/api/records/7/lines')?.entry.route.path).toBe('/api/:rest*')
      expect(match('/other')).toBeUndefined()
    }
  })

  test('a pair where neither is more exact is refused, naming both files', () => {
    expect(
      siteRouteProblems(
        [
          entry('/api/:type/new', 'components/routes/types.ts'),
          entry('/api/records/:id', 'components/routes/records.ts'),
        ],
        '/umbraco',
      ),
    ).toEqual([
      'components/routes/records.ts: "/api/records/:id" and "/api/:type/new" (components/routes/types.ts) can match the same address, and neither is more exact. Change one of the paths.',
    ])
    expect(
      siteRouteProblems(
        [entry('/shop/:id/new'), entry('/shop/a/:x', 'components/routes/shop.ts')],
        '/umbraco',
      )[0],
    ).toContain('"/shop/:id/new" (the bundle shop)')
  })

  test('two of an extension’s own keep the order they are declared in', () => {
    const list = [entry('/api/:type/new'), entry('/api/records/:id')]
    expect(siteRouteProblems(list, '/umbraco')).toEqual([])
    expect(routeMatcher(list)('/api/records/new')?.entry.route.path).toBe('/api/:type/new')
  })

  test('two on one path are refused, naming both, in two files or one', () => {
    const problems = siteRouteProblems(
      [
        entry('/api/a/:id', 'components/routes/a.ts'),
        entry('/api/a/:key', 'components/routes/b.ts'),
        entry('/api/c', 'components/routes/c.ts', 'one'),
        entry('/api/c', 'components/routes/c.ts', 'two'),
        entry('/umbraco/x', 'components/routes/d.ts'),
      ],
      '/umbraco',
    )
    expect(problems).toEqual([
      'components/routes/b.ts and components/routes/a.ts both claim the route "/api/a/:key".',
      'components/routes/c.ts: "one" and "two" both claim the route "/api/c".',
      expect.stringContaining('components/routes/d.ts: the route "/umbraco/x" is under one of'),
    ])
  })
})
