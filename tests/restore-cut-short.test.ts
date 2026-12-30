/** Story 952: a backup is there whole or not at all, and a restore killed partway is run again. */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { cpSync, existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from '@crombolo/server'
import { ok, postgresTools, removeSites, type Site, site, tempDir } from './support/backup-site.ts'
import { command } from './support/command.ts'
import { dialectUnderTest } from './support/db.ts'
import { createServer } from './support/harness.ts'

setDefaultTimeout(300_000)
afterAll(removeSites)

async function killed(s: Site, point: string, nth: number, ...args: string[]) {
  const child = Bun.spawn(
    [
      process.execPath,
      join(import.meta.dir, 'support', 'stops-command.ts'),
      point,
      `${nth}`,
      ...args,
    ],
    { cwd: s.dir, env: s.env, stdout: 'pipe', stderr: 'pipe' },
  )
  const [out, err] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ])
  await child.exited
  expect(child.signalCode, `${out}${err}`).toBe('SIGKILL')
}

const title = (s: Site) =>
  /"(Home|Closed)"/.exec(
    JSON.stringify(s.json<{ values: unknown }>('content', 'show', '/Home').values),
  )?.[1]
const listed = (s: Site) => s.json<Array<{ name: string }>>('backup', 'list').map((b) => b.name)
const working = (s: Site) =>
  readdirSync(join(s.dir, 'backups')).filter((name) => name.startsWith('.'))
const since = (s: Site) => join(s.dir, 'components', 'made-since.tsx')

/** What another server shows, started now and running until it is stopped. */
async function serverBeside(s: Site) {
  // On Postgres it has a disk of its own; a SQLite site's servers share its folder.
  const dir = dialectUnderTest === 'postgres' ? tempDir('beside') : s.dir
  if (dir !== s.dir)
    for (const name of ['crombolo.config.ts', 'schema', 'components'])
      cpSync(join(s.dir, name), join(dir, name), { recursive: true })
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, 'support/server-beside.ts'), dir],
    {
      env: {
        ...s.env,
        CROMBOLO_SCHEMA_DIR: join(dir, 'schema'),
        CROMBOLO_COMPONENTS_DIR: join(dir, 'components'),
      },
      stdin: 'pipe',
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const err = new Response(child.stderr).text()
  const pieces = child.stdout.pipeThrough(new TextDecoderStream()).getReader()
  let said = ''
  const line = async (wanted: RegExp) => {
    for (;;) {
      const found = wanted.exec(said)
      if (found) {
        said = said.slice(found.index + found[0].length)
        return found[1]
      }
      const { value, done } = await Promise.race([
        pieces.read(),
        Bun.sleep(120_000).then(() => {
          child.kill()
          throw new Error(`It said nothing for two minutes, after: ${said}`)
        }),
      ])
      if (done) throw new Error(`The server beside it ended: ${await err}`)
      said += value
    }
  }
  await line(/(It serves\.)\n/)
  return {
    dir,
    async shows(wanted: string) {
      child.stdin.write(`${wanted}\n`)
      child.stdin.flush()
      return line(/Shown: (.*)\n/)
    },
    async stop() {
      child.kill()
      await child.exited
    },
  }
}

describe.each([
  ['by itself', false],
  ['with another server running throughout', true],
] as const)(
  `a backup and a restore killed partway (${dialectUnderTest}, story 952), %s`,
  (_, beside) => {
    test.skipIf(dialectUnderTest === 'postgres' && !postgresTools)(
      'neither leaves a site that is part one and part the other',
      async () => {
        const s = await site()
        ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
        ok(
          s,
          'content',
          'new',
          '/Home',
          '--type',
          'contentPage',
          '--set',
          'title=Home',
          '--publish',
        )
        writeFileSync(
          join(s.dir, 'components', 'content-types', 'contentPage.tsx'),
          "export default ({ model }) => <main>{model.text('title')}</main>\n",
        )

        await killed(s, 'backup:written', 1, 'backup')
        expect(listed(s)).toEqual([])
        const { name } = s.json<{ name: string }>('backup')
        expect(listed(s)).toEqual([name])
        expect(working(s)).toEqual([])

        ok(s, 'content', 'update', '/Home', '--set', 'title=Closed', '--publish')
        writeFileSync(since(s), 'export default () => null\n')
        const backupsDir = join(s.dir, 'backups')
        /**
         * A server that runs on serves what the database holds, the restored site from the step that
         * put it back, and only one that starts refuses. What it has on its own disk is left alone
         * (docs/operations.md, "Backing up and restoring").
         */
        const other = beside ? await serverBeside(s) : undefined
        const shown = async (title: string) => {
          if (!other) return
          expect(await other.shows(`200 ${title}`)).toBe(`200 ${title}`)
          if (other.dir !== s.dir)
            expect(existsSync(join(other.dir, 'components', 'made-since.tsx'))).toBe(true)
        }
        try {
          await shown('Closed')
          for (const nth of [1, 2, 3, 4]) {
            await killed(s, 'restore:step', nth, 'restore', name, '--yes')
            await shown(nth === 1 ? 'Closed' : 'Home')
            const before = listed(s)[0] as string
            expect(before).not.toBe(name)
            const health = s.run('health', '--group', 'Database')
            expect(`${health.out}${health.err}`).toContain(`Restoring ${name} was cut short`)
            const refused = await createServer(loadConfig({ backupsDir }, s.dir)).then(
              () => 'It started.',
              (error: unknown) => String(error),
            )
            expect(refused).toContain(`crombolo restore ${name}`)
            expect(refused).toContain(`crombolo restore ${before}`)

            const again = s.json<{ before: string; servers: string[] }>('restore', name, '--yes')
            expect(again.before).toBe(before)
            expect(again.servers).toEqual(other ? ['beside'] : [])
            expect([title(s), existsSync(since(s)), working(s)]).toEqual(['Home', false, []])
            await shown('Home')
            s.json('restore', before, '--yes')
            expect([title(s), existsSync(since(s))]).toEqual(['Closed', true])
            await shown('Closed')
          }
        } finally {
          await other?.stop()
        }
      },
      900_000,
    )
  },
)

test.skipIf(dialectUnderTest !== 'postgres' || !postgresTools)(
  'a restore whose pg_restore fails has written nothing, so the site starts (story 952)',
  async () => {
    const s = await site()
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    ok(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Closed', '--publish')
    const { name } = s.json<{ name: string }>('backup')
    const bin = tempDir('failing-tools')
    const tool = (called: string, script: string) =>
      writeFileSync(join(bin, called), `#!/bin/sh\n${script}\n`, { mode: 0o755 })
    tool('pg_dump', '[ "$1" = --version ] && echo "pg_dump (PostgreSQL) 99.0" || echo dumped')
    tool('pg_restore', 'echo "canceling statement due to lock timeout" >&2; exit 1')
    const failed = command(['restore', name, '--yes'], {
      cwd: s.dir,
      env: { ...s.env, PATH: `${bin}:${s.env.PATH}` },
    })
    expect(failed.code).not.toBe(0)
    expect(`${failed.out}${failed.err}`).toContain('lock timeout')
    const health = s.run('health', '--group', 'Database')
    expect(`${health.out}${health.err}`).toContain('Nothing was stopped partway.')
    expect(title(s)).toBe('Closed')
  },
)

test.skipIf(dialectUnderTest === 'postgres' && !postgresTools)(
  `what is saved between a stopped restore and the next is in a backup (${dialectUnderTest}, story 1136)`,
  async () => {
    const s = await site()
    ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
    ok(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home', '--publish')
    const { name } = s.json<{ name: string }>('backup')
    ok(s, 'content', 'update', '/Home', '--set', 'title=Closed', '--publish')
    await killed(s, 'restore:step', 2, 'restore', name, '--yes')
    const before = listed(s)[0] as string
    // As one killed in another container looks from here.
    const note = join(s.dir, 'backups', '.restoring.json')
    const { by, ...left } = JSON.parse(readFileSync(note, 'utf8'))
    writeFileSync(note, JSON.stringify({ ...left, by: { ...by, host: 'another-container' } }))
    const health = s.run('health', '--group', 'Database')
    expect(`${health.out}${health.err}`).toContain('may still be running')
    const refused = await createServer(
      loadConfig({ backupsDir: join(s.dir, 'backups') }, s.dir),
    ).then(
      () => 'It started.',
      (error: unknown) => String(error),
    )
    expect(refused).toContain('may still be running')

    ok(s, 'content', 'update', '/Home', '--set', 'title=Home', '--publish')
    ok(s, 'content', 'new', '/Since', '--type', 'contentPage', '--set', 'title=Since', '--publish')
    const again = s.json<{ before: string; partly: string | null }>('restore', name, '--yes')
    expect(again.before).toBe(before)
    expect(s.run('content', 'show', '/Since').code).not.toBe(0)
    expect(listed(s)).toContain(again.partly as string)
    ok(s, 'restore', again.partly as string, '--yes')
    ok(s, 'content', 'show', '/Since')
    ok(s, 'restore', before, '--yes')
    expect(title(s)).toBe('Closed')
  },
)
