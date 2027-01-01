/** Story 1312: an undo of a restore gives the page back the name the restore changed, and says so. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { NodeRepository } from '@crombolo/data'
import { namesBack } from '../packages/server/src/names-back.ts'
import { dialectUnderTest } from './support/db.ts'
import { CHANGES, reverted } from './support/operation-site.ts'
import { type OperationsSite, operationsSite, WORKSPACES } from './support/workspace-operations.ts'

setDefaultTimeout(60_000)
const open: Array<{ close(): Promise<unknown> }> = []
afterEach(async () => {
  for (const one of open.splice(0)) await one.close()
})

const KINDS = ['document', 'media', 'element', 'element/folder'] as const
type Kind = (typeof KINDS)[number]
const SAID = 'Has the name it had before: "Members".'

const make = async (s: OperationsSite, kind: Kind, name: string) => {
  if (kind !== 'element/folder') return s.make(kind, name)
  const id = crypto.randomUUID()
  await s.ok('POST', '/element/folder', { id, name, parent: null })
  return id
}
const nodeOf = async (s: OperationsSite, key: string) => {
  const node = await new NodeRepository(s.db).byKey(key)
  return { name: node?.text, trashed: node?.trashed }
}
const restore = (s: OperationsSite, kind: Kind, key: string) =>
  s.ok('PUT', `/recycle-bin/${kind}/${key}/restore`, { target: null })
const newest = async (s: OperationsSite) =>
  (await s.read<{ items: Array<{ id: string }> }>(`${CHANGES}?skip=0&take=1`)).items[0]
    ?.id as string
/** Undoes it and publishes what that makes, if anything waits; what the undo answered. */
const undo = async (s: OperationsSite, change: string) => {
  const answer = await reverted(s, change)
  const text = await answer.text()
  expect(answer.status, text).toBe(200)
  const said = JSON.parse(text) as { left: string[]; change?: { key: string } }
  if (said.change)
    await s.ok('POST', `${WORKSPACES}/${said.change.key}/publish`, { accept: ['page-deleted'] })
  return said
}

/** One deleted, and restored beside another that has taken its name. */
async function restoredBeside(kind: Kind) {
  const s = await operationsSite()
  open.push(s)
  const key = await make(s, kind, 'Members')
  await s.ok('PUT', `/${kind}/${key}/move-to-recycle-bin`)
  const other = await make(s, kind, 'Members')
  await restore(s, kind, key)
  return { s, key, other, change: await newest(s) }
}

describe(`the undo of a restore (${dialectUnderTest}, story 1312)`, () => {
  for (const kind of KINDS)
    test(`${kind}: it has the name it had, in the recycle bin and restored again`, async () => {
      const { s, key, other, change } = await restoredBeside(kind)
      const given = kind === 'document' ? 'Members (1)' : 'Members'
      expect(await nodeOf(s, key)).toEqual({ name: given, trashed: false })
      const says = kind === 'document' ? [SAID] : []
      const before = await s.read<{ left: string[] }>(`${CHANGES}/${change}/revert`)
      expect(before.left).toEqual(says)
      expect((await undo(s, change)).left).toEqual(says)
      expect(await nodeOf(s, key)).toEqual({ name: 'Members', trashed: true })
      expect(await nodeOf(s, other)).toEqual({ name: 'Members', trashed: false })

      await s.ok('PUT', `/${kind}/${other}/move-to-recycle-bin`)
      await restore(s, kind, key)
      expect(await nodeOf(s, key)).toEqual({ name: 'Members', trashed: false })
    })

  test('undone in turn, the page is out of the recycle bin under a free name', async () => {
    const { s, key, change } = await restoredBeside('document')
    await undo(s, change)
    await undo(s, await newest(s))
    expect(await nodeOf(s, key)).toEqual({ name: 'Members (1)', trashed: false })
  })

  test('a name changed since is left, and the answer names the page', async () => {
    const { s, key, change } = await restoredBeside('document')
    await s.change('document', key, 'Our members')
    const before = await s.read<{ inTheWay: Array<{ key: string; name: string }> }>(
      `${CHANGES}/${change}/revert`,
    )
    expect(before.inTheWay.map(({ key, name }) => ({ key, name }))).toEqual([
      { key, name: 'Our members' },
    ])
    const answer = await reverted(s, change)
    expect(answer.status).toBe(409)
    expect(await answer.text()).toContain('Our members')
    expect(await nodeOf(s, key)).toEqual({ name: 'Our members', trashed: false })
  })

  test('undone in a workspace, it has it once that is published', async () => {
    const { s, key, change } = await restoredBeside('document')
    const done = (await (
      await s.ok('POST', `${CHANGES}/${change}/revert`, { inWorkspace: true })
    ).json()) as { undoWorkspace: { key: string }; left: string[] }
    expect(done.left).toEqual([SAID])
    await s.ok('POST', `${WORKSPACES}/${done.undoWorkspace.key}/publish`, {
      accept: ['page-deleted'],
    })
    expect(await nodeOf(s, key)).toEqual({ name: 'Members', trashed: true })
  })
})

describe('the names a page goes back with', () => {
  const [EN, DA] = ['en-US', 'da-DK']
  const plain = (name: string) => [{ culture: null, name }]
  const named = (en: string, da: string) => [
    { culture: EN, name: en },
    { culture: DA, name: da },
  ]
  const CASES = [
    ['one it was given', plain('Team'), plain('Team (1)'), plain('Team')],
    ['none where it kept its own', plain('Team'), plain('Team'), undefined],
    ['one language’s', named('Team', 'Hold'), named('Team (1)', 'Hold'), named('Team', 'Hold')],
    [
      'a language it had no name in keeps the one it has',
      [{ culture: EN, name: 'Team' }],
      named('Team (1)', 'Hold'),
      named('Team', 'Hold'),
    ],
    [
      'a language’s code in other letters',
      [{ culture: 'EN-us', name: 'Team' }],
      [{ culture: EN, name: 'Team (1)' }],
      [{ culture: EN, name: 'Team' }],
    ],
  ] as const
  for (const [says, before, now, back] of CASES)
    test(says, () => {
      expect(namesBack(before, now)).toEqual(back as never)
    })
})
