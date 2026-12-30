/** Story 952: an upgrade killed in a step, or between two, goes on from the step it was in. */
import { expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import type { StopPoint } from '@crombolo/core'
import { connect, cromboloPlan, type Db, migrate } from '@crombolo/data'
import { dialectUnderTest, freshDb } from './support/db.ts'
import { signedInServer } from './support/harness.ts'
import { expectUndamaged } from './support/undamaged.ts'

setDefaultTimeout(300_000)

/** Its tables with their columns, and the steps it says it has had. */
async function shapeOf(db: Db) {
  const columns =
    db.dialect.name === 'sqlite'
      ? await db.query("SELECT type, name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%'")
      : await db.query(
          'SELECT table_name, column_name, data_type, is_nullable FROM information_schema.columns WHERE table_schema = current_schema()',
        )
  const indexes =
    db.dialect.name === 'sqlite'
      ? []
      : await db.query('SELECT indexdef FROM pg_indexes WHERE schemaname = current_schema()')
  const steps = await db.query<{ name: string }>('SELECT name FROM migration_history')
  return {
    shape: [...columns, ...indexes].map((row) => JSON.stringify(row)).toSorted(),
    steps: steps.map(({ name }) => name).toSorted(),
  }
}

test(`an upgrade killed again and again ends as one that never was (${dialectUnderTest})`, async () => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const folder = mkdtempSync(join(process.cwd(), 'output', 'upgrade-killed-'))
  try {
    const whole = await freshDb()
    await migrate(whole, cromboloPlan)
    const expected = await shapeOf(whole)
    await whole.close()

    const file = join(folder, 'site.sqlite')
    if (dialectUnderTest === 'postgres') await (await freshDb()).close()
    const open = () => connect({ dialect: dialectUnderTest, file })
    let had = 0
    for (const [point, nth] of [
      ['upgrade:in-step', 1],
      ['upgrade:step', 1],
      ['upgrade:in-step', 40],
      ['upgrade:step', 30],
      ['upgrade:in-step', 25],
      ['upgrade:step', 45],
    ] satisfies Array<[StopPoint, number]>) {
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, 'support', 'stops-upgrading.ts'),
          ...[dialectUnderTest, file, point, `${nth}`],
        ],
        { stdout: 'pipe', stderr: 'pipe', env: { ...process.env } },
      )
      const said = await new Response(child.stderr).text()
      await child.exited
      expect(child.signalCode, said).toBe('SIGKILL')
      had += point === 'upgrade:step' ? nth : nth - 1
      if (had === 0) continue
      const db = await open()
      expect((await shapeOf(db)).steps, `${point} ${nth}`).toHaveLength(had)
      await db.close()
    }

    const h = await signedInServer({
      keepDatabase: true,
      config: { dialect: dialectUnderTest, sqliteFile: file },
    })
    try {
      expect((await h.call('/umbraco/')).status).toBeLessThan(500)
      await expectUndamaged(h)
      const now = await shapeOf(h.server.db)
      expect(now.steps).toEqual(expected.steps)
      expect(now.shape).toEqual(expected.shape)
    } finally {
      await h.db.close()
    }
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
})

test.skipIf(dialectUnderTest !== 'postgres')(
  'a server of the same release started beside the upgrade waits for it, and ends it once it is killed',
  async () => {
    const whole = await freshDb()
    await migrate(whole, cromboloPlan)
    const expected = await shapeOf(whole)
    await whole.close()
    for (const [point, nth] of [
      ['upgrade:in-step', 1],
      ['upgrade:in-step', 60],
      ['upgrade:step', 90],
    ] satisfies Array<[StopPoint, number]>) {
      await (await freshDb()).close()
      const child = Bun.spawn(
        [
          process.execPath,
          join(import.meta.dir, 'support', 'stops-upgrading.ts'),
          ...['postgres', '', point, `${nth}`, 'waits'],
        ],
        { stdout: 'pipe', stderr: 'inherit', env: { ...process.env } },
      )
      const said = await child.stdout.getReader().read()
      expect(new TextDecoder().decode(said.value)).toContain('It is there.')
      let up = false
      const starting = signedInServer({ keepDatabase: true, config: { nodeId: 'beside' } }).then(
        (h) => {
          up = true
          return h
        },
      )
      await Bun.sleep(3_000)
      expect(up, `${point} ${nth}`).toBe(false)
      child.kill('SIGKILL')
      await child.exited
      const beside = await starting
      try {
        const again = await signedInServer({ keepDatabase: true, config: { nodeId: 'again' } })
        try {
          for (const h of [beside, again]) {
            expect((await h.call('/umbraco/')).status).toBeLessThan(500)
            await expectUndamaged(h)
          }
          expect(await shapeOf(again.server.db)).toEqual(expected)
        } finally {
          await again.db.close()
        }
      } finally {
        await beside.db.close()
      }
    }
  },
)
