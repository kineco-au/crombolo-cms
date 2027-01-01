/**
 * Story 103: a content import's conflicts are answered, and the import run,
 * from the Upgrades and imports dashboard; the answers are those `--resolve` would give.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  answersByNode,
  ContentTypeRepository,
  DocumentRepository,
  type NodeRow,
  TransferAnswerRepository,
  WorkspaceRepository,
} from '@crombolo/data'
import { answerProblems, checkBundleContent, VERSION } from '@crombolo/server'
import {
  type ContentSet,
  choicesFor,
  exportBundle,
  newSeal,
  parseResolveFlags,
  resolutionsFor,
  writeBundle,
  writeBundlePackage,
  writeResolutions,
} from '@crombolo/transfer'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'
import { importPublished } from './support/import-published.ts'
import { publishedAsMade } from './support/in-main.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

const PAGE_TYPE = `import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const contentPage = pageType({
  name: 'Page',
  allowAtRoot: true,
  properties: {
    title: { type: textstring, name: 'Title' },
    summary: { type: textarea, name: 'Summary' },
  },
})
`

const API = `${BACKOFFICE}/crombolo/api`

const open: Harness[] = []
const dirs: string[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

interface Report {
  mayImport?: boolean
  transfers?: Array<{
    bundleId: string
    label: string
    answers: Array<{ nodeKey: string; handle: string; resolution: string }>
  }>
  findings: Array<{
    source: string
    scope: string
    code: string
    status: string
    subjectKey: string
    propertyAlias: string | null
    choices?: Array<{ handle: string; resolution: string }>
  }>
}

/** A page imported, then changed here, and a bundle package of it with both of its values changed too. */
async function conflicted(sealedWith?: string) {
  const root = mkdtempSync(join(process.cwd(), 'output', 'transfer-dashboard-'))
  dirs.push(root)
  writeFiles(root, {
    'schema/schema.ts': SCHEMA_TS,
    'components/content-types/contentPage.type.ts': PAGE_TYPE,
    'components/content-types/contentPage.tsx': 'export default () => <main />\n',
  })
  const h = await signedInServer({
    eachPublished: true,
    config: { schemaDir: join(root, 'schema'), componentsDir: join(root, 'components') },
  })
  open.push(h)
  const typeKey = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))
    ?.key as string
  const created = await h.post(`${V1}/document`, {
    documentType: { id: typeKey },
    template: null,
    parent: null,
    values: [
      { alias: 'title', culture: null, segment: null, value: 'First title' },
      { alias: 'summary', culture: null, segment: null, value: 'First summary' },
    ],
    variants: [{ culture: null, segment: null, name: 'Page' }],
  })
  expect(created.status).toBe(201)
  const key = created.headers.get('umb-generated-resource') as string
  const node = (await new DocumentRepository(h.server.db).nodes.byKey(key)) as NodeRow
  const { set } = await exportBundle(h.server.db, {
    roots: [node],
    asGiven: [key],
    descendants: true,
    snapshot: 'drafts',
    blueprints: false,
    withBlobs: false,
    siteName: 'Source',
    nodeId: 'source',
  })
  const changed: ContentSet = {
    ...set,
    nodes: set.nodes.map((n) => ({
      ...n,
      values: n.values.map((v) => ({
        ...v,
        value: v.property === 'title' ? 'Bundle title' : 'Bundle summary',
      })),
    })),
  }
  const info = {
    name: 'campaign',
    version: '1.0.0',
    id: 'campaign',
    label: 'Campaign',
    peerRange: `^${VERSION}`,
    bundleType: 'site' as const,
  }
  const written = (name: string, content: ContentSet, sealed?: string) => {
    const at = join(root, name)
    const payload = writeBundle(content, undefined, [], {
      seal: sealed ? newSeal(sealed, { n: 2 ** 10, r: 8, p: 1 }) : undefined,
    })
    for (const file of writeBundlePackage(payload, { ...info, private: true })) {
      mkdirSync(join(at, file.path, '..'), { recursive: true })
      writeFileSync(join(at, file.path), file.bytes ?? (file.text as string))
    }
    return at
  }
  await importPublished(h, {
    bundle: written('first', { ...set, manifest: { ...set.manifest, id: crypto.randomUUID() } }),
    backupTaken: true,
  })
  const edited = await h.put(`${V1}/document/${key}`, {
    template: null,
    values: [
      { alias: 'title', culture: null, segment: null, value: 'Local title' },
      { alias: 'summary', culture: null, segment: null, value: 'Local summary' },
    ],
    variants: [{ culture: null, segment: null, name: 'Page' }],
  })
  expect(edited.status, await edited.clone().text()).toBe(200)
  const dir = written('bundle', changed, sealedWith)
  // The check the CLI runs, which is what puts the import on the dashboard.
  const checked = await checkBundleContent(h.server.db, h.server.config, { bundle: dir })
  expect(checked.check.outstanding).toHaveLength(sealedWith ? 1 : 2)
  const bundleId = set.manifest.id
  const act = (verb: string, body: unknown = {}, client = h) =>
    client.post(`${API}/transfers/${bundleId}/${verb}`, body)
  const report = async (client = h) => client.json<Report>(`${API}/change-report`)
  const value = async (alias: string) =>
    (
      await new DocumentRepository(h.server.db, {
        nodeState: { version: '1.0.0', revision: '0' },
      }).byKey(key)
    )?.values.find((v) => v.alias === alias)?.value
  /** Publishes the workspace an import went into. */
  const publishes = async (imported: Response) => {
    const { workspace } = (await imported.json()) as { workspace: { key: string } }
    await publishedAsMade(h, workspace.key)
  }
  return { h, key, dir, bundleId, act, report, value, publishes }
}

describe('the answers a finding offers', () => {
  test('a differing property offers both versions, and leaving the item out', () => {
    expect(choicesFor({ code: 'local-edit', propertyAlias: 'title', culture: 'da-DK' })).toEqual([
      { handle: 'title@da-DK', resolution: 'take-bundle' },
      { handle: 'title@da-DK', resolution: 'keep-local' },
      { handle: '*', resolution: 'skip' },
    ])
  })

  test('every finding a person answers offers something, in step with the advice', () => {
    for (const code of [
      'local-edit',
      'missing-blob',
      'name-collision',
      'unresolved-reference',
      'person-conflict',
    ]) {
      expect(resolutionsFor(code).length, code).toBeGreaterThan(0)
      expect(
        choicesFor({ code, propertyAlias: 'title', culture: null }).length,
        code,
      ).toBeGreaterThan(0)
    }
    // Answered by deploying something, not by choosing.
    expect(
      choicesFor({ code: 'missing-content-type', propertyAlias: null, culture: null }),
    ).toEqual([])
  })

  test('an answer is checked before it is kept', () => {
    const nodeKey = '6f1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d'
    expect(answerProblems({ nodeKey, handle: 'title', resolution: 'keep-local' })).toEqual([])
    expect(answerProblems({ nodeKey, handle: 'title@en-US', resolution: null })).toEqual([])
    expect(
      answerProblems({ nodeKey: 'x', handle: 'title', resolution: 'keep-local' }),
    ).toHaveLength(1)
    expect(answerProblems({ nodeKey, handle: 'a b', resolution: 'keep-local' })).toHaveLength(1)
    expect(answerProblems({ nodeKey, handle: 'title', resolution: 'maybe' })).toHaveLength(1)
    expect(answerProblems({ nodeKey, handle: 'title', resolution: 'skip' })).toHaveLength(1)
  })

  test('stored answers come back by node, as resolutions.json holds them', () => {
    expect(
      answersByNode([
        { nodeKey: 'a', handle: '*', resolution: 'take-bundle' },
        { nodeKey: 'a', handle: 'title', resolution: 'keep-local' },
        { nodeKey: 'b', handle: '*', resolution: 'skip' },
      ]),
    ).toEqual({ a: { '*': 'take-bundle', title: 'keep-local' }, b: { '*': 'skip' } })
  })
})

describe(`answering and importing from the dashboard (${dialectUnderTest})`, () => {
  test('the dashboard lists the pending import, and offers each finding its answers', async () => {
    const { report, bundleId, key } = await conflicted()
    const read = await report()
    expect(read.mayImport).toBe(true)
    expect(read.transfers?.map((t) => [t.bundleId, t.label])).toEqual([[bundleId, 'Campaign']])
    const offered = read.findings.filter((f) => f.scope === bundleId && f.status === 'open')
    expect(offered.map((f) => f.propertyAlias).sort()).toEqual(['summary', 'title'])
    expect(offered.find((f) => f.propertyAlias === 'title')?.choices).toEqual([
      { handle: 'title', resolution: 'take-bundle' },
      { handle: 'title', resolution: 'keep-local' },
      { handle: '*', resolution: 'skip' },
    ])
    expect(offered[0]?.subjectKey).toBe(key)
  })

  test('answers are recorded and re-checked; the import waits until none is outstanding', async () => {
    const { act, key, value } = await conflicted()
    const first = await act('answer', { nodeKey: key, handle: 'title', resolution: 'keep-local' })
    expect(first.status).toBe(200)
    expect(await first.json()).toMatchObject({ ok: true, outstanding: 1 })

    const early = await act('import', { backupTaken: true })
    expect(early.status).toBe(409)
    expect(await value('summary')).toBe('Local summary')

    const second = await act('answer', {
      nodeKey: key,
      handle: 'summary',
      resolution: 'take-bundle',
    })
    expect(await second.json()).toMatchObject({ ok: true, outstanding: 0 })
  })

  test('the answers download as the file the command line would have saved', async () => {
    const { h, act, key, bundleId, dir } = await conflicted()
    await act('answer', { nodeKey: key, handle: 'title', resolution: 'keep-local' })
    await act('answer', { nodeKey: key, handle: 'summary', resolution: 'take-bundle' })
    const downloaded = await h.call(`${API}/transfers/${bundleId}/resolutions`)
    expect(downloaded.status).toBe(200)
    expect(downloaded.headers.get('content-disposition')).toContain('resolutions.json')

    // What `content check --resolve … --save` writes for the same choices.
    const flags = parseResolveFlags([`${key}/title=keep-local`, `${key}/summary=take-bundle`])
    const viaFlags = await checkBundleContent(h.server.db, h.server.config, {
      bundle: dir,
      resolutions: flags.byNode,
    })
    expect(await downloaded.text()).toBe(
      writeResolutions({
        bundleId,
        under: null,
        all: viaFlags.decisions.all,
        byNode: viaFlags.decisions.byNode,
      }),
    )
  })

  test('the import runs from the dashboard, writes the chosen values, and clears what was pending', async () => {
    const { h, act, key, value, report, bundleId, publishes } = await conflicted()
    await act('answer', { nodeKey: key, handle: 'title', resolution: 'keep-local' })
    await act('answer', { nodeKey: key, handle: 'summary', resolution: 'take-bundle' })

    let imported: Response
    if (dialectUnderTest === 'postgres') {
      // Neither pg_dump nor Docker to take a backup with, so a person has to confirm one was taken.
      const path = process.env.PATH
      process.env.PATH = join(mkdtempSync(join(tmpdir(), 'no-tools-')), 'nothing-here')
      try {
        imported = await act('import')
      } finally {
        process.env.PATH = path
      }
      expect(imported.status).toBe(409)
      expect(await imported.json()).toMatchObject({ needsBackup: true })
      imported = await act('import', { backupTaken: true })
    } else imported = await act('import')
    expect(imported.status).toBe(200)
    expect(await value('summary')).toBe('Local summary')
    await publishes(imported)
    expect(await value('title')).toBe('Local title')
    expect(await value('summary')).toBe('Bundle summary')
    expect((await report()).transfers).toEqual([])
    expect(await new TransferAnswerRepository(h.server.db).answers(bundleId)).toEqual([])
  })

  test('leaving the item out answers every one of its findings', async () => {
    const { act, key, value } = await conflicted()
    const answered = await act('answer', { nodeKey: key, handle: '*', resolution: 'skip' })
    expect(await answered.json()).toMatchObject({ outstanding: 0 })
    const imported = await act('import', { backupTaken: true })
    expect(imported.status).toBe(200)
    expect(await imported.json()).toMatchObject({ staged: true, workspace: null })
    expect(await value('title')).toBe('Local title')
  })

  test('an answer can be taken back', async () => {
    const { act, key, report } = await conflicted()
    await act('answer', { nodeKey: key, handle: 'title', resolution: 'keep-local' })
    const cleared = await act('answer', { nodeKey: key, handle: 'title', resolution: null })
    expect(await cleared.json()).toMatchObject({ outstanding: 2 })
    expect((await report()).transfers?.[0]?.answers).toEqual([])
  })

  test('a malformed answer is refused, and an unknown bundle is not found', async () => {
    const { h, act, key } = await conflicted()
    expect(
      (await act('answer', { nodeKey: key, handle: 'title', resolution: 'skip' })).status,
    ).toBe(400)
    expect((await h.post(`${API}/transfers/not-a-bundle/check`, {})).status).toBe(404)
  })

  // Installing bundles is part of Settings (story 238), so it is Settings that
  // decides; a group without it sees neither the findings nor the answers.
  test('only those who may install bundles see the answers or can act', async () => {
    const { h, act, key, report } = await conflicted()
    const groups = await h.post(`${V1}/user-group`, {
      name: 'Content only',
      alias: 'contentOnly',
      sections: ['Umb.Section.Content'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: true,
      documentStartNode: null,
      mediaRootAccess: true,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [],
      permissions: [],
    })
    expect(groups.status).toBe(201)
    const settings = await signInAsGroup(h, 'contentOnly')
    const seen = await report(settings)
    expect(seen.mayImport).toBeUndefined()
    expect(seen.findings).toBeUndefined()
    expect(
      (await act('answer', { nodeKey: key, handle: 'title', resolution: 'keep-local' }, settings))
        .status,
    ).toBe(403)
    expect((await act('import', { backupTaken: true }, settings)).status).toBe(403)
  })
})

describe(`an encrypted import from the dashboard (${dialectUnderTest})`, () => {
  test('waits for the passphrase, refuses a wrong one, and is answered and imported with it', async () => {
    const PASS = 'a passphrase for the dashboard'
    const { act, report, value, publishes } = await conflicted(PASS)
    const sealed = await report()
    expect(sealed.findings.filter((f) => f.status === 'open').map((f) => f.code)).toEqual([
      'content-sealed',
    ])

    const wrong = await act('check', { passphrase: 'not this one' })
    expect(wrong.status).toBe(409)
    expect(await wrong.json()).toMatchObject({ ok: false, needsPassphrase: true })
    const blind = await act('import', { backupTaken: true })
    expect(blind.status).toBe(409)
    expect(await blind.json()).toMatchObject({ needsPassphrase: true })
    expect(await value('title')).toBe('Local title')

    const opened = await act('check', { passphrase: PASS })
    expect(await opened.json()).toMatchObject({ ok: true, outstanding: 2 })
    const local = (await report()).findings.filter(
      (f) => f.status === 'open' && f.code === 'local-edit',
    )
    expect(local).toHaveLength(2)
    for (const finding of local)
      await act('answer', {
        nodeKey: finding.subjectKey,
        handle: finding.propertyAlias,
        resolution: 'take-bundle',
        passphrase: PASS,
      })
    const imported = await act('import', { backupTaken: true, passphrase: PASS })
    expect(imported.status).toBe(200)
    await publishes(imported)
    expect(await value('title')).toBe('Bundle title')
  })
})

describe(`a page a workflow covers, at an import from the dashboard (${dialectUnderTest}, stories 669, 695)`, () => {
  const covered = async (body: Record<string, unknown>) => {
    const site = await conflicted()
    // A kept title that is only a draft would hold the page back (story 981).
    const live = await site.h.put(`${V1}/document/${site.key}/publish`, {
      publishSchedules: [{ culture: null }],
    })
    expect(live.status, await live.clone().text()).toBe(200)
    await site.act('answer', { nodeKey: site.key, handle: 'title', resolution: 'keep-local' })
    await site.act('answer', { nodeKey: site.key, handle: 'summary', resolution: 'take-bundle' })
    const saved = await site.h.put(`${API}/approvals/workflows/pageCheck`, {
      workflow: {
        alias: 'pageCheck',
        name: 'Page check',
        appliesTo: { branches: [site.key], contentTypes: [] },
        publishersMaySkip: false,
        selfApproval: 'allowed',
        comments: 'optional',
        unpublish: true,
        onChange: 'keep',
        stages: [
          {
            alias: 'review',
            name: 'Review',
            approvers: ['admin'],
            required: 'one',
            next: [],
            sendBack: 'editor',
            position: { x: 0, y: 0 },
          },
        ],
      },
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
    await checkBundleContent(site.h.server.db, site.h.server.config, {
      bundle: site.dir,
      publish: true,
    })
    const report = await site.h.json<
      Report & { maySkipWorkflows?: boolean; findings: Array<{ message?: string }> }
    >(`${API}/change-report`)
    expect(report.maySkipWorkflows).toBeUndefined()
    expect(report.findings.find((f) => f.code === 'workflow-covers')).toMatchObject({
      subjectKey: site.key,
      message: 'Page check',
    })
    const imported = await site.act('import', { backupTaken: true, ...body })
    expect(imported.status, await imported.clone().text()).toBe(200)
    const decide = (key: string, verb: string) =>
      site.h.post(`${API}/approvals/workspace/${encodeURIComponent(key)}/${verb}`, {})
    return {
      ...site,
      decide,
      imported: (await imported.json()) as {
        staged?: boolean
        workspace: { key: string; name: string } | null
        request: { key: string; workflows: string[] } | null
        leftOut?: unknown
      },
    }
  }

  test('the whole import goes into a workspace and is sent for approval; its approval merges it', async () => {
    const { imported, value, decide, h } = await covered({ workspace: 'Campaign review' })
    expect(imported).toMatchObject({
      staged: true,
      workspace: { name: 'Campaign review' },
      request: { workflows: ['Page check'] },
    })
    expect(imported.leftOut).toBeUndefined()
    expect(await value('summary')).toBe('Local summary')
    const held = await new WorkspaceRepository(h.server.db).byKey(imported.workspace?.key as string)
    expect(held).toMatchObject({ stagedAsCame: true, sent: true })
    const approved = await decide(imported.request?.key as string, 'approve')
    expect(approved.status, await approved.clone().text()).toBe(200)
    // The answer kept this site's title; the rest came as the bundle has it.
    expect(await value('summary')).toBe('Bundle summary')
    expect(await value('title')).toBe('Local title')
  })

  test('sent back, it stays locked and is sent again; Make editable opens it to work in', async () => {
    const { imported, decide, h } = await covered({ workspace: 'Campaign review' })
    const key = imported.workspace?.key as string
    const workspaces = new WorkspaceRepository(h.server.db)
    const back = await decide(imported.request?.key as string, 'send-back')
    expect(back.status, await back.clone().text()).toBe(200)
    const returned = await workspaces.byKey(key)
    expect(returned?.stagedAsCame).toBe(true)
    expect(returned?.sent).toBeFalsy()
    const findings = async () =>
      (
        await h.json<{ findings: Array<{ id: string }> }>(
          `${BACKOFFICE}/crombolo/api/workspaces/${key}/publish`,
        )
      ).findings.map((f) => f.id)
    const again = await h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/send`, {
      accept: await findings(),
    })
    expect(again.status, await again.clone().text()).toBe(201)
    expect(await workspaces.byKey(key)).toMatchObject({ stagedAsCame: true, sent: true })
    const requests = await h.json<{ request: { key: string } | null }>(
      `${BACKOFFICE}/crombolo/api/workspaces/${key}/request`,
    )
    expect((await decide(requests.request?.key as string, 'send-back')).status).toBe(200)
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces/${key}/editable`, {})
    expect(opened.status, await opened.clone().text()).toBe(200)
    expect(await workspaces.byKey(key)).toMatchObject({ stagedAsCame: false })
  })

  test('Editable opens its workspace to work in', async () => {
    const { imported, h } = await covered({ editable: true })
    expect(imported.workspace?.name).toContain('Campaign, ')
    const held = await new WorkspaceRepository(h.server.db).byKey(imported.workspace?.key as string)
    expect(held?.stagedChanges).toBeTruthy()
    expect(held?.stagedAsCame).toBe(false)
  })

  test('asked to skip the workflows, as by an older page, it is sent for approval all the same', async () => {
    const { imported, value } = await covered({ skipWorkflows: true })
    expect(imported).toMatchObject({ staged: true, request: { workflows: ['Page check'] } })
    expect(await value('summary')).toBe('Local summary')
  })
})
