/**
 * What a workspace's process loads (story 822): the code that draws and answers for a workspace,
 * and none of what signs people in, upgrades a database, or serves the back office.
 */
import { describe, expect, test } from 'bun:test'
import { join } from 'node:path'

const ROOT = join(import.meta.dir, '..')
const CHILD = join(ROOT, 'packages/server/src/workspace-render-child.ts')

/** Every module a fresh process has once these are imported, from `packages/` or by package. */
function loadedBy(...imports: string[]): string[] {
  const probe = Bun.spawnSync(
    [
      'bun',
      '-e',
      `${imports.map((one) => `await import(${JSON.stringify(one)})`).join(';')}; console.log(JSON.stringify(Object.keys(require.cache))); process.exit(0)`,
    ],
    { cwd: ROOT },
  )
  expect(probe.stderr.toString()).toBe('')
  return JSON.parse(probe.stdout.toString()) as string[]
}

/** In `data/src/schema/`, what a new site is seeded with, which definitions are read against. */
const SEEDS = /\/(?:built-in-(?:content|media|member)-types|content-seed)\.ts$/

const NEVER: Record<string, (file: string) => boolean> = {
  'sign-in': (file) => file.includes('/packages/auth/') || file.includes('/node_modules/jose/'),
  'the migrations': (file) => file.includes('/packages/data/src/schema/') && !SEEDS.test(file),
  transfer: (file) => file.includes('/packages/transfer/'),
  'the Management API': (file) => file.includes('/packages/api-management/'),
  'what writes and syncs definitions': (file) =>
    /\/packages\/schema\/src\/(?:index|sync|upgrade|definition-write)\.ts$/.test(file),
  'the server': (file) => /\/packages\/server\/src\/(?:index|server|workspaces)\.ts$/.test(file),
}

function expectLight(loaded: string[]) {
  expect(loaded.some((file) => file.endsWith('/packages/data/src/store.ts'))).toBe(true)
  for (const [what, is] of Object.entries(NEVER))
    expect([what, loaded.filter(is)]).toEqual([what, []])
}

describe("a workspace's process (story 822)", () => {
  test('loads only what it draws with', () => {
    const loaded = loadedBy(CHILD)
    expect(loaded).toContain(CHILD)
    expectLight(loaded)
  })

  test('still does once a component has imported from the package a site installs', () => {
    const root = join(ROOT, 'packages/crombolo/src')
    const loaded = loadedBy(
      CHILD,
      ...['index', 'server', 'routes', 'middleware', 'navigation', 'headers'].map((entry) =>
        join(root, `${entry}.ts`),
      ),
    )
    expect(loaded).toContain(join(root, 'index.ts'))
    expectLight(loaded)
  })
})
