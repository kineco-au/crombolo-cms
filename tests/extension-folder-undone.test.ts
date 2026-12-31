/** Story 1220: undoing an import's code installs an extension's own folder again, as well as the site's. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { installCode, revertCode } from '../packages/server/src/bundle-code-install.ts'
import { RUN_BACKUP_DIR } from '../packages/server/src/bundle-sections.ts'
import type { CromboloConfig } from '../packages/server/src/config.ts'
import { RevertProgress } from '../packages/server/src/revert-progress.ts'
import { writeFiles } from './support/schema-files.ts'

const ROOT = 'extensions/acme-words'
const FILES = ['package.json', 'bun.lock']
const RUN = 'the-import'

let root: string
const config = () => ({ siteDir: root }) as CromboloConfig

/** The folder as an install of one version of the package it depends on leaves it. */
const installed = (version: string) => {
  writeFileSync(
    join(root, ROOT, 'package.json'),
    `${JSON.stringify({ name: 'acme-words', dependencies: { word: `file:../../words/${version}` } })}\n`,
  )
  rmSync(join(root, ROOT, 'bun.lock'), { force: true })
  const ran = Bun.spawnSync([process.execPath, 'install', '--ignore-scripts'], {
    cwd: join(root, ROOT),
  })
  expect(ran.exitCode, ran.stderr.toString()).toBe(0)
}
const runs = () => readFileSync(join(root, ROOT, 'node_modules', 'word', 'index.js'), 'utf8')
const progress = () => new RevertProgress(root, undefined)

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'extension-folder-'))
  for (const version of ['one', 'two'])
    writeFiles(root, {
      [`words/${version}/package.json`]: JSON.stringify({ name: 'word', version: '1.0.0' }),
      [`words/${version}/index.js`]: version,
    })
  mkdirSync(join(root, ROOT), { recursive: true })
})
afterAll(() => rmSync(root, { recursive: true, force: true }))

describe('the code of an import, undone', () => {
  test('an extension’s folder has the packages it had, and those of the import once that is undone too', async () => {
    const run = join(root, RUN_BACKUP_DIR, RUN)
    installed('two')
    for (const file of FILES) cpSync(join(root, ROOT, file), join(run, 'code-next', ROOT, file))
    installed('one')
    expect(runs()).toBe('one')

    const done = await installCode(
      config(),
      run,
      FILES.map((file) => ({ path: `${ROOT}/${file}`, action: 'overwrite' as const })),
      'An import',
      progress(),
    )
    expect(done.problems).toEqual([])
    expect(runs()).toBe('two')

    const undone = await revertCode(config(), RUN, false, progress())
    expect(undone.problems).toEqual([])
    expect(readFileSync(join(root, ROOT, 'package.json'), 'utf8')).toContain('words/one')
    expect(runs()).toBe('one')
    expect(undone.installed).toBe(true)

    await revertCode(config(), RUN, true, progress())
    expect(runs()).toBe('two')
  })
})
