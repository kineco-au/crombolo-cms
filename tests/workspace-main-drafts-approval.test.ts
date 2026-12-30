/**
 * Story 926: a draft saved in Main after a workspace was sent for approval, and after it was
 * approved. A scheduled publish is story 817's, in scheduled-drafts.test.ts.
 */

import { afterEach, describe, expect, test } from 'bun:test'
import type { ShownRequestInFull } from '../packages/cli/src/support/workspace-requests.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { closeSites, site, sitesUndamaged, type, WORKSPACES } from './support/waiting-workspaces.ts'

const DRAFT = 'publishes-shared-draft'
afterEach(() => sitesUndamaged().finally(closeSites))

describe(`a draft saved in Main once a workspace is with its approvers (${dialectUnderTest}, story 926)`, () => {
  /** Terms, live, with its body changed in a workspace, and drafts of Main's saved by its owner. */
  const sent = async (body: Record<string, unknown>) => {
    const s = await site({ writesMain: '1123' })
    const page = await s.page('policy', 'Terms')
    const key = await s.workspace('Spring', [[page, 'Terms there']])
    await s.send(key, body)
    const save = async (values: Record<string, string>) =>
      s.ok(
        await s.call(s.admin, 'PUT', `${V1}/document/${page}`, {
          template: null,
          values: Object.entries(values).map(([alias, value]) => ({
            alias,
            culture: null,
            segment: null,
            value,
          })),
          variants: [{ culture: null, segment: null, name: 'Terms' }],
        }),
      )
    return { s, page, key, save }
  }

  const draft = { body: 'Terms first', more: 'Drafted' }
  const asDraft = { body: 'Terms first', state: 'PublishedPendingChanges' }

  for (const hold of [true, false])
    test(`saved before the approval, ${hold ? 'of a publish kept for later' : 'which would publish it'}: the approver is asked`, async () => {
      const { s, page, key, save } = await sent(hold ? { hold } : {})
      await save(draft)
      const asked = await s.remote(
        s.people.legal,
        'POST',
        `approvals/workspaces/${key}/approve`,
        {},
      )
      expect(asked.status).toBe(409)
      expect(await asked.text()).toContain('were not published')
      expect(await s.inMain(page)).toEqual(asDraft)
      await s.approve(s.people.legal, key, { accept: [DRAFT] })
      if (hold) {
        expect(await s.inMain(page)).toEqual(asDraft)
        await s.ok(await s.merge(s.people.editor, key))
      }
      expect(await s.inMain(page)).toEqual({ body: 'Terms there', state: 'Published' })
    })

  test('saved after the approval of a publish kept for later: refused, whoever accepts it, till it is approved again', async () => {
    const { s, page, key, save } = await sent({ hold: true })
    await s.approve(s.people.legal, key)
    await save(draft)
    for (const accept of [[], [DRAFT]]) {
      const refused = await s.merge(s.people.editor, key, { accept })
      expect(refused.status).toBe(409)
      expect(await refused.text()).toContain('were not published')
      expect(await s.inMain(page)).toEqual(asDraft)
    }
  })

  test('agreed to by the approver and edited since: refused', async () => {
    const { s, page, key, save } = await sent({ hold: true })
    await save(draft)
    await s.approve(s.people.legal, key, { accept: [DRAFT] })
    await save({ ...draft, more: 'Newer' })
    expect((await s.merge(s.people.editor, key)).status).toBe(409)
    expect(await s.inMain(page)).toEqual(asDraft)
  })

  test('deleted for good there: the approver is told the drafts below go too, and asked again when one is edited', async () => {
    aboutMain('1123')
    const s = await site({
      writesMain: '1123',
      files: {
        'components/content-types/policy.type.ts': type('policy', 'Policy').replace(
          'allowAtRoot: true,',
          'allowAtRoot: true,\n  get allowChildren() {\n    return [policy]\n  },',
        ),
      },
    })
    const page = await s.page('policy', 'Terms')
    const below = await s.page('policy', 'Below')
    const main = (path: string, body: object) =>
      s.call(s.admin, 'PUT', `${V1}/document/${path}`, body)
    await s.ok(await main(`${below}/move`, { target: { id: page } }))
    const drafted = async (text: string) => s.ok(await s.edit(below, text, undefined, s.admin))
    await drafted('Below drafted')
    const key = await s.workspace('Tidy', [])
    await s.ok(await s.call(s.people.editor, 'DELETE', `${V1}/document/${page}`, undefined, key))
    await s.send(key)
    const shown = async () => {
      const full = await s.ok(await s.remote(s.people.legal, 'GET', `approvals/workspaces/${key}`))
      return ((await full.json()) as ShownRequestInFull).groups[0]?.items[0]?.goes
    }
    const first = await shown()
    expect(first?.loses).toBe('1 page goes with it, and changes not published')
    await drafted('Below newer')
    const refused = await s.remote(s.people.legal, 'POST', `approvals/workspaces/${key}/approve`, {
      accept: [first?.accept],
    })
    expect(refused.status).toBe(409)
    expect(await refused.text()).toContain(
      'has changed since you looked. Now 1 page goes with it, and changes not published.',
    )
    expect((await s.inMain(below)).state).toBe('PublishedPendingChanges')
    await s.approve(s.people.legal, key, { accept: [(await shown())?.accept] })
    for (const each of [page, below])
      expect((await s.admin.call(`${V1}/document/${each}`)).status).toBe(404)
  })

  test('of the field changed there, saved after the approval: a conflict, and the draft stays', async () => {
    const { s, page, key, save } = await sent({ hold: true })
    await s.approve(s.people.legal, key)
    await save({ body: 'Drafted' })
    const refused = await s.merge(s.people.editor, key, { accept: [DRAFT] })
    expect(refused.status).toBe(409)
    const { conflicts } = await s.people.editor.json<{ conflicts: Array<{ field: string }> }>(
      `${WORKSPACES}/${key}/publish`,
    )
    expect(conflicts.map((c) => c.field)).toEqual(['body||'])
    expect(await s.inMain(page)).toEqual({ body: 'Drafted', state: 'PublishedPendingChanges' })
  })
})
