/**
 * Story 275: the accessibility sweep opens every screen the plugin registers, and every
 * page outside the back office, so a new one cannot go unchecked.
 */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { OUTSIDE, SCREENS } from './browser/accessibility-screens.ts'

const PLUGIN = join(import.meta.dir, '..', 'packages', 'backoffice-host', 'plugin')
const ASSETS = join(import.meta.dir, '..', 'packages', 'backoffice-host', 'assets')

/** The kinds of extension a person sees as a screen or part of one. */
const SCREEN_TYPES = new Set([
  'section',
  'sectionLayout',
  'sectionView',
  'sectionSidebarApp',
  'dashboard',
  'workspace',
  'workspaceView',
  'workspaceInfoApp',
  'workspaceFooterApp',
  'headerApp',
  'modal',
  'menuItem',
  'propertyEditorUi',
  'collectionView',
  'userProfileApp',
  'sidePanel',
  'homeView',
])

/** Registered from a script: each `{ type, alias }` whose type is a screen's, constants resolved. */
function fromScripts(): string[] {
  const found: string[] = []
  for (const file of readdirSync(PLUGIN).filter((f) => f.endsWith('.js'))) {
    const source = readFileSync(join(PLUGIN, file), 'utf8')
    const constants = new Map(
      [...source.matchAll(/const ([A-Z_]+) = '([^']+)'/g)].map((m) => [m[1], m[2]] as const),
    )
    for (const match of source.matchAll(/type: '([A-Za-z]+)',\s*\n\s*alias: ([^,\n]+),/g)) {
      if (!SCREEN_TYPES.has(match[1] as string)) continue
      const raw = (match[2] as string).trim()
      const alias = /^['`]/.test(raw) ? raw.slice(1, -1) : constants.get(raw)
      // One registered per section or per type: named with `*` where the script fills it in.
      if (alias) found.push(alias.replace(/\$\{[^}]+\}/g, '*'))
    }
  }
  return found
}

function fromManifest(): string[] {
  const manifest = JSON.parse(readFileSync(join(PLUGIN, 'umbraco-package.json'), 'utf8')) as {
    extensions: Array<{ type: string; alias: string }>
  }
  return manifest.extensions.filter((e) => SCREEN_TYPES.has(e.type)).map((e) => e.alias)
}

describe('the accessibility sweep', () => {
  const covered = new Set(SCREENS.flatMap((screen) => screen.covers))

  test('covers every screen the plugin registers', () => {
    const registered = [...new Set([...fromManifest(), ...fromScripts()])].sort()
    expect(registered.length).toBeGreaterThan(80)
    expect(registered.filter((alias) => !covered.has(alias))).toEqual([])
  })

  test('names only screens that are registered', () => {
    const registered = new Set([...fromManifest(), ...fromScripts()])
    expect([...covered].filter((alias) => !registered.has(alias))).toEqual([])
  })

  test('opens every page outside the back office', () => {
    const pages = readdirSync(ASSETS)
      .filter((f) => f.endsWith('.js'))
      .sort()
    expect(pages).toEqual(Object.keys(OUTSIDE).sort())
    const names = new Set(SCREENS.map((screen) => screen.name))
    expect(Object.values(OUTSIDE).filter((name) => !names.has(name))).toEqual([])
  })
})
