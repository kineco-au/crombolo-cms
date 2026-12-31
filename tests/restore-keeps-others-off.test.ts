/** Story 1144: nothing starts on a site, or restores over it, for all of the time a restore runs. */
import { afterAll, expect, setDefaultTimeout, test } from 'bun:test'
import { copyFileSync, existsSync, mkdirSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { beginRestore, keepRestoresOff, restoreInTheWay } from '@crombolo/server'
import { ok, postgresTools, removeSites, type Site, site, tempDir } from './support/backup-site.ts'
import { dialectUnderTest } from './support/db.ts'

setDefaultTimeout(300_000)
afterAll(removeSites)

const support = (file: string) => join(import.meta.dir, 'support', file)
const running = (s: Site, script: string, args: string[], env: Record<string, string> = {}) =>
  Bun.spawn([process.execPath, support(script), ...args], {
    cwd: s.dir,
    env: { ...s.env, ...env },
    stdin: 'pipe',
    stdout: 'pipe',
    stderr: 'pipe',
  })

/** Until it says so, or has ended; what it said by then. */
async function until(child: ReturnType<typeof running>, wanted: string): Promise<string> {
  let said = ''
  const reader = child.stdout.pipeThrough(new TextDecoderStream()).getReader()
  while (!said.includes(wanted)) {
    const { value, done } = await reader.read()
    if (done) break
    said += value
  }
  reader.releaseLock()
  return said
}

/** What a server started now says: that it serves, or why it doesn't. */
async function started(s: Site, backupsDir: string): Promise<string> {
  const child = running(s, 'server-beside.ts', [s.dir], { CROMBOLO_BACKUPS_DIR: backupsDir })
  const err = new Response(child.stderr).text()
  const said = await until(child, 'It serves.')
  child.kill()
  await child.exited
  return said.includes('It serves.') ? 'It serves.' : await err
}

async function restoredFrom() {
  const s = await site()
  ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
  ok(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home')
  const { name } = s.json<{ name: string }>('backup')
  ok(s, 'content', 'update', '/Home', '--set', 'title=Closed')
  return { s, name, own: join(s.dir, 'backups'), elsewhere: tempDir('other-backups') }
}
const title = (s: Site) =>
  /"(Home|Closed)"/.exec(
    JSON.stringify(s.json<{ values: unknown }>('content', 'show', '/Home').values),
  )?.[1]
const hidden = (s: Site) =>
  [...readdirSync(join(s.dir, 'backups')), ...readdirSync(s.dir)].filter((file) =>
    /^\.restoring|-restoring/.test(file),
  )

/** A second restore, with the backups folder given, of the backup in the site's own. */
async function again(s: Site, name: string, folder: string) {
  if (folder !== join(s.dir, 'backups'))
    copyFileSync(join(s.dir, 'backups', name), join(folder, name))
  const child = running(s, 'waits-command.ts', ['none', '0', 'restore', name, '--yes'], {
    CROMBOLO_BACKUPS_DIR: folder,
  })
  child.stdin.end()
  const [, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ])
  return { err, code }
}

test(`a restore has its site until it lets go (${dialectUnderTest})`, async () => {
  const dir = tempDir('held')
  const at = (backups: string) => ({
    dialect: dialectUnderTest,
    sqliteFile: join(dir, 'site.sqlite'),
    backupsDir: join(dir, backups),
  })
  for (const backups of ['own', 'other']) mkdirSync(at(backups).backupsDir)
  const begun = await beginRestore(at('own'), 'one.tgz')
  if (begun.refused !== undefined) throw new Error(begun.refused)
  Bun.gc(true)
  await Bun.sleep(500)
  for (const backups of ['own', 'other']) {
    expect(await restoreInTheWay(at(backups))).toContain('Restoring one.tgz began at')
    const { refused } = await beginRestore(at(backups), 'two.tgz')
    expect(refused).toContain('Restoring one.tgz began at')
  }
  await begun.end({ partly: false })
  for (const backups of ['own', 'other']) expect(await restoreInTheWay(at(backups))).toBeUndefined()

  const starting = await keepRestoresOff(at('own'))
  if ('refused' in starting) throw new Error(starting.refused)
  const waits = beginRestore(at('other'), 'two.tgz')
  await Bun.sleep(500)
  await starting.release()
  const next = await waits
  if (next.refused !== undefined) throw new Error(next.refused)
  next.backedUp('before.tgz')
  await next.end({ partly: true })
  expect(await restoreInTheWay(at('other'))).toContain('Restoring two.tgz was cut short')
})

const cannot = dialectUnderTest === 'postgres' && !postgresTools

test.skipIf(cannot)(
  `a server and another restore are refused from its first moment to its last (${dialectUnderTest})`,
  async () => {
    const { s, name, own, elsewhere } = await restoredFrom()
    for (const [point, nth] of [
      ['backup:written', 1],
      ['restore:step', 1],
      ['restore:step', 4],
    ] as const) {
      const restore = running(s, 'waits-command.ts', [point, `${nth}`, 'restore', name, '--yes'])
      const failed = new Response(restore.stderr).text()
      expect(await until(restore, 'It waits.')).toContain('It waits.')
      const at = `${point} ${nth}`
      for (const folder of [own, elsewhere]) {
        const refused = await started(s, folder)
        expect(refused, at).toMatch(new RegExp(`Restoring ${name} began at \\d{4}-`))
        const second = await again(s, name, folder)
        expect(second.code, at).not.toBe(0)
        expect(second.err, at).toMatch(new RegExp(`Restoring ${name} began at \\d{4}-`))
        expect(second.err, at).toContain('Nothing was restored')
      }
      const health = s.run('health', '--group', 'Database')
      expect(`${health.out}${health.err}`, at).toContain(`Restoring ${name} began at`)
      restore.stdin.write('go\n')
      restore.stdin.end()
      expect(await restore.exited, await failed).toBe(0)
      expect(title(s)).toBe('Home')
      expect(hidden(s)).toEqual([])
      expect(await started(s, elsewhere)).toBe('It serves.')
      ok(s, 'content', 'update', '/Home', '--set', 'title=Closed')
    }
  },
)

test.skipIf(cannot)(
  `one stopped before it has written anything keeps nobody off (${dialectUnderTest})`,
  async () => {
    const { s, name, own } = await restoredFrom()
    const restore = running(s, 'waits-command.ts', [
      'backup:written',
      '1',
      'restore',
      name,
      '--yes',
    ])
    await until(restore, 'It waits.')
    restore.kill('SIGKILL')
    await restore.exited
    expect(await started(s, own)).toBe('It serves.')
    expect(title(s)).toBe('Closed')
    const again = s.json<{ partly: string | null }>('restore', name, '--yes')
    expect([again.partly, title(s), hidden(s)]).toEqual([null, 'Home', []])
  },
)

test.skipIf(cannot)(
  `one stopped partway keeps off a server with another backups folder too, where it can (${dialectUnderTest})`,
  async () => {
    const { s, name, own, elsewhere } = await restoredFrom()
    const restore = running(s, 'waits-command.ts', ['restore:step', '2', 'restore', name, '--yes'])
    await until(restore, 'It waits.')
    restore.kill('SIGKILL')
    await restore.exited
    expect(await started(s, own)).toContain(`Restoring ${name} was cut short`)
    // On Postgres what is left of it is in its own folder alone (docs/operations.md).
    expect(await started(s, elsewhere)).toContain(
      dialectUnderTest === 'postgres' ? 'It serves.' : `Restoring ${name} was cut short`,
    )
    s.json('restore', name, '--yes')
    expect([title(s), hidden(s), existsSync(join(own, '.restoring.json'))]).toEqual([
      'Home',
      [],
      false,
    ])
  },
)
