/**
 * Story 1256: a member type's field that goes while a member fills it in, and a workflow that is
 * set or removed while a workspace is sent to it. The pairs of story 938 have neither kind.
 */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Principal } from '@crombolo/api-management/domain'
import { ApprovalRepository, readAllWorkflows } from '@crombolo/data'
import { newMember, siteMemberPorts } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import {
  closeSites,
  type Site,
  site,
  sitesUndamaged,
  workflow,
} from './support/waiting-workspaces.ts'

setDefaultTimeout(180_000)
afterEach(async () => {
  await sitesUndamaged()
  await closeSites()
})

const FILE = 'schema/member-types/customer.type.ts'
const customer = (
  ...fields: string[]
) => `import { memberType, textstring } from '@crombolo/crombolo/schema'

export const customer = memberType({
  name: 'Customer',
  properties: { ${fields.map((field) => `${field}: { type: textstring, name: '${field}' }`).join(', ')} },
})
`
const ADMIN = {
  id: crypto.randomUUID(),
  name: 'Someone',
  groups: ['admin', 'sensitiveData'].map((alias) => ({
    key: alias,
    alias,
    defaults: [],
    granular: new Map(),
  })),
} as unknown as Principal

const edits = (s: Site, body: unknown) => s.remote(s.admin, 'POST', 'definitions/edits', body)

describe(`definitions set while they are used (${dialectUnderTest})`, () => {
  test('a field goes only where nobody filled it in meanwhile', async () => {
    const s = await site({ files: { [FILE]: customer('nickname', 'city') } })
    for (let round = 0; round < 6; round++) {
      const email = `member${round}@example.com`
      const ports = await siteMemberPorts(s.db, s.admin.server.config)
      const [removed, saved] = await Promise.allSettled([
        edits(s, { edits: { [FILE]: customer('city') } }),
        newMember(ports, ADMIN, { email, type: 'customer', sets: [['nickname', 'Annie']] }),
      ])
      if (removed.status === 'rejected') throw removed.reason
      if (removed.value.status === 200) {
        expect(saved.status).toBe('rejected')
        await s.ok(await edits(s, { edits: { [FILE]: customer('nickname', 'city') } }))
        continue
      }
      expect(((await removed.value.json()) as { code: string }).code).toBe('loses-answers')
      expect(saved.status).toBe('fulfilled')
      return
    }
  })

  test('nothing waits on a workflow that is gone, and each request is under one there is', async () => {
    const s = await site()
    const NEWS = 'components/workflows/noteReview.ts'
    for (const [round, after] of [null, 'renamed', null, 'renamed'].entries()) {
      await s.ok(
        await edits(s, { edits: { [NEWS]: workflow('noteReview', 'Notes', 'note', 'legal') } }),
      )
      const page = await s.page('note', `Lunch${round}`)
      const workspace = await s.workspace(`Lunch ${round}`, [[page, `Lunch${round} changed`]])
      const [set] = await Promise.all([
        edits(s, {
          edits: {
            [NEWS]: after && workflow('noteReview', 'Notes again', 'note', 'brand'),
          },
        }),
        s.send(workspace).catch(() => undefined),
      ])
      await s.ok(set)
      expect(existsSync(join(s.root, NEWS))).toBe(after !== null)
      const waiting = await new ApprovalRepository(s.db).waitingPartsUnder('noteReview')
      const there = (await readAllWorkflows(s.db)).some((w) => w.workflow.alias === 'noteReview')
      expect(there).toBe(after !== null)
      if (!there) expect(waiting).toEqual([])
      const { request } = await s.request(workspace)
      if (request && request.state === 'waiting') expect(waiting.length).toBeGreaterThan(0)
      await s.ok(await edits(s, { edits: { [NEWS]: null } }))
    }
  })
})
