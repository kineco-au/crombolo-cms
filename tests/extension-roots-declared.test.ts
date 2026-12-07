import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  declaredRoots,
  prepareRoot,
  readRecord,
  recordExtension,
  rootManifest,
} from '@crombolo/backoffice-host/registry'

const ROOT = join(import.meta.dir, '..')
const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const site = () => {
  mkdirSync(join(ROOT, 'output'), { recursive: true })
  const dir = mkdtempSync(join(ROOT, 'output', 'declared-roots-'))
  dirs.push(dir)
  return dir
}

const declare = (dir: string, id: string, text: string) => {
  mkdirSync(join(dir, 'extensions', id), { recursive: true })
  writeFileSync(join(dir, 'extensions', id, 'package.json'), text)
}

describe('an extension declared and not yet installed (story 535)', () => {
  test('is each root with no line in the record, and the package it names', () => {
    const dir = site()
    declare(dir, 'redirects', rootManifest('redirects', { '@crombolo/simple-redirects': '1.2.3' }))
    declare(dir, 'crm', rootManifest('crm', { '@acme/crm': '^2.0.0' }))
    declare(dir, 'done', rootManifest('done', { '@acme/done': '1.0.0' }))
    recordExtension(dir, 'done', { name: '@acme/done', version: '1.0.0' })
    expect(declaredRoots(dir)).toEqual([
      { id: 'crm', name: '@acme/crm', version: '^2.0.0' },
      { id: 'redirects', name: '@crombolo/simple-redirects', version: '1.2.3' },
    ])
  })

  test('is none for a site with no roots, an empty root or one that does not read', () => {
    const dir = site()
    expect(declaredRoots(dir)).toEqual([])
    prepareRoot(dir, 'empty')
    declare(dir, 'broken', '{ not json')
    expect(declaredRoots(dir)).toEqual([])
    expect(readRecord(dir)).toEqual({})
  })

  test("is written as the CMS's own install writes a root", () => {
    const dir = site()
    prepareRoot(dir, 'redirects')
    expect(readFileSync(join(dir, 'extensions', 'redirects', 'package.json'), 'utf8')).toBe(
      rootManifest('redirects', {}),
    )
  })
})

describe('a declared extension at boot (story 535)', () => {
  test('is not started, saying to run crombolo install', async () => {
    const { loadConfig } = await import('@crombolo/server')
    const { startExtensions, NOT_INSTALLED_YET } = await import(
      '../packages/server/src/extension-discovery.ts'
    )
    const dir = site()
    declare(dir, 'redirects', rootManifest('redirects', { '@crombolo/simple-redirects': '1.2.3' }))
    const logged: Array<[string, Record<string, unknown> | undefined]> = []
    const log = () => ({
      info: () => {},
      warn: () => {},
      error: (message: string, properties?: Record<string, unknown>) => {
        logged.push([message, properties])
      },
    })
    const config = loadConfig({ siteDir: dir, dialect: 'sqlite', sqliteFile: ':memory:' }, dir)
    const started = await startExtensions(
      config,
      [],
      { grants: new Map(), settings: new Map() },
      log,
    )
    expect(started.failed).toEqual([{ id: 'redirects', reason: NOT_INSTALLED_YET }])
    expect(logged).toEqual([
      [
        '{package} is not started: {reason}',
        { package: '@crombolo/simple-redirects', reason: NOT_INSTALLED_YET },
      ],
    ])
  })
})
