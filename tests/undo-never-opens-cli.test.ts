/**
 * Story 955 from the command line: `crombolo revert` and `crombolo site revert` refuse to put back
 * what only some could see where its rule can't be, in a site's folder and on a hosted one.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE } from './support/harness.ts'
import { undoneByCommand } from './support/undone.ts'
import { WAYS, type Way } from './support/workspace-ways.ts'

// On a hosted site each undo and each publish is a job, looked at every 2 seconds.
setDefaultTimeout(60_000)

const CHANGES = `${BACKOFFICE}/crombolo/api/changes`

for (const [where, start] of WAYS)
  describe(`undoing what was for members only, ${where} (${dialectUnderTest}, story 955)`, () => {
    let way: Way
    beforeAll(async () => {
      way = await start()
    })
    afterAll(() => way.close())

    test('it is refused, saying which page and why, and goes through once its pages are back', async () => {
      const { s } = way
      const live = async (name: string) => {
        const key = await s.make('document', name)
        await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
        return key
      }
      const lastChange = async () =>
        (await s.read<{ items: Array<{ id: string }> }>(CHANGES)).items[0]?.id as string
      const [login, name, now] = [s.fresh('Sign in'), s.fresh('Members'), s.fresh('Public')]
      const [page, signIn] = [await live(name), await live(login)]
      const group = s.fresh('Group')
      await s.ok('POST', '/member-group', { name: group })
      await s.ok('POST', `/document/${page}/public-access`, {
        memberUserNames: [],
        memberGroupNames: [group],
        loginDocument: { id: signIn },
        errorDocument: { id: signIn },
      })
      const here = await s.opened()
      await s.ok('DELETE', `/document/${page}/public-access`, undefined, here)
      await s.change('document', page, now, here)
      await s.publishing(here)
      const change = await lastChange()
      await s.ok('DELETE', `/document/${signIn}`)
      const deletion = await lastChange()

      const says = `The sign-in or no-access page of "${now}" has been deleted. Revert that first.`
      const said = await way.run(['revert', change])
      expect(said.code, said.err).toBe(0)
      expect(said.out).toContain(says)
      const refused = await way.run(['revert', change, '--yes'])
      expect(refused.code, refused.out).toBe(ERROR_KINDS.conflict.exitCode)
      expect(refused.err.replace(/\s+/g, ' ')).toContain(says)
      const run = await way.run(['site', 'revert', change])
      expect(run.code, run.out).not.toBe(0)
      expect(run.err.replace(/\s+/g, ' ')).toContain(says)
      expect((await s.standing())[page]?.served?.name).toBe(now)

      for (const id of [deletion, change]) await undoneByCommand(way.run, id)
      expect((await s.standing())[page]?.served?.name).toBe(name)
      expect(await s.read(`/document/${page}/public-access`)).toMatchObject({
        groups: [{ name: group }],
      })
    })
  })
