/** Story 628 from the command line: the steps that took an English home page off a new site. */
import { afterAll, beforeAll, expect, test } from 'bun:test'
import { rmSync } from 'node:fs'
import { cli, type LocalSite, localSite } from './support/local-site.ts'

let here: LocalSite
const run = (...args: string[]) => cli(here, args)
const ok = (...args: string[]) => {
  const ran = run(...args)
  expect(ran.code, `crombolo ${args.join(' ')}\n${ran.out}${ran.err}`).toBe(0)
  return ran.out
}
const variants = (path: string) =>
  JSON.parse(ok('content', 'show', path, '-o', 'json')).variants.map(
    (v: { culture: string | null; name: string; state: string }) => [v.culture, v.name, v.state],
  )

beforeAll(() => {
  here = localSite('starts-varying')
  ok('types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
  ok('content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home', '--publish')
  ok('languages', 'add', 'es', '--name', 'Spanish')
}, 120_000)
afterAll(() => rmSync(here.dir, { recursive: true, force: true }))

test('the page is live in English once its type varies, with no value called missing', () => {
  const said = ok('types', 'update', 'contentPage', '--vary-by-culture')
  expect(said).toContain('varies by language')
  expect(variants('/Home')).toEqual([['en-US', 'Home', 'Published']])
  expect(
    ok('types', 'property', 'update', 'contentPage', 'title', '--vary-by-culture'),
  ).not.toContain('has no value')
  expect(variants('/Home')).toEqual([['en-US', 'Home', 'Published']])
}, 60_000)

test('text for a language the page is not in needs a name, and nothing is saved without', () => {
  const refused = run('content', 'update', '/Home', '--culture', 'es', '--set', 'title=Inicio')
  expect(refused.code).toBe(8)
  expect(`${refused.out}${refused.err}`).toContain('/Home has no es version yet')
  expect(`${refused.out}${refused.err}`).toContain('--name')
  expect(ok('content', 'show', '/Home')).not.toContain('Inicio')
}, 60_000)

test('Spanish published beside it, English stays live and keeps the page’s name', () => {
  ok(
    'content',
    'update',
    '/Home',
    '--culture',
    'es',
    '--name',
    'Inicio',
    '--set',
    'title=Inicio',
    '--publish',
  )
  expect(variants('/Home')).toEqual([
    ['en-US', 'Home', 'Published'],
    ['es', 'Inicio', 'Published'],
  ])
  ok('content', 'update', '/Home', '--culture', 'en-US', '--set', 'title=Fresh', '--publish')
  expect(variants('/Home')).toEqual([
    ['en-US', 'Home', 'Published'],
    ['es', 'Inicio', 'Published'],
  ])
}, 60_000)
