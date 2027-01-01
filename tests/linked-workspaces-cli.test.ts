/**
 * Story 730 from the command line, between two sites in folders, each command its own
 * process: the first push links a workspace to its copy there; every push and pull after goes
 * by the link, whatever either end is called; `list` and `status` say what each side lacks;
 * a conflict is listed and settled where it arrived; a workspace waiting for approval there
 * takes nothing, naming the way back; and once either end closes, the link ends saying so.
 */
import { Database } from 'bun:sqlite'
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { seedKey } from '@crombolo/server'
import {
  exchange,
  linkWords,
  profileFor,
  standingWords,
  waitingRefusal,
} from '../packages/cli/src/support/linked-workspaces.ts'
import { command } from './support/command.ts'
import { ownSettings } from './support/own-settings.ts'
import { commandLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const HOME = seedKey('content/home')
let root: string
const at = (name: string) => join(root, name)

const env = () => ({
  ...process.env,
  CROMBOLO_DB: 'sqlite',
  CROMBOLO_SQLITE_FILE: 'site.sqlite',
  CROMBOLO_MEDIA_DIR: 'media',
  CROMBOLO_COMPONENTS_DIR: 'components',
  CROMBOLO_SCHEMA_DIR: 'schema',
  CROMBOLO_ADMIN_LOGIN: 'admin@crombolo.local',
  CROMBOLO_SECRET_KEY: 'a-test-secret-key-that-is-long-enough-to-use',
  CROMBOLO_LOG_TO_CONSOLE: 'false',
  CROMBOLO_PROFILES_FILE: join(root, 'profiles'),
  CROMBOLO_SCHEMA_WRITABLE: 'true',
})
function cli(site: string, args: string[]) {
  const proc = command(args, { cwd: at(site), env: env() })
  const [out, err] = [proc.out, proc.err]
  return { code: proc.code, out, err, all: out + err }
}
/** The same, live once it is done. */
const live = (site: string, args: string[]) => {
  const { code, out, err } = commandLive(args, { cwd: at(site), env: env() })
  return { code, all: out + err }
}
const ok = (site: string, ...args: string[]) => {
  const run = cli(site, args)
  expect(run.code, `${args.join(' ')}\n${run.all}`).toBe(0)
  return run
}
const json = <T>(site: string, ...args: string[]) =>
  JSON.parse(ok(site, ...args, '-o', 'json').out) as T
const push = (...more: string[]) => ['workspace', 'push', 'Spring', ...more]
const edit = (site: string, workspace: string, ...sets: string[]) =>
  ok(
    site,
    'content',
    'update',
    '/Home',
    ...sets.flatMap((s) => ['--set', s]),
    '--workspace',
    workspace,
    '--new',
  )
const valueIn = (site: string, workspace: string, alias: string) =>
  json<{ values: Array<{ property: string; value: unknown }> }>(
    site,
    'content',
    'show',
    '/Home',
    '--workspace',
    workspace,
  ).values.find((v) => v.property === alias)?.value
interface Listed {
  items: Array<{ name: string }>
}
/** The link a site keeps, every column: what the two agreed and what is unsettled among them. */
const linkRow = (site: string) => {
  const db = new Database(join(at(site), 'site.sqlite'), { readonly: true })
  try {
    return db.query('SELECT * FROM linked_workspace').get() as Record<string, unknown>
  } finally {
    db.close()
  }
}
const addressed = (address: string | null) => {
  const db = new Database(join(at('a'), 'site.sqlite'))
  try {
    db.query('UPDATE linked_workspace SET site_address = ?').run(address)
  } finally {
    db.close()
  }
}
interface Linked {
  site: string
  name: string
  toSend: number
  toBring: number
  conflicts: number
  ended: string | null
  asked: boolean
}
const linkOf = (site: string, workspace: string) =>
  json<{ items: Array<{ name: string; linked?: Linked }> }>(site, 'workspace', 'list').items.find(
    (w) => w.name === workspace,
  )?.linked

beforeAll(() => {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  root = mkdtempSync(join(process.cwd(), 'output', 'linked-cli-'))
  writeFiles(at('a'), {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    intro: { type: textstring, name: 'Intro' },
  },
})
`,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
    'crombolo.config.ts': "export default { siteName: 'a.example' }\n",
    '.env': ownSettings(env()),
    'tsconfig.json': JSON.stringify({
      compilerOptions: { jsx: 'react-jsx', jsxImportSource: '@crombolo/crombolo' },
    }),
  })
  const synced = cli('a', ['types', 'sync'])
  expect(synced.code, synced.all).toBe(0)
  const made = live('a', [
    'content',
    'new',
    '/Home',
    '--type',
    'contentPage',
    '--set',
    'title=Welcome',
  ])
  expect(made.code, made.all).toBe(0)
  for (const other of ['b', 'c']) {
    cpSync(at('a'), at(other), { recursive: true })
    writeFileSync(
      join(at(other), 'crombolo.config.ts'),
      `export default { siteName: '${other}.example' }\n`,
    )
  }
  // There, a workflow covers Home, so its workspace is sent for approval.
  writeFiles(at('b'), {
    'components/workflows/review.ts': `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const review = workflow({
  name: 'Review',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'admin', name: 'Admin', approvers: ['admin'], sendBack: 'editor' }],
})
`,
  })
  const workflows = cli('b', ['types', 'sync'])
  expect(workflows.code, workflows.all).toBe(0)
  writeFileSync(
    join(root, 'profiles'),
    ['a', 'b', 'c'].map((n) => `[${n}]\npath = "${at(n)}"\n`).join('\n'),
  )
}, 120_000)
afterAll(() => {
  if (root) rmSync(root, { recursive: true, force: true })
})

describe('a linked workspace from the command line (story 730)', () => {
  test('the first push names the site and links; each after goes by the link, whatever the ends are called', () => {
    edit('a', 'Spring', 'title=Spring')
    const unlinked = cli('a', push('--yes'))
    expect(unlinked.code, unlinked.all).toBe(2)
    expect(unlinked.all).toContain('"Spring" is linked to no other site yet.')
    expect(linkOf('a', 'Spring')).toBeUndefined()
    const first = ok('a', ...push('--to', 'b', '--editable', '--yes'))
    expect(first.out).toContain('sent: "Spring" there, open to work in')
    expect(first.out).toContain('linked to "Spring" on b.example')

    ok('b', 'workspace', 'rename', 'Spring', 'Spring there')
    edit('b', 'Spring there', 'intro=From the team')
    edit('a', 'Spring', 'title=Spring sale')
    expect(linkOf('a', 'Spring')).toMatchObject({
      site: 'b.example',
      name: 'Spring there',
      toSend: 1,
      toBring: 1,
      conflicts: 0,
      ended: null,
      asked: true,
    })
    expect(ok('a', 'workspace', 'list').out).toContain(
      'linked to Spring there on b.example, 1 to send, 1 to bring in',
    )
    expect(ok('a', 'workspace', 'status', 'Spring').out).toContain(
      'Linked to Spring there on b.example, 1 to send, 1 to bring in',
    )

    const dry = ok('a', ...push())
    expect(dry.out).toContain('page  update  Home')
    expect(dry.out).toContain('would update "Spring there" there')
    expect(valueIn('b', 'Spring there', 'title')).toBe('Spring')
    const second = json<{ name: string; linked: boolean; toSend: number; toBring: number }>(
      'a',
      ...push('--yes'),
    )
    expect(second).toMatchObject({ name: 'Spring there', linked: true, toSend: 0, toBring: 1 })
    expect(valueIn('b', 'Spring there', 'title')).toBe('Spring sale')
    expect(ok('a', ...push('--yes')).out).toContain('Nothing to send')

    expect(ok('a', 'workspace', 'pull', 'Spring').out).toContain('would update "Spring" here')
    // By its name there, the same link.
    ok('a', 'workspace', 'pull', 'Spring there', '--from', 'b', '--yes')
    expect(valueIn('a', 'Spring', 'intro')).toBe('From the team')
    expect(ok('a', 'workspace', 'pull', 'Spring', '--yes').out).toContain('Nothing to bring')
    expect(ok('a', 'workspace', 'status', 'Spring').out).toContain('b.example, up to date')

    // A page renamed there is found here by its new name, once it is brought in (story 766).
    const rename = (from: string, to: string) => {
      ok('b', 'content', 'update', from, '--name', to, '--workspace', 'Spring there')
      ok('a', 'workspace', 'pull', 'Spring', '--yes')
      const shown = json<{ path: string }>(
        'a',
        'content',
        'show',
        `/${to}`,
        '--workspace',
        'Spring',
      )
      expect(shown.path).toBe(`/${to}`)
    }
    rename('/Home', 'Welcome')
    rename('/Welcome', 'Home')

    // Pulled only from where it is linked.
    const elsewhere = cli('a', ['workspace', 'pull', 'Spring', '--from', 'c'])
    expect(elsewhere.code, elsewhere.all).toBe(8)
    expect(elsewhere.all).toContain(
      '"Spring" is linked to "Spring there" on b.example, so it is pulled from there and nowhere else.',
    )
  }, 240_000)

  test('pushed to another site it is a copy there, not linked, as it stands here; the link is as it was', () => {
    // Unsettled with the linked end, the copy has this workspace's own text.
    edit('a', 'Spring', 'title=Ours at a')
    edit('b', 'Spring there', 'title=Theirs at b')
    expect(cli('a', ['workspace', 'pull', 'Spring', '--yes']).code).toBe(22)
    const before = linkRow('a')
    expect(before).toMatchObject({ other_name: 'Spring there' })
    expect(before.conflicts).not.toBeNull()

    const stays =
      'not linked: this is a second site, and "Spring" stays linked to "Spring there" on b.example'
    const dry = ok('a', ...push('--to', 'c'))
    expect(dry.out).toContain('would open "Spring" there, locked until opened to work in')
    expect(dry.out).toContain(stays)
    expect(json<Listed>('c', 'workspace', 'list').items.some((w) => w.name === 'Spring')).toBe(
      false,
    )
    const sent = ok('a', ...push('--to', 'c', '--yes'))
    expect(sent.out).toContain('sent: "Spring" there, locked until opened to work in')
    expect(sent.out).toContain(stays)
    expect(valueIn('c', 'Spring', 'title')).toBe('Ours at a')
    expect(linkOf('c', 'Spring')).toBeUndefined()
    expect(linkRow('a')).toEqual(before)

    // Again to the same site, it is another change there: a change takes no name (story 1148).
    ok('a', ...push('--to', 'c', '--yes'))
    expect(linkRow('a')).toEqual(before)
    const twice = cli('c', ['changes', 'discard', 'Spring', '--yes'])
    expect(twice.all).toContain('2 changes are called "Spring"')
    const { items: there } = json<{ items: Array<{ id: string }> }>(
      'c',
      'changes',
      '--state',
      'open',
    )
    expect(there).toHaveLength(2)
    for (const { id } of there) ok('c', 'changes', 'discard', id, '--yes')
    expect(
      json<{ linked: boolean; toSend: number | null; workspace: string }>(
        'a',
        ...push('--to', 'c', '--yes'),
      ),
    ).toMatchObject({ linked: false, toSend: null })
    ok('c', 'workspace', 'discard', 'Spring', '--yes')

    // A link with no address for its site, as a hosted one has none for a folder, is not taken
    // for another's.
    const address = before.site_address as string
    addressed(null)
    expect(ok('a', ...push('--to', 'c')).out).toContain(stays)
    expect(cli('a', ['workspace', 'pull', 'Spring', '--from', 'c', '--yes']).code).toBe(8)
    expect(ok('a', ...push('--to', 'b')).out).toContain('Nothing to send: "Spring there"')
    addressed(address)
    expect(linkRow('a')).toEqual(before)

    // The next with no site named goes to the link.
    const item = `linked:${HOME}#title||`
    ok('a', 'workspace', 'resolve', 'Spring', item, '--mine')
    expect(json<{ to: string; linked: boolean }>('a', ...push('--yes'))).toMatchObject({
      to: 'b.example › local (main)',
      linked: true,
    })
    expect(valueIn('b', 'Spring there', 'title')).toBe('Ours at a')
  }, 240_000)

  test('a conflict is listed and settled where it arrived', () => {
    edit('a', 'Spring', 'title=Ours')
    edit('b', 'Spring there', 'title=Theirs')
    const pushed = cli('a', push('--yes'))
    expect(pushed.code, pushed.all).toBe(22)
    expect(pushed.out).toContain('"Home": title was changed here since')
    const listed = cli('b', ['workspace', 'conflicts', 'Spring there', '-o', 'json'])
    expect(listed.code).toBe(22)
    const item = `linked:${HOME}#title||`
    const { items } = JSON.parse(listed.out) as { items: Array<{ against: string }> }
    expect(items).toMatchObject([{ item, site: 'a.example', mine: 'Theirs', theirs: 'Ours' }])
    expect(cli('b', ['workspace', 'status', 'Spring there']).code).toBe(22)
    const pull = ok('a', 'workspace', 'pull', 'Spring', '--yes')
    expect(pull.out).toContain('1 there still to settle')
    // Named as it was shown (story 999): over another conflict it is refused.
    const over = cli('b', [
      'workspace',
      'resolve',
      'Spring there',
      `${item}@000000000000`,
      '--mine',
    ])
    expect(over.code).not.toBe(0)
    expect(over.all).toContain('changed again')
    ok('b', 'workspace', 'resolve', 'Spring there', `${item}@${items[0]?.against}`, '--mine')
    ok('a', 'workspace', 'pull', 'Spring', '--yes')
    expect(valueIn('a', 'Spring', 'title')).toBe('Theirs')
  }, 180_000)

  test('waiting for approval there, a push is a conflict carrying who sent it and the way back', () => {
    edit('a', 'Spring', 'title=After it was sent')
    ok('b', 'workspace', 'send', 'Spring there', '--accept-lossy', 'publishes-shared-draft')
    const refused = cli('a', push('--yes', '-o', 'json'))
    expect(refused.code, refused.all).toBe(6)
    const command = 'crombolo workspace withdraw "Spring there" --profile b'
    expect(refused.all).toContain('"sentBy"')
    expect(refused.all).toContain(JSON.stringify(command).slice(1, -1))
    const said = cli('a', push('--yes'))
    expect(said.all).toContain('"Spring there" is waiting for approval on b.example, sent by you.')
    expect(said.all).toContain(command)
    expect(valueIn('b', 'Spring there', 'title')).toBe('Theirs')
    // The request is there: another site takes a copy all the same.
    ok('a', ...push('--to', 'c', '--yes'))
    expect(valueIn('c', 'Spring', 'title')).toBe('After it was sent')
    ok('c', 'workspace', 'discard', 'Spring', '--yes')
    ok('a', 'workspace', 'withdraw', 'Spring there', '--profile', 'b')
    ok('a', ...push('--yes'))
    expect(valueIn('b', 'Spring there', 'title')).toBe('After it was sent')
  }, 120_000)

  test('merged there, the next push says so and ends the link; its change is then brought into Main', () => {
    ok(
      'b',
      'workspace',
      'publish',
      'Spring there',
      '--without-approval',
      '--reason',
      'Launch day',
      '--yes',
    )
    edit('a', 'Spring', 'intro=More since')
    expect(linkOf('a', 'Spring')).toMatchObject({ ended: 'published' })
    const ended =
      '"Spring there" was published on b.example, so "Spring" is no longer linked to it.'
    const dry = cli('a', push())
    expect(dry.code, dry.all).toBe(8)
    expect(dry.all).toContain(ended)
    expect(linkOf('a', 'Spring')).toBeDefined()
    const told = cli('a', push('--yes'))
    expect(told.code).toBe(8)
    expect(told.all).toContain(ended)
    expect(told.all).toContain('crombolo workspace pull --from b --yes')
    expect(linkOf('a', 'Spring')).toBeUndefined()
    expect(valueIn('a', 'Spring', 'intro')).toBe('More since')

    const brought = json<{ applied: string[] }>(
      'a',
      'workspace',
      'pull',
      '--from',
      'b',
      '--publish',
      '--yes',
    )
    expect(brought.applied).toHaveLength(1)
    ok('a', 'workspace', 'update', 'Spring', '/Home', '--keep', 'mine')
    // Pushed again it is a new workspace there, never skipped as held.
    const again = json<{ workspace: string | null; linked: boolean }>(
      'a',
      ...push('--to', 'b', '--yes'),
    )
    expect(again.linked).toBe(true)
    expect(again.workspace).not.toBeNull()
  }, 180_000)

  test('discarded here, the next push by its name says so and tells the other end, which keeps its work', () => {
    ok('a', 'workspace', 'discard', 'Spring', '--yes')
    const told = cli('a', push('--yes'))
    expect(told.code, told.all).toBe(8)
    expect(told.all).toContain('"Spring" was discarded here, so it is no longer linked to "Spring"')
    expect(linkOf('b', 'Spring')).toBeUndefined()
    expect(valueIn('b', 'Spring', 'intro')).toBe('More since')
    expect(cli('a', push('--yes')).code).toBe(5)
  }, 120_000)

  test('a first pull links too, and one there linked elsewhere comes unlinked, saying so', () => {
    const pulled = ok('a', 'workspace', 'pull', 'Spring', '--from', 'b', '--yes')
    expect(pulled.out).toContain('linked to "Spring" on b.example')
    expect(linkOf('b', 'Spring')).toMatchObject({ site: 'a.example', name: 'Spring' })
    // This Main lacks what was merged there, so what comes meets it; it comes all the same.
    const copy = cli('c', ['workspace', 'pull', 'Spring', '--from', 'b', '--yes'])
    expect(copy.out).toContain('not linked: "Spring" there is linked to "Spring" on a.example')
    expect(linkOf('c', 'Spring')).toBeUndefined()
  }, 120_000)
})

describe('a first push the other site would refuse (story 1238)', () => {
  test('without --yes says only that, and nothing is opened there', () => {
    writeFiles(at('a'), {
      'components/content-types/notePage.type.ts': `import { pageType } from '@crombolo/crombolo/schema'

export const notePage = pageType({ name: 'Note', allowAtRoot: true, properties: {} })
`,
      'components/content-types/notePage.tsx': 'export default () => <main />\n',
    })
    const synced = cli('a', ['types', 'sync'])
    expect(synced.code, synced.all).toBe(0)
    const into = ['--workspace', 'Notes', '--new']
    ok('a', 'content', 'new', '/Note', '--type', 'notePage', ...into)

    const first = ['workspace', 'push', 'Notes', '--to', 'c']
    const dry = cli('a', first)
    expect(dry.code, dry.all).toBe(8)
    expect(dry.all).toMatch(/refused {2}.*notePage/)
    expect(dry.all).toContain('c.example could not take it. Nothing was sent.')
    expect(dry.all).not.toContain('would open')
    expect(dry.all).not.toContain('--yes sends it')
    const { error } = JSON.parse(cli('a', [...first, '-o', 'json']).all) as {
      error: { details?: { conflicts?: Array<{ says: string }> } }
    }
    expect(error.details?.conflicts?.[0]?.says).toContain('notePage')
    expect(linkOf('a', 'Notes')).toBeUndefined()
    expect(json<Listed>('c', 'workspace', 'list').items.some((w) => w.name === 'Notes')).toBe(false)
  }, 120_000)
})

describe('what the command line says of a link', () => {
  test('what each side lacks, the other end closed, or not asked', () => {
    expect(linkWords({ toSend: 2, toBring: 1 })).toBe('2 to send, 1 to bring in')
    expect(linkWords({ toSend: 0, toBring: 0 })).toBe('up to date')
    const standing = {
      site: 'b.example',
      environment: 'production',
      workspace: 'k',
      name: 'Spring',
      toSend: 0,
      toBring: 1,
      conflicts: 2,
      ended: null,
      asked: false,
    }
    expect(standingWords(standing)).toBe(
      'Spring on b.example, 1 to bring in at the last push or pull, 2 to settle',
    )
    expect(standingWords({ ...standing, ended: 'discarded' })).toBe(
      'Spring on b.example, discarded there',
    )
  })

  test('a site that may not take it now ends as unavailable, with why and its code (story 860)', async () => {
    const end = (answer: () => Response) =>
      ({
        site: { link: { name: 's.example' }, call: async () => answer() },
        key: 'k',
        name: 'S',
      }) as unknown as Parameters<typeof exchange>[0]
    const send = (status: number, body: object) =>
      exchange(
        end(() => new Response('change')),
        end(() => Response.json(body, { status })),
        { check: false, editable: false },
      ).catch((error: unknown) => error)
    expect(
      await send(503, { code: 'editing-paused', title: 'Editing is paused', detail: 'a restore' }),
    ).toMatchObject({
      kind: 'unavailable',
      message: 'Editing is paused: a restore',
      details: { code: 'editing-paused' },
    })
    const other = await send(503, { title: 'Down for a moment' })
    expect(other).toMatchObject({ kind: 'unavailable', message: 'Down for a moment' })
    expect((other as { details?: unknown }).details).toBeUndefined()
    expect(await send(400, { title: 'Not a change' })).toMatchObject({ kind: 'refused' })
  })

  test('sent by the one pushing it gives the command; by someone else it names them and no command', () => {
    const flags = { profile: 'staging', env: 'production' }
    const mine = waitingRefusal({ name: 'Ada', you: true }, 'Spring', 'on s.example', 'push', flags)
    expect(mine.kind).toBe('conflict')
    expect(mine.details).toEqual({
      sentBy: { name: 'Ada', you: true },
      command: 'crombolo workspace withdraw "Spring" --profile staging --env production',
    })
    const theirs = waitingRefusal(
      { name: 'Priya Nair', you: false },
      'Spring',
      'on s.example',
      'push',
      flags,
    )
    expect(theirs.message).toBe(
      '"Spring" is waiting for approval on s.example, sent by Priya Nair. Nothing was sent.',
    )
    expect(theirs.hint).toBe('It is taken once Priya Nair withdraws it or it is decided.')
    expect(theirs.details).toMatchObject({ command: null })
  })

  test('a linked site is found by the profile that reaches it', () => {
    const was = process.env.CROMBOLO_PROFILES_FILE
    process.env.CROMBOLO_PROFILES_FILE = join(root, 'named')
    writeFileSync(
      join(root, 'named'),
      `[staging]\nurl = "https://staging.example"\nanswers-as = "app.staging.example"\n\n[copy]\npath = "${at('c')}"\n`,
    )
    try {
      const site = (address: string | null) => ({ name: 'x', address, environment: null })
      expect(profileFor(site('https://staging.example'))).toBe('staging')
      expect(profileFor(site('https://app.staging.example'))).toBe('staging')
      expect(profileFor(site(at('c')))).toBe('copy')
      expect(profileFor(site('https://other.example'))).toBeUndefined()
      expect(profileFor(site(null))).toBeUndefined()
    } finally {
      if (was === undefined) delete process.env.CROMBOLO_PROFILES_FILE
      else process.env.CROMBOLO_PROFILES_FILE = was
    }
  })
})
