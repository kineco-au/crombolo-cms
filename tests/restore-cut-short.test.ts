/** Story 952: a backup is there whole or not at all, and a restore killed partway is run again. */
import { afterAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { loadConfig } from '@crombolo/server'
import { ok, postgresTools, removeSites, type Site, site } from './support/backup-site.ts'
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

describe(`a backup and a restore killed partway (${dialectUnderTest}, story 952)`, () => {
  test.skipIf(dialectUnderTest === 'postgres' && !postgresTools)(
    'neither leaves a site that is part one and part the other',
    async () => {
      const s = await site()
      ok(s, 'types', 'new', 'content-type', 'contentPage', '--name', 'Page', '--at-root')
      ok(s, 'content', 'new', '/Home', '--type', 'contentPage', '--set', 'title=Home', '--publish')

      await killed(s, 'backup:written', 1, 'backup')
      expect(listed(s)).toEqual([])
      const { name } = s.json<{ name: string }>('backup')
      expect(listed(s)).toEqual([name])
      expect(working(s)).toEqual([])

      ok(s, 'content', 'update', '/Home', '--set', 'title=Closed', '--publish')
      writeFileSync(since(s), 'export default () => null\n')
      const backupsDir = join(s.dir, 'backups')
      for (const nth of [1, 2, 3, 4]) {
        await killed(s, 'restore:step', nth, 'restore', name, '--yes')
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

        const again = s.json<{ before: string }>('restore', name, '--yes')
        expect(again.before).toBe(before)
        expect([title(s), existsSync(since(s)), working(s)]).toEqual(['Home', false, []])
        s.json('restore', before, '--yes')
        expect([title(s), existsSync(since(s))]).toEqual(['Closed', true])
      }
    },
  )
})
