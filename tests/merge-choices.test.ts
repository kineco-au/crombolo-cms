/**
 * Story 696: an extension's choice on a workspace's merge: declared in what it registers, asked
 * at a merge and at *Send for approval*, changed on the request by its sender or an approver at
 * its stage, settled against what is declared at the merge (decision 2), and recorded, defaults
 * included, on the change, its event, its listings and the audit log.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import {
  ChangeRepository,
  ContentTypeRepository,
  type Db,
  UserGroupRepository,
} from '@crombolo/data'
import {
  ChoiceRefused,
  changedChoices,
  choiceGroupProblems,
  choiceProblems,
  choicesFor,
  choicesWords,
  createServerBundles,
  type DeclaredChoice,
  declaredChoices,
  groupDefaults,
  type MergeChoice,
  REMOTE_API_PATH,
  readChoices,
  type ServerBundle,
  settleChoices,
  shownChoices,
  VERSION,
  validateServerBundles,
  webhookPayload,
  withDefaults,
} from '@crombolo/server'
import {
  changedBy,
  choicesBody,
  picksOf,
} from '../packages/backoffice-host/plugin/merge-choices-model.js'
import { choicesOf } from '../packages/cli/src/support/merge-choices.ts'
import { mergeWorkspaces } from '../packages/cli/src/support/workspace-commands.ts'
import { siteDeclaring, stubBundlePackage } from './support/bundles.ts'
import { dialectUnderTest } from './support/db.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const RELEASE: MergeChoice = {
  key: 'release',
  label: 'Release',
  options: [
    { key: 'now', label: 'Publish now' },
    { key: 'wait', label: 'Wait for the next release' },
  ],
  default: 'now',
}
const NOTIFY: MergeChoice = {
  key: 'notify',
  label: 'Tell subscribers',
  options: [
    { key: 'yes', label: 'Yes' },
    { key: 'no', label: 'No' },
  ],
  default: 'no',
}

const declared = (...choices: MergeChoice[]): DeclaredChoice[] =>
  declaredChoices([{ id: 'releases', mergeChoices: choices }])

describe('a choice as declared and answered (story 696)', () => {
  test('a declaration is checked: a key, a label, two options and a default among them', () => {
    expect(choiceProblems(undefined)).toEqual([])
    expect(choiceProblems([RELEASE, NOTIFY])).toEqual([])
    expect(choiceProblems('release')).toEqual(['mergeChoices is a list of choices'])
    const problems = choiceProblems([
      { key: 'Release', label: '', options: [{ key: 'now', label: 'Now' }], default: 'later' },
      { ...NOTIFY },
      { ...NOTIFY },
    ]).join('\n')
    expect(problems).toContain('lowercase letters')
    expect(problems).toContain('needs a label')
    expect(problems).toContain('two or more options')
    expect(problems).toContain('default is not one of its options')
    expect(problems).toContain('two choices are called "notify"')
  })

  test('its key is namespaced by its extension, and an answer is refused naming what is unknown', () => {
    const choices = declared(RELEASE)
    expect(choices.map((c) => c.key)).toEqual(['releases.release'])
    expect(readChoices(undefined, choices)).toEqual({})
    expect(readChoices({ 'releases.release': 'wait' }, choices)).toEqual({
      'releases.release': 'wait',
    })
    expect(() => readChoices({ 'releases.colour': 'red' }, choices)).toThrow(
      'There is no choice called "releases.colour".',
    )
    expect(() => readChoices({ 'releases.release': 'later' }, choices)).toThrow(
      '"later" is not an option of "releases.release"',
    )
    expect(() => readChoices(['wait'], choices)).toThrow(ChoiceRefused)
  })

  test('decision 2: an answer kept where it still holds, a default for the rest, a removed one dropped', () => {
    const then = declared(RELEASE, NOTIFY)
    const answers = { 'releases.release': 'wait', 'releases.notify': 'yes' }
    expect(settleChoices(then, answers)).toEqual([
      {
        key: 'releases.release',
        label: 'Release',
        option: 'wait',
        optionLabel: 'Wait for the next release',
        default: false,
      },
      {
        key: 'releases.notify',
        label: 'Tell subscribers',
        option: 'yes',
        optionLabel: 'Yes',
        default: false,
      },
    ])
    // The option given is gone, the choice it answered is removed, and a new one is asked.
    const now = declared(
      {
        ...RELEASE,
        options: [
          { key: 'now', label: 'Publish now' },
          { key: 'soon', label: 'Soon' },
        ],
      },
      {
        key: 'channel',
        label: 'Channel',
        options: [
          { key: 'web', label: 'Web' },
          { key: 'app', label: 'App' },
        ],
        default: 'web',
      },
    )
    const settled = settleChoices(now, answers)
    expect(settled.map((c) => [c.key, c.option, c.default])).toEqual([
      ['releases.release', 'now', true],
      ['releases.channel', 'web', true],
    ])
    expect(choicesWords(settled)).toBe('Release: Publish now (default); Channel: Web (default)')
    expect(shownChoices(now, answers).map((c) => c.byDefault)).toEqual([true, true])
  })

  test('a change from another site keeps what was chosen there, here and for a choice only there', () => {
    const carried = [
      {
        key: 'releases.release',
        label: 'Release',
        option: 'wait',
        optionLabel: 'Wait',
        default: false,
      },
      { key: 'deploys.target', label: 'Target', option: 'eu', optionLabel: 'EU', default: false },
    ]
    expect(settleChoices(declared(RELEASE), {}, carried).map((c) => [c.key, c.option])).toEqual([
      ['releases.release', 'wait'],
      ['deploys.target', 'eu'],
    ])
  })

  test('a webhook names the choices on the change a merge made', () => {
    const payload = webhookPayload(
      {
        alias: 'Crombolo.WorkspaceMerged',
        key: 'w',
        workspace: { key: 'w', name: 'Blog', owner: 'o', state: 'merged' },
        change: {
          key: 'c',
          name: 'Blog',
          choices: [
            {
              key: 'releases.release',
              label: 'Release',
              option: 'now',
              optionLabel: 'Publish now',
              default: true,
            },
          ],
        },
      } as never,
      'crombolo',
    )
    expect(payload).toMatchObject({
      Change: {
        Key: 'c',
        Choices: [
          {
            Key: 'releases.release',
            Label: 'Release',
            Option: 'now',
            OptionLabel: 'Publish now',
            Default: true,
          },
        ],
      },
    })
  })
})

describe('in the back office (story 696)', () => {
  test('each choice starts at what the request holds, else its default; nothing is sent when none is declared', () => {
    const shown = [
      { key: 'releases.release', default: 'now', option: 'wait' },
      { key: 'releases.notify', default: 'no' },
    ]
    expect(picksOf(shown)).toEqual({ 'releases.release': 'wait', 'releases.notify': 'no' })
    expect(choicesBody(shown, { 'releases.notify': 'yes' })).toEqual({
      choices: { 'releases.release': 'wait', 'releases.notify': 'yes' },
    })
    expect(choicesBody([], {})).toEqual({})
    expect(choicesBody(undefined, {})).toEqual({})
    expect(changedBy({ name: 'Ana' })).toBe('Changed by Ana')
  })
})

describe('a bundle declaring choices (story 696)', () => {
  const packagesFor = (bundles: readonly ServerBundle[]) =>
    bundles.map((b) =>
      stubBundlePackage(b.id, {
        field: { bundleType: 'extension', id: b.id, server: b.id, schemaVersion: 4 } as never,
      }),
    )
  const bundle = (id: string, mergeChoices?: unknown): ServerBundle =>
    ({ id, section: 'settings', capabilities: [], mergeChoices }) as ServerBundle

  test('one that cannot be taken is refused at mount, naming why', () => {
    const bad = [bundle('releases', [{ ...RELEASE, default: 'later' }])]
    expect(validateServerBundles(bad, packagesFor(bad), VERSION).join('\n')).toContain(
      'Bundle "releases" mergeChoices: choice "release"\'s default is not one of its options.',
    )
  })

  test('the choices of each bundle that is on, in install order, each namespaced', () => {
    const bundles = [
      bundle('releases', [RELEASE]),
      bundle('quiet'),
      bundle('off', [NOTIFY]),
      bundle('deploys', [NOTIFY]),
    ]
    const mounted = createServerBundles({
      bundles,
      packages: packagesFor(bundles),
      coreVersion: VERSION,
      pluginApiPath: '/umbraco/crombolo/api',
      host: {
        redirects: {},
        documents: { url: async () => undefined },
        log: { info: () => {}, warn: () => {}, error: () => {} },
        identityProviders: {},
      } as never,
      log: () => ({ info: () => {}, warn: () => {}, error: () => {} }),
      isOn: (id) => id !== 'off',
    })
    expect(mounted.mergeChoices().map((c) => c.key)).toEqual(['releases.release', 'deploys.notify'])
  })
})

const RELEASES_EXTENSION = `export function releases() {
  return {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    mergeChoices: [
      {
        key: 'release',
        label: 'Release',
        options: [{ key: 'now', label: 'Publish now' }, { key: 'wait', label: 'Wait for the next release' }],
        default: 'now',
      },
    ],
  }
}
`

describe('through an extension’s own process (story 696)', () => {
  test('its choices are known from what it registers, without calling it', async () => {
    const dir = siteDeclaring('merge-choices-extension', {
      '@acme/releases': {
        json: {
          exports: './index.js',
          crombolo: { id: 'releases', name: 'Releases', server: 'releases', permissions: {} },
        },
        files: { 'index.js': RELEASES_EXTENSION },
      },
    })
    const h = await signedInServer({
      config: {
        siteDir: dir,
        workspaces: true,
        extensions: { releases: { grant: [], timeoutMs: 5000 } },
      },
    })
    open.push(h)
    const listed = await h.json<{ choices: unknown[] }>(`${WORKSPACES}/choices`)
    expect(listed.choices).toEqual([
      {
        key: 'releases.release',
        label: 'Release',
        options: [
          { key: 'now', label: 'Publish now' },
          { key: 'wait', label: 'Wait for the next release' },
        ],
        default: 'now',
      },
    ])
  })
})

describe('at the command line (story 696)', () => {
  test('--choice is <choice>=<option>, repeatable', () => {
    expect(choicesOf(undefined)).toBeUndefined()
    expect(choicesOf(['releases.release=wait', 'releases.notify=yes'])).toEqual({
      'releases.release': 'wait',
      'releases.notify': 'yes',
    })
    expect(() => choicesOf(['releases.release'])).toThrow('<choice>=<option>')
  })

  test('a merge sends them, says what was chosen, and an unknown one is a usage error', async () => {
    const said: string[] = []
    const io = { say: (line = '') => said.push(line) } as never
    const sent: unknown[] = []
    const answering = (status: number, body: unknown) =>
      ({
        call: async (_method: string, _path: string, asked: unknown) => {
          sent.push(asked)
          return Response.json(body, { status })
        },
      }) as never
    const chosen = [
      {
        key: 'releases.release',
        label: 'Release',
        option: 'wait',
        optionLabel: 'Wait for the next release',
        default: false,
      },
    ]
    const merged = await mergeWorkspaces(
      io,
      answering(200, { changeId: 'c', choices: chosen }),
      ['k'],
      {
        yes: true,
        choice: ['releases.release=wait'],
      },
    )
    expect(sent[0]).toMatchObject({ choices: { 'releases.release': 'wait' } })
    expect(merged).toMatchObject({ merged: true, changeId: 'c', choices: chosen })
    expect(said).toContain('    Release  Wait for the next release')
    await expect(
      mergeWorkspaces(io, answering(400, { message: 'There is no choice called "x".' }), ['k'], {
        yes: true,
        choice: ['x=y'],
      }),
    ).rejects.toThrow('There is no choice called "x".')
  })
})

const type = (
  alias: string,
  name: string,
) => `import { pageType, textarea } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { body: { type: textarea, name: 'Body' } },
})
`

const LEGAL = `import { workflow } from '@crombolo/crombolo/schema'
import { policy } from '../../components/content-types/policy.type.ts'

export const legalReview = workflow({
  name: 'Legal',
  appliesTo: { contentTypes: [policy] },
  publishersMaySkip: false,
  stages: [{ alias: 'legal', name: 'Legal stage', approvers: ['legal'], sendBack: 'editor' }],
})
`

interface Shown {
  key: string
  state: string
  can: { choose?: boolean }
  choices?: Array<{ key: string; option: string; byDefault: boolean }>
  choicesChangedBy?: { name: string } | null
  changeKey: string | null
}

const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

async function site() {
  let choices: MergeChoice[] = [RELEASE, NOTIFY]
  const releases = {
    id: 'releases',
    section: 'settings',
    capabilities: [],
    get mergeChoices() {
      return choices
    },
  } as unknown as ServerBundle
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = siteDeclaring('merge-choices', {
    'releases-bundle': {
      json: { crombolo: { id: 'releases', server: 'releases', permissions: {} } },
    },
  })
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/policy.type.ts': type('policy', 'Policy'),
    'components/content-types/policy.tsx': 'export default () => <main />\n',
    'components/content-types/note.type.ts': type('note', 'Note'),
    'components/content-types/note.tsx': 'export default () => <main />\n',
    'components/workflows/legalReview.ts': LEGAL,
  })
  const admin = await signedInServer({
    server: { asBefore669: true },
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      workspaces: true,
      bundles: [releases],
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 16 * 1024 ** 2,
        access: 'all',
      },
    },
  })
  open.push(admin)
  const db = admin.server.db
  const groups = new UserGroupRepository(db)
  const writer = (await groups.byAlias('writer')) as NonNullable<
    Awaited<ReturnType<typeof groups.byAlias>>
  >
  for (const alias of ['legal', 'brand'])
    expect(
      await groups.save({
        ...writer,
        key: crypto.randomUUID(),
        alias,
        name: alias,
        sections: [...writer.sections, 'approvals'],
      }),
    ).toBe('saved')
  const people = {
    editor: await signInAsGroup(admin, 'editor'),
    legal: await signInAsGroup(admin, 'legal'),
    brand: await signInAsGroup(admin, 'brand'),
  }
  open.push(people.editor, people.legal, people.brand)
  const call = (who: Harness, method: string, path: string, body?: unknown, workspace?: string) =>
    who.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const values = (text: string) => [{ alias: 'body', culture: null, segment: null, value: text }]
  const types = new ContentTypeRepository(db)
  const page = async (typeAlias: string, name: string) => {
    const made = await ok(
      await call(admin, 'POST', `${V1}/document`, {
        documentType: { id: (await types.byAlias(typeAlias))?.key },
        template: null,
        parent: null,
        values: values(`${name} first`),
        variants: [{ culture: null, segment: null, name }],
      }),
      201,
    )
    return made.headers.get('umb-generated-resource') as string
  }
  /** The editor's workspace with the page changed, and published there where asked. */
  const workspace = async (name: string, key: string, publish = false) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const ws = ((await made.json()) as { key: string }).key
    await ok(
      await call(
        people.editor,
        'PUT',
        `${V1}/document/${key}`,
        {
          template: null,
          values: values(`${name} changed`),
          variants: [{ culture: null, segment: null, name }],
        },
        ws,
      ),
    )
    if (publish)
      await ok(
        await call(
          people.editor,
          'PUT',
          `${V1}/document/${key}/publish`,
          { publishSchedules: [{ culture: null }] },
          ws,
        ),
      )
    return ws
  }
  /** The editor's workspace with a new page made and published in it. */
  const fresh = async (name: string, typeAlias: string, pageName: string) => {
    const made = await ok(await call(people.editor, 'POST', WORKSPACES, { name }), 201)
    const ws = ((await made.json()) as { key: string }).key
    const done = await ok(
      await call(
        people.editor,
        'POST',
        `${V1}/document`,
        {
          documentType: { id: (await types.byAlias(typeAlias))?.key },
          template: null,
          parent: null,
          values: values(pageName),
          variants: [{ culture: null, segment: null, name: pageName }],
        },
        ws,
      ),
      201,
    )
    await ok(
      await call(
        people.editor,
        'PUT',
        `${V1}/document/${done.headers.get('umb-generated-resource')}/publish`,
        { publishSchedules: [{ culture: null }] },
        ws,
      ),
    )
    return ws
  }
  const findings = async (key: string) =>
    (
      await people.editor.json<{ findings: Array<{ id: string }> }>(`${WORKSPACES}/${key}/merge`)
    ).findings.map((f) => f.id)
  const remote = (by: Harness, method: string, path: string, body?: unknown) =>
    admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/${path}`, {
        method,
        headers: { 'content-type': 'application/json', cookie: by.cookie() },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    )
  const audits = async (action: string) =>
    (
      await db.q
        .selectFrom('audit_entry')
        .select(['detail', 'user_name'])
        .where('action', '=', action)
        .execute()
    ).map((a) => ({ detail: String(a.detail), by: a.user_name }))
  const merged = async (changeKey: string) =>
    (await new ChangeRepository(db).list(0, 500)).items.find((c) => c.key === changeKey)?.choices
  return {
    admin,
    db: db as Db,
    people,
    call,
    ok,
    page,
    workspace,
    fresh,
    findings,
    remote,
    audits,
    merged,
    declare: (next: MergeChoice[]) => {
      choices = next
    },
  }
}

describe(`an extension's choice on a merge (${dialectUnderTest}, story 696)`, () => {
  test('a merge asks it, refuses what is unknown, and records it on the change and everywhere it is read', async () => {
    const s = await site()
    const listed = await s.people.editor.json<{ choices: Array<{ key: string; default: string }> }>(
      `${WORKSPACES}/choices`,
    )
    expect(listed.choices).toEqual([
      expect.objectContaining({ key: 'releases.release', label: 'Release', default: 'now' }),
      expect.objectContaining({ key: 'releases.notify', label: 'Tell subscribers', default: 'no' }),
    ])
    const note = await s.page('note', 'Blog')
    const ws = await s.workspace('Blog titles', note)
    const plan = await s.people.editor.json<{ choices?: unknown[] }>(`${WORKSPACES}/${ws}/merge`)
    expect(plan.choices).toHaveLength(2)
    const accept = await s.findings(ws)
    const unknown = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/merge`, {
      accept,
      choices: { 'releases.colour': 'red' },
    })
    expect(unknown.status).toBe(400)
    expect(((await unknown.json()) as { message: string }).message).toContain('"releases.colour"')
    const badOption = await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/merge`, {
      accept,
      choices: { 'releases.release': 'later' },
    })
    expect(badOption.status).toBe(400)
    expect(((await badOption.json()) as { message: string }).message).toContain('"later"')

    const done = (await (
      await s.ok(
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/merge`, {
          accept,
          choices: { 'releases.release': 'wait' },
        }),
      )
    ).json()) as { changeId: string; choices: unknown[] }
    const recorded = [
      {
        key: 'releases.release',
        label: 'Release',
        option: 'wait',
        optionLabel: 'Wait for the next release',
        default: false,
      },
      {
        key: 'releases.notify',
        label: 'Tell subscribers',
        option: 'no',
        optionLabel: 'No',
        default: true,
      },
    ]
    expect(done.choices).toEqual(recorded)
    const change = await new ChangeRepository(s.db).byId(done.changeId)
    expect(change?.choices).toEqual(recorded)
    // The Management API's change, and the remote protocol's listing.
    const read = await s.admin.json<{ choices?: unknown }>(
      `${BACKOFFICE}/crombolo/api/changes/${done.changeId}`,
    )
    expect(read.choices).toEqual(recorded)
    const listing = (await (await s.ok(await s.remote(s.admin, 'GET', 'changes'))).json()) as {
      items: Array<{ id: string; choices?: unknown }>
    }
    expect(listing.items.find((c) => c.id === done.changeId)?.choices).toEqual(recorded)
    // Its event, as the webhook is sent from it.
    const events = (
      await s.db.q
        .selectFrom('content_event')
        .select('facts')
        .where('entity_type', '=', 'Workspace')
        .execute()
    ).map(
      (e) =>
        (
          JSON.parse(String(e.facts)) as {
            webhook: { alias: string; change?: { choices?: unknown } }
          }
        ).webhook,
    )
    expect(events.find((e) => e.alias === 'Crombolo.WorkspaceMerged')?.change?.choices).toEqual(
      recorded,
    )
    // The audit log's merge entry names them.
    expect((await s.audits('Merge'))[0]?.detail).toContain(
      'Release: Wait for the next release; Tell subscribers: No (default)',
    )
  })

  test('sent for approval, its sender and an approver at its stage change it, and the last approval merges with it', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const ws = await s.workspace('Spring launch', terms, true)
    const send = (body: Record<string, unknown>) =>
      s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/send`, {
        accept: [],
        ...body,
      })
    const accept = await s.findings(ws)
    expect(
      (
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/send`, {
          accept,
          check: true,
          choices: { 'releases.x': 'y' },
        })
      ).status,
    ).toBe(400)
    const checked = (await (await s.ok(await send({ accept, check: true }))).json()) as {
      choices?: unknown[]
    }
    expect(checked.choices).toHaveLength(2)
    const sent = (await (
      await s.ok(await send({ accept, choices: { 'releases.release': 'wait' } }), 201)
    ).json()) as Shown
    expect(sent.choices?.map((c) => [c.key, c.option, c.byDefault])).toEqual([
      ['releases.release', 'wait', false],
      ['releases.notify', 'no', true],
    ])
    expect(sent.choicesChangedBy).toBeNull()
    expect(sent.can.choose).toBe(true)

    // Its sender changes one.
    const bySender = (await (
      await s.ok(
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/choices`, {
          choices: { 'releases.notify': 'yes' },
        }),
      )
    ).json()) as Shown
    expect(bySender.choicesChangedBy?.name).toBe('editor@example.com')
    // An approver at its stage changes another, in the Inbox; one who decides none of it may not.
    const inbox = (who: Harness, choices: Record<string, string>) =>
      s.call(who, 'POST', `${BACKOFFICE}/crombolo/api/approvals/workspace/${sent.key}/choices`, {
        choices,
      })
    const refused = await inbox(s.people.brand, { 'releases.release': 'now' })
    expect(refused.status).toBe(403)
    const byApprover = (await (
      await s.ok(await inbox(s.people.legal, { 'releases.release': 'now' }))
    ).json()) as Shown
    expect(byApprover.choicesChangedBy?.name).toBe('legal@example.com')
    expect(byApprover.choices?.map((c) => c.option)).toEqual(['now', 'yes'])
    expect((await inbox(s.people.legal, { 'releases.release': 'soon' })).status).toBe(400)
    // The remote protocol's, as the command line's `approvals choose` sends it.
    await s.ok(
      await s.remote(s.people.legal, 'POST', 'approvals/workspaces/Spring%20launch/choose', {
        choices: { 'releases.release': 'now' },
      }),
    )
    expect((await s.audits('Changed choices')).map((a) => a.by)).toEqual([
      'editor@example.com',
      'legal@example.com',
      'legal@example.com',
    ])

    // The last approval merges it with what was chosen.
    const decided = (await (
      await s.ok(
        await s.remote(s.people.legal, 'POST', 'approvals/workspaces/Spring%20launch/approve', {}),
      )
    ).json()) as Shown
    expect(decided.state).toBe('merged')
    expect(
      (await s.merged(decided.changeKey as string))?.map((c) => [c.key, c.option, c.default]),
    ).toEqual([
      ['releases.release', 'now', false],
      ['releases.notify', 'yes', false],
    ])
    expect((await s.audits('Merged on approval'))[0]?.detail).toContain(
      'Release: Publish now; Tell subscribers: Yes',
    )
  })

  test('decision 2: a choice changed while it waits is settled at the merge, which never waits on it', async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const ws = await s.workspace('Autumn', terms, true)
    const accept = await s.findings(ws)
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/send`, {
        accept,
        choices: { 'releases.release': 'wait', 'releases.notify': 'yes' },
      }),
      201,
    )
    // The extension drops "wait", removes "notify" and asks something new.
    s.declare([
      {
        ...RELEASE,
        options: [
          { key: 'now', label: 'Publish now' },
          { key: 'soon', label: 'Soon' },
        ],
      },
      {
        key: 'channel',
        label: 'Channel',
        options: [
          { key: 'web', label: 'Web' },
          { key: 'app', label: 'App' },
        ],
        default: 'web',
      },
    ])
    const waiting = await s.people.editor.json<{ request: Shown }>(`${WORKSPACES}/${ws}/request`)
    expect(waiting.request.choices?.map((c) => [c.key, c.option, c.byDefault])).toEqual([
      ['releases.release', 'now', true],
      ['releases.channel', 'web', true],
    ])
    const decided = (await (
      await s.ok(await s.remote(s.people.legal, 'POST', 'approvals/workspaces/Autumn/approve', {}))
    ).json()) as Shown
    expect(decided.state).toBe('merged')
    expect(
      (await s.merged(decided.changeKey as string))?.map((c) => [c.key, c.option, c.default]),
    ).toEqual([
      ['releases.release', 'now', true],
      ['releases.channel', 'web', true],
    ])
  })

  test("an administrator's merge without approval records them too", async () => {
    const s = await site()
    const terms = await s.page('policy', 'Terms')
    const ws = await s.workspace('Recall', terms, true)
    const done = (await (
      await s.ok(
        await s.call(s.admin, 'POST', `${WORKSPACES}/${ws}/without-approval`, {
          reason: 'A product recall',
          accept: await s.findings(ws),
          choices: { 'releases.release': 'wait' },
        }),
      )
    ).json()) as { request: Shown; choices?: Array<{ option: string; default: boolean }> }
    expect(done.choices?.map((c) => [c.option, c.default])).toEqual([
      ['wait', false],
      ['no', true],
    ])
    expect((await s.merged(done.request.changeKey as string))?.map((c) => c.option)).toEqual([
      'wait',
      'no',
    ])
    expect((await s.audits('Merged without approval'))[0]?.detail).toContain(
      'Release: Wait for the next release; Tell subscribers: No (default)',
    )
  })

  test('a change taken to another site carries what was chosen, and its merge there keeps it (story 695)', async () => {
    const s = await site()
    const ws = await s.fresh('Summer', 'policy', 'Terms')
    await s.ok(
      await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/send`, {
        accept: await s.findings(ws),
        choices: { 'releases.release': 'wait' },
      }),
      201,
    )
    const decided = (await (
      await s.ok(await s.remote(s.people.legal, 'POST', 'approvals/workspaces/Summer/approve', {}))
    ).json()) as Shown
    const run = String(
      (
        await s.db.q
          .selectFrom('content_transfer_run')
          .select('id')
          .where('change_key', '=', decided.changeKey as string)
          .executeTakeFirstOrThrow()
      ).id,
    )
    const taken = await s.ok(await s.remote(s.admin, 'GET', `changes/${run}/bundle`))
    const bytes = new Uint8Array(await taken.arrayBuffer())
    const sha = taken.headers.get('crombolo-sha256') as string
    for (const h of [s.admin, ...Object.values(s.people)]) open.splice(open.indexOf(h), 1)
    await s.admin.db.close()

    const there = await site()
    there.declare([NOTIFY])
    const put = await there.admin.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/changes`, {
        method: 'PUT',
        body: bytes as Uint8Array<ArrayBuffer>,
        headers: {
          cookie: there.admin.cookie(),
          'crombolo-sha256': sha,
          'content-type': 'application/gzip',
        },
      }),
    )
    expect(put.status, await put.clone().text()).toBe(200)
    const outcome = (await put.json()) as { workspace?: string }
    expect(outcome.workspace).toBeTruthy()
    const approved = (await (
      await there.ok(
        await there.remote(
          there.people.legal,
          'POST',
          `approvals/workspaces/${outcome.workspace}/approve`,
          {},
        ),
      )
    ).json()) as Shown
    expect(approved.state).toBe('merged')
    // Its own choice takes its default here; the one chosen there is kept as it was.
    expect(
      (await there.merged(approved.changeKey as string))?.map((c) => [c.key, c.option, c.default]),
    ).toEqual([
      ['releases.notify', 'no', true],
      ['releases.release', 'wait', false],
    ])
  })

  test('with no choice declared, merge and send are as they were', async () => {
    const s = await site()
    s.declare([])
    expect(
      (await s.people.editor.json<{ choices: unknown[] }>(`${WORKSPACES}/choices`)).choices,
    ).toEqual([])
    const note = await s.page('note', 'Plain')
    const ws = await s.workspace('Plain', note)
    const plan = await s.people.editor.json<Record<string, unknown>>(`${WORKSPACES}/${ws}/merge`)
    expect('choices' in plan).toBe(false)
    const done = (await (
      await s.ok(
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/merge`, {
          accept: await s.findings(ws),
        }),
      )
    ).json()) as Record<string, unknown>
    expect('choices' in done).toBe(false)
    expect(
      (await new ChangeRepository(s.db).byId(done.changeId as string))?.choices,
    ).toBeUndefined()
    const terms = await s.page('policy', 'Terms')
    const sentWs = await s.workspace('Sent', terms, true)
    const sent = (await (
      await s.ok(
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${sentWs}/send`, {
          accept: await s.findings(sentWs),
        }),
        201,
      )
    ).json()) as Record<string, unknown> & Shown
    expect('choices' in sent).toBe(false)
    expect('choose' in sent.can).toBe(false)
  })
})

const BY_GROUP: MergeChoice = { ...RELEASE, defaults: { writer: 'now', editor: 'wait' } }

describe('a default for each user group (story 704)', () => {
  test('an option in defaults must be one of the choice’s own', () => {
    expect(choiceProblems([BY_GROUP])).toEqual([])
    expect(choiceProblems([{ ...RELEASE, defaults: { editor: 'later' } }])).toEqual([
      'choice "release"\'s default for "editor", "later", is not one of its options',
    ])
    expect(choiceProblems([{ ...RELEASE, defaults: ['wait'] }])).toEqual([
      'choice "release"\'s defaults map user group aliases to its options',
    ])
  })

  test('a group the site does not have is named', () => {
    expect(choiceGroupProblems(declared(BY_GROUP), ['admin', 'Editor', 'writer'])).toEqual([])
    expect(choiceGroupProblems(declared(BY_GROUP), ['editor'])).toEqual([
      'Merge choice "releases.release" gives a default for "writer", which is not a user group: it is skipped.',
    ])
  })

  test('whoever merges gets the first of their groups listed, otherwise the default', () => {
    const choices = declared(BY_GROUP, NOTIFY)
    expect(groupDefaults(choices, ['editor', 'writer'])).toEqual({ 'releases.release': 'now' })
    expect(groupDefaults(choices, ['Editor'])).toEqual({ 'releases.release': 'wait' })
    // A group the site does not have is skipped: the next listed, else the default.
    const missing = declared({ ...RELEASE, defaults: { gone: 'wait', editor: 'now' } })
    expect(groupDefaults(missing, ['editor'])).toEqual({ 'releases.release': 'now' })
    expect(
      choicesFor(declared({ ...RELEASE, defaults: { gone: 'wait' } }), ['editor'])[0]?.default,
    ).toBe('now')
    expect(choicesFor(choices, ['editor']).map((c) => c.default)).toEqual(['wait', 'no'])
    expect(choicesFor(choices, ['admin']).map((c) => c.default)).toEqual(['now', 'no'])
    expect(settleChoices(choicesFor(choices, ['editor']), {})[0]).toEqual(
      expect.objectContaining({ option: 'wait', default: true }),
    )
    // A default given for an option since removed is not taken.
    expect(withDefaults(declared(RELEASE), { 'releases.release': 'later' })[0]?.default).toBe('now')
  })

  test('a request keeps its sender’s defaults when its choices change', () => {
    const held = { answers: {}, changedBy: null, defaults: { 'releases.release': 'wait' } }
    expect(changedChoices(held, { 'releases.notify': 'yes' }, { key: 'k', name: 'n' })).toEqual({
      answers: { 'releases.notify': 'yes' },
      changedBy: { key: 'k', name: 'n' },
      defaults: { 'releases.release': 'wait' },
    })
  })
})

describe(`a default for each user group on a merge (${dialectUnderTest}, story 704)`, () => {
  test('each group sees its own default, and a merge that leaves it out records it', async () => {
    const s = await site()
    s.declare([{ ...RELEASE, defaults: { editor: 'wait' } }, NOTIFY])
    const defaults = async (who: Harness) =>
      (
        await who.json<{ choices: Array<{ default: string }> }>(`${WORKSPACES}/choices`)
      ).choices.map((c) => c.default)
    expect(await defaults(s.people.editor)).toEqual(['wait', 'no'])
    expect(await defaults(s.admin)).toEqual(['now', 'no'])
    const note = await s.page('note', 'Blog')
    const ws = await s.workspace('Blog titles', note)
    const plan = await s.people.editor.json<{ choices: Array<{ default: string }> }>(
      `${WORKSPACES}/${ws}/merge`,
    )
    expect(plan.choices.map((c) => c.default)).toEqual(['wait', 'no'])
    const done = (await (
      await s.ok(
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/merge`, {
          accept: await s.findings(ws),
        }),
      )
    ).json()) as { changeId: string }
    expect(
      (await new ChangeRepository(s.db).byId(done.changeId))?.choices?.map((c) => [
        c.key,
        c.option,
        c.default,
      ]),
    ).toEqual([
      ['releases.release', 'wait', true],
      ['releases.notify', 'no', true],
    ])
  })

  test('decision 1: a sent workspace takes its sender’s default, whoever approves it last', async () => {
    const s = await site()
    s.declare([{ ...RELEASE, defaults: { editor: 'wait' } }, NOTIFY])
    const terms = await s.page('policy', 'Terms')
    const ws = await s.workspace('Spring launch', terms, true)
    const accept = await s.findings(ws)
    const checked = (await (
      await s.ok(
        await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/send`, { accept, check: true }),
      )
    ).json()) as { choices: Array<{ default: string }> }
    expect(checked.choices.map((c) => c.default)).toEqual(['wait', 'no'])
    const sent = (await (
      await s.ok(await s.call(s.people.editor, 'POST', `${WORKSPACES}/${ws}/send`, { accept }), 201)
    ).json()) as Shown
    expect(sent.choices?.map((c) => [c.option, c.byDefault])).toEqual([
      ['wait', true],
      ['no', true],
    ])
    // The approver, whose groups give no default, sees the sender's.
    const shown = await s.people.legal.json<{ request: Shown }>(`${WORKSPACES}/${ws}/request`)
    expect(shown.request.choices?.map((c) => c.option)).toEqual(['wait', 'no'])
    const decided = (await (
      await s.ok(
        await s.remote(s.people.legal, 'POST', 'approvals/workspaces/Spring%20launch/approve', {}),
      )
    ).json()) as Shown
    expect(decided.state).toBe('merged')
    expect(
      (await s.merged(decided.changeKey as string))?.map((c) => [c.key, c.option, c.default]),
    ).toEqual([
      ['releases.release', 'wait', true],
      ['releases.notify', 'no', true],
    ])
  })
})
