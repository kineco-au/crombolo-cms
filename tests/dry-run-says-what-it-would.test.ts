/**
 * Story 1019: a dry run of `content new`, `content update` and `content block` refuses what the
 * command itself would, in the same words, and writes nothing.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management/domain'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
import { DocumentPermissions as D, ElementPermissions as E, MediaPermissions } from '@crombolo/core'
import { UserGroupRepository } from '@crombolo/data'
import { CommandRefusal } from '@crombolo/server'
import * as commands from '@crombolo/server/content-commands'
import { askedOf, madeBy, someone } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { type HostedContent, hostedContent } from './support/hosted-content.ts'
import { inMain } from './support/in-main.ts'

setDefaultTimeout(300_000)

const VERBS = [...Object.values(D), ...Object.values(E), ...Object.values(MediaPermissions)]
/** One account's, whose workspace "Open" is, whatever its groups let it do. */
const id = crypto.randomUUID()
const anyone = someone({ id })
const without = (...verbs: string[]) =>
  someone({ id, verbs: VERBS.filter((v) => !verbs.includes(v)) })

const FILES = {
  'components/content-types/policy.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'
export const policy = pageType({ name: 'Policy', allowAtRoot: true, properties: { title: { type: textstring, name: 'Title' } } })
`,
  'components/content-types/policy.tsx': 'export default () => <main />\n',
  'components/workflows/signOff.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'
import { MAIN_MERGE_ONLY_WORDS } from '@crombolo/content'
export const signOff = workflow({ name: 'Sign-off', appliesTo: { contentTypes: [policy] }, stages: [{ alias: 'legal', approvers: ['editor'] }] })
`,
}

type Dry = { dryRun: boolean }
interface Case {
  what: string
  person: Principal
  says: string
  /** What Main says instead, where it is asked before the permission. */
  inMain?: string
  run(as: ReturnType<typeof askedOf>, dry: Dry): Promise<unknown>
  /** Refused in a workspace too, one there is and one still to be opened. */
  anywhere?: true
}

const make =
  (path: string, type: string, more: object = {}): Case['run'] =>
  (as, dry) =>
    commands.newContent(as, { path, type, sets: [], ...more, ...dry })
const change =
  (ref: string, more: object): Case['run'] =>
  (as, dry) =>
    commands.updateContent(as, { ref, sets: [], ...more, ...dry })

const NOT_THIS = 'You may not do that'
const title = { sets: [['title', 'Changed']] }
const CASES: Case[] = [
  {
    what: 'a page made without Create',
    person: without(D.Create),
    says: NOT_THIS,
    run: make('/Home/New', 'contentPage'),
    anywhere: true,
  },
  {
    what: 'a page made and published without Publish',
    person: without(D.Publish),
    says: NOT_THIS,
    run: make('/Home/New', 'contentPage', { publish: true }),
  },
  {
    what: 'a page changed without Update',
    person: without(D.Update),
    says: NOT_THIS,
    run: change('/Home', title),
    anywhere: true,
  },
  {
    what: 'a page changed and published without Publish',
    person: without(D.Publish),
    says: NOT_THIS,
    run: change('/Home', { ...title, publish: true }),
  },
  {
    what: 'a page made in Main',
    person: anyone,
    says: MAIN_MERGE_ONLY_WORDS,
    run: make('/Bare', 'news'),
  },
  {
    what: 'a page changed and published in Main',
    person: anyone,
    says: MAIN_MERGE_ONLY_WORDS,
    run: change('/Story', { sets: [['title', 'Told']], publish: true }),
  },
  {
    what: 'a Library item changed and published in Main',
    person: anyone,
    says: MAIN_MERGE_ONLY_WORDS,
    run: change('library:/Shelf/Quote', { sets: [['heading', 'Changed']], publish: true }),
  },
  {
    what: 'a block added without Update',
    person: without(D.Update),
    says: NOT_THIS,
    run: (as, dry) =>
      commands.addBlock(as, {
        ...{ page: '/Home', property: 'blocks', type: 'highlight' },
        ...{ sets: [], settings: [], place: {} },
        ...dry,
      }),
    anywhere: true,
  },
  {
    what: 'a Library item made without Create',
    person: without(E.Create),
    says: NOT_THIS,
    inMain: MAIN_MERGE_ONLY_WORDS,
    run: make('library:/New', 'highlight'),
    anywhere: true,
  },
  {
    what: 'a Library item made and published without Publish',
    person: without(E.Publish),
    says: MAIN_MERGE_ONLY_WORDS,
    run: make('library:/New', 'highlight', { publish: true }),
  },
  {
    what: 'a Library item changed without Update',
    person: without(E.Update),
    says: NOT_THIS,
    inMain: MAIN_MERGE_ONLY_WORDS,
    run: change('library:/Shelf/Quote', { sets: [['heading', 'Changed']] }),
    anywhere: true,
  },
  {
    what: 'a Library item changed and published without Publish',
    person: without(E.Publish),
    says: MAIN_MERGE_ONLY_WORDS,
    run: change('library:/Shelf/Quote', { sets: [['heading', 'Changed']], publish: true }),
  },
  {
    what: 'a Library folder renamed without Update',
    person: without(E.Update),
    says: NOT_THIS,
    run: change('library:/Shelf', { name: 'Ledge' }),
  },
]

describe(`a dry run says what the command would (${dialectUnderTest})`, () => {
  let site: HostedContent
  const as = (person?: Principal, workspace?: string) => askedOf(site, person, workspace)

  beforeAll(async () => {
    site = await hostedContent({}, { files: FILES })
    await inMain(site.h, async (_main) => {
      const shelf = await site.h.post(`${V1}/element/folder`, { name: 'Shelf', parent: null })
      expect(shelf.status, await shelf.clone().text()).toBe(201)
    })
    await madeBy(site, async (asked) => {
      await make('/Home', 'contentPage')(asked, { dryRun: false })
      await make('/Story', 'news', { sets: [['title', 'Said']] })(asked, { dryRun: false })
      await make('library:/Shelf/Quote', 'highlight')(asked, { dryRun: false })
    })
    await make('/There', 'contentPage')(as(anyone, 'Open'), { dryRun: false })
  })
  afterAll(() => site?.close())

  /** Everything the site holds that a content command writes. */
  const held = async () => {
    const count = async (table: 'node' | 'audit_entry') =>
      Number(
        (
          await site.db.q
            .selectFrom(table)
            .select((eb) => eb.fn.countAll().as('n'))
            .executeTakeFirstOrThrow()
        ).n,
      )
    return [await site.workspaces(), await count('node'), await count('audit_entry')]
  }
  const refusal = (work: Promise<unknown>) =>
    work.then(
      () => 'not refused' as const,
      (error: unknown) => {
        if (!(error instanceof CommandRefusal)) throw error
        const { kind, message, hint, details } = error
        return { kind, message, hint, details }
      },
    )

  for (const { what, person, says, inMain: saysInMain, run, anywhere } of CASES)
    test(what, async () => {
      for (const place of anywhere ? [undefined, 'Open', 'Spring'] : [undefined]) {
        const before = await held()
        const dry = await refusal(run(as(person, place), { dryRun: true }))
        expect({ place, held: await held() }).toEqual({ place, held: before })
        const real = await refusal(run(as(person, place), { dryRun: false }))
        expect(JSON.stringify(real)).toContain((!place && saysInMain) || says)
        expect({ place, dry }).toEqual({ place, dry: real })
      }
    })

  test('one that would go through says so, and writes nothing', async () => {
    const before = await held()
    for (const place of ['Open', 'Spring'])
      for (const { run } of CASES.filter((c) => c.anywhere))
        expect(await refusal(run(as(anyone, place), { dryRun: true }))).toBe('not refused')
    expect(await held()).toEqual(before)
  })

  test('of a hosted site too', async () => {
    const admins = await new UserGroupRepository(site.db).byAlias('admin')
    const token = await site.person('drafter', {
      permissions: (admins?.permissions ?? []).filter((v) => v !== D.Publish),
    })
    const args = ['content', 'publish', '/Home', '--workspace', 'Drafts', '--new']
    const dry = await site.runAs(token, ...args, '--dry-run')
    const real = await site.runAs(token, ...args)
    expect(real.code).not.toBe(0)
    expect(real.err).toContain(NOT_THIS)
    expect([dry.code, dry.out + dry.err]).toEqual([real.code, real.out + real.err])
  })
})
