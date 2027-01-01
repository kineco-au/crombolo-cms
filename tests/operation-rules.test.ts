/**
 * Story 938: each rule pairs and sequences are judged by, shown to fail on a fault put there on
 * purpose, and to say nothing of the same steps without it.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test'
import { settleAnswers } from './support/answers.ts'
import { damage } from './support/damage.ts'
import { dialectUnderTest } from './support/db.ts'
import { publish, type Run, step, visited } from './support/operation-pairs.ts'
import { closedText, RULES, type Rule, stateOf } from './support/operation-rules.ts'
import { type SequenceSite, sequenceSite } from './support/operation-site.ts'
import { broughtBack } from './support/operations.ts'
import { expectUndamaged } from './support/undamaged.ts'

let s: SequenceSite
let run: Run
beforeEach(async () => {
  s = await sequenceSite('pages')
  const start = await stateOf(s)
  run = { s, faults: [], steps: [], closed: closedText(start), began: start }
})
afterEach(async () => {
  await s.h.db.close().catch(() => {})
})

type Asked = (method: string, path: string) => boolean
/** Answers in place of the site, or does harm once it has answered. */
function harmed(asked: Asked, harm: (answer: Response) => Promise<Response | undefined>) {
  const { send } = s
  s.send = async (method, path, body, workspace) => {
    const answer = await send(method, path, body, workspace)
    if (!asked(method, path)) return answer
    s.send = send
    return (await harm(answer)) ?? answer
  }
}
const inIt = (method: string) => (m: string, path: string) =>
  m === method && path.includes(s.keys.item)
const change = (inWorkspace = false) =>
  step(run, { operation: 'change', key: s.keys.item, kind: 'document', inWorkspace })
const rules = () => new Set(run.faults.map((f) => f.rule))
const id = async (key: string) =>
  (
    await s.db.q
      .selectFrom('node')
      .select('id')
      .where('unique_id', '=', key)
      .executeTakeFirstOrThrow()
  ).id

/** Each rule's fault: what is done, and what is said of it. */
const FAULTS: Record<Rule, { fault: string; says: string; does(harm: boolean): Promise<void> }> = {
  'server error': {
    fault: 'a save that is answered with a server error',
    says: '500 It broke',
    async does(harm) {
      if (harm)
        harmed(inIt('PUT'), async () => Response.json({ message: 'It broke' }, { status: 500 }))
      await change()
    },
  },
  refused: {
    fault: 'a save refused with no reason',
    says: 'with no reason',
    async does(harm) {
      if (harm) harmed(inIt('PUT'), async () => new Response('', { status: 409 }))
      await change()
    },
  },
  'half done': {
    fault: 'a save refused, and made all the same',
    says: 'refused, and Item has “Changed',
    async does(harm) {
      if (harm) harmed(inIt('PUT'), async () => Response.json({ message: 'No.' }, { status: 409 }))
      await change()
    },
  },
  meant: {
    fault: 'a save that writes another page’s text too',
    says: 'Below has “Elsewhere: Elsewhere”',
    async does(harm) {
      if (harm)
        harmed(
          inIt('PUT'),
          async () => void (await s.change('document', s.keys.below, 'Elsewhere')),
        )
      await change()
    },
  },
  quiet: {
    fault: 'a save in a workspace that reaches Main',
    says: 'Main: Below has “Elsewhere: Elsewhere”',
    async does(harm) {
      run.workspace = await s.opened()
      if (harm)
        harmed(
          inIt('PUT'),
          async () => void (await s.change('document', s.keys.below, 'Elsewhere')),
        )
      await change(true)
    },
  },
  published: {
    fault: 'a publish that leaves out what the workspace changed',
    says: 'Item: text is',
    async does(harm) {
      run.workspace = await s.opened()
      await change(true)
      if (harm)
        harmed(
          (method, path) => method === 'POST' && path.endsWith('/publish'),
          async () => void (await s.change('document', s.keys.item, 'Something else')),
        )
      await publish(run, true)
    },
  },
  unasked: {
    fault: 'a publish over what Main changed since, with nothing asked',
    says: 'Item was changed in both, and nothing was asked',
    async does(harm) {
      run.workspace = await s.opened()
      await change(true)
      await change()
      const { send } = s
      if (harm)
        s.send = async (method, path, body, workspace) => {
          const answer = await send(method, path, body, workspace)
          if (method !== 'GET' || !path.endsWith('/publish')) return answer
          const { conflicts, findings } = (await answer.json()) as {
            conflicts: Array<{ key: string; field: string }>
            findings: Array<{ id: string }>
          }
          for (const { key, field } of conflicts)
            await send('POST', path.replace(/publish$/, 'conflicts'), {
              page: key,
              answers: { [field]: 'mine' },
            })
          const toAccept = findings.map(({ id }) => ({ accept: id }))
          return Response.json({ findings: [], conflicts: [], toAccept })
        }
      await publish(run, false)
      s.send = send
    },
  },
  carried: {
    fault: 'a site that is not the same once it has taken a change',
    says: 'Target is in the bin',
    async does(harm) {
      const second = await sequenceSite('pages')
      try {
        run.workspace = await s.opened()
        await change(true)
        if (harm) await second.ok('PUT', `/document/${s.keys.target}/move-to-recycle-bin`)
        await publish(run, true, second)
      } finally {
        await second.close()
      }
    },
  },
  undone: {
    fault: 'an undo that leaves the text as it was changed',
    says: 'Item has “',
    async does(harm) {
      const did = await change()
      if (harm)
        harmed(
          (method, path) => method === 'POST' && path.endsWith('/publish'),
          async () => void (await s.change('document', s.keys.item, 'Not put back')),
        )
      await step(run, {
        operation: 'undo',
        key: s.keys.item,
        kind: 'document',
        inWorkspace: false,
        undoes: did,
      })
    },
  },
  recorded: {
    fault: 'a save in Main that is in no change',
    says: 'change is in no change',
    async does(harm) {
      if (harm)
        harmed(inIt('PUT'), async () => {
          await s.db.exec("DELETE FROM content_transfer_run WHERE change_kind = 'edit'")
          return undefined
        })
      await change()
    },
  },
  opened: {
    fault: 'an access rule lost by a save of what it is in',
    says: 'Members serves members’ “Members: Members” to anyone',
    async does(harm) {
      if (harm) {
        const members = [...s.labels].find(([, name]) => name === 'Members')?.[0] as string
        harmed(inIt('PUT'), async () => {
          await s.ok('DELETE', `/document/${members}/public-access`)
          return undefined
        })
      }
      await change()
      await visited(run, await stateOf(s))
    },
  },
  served: {
    fault: 'a page taken down in the database that visitors are still served',
    says: 'a visitor to Before gets “Before: Before”, not nothing',
    async does(harm) {
      await visited(run, await stateOf(s))
      if (!harm) return
      const no = dialectUnderTest === 'postgres' ? 'false' : '0'
      await damage(
        s.db,
        `UPDATE document SET published = ${no} WHERE node_id = ${await id(s.keys.before)}`,
      )
      await visited(run, await stateOf(s))
    },
  },
  damage: {
    fault: 'an item whose parent is gone',
    says: 'parent-gone',
    async does(harm) {
      if (harm)
        await damage(
          s.db,
          `UPDATE node SET parent_id = 999999 WHERE id = ${await id(s.keys.before)}`,
        )
      await expectUndamaged(s.h).catch((error: Error) => {
        run.faults.push({ rule: 'damage', says: error.message })
      })
    },
  },
}

describe(`the rules of what is done one after another (${dialectUnderTest}, story 938)`, () => {
  for (const rule of RULES) {
    const { fault, says, does } = FAULTS[rule]
    test(`${rule}: ${fault}`, async () => {
      await does(true)
      await settleAnswers()
      expect([...rules()]).toContain(rule)
      const said = run.faults.filter((f) => f.rule === rule).map((f) => f.says)
      expect(said.join('\n')).toContain(says)
    })
    test(`${rule}: nothing is said without it`, async () => {
      await does(false)
      expect(run.faults).toEqual([])
    })
  }
})

describe(`rules that were wrong once, held to a fault (${dialectUnderTest}, stories 1054, 1056 and 1246)`, () => {
  const on = { kind: 'document', inWorkspace: true } as const
  const said = () => run.faults.map(({ rule, says }) => `${rule}: ${says}`)

  test('two pages of one name are two copies, and one more is a fault', async () => {
    run.workspace = await s.opened()
    await step(run, { ...on, operation: 'copy', key: s.keys.below })
    await step(run, { ...on, operation: 'move', key: s.keys.below, inWorkspace: false })
    const copied = (method: string, path: string) => method === 'POST' && path.endsWith('/copy')
    await step(run, { ...on, operation: 'copy', key: s.keys.target })
    expect(said()).toEqual([])
    harmed(
      copied,
      async (answer) => void (await s.make('document', 'More', s.keyOf(answer), run.workspace)),
    )
    await step(run, { ...on, operation: 'copy', key: s.keys.target })
    expect(said()).toEqual(['meant: something else is there'])
  })

  test('what comes back with an undone deletion and is binned again is a fault', async () => {
    run.workspace = await s.opened()
    const { item, below, deep } = s.keys
    await step(run, { ...on, operation: 'delete', key: below })
    await step(run, { ...on, operation: 'move', key: item })
    await step(run, { ...on, operation: 'bin', key: item, inWorkspace: false })
    harmed(
      (method, path) => method === 'DELETE' && path.endsWith('/changes'),
      async () =>
        void (await s.ok('PUT', `/document/${deep}/move-to-recycle-bin`, undefined, run.workspace)),
    )
    await step(run, { ...on, operation: 'undo', key: below })
    expect(said()).toContain('undone: Deep is in the bin')
  })

  describe('a conflict answered at a publish that was refused, the page being in the bin (1248)', () => {
    const item = () => s.keys.item
    const inMain = (operation: 'bin' | 'restore' | 'change') =>
      step(run, { ...on, operation, key: item(), inWorkspace: false })
    const lastPublish = () => run.steps.findLast((did) => did.startsWith('publish: '))
    beforeEach(async () => {
      run.workspace = await s.opened()
      await step(run, { ...on, operation: 'move', key: item() })
      await step(run, { ...on, operation: 'change', key: item() })
      await inMain('change')
      await inMain('bin')
      await publish(run, false)
      expect(lastPublish()).toMatch(/^publish: refused: .*recycle bin.*@name/)
    })

    test('restored, it is published without being asked about again', async () => {
      await inMain('restore')
      await publish(run, false)
      expect([lastPublish(), said()]).toEqual(['publish: done', []])
    })

    test('restored and named again in Main, it is asked about again', async () => {
      await inMain('restore')
      await inMain('change')
      await publish(run, false)
      expect(lastPublish()).toMatch(/^publish: done \(asked: .*@name/)
      expect(said()).toEqual([])
    })

    test('named again in Main and nobody asked is a fault', async () => {
      await inMain('restore')
      await inMain('change')
      const at = `${s.workspaces}/${run.workspace}`
      const asks = await (await s.ok('GET', `${at}/publish`)).json()
      for (const { field } of (asks as { conflicts: Array<{ field: string }> }).conflicts)
        await s.ok('POST', `${at}/conflicts`, { page: item(), answers: { [field]: 'mine' } })
      await publish(run, false)
      expect(said()).toEqual([expect.stringMatching(/^unasked: .* nothing was asked$/)])
    })
  })

  for (const { of, first, removed, publishes, fault } of [
    {
      of: 'in one taken down and moved',
      first: [
        ['unpublish', 'below'],
        ['move', 'below'],
      ],
      removed: 'deep',
      publishes: false,
      fault: 'undone: Deep serves nothing, not “Deep: Deep”',
    },
    {
      of: 'taken down in one that is',
      first: [['unpublish', 'deep']],
      removed: 'below',
      publishes: true,
      fault: 'undone: Deep serves “Deep: Deep”, not nothing',
    },
  ] as const)
    for (const wrongly of [false, true])
      test(`a page ${of} deleted is as it was once that is undone${wrongly ? ', and otherwise is a fault' : ''}`, async () => {
        run.workspace = await s.opened()
        const { deep } = s.keys
        for (const [operation, name] of first)
          await step(run, { ...on, operation, key: s.keys[name] })
        const before = await stateOf(s, run.workspace)
        await step(run, { ...on, operation: 'delete', key: s.keys[removed] })
        if (wrongly)
          harmed(
            (method, path) => method === 'DELETE' && path.endsWith('/changes'),
            async () => {
              const { workspace } = run
              if (!publishes)
                await s.ok('PUT', `/document/${deep}/unpublish`, { cultures: null }, workspace)
              else expect((await broughtBack(s, deep, workspace as string)).status).toBe(200)
              return undefined
            },
          )
        await step(run, { ...on, operation: 'undo', key: s.keys[removed] })
        expect(said()).toEqual(wrongly ? [fault] : [])
        if (!wrongly)
          expect((await stateOf(s, run.workspace)).get(deep)?.live).toEqual(before.get(deep)?.live)
      })
})
