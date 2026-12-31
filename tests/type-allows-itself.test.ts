/**
 * Story 912: a type made allowing itself keeps it, one named there that does not exist is refused,
 * and an item goes in a workspace only where that workspace's types allow it.
 */

import { afterAll, afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { bootstrapDatabase } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './support/harness.ts'
import { localSite } from './support/local-site.ts'
import { cliLive } from './support/published.ts'
import { SCHEMA_TS, writeFiles } from './support/schema-files.ts'

setDefaultTimeout(60_000)
const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`

const made: string[] = []
const open: Harness[] = []
afterEach(async () => {
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true })
})

type Kind = 'document' | 'media'
const LIST = { document: 'allowedDocumentTypes', media: 'allowedMediaTypes' } as const
const REF = { document: 'documentType', media: 'mediaType' } as const

const typeModel = (kind: Kind, alias: string, allows: string[], more = {}) => ({
  alias,
  name: alias,
  icon: 'icon-document',
  description: null,
  allowedAsRoot: true,
  variesByCulture: false,
  variesBySegment: false,
  isElement: false,
  collection: null,
  containers: [],
  properties: [],
  compositions: [],
  [LIST[kind]]: allows.map((id, sortOrder) => ({ [REF[kind]]: { id }, sortOrder })),
  parent: null,
  ...(kind === 'document'
    ? {
        allowedInLibrary: false,
        cleanup: {
          preventCleanup: false,
          keepAllVersionsNewerThanDays: null,
          keepLatestVersionPerDayForDays: null,
        },
        allowedTemplates: [],
        defaultTemplate: null,
      }
    : {}),
  ...more,
})

async function site() {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'type-allows-itself-'))
  made.push(root)
  writeFiles(root, { 'schema/schema.ts': SCHEMA_TS })
  const admin = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      schemaWritable: true,
      workspaces: true,
    },
  })
  open.push(admin)
  const call = (method: string, path: string, body?: unknown, workspace?: string) =>
    admin.call(path.startsWith('/') ? `${V1}${path}` : path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (answer: Response, status = 200) => {
    expect(answer.status, await answer.clone().text()).toBe(status)
    return answer
  }
  const opened = async (name: string) => {
    const answer = await admin.post(WORKSPACES, { name })
    return ((await (await ok(answer, 201)).json()) as { key: string }).key
  }
  const publish = async (workspace: string) =>
    ok(await admin.post(`${WORKSPACES}/${workspace}/publish`, {}))
  /** What a type allows beneath it, by key. */
  const allows = async (kind: Kind, key: string, workspace?: string) => {
    const read = await ok(await call('GET', `/${kind}-type/${key}`, undefined, workspace))
    const list = ((await read.json()) as Record<string, unknown>)[LIST[kind]] as Array<
      Record<string, { id: string }>
    >
    return list.map((entry) => entry[REF[kind]]?.id)
  }
  const type = async (kind: Kind, alias: string, allowed: string[], workspace?: string) => {
    const id = crypto.randomUUID()
    const model = { id, ...typeModel(kind, alias, allowed) }
    await ok(await call('POST', `/${kind}-type`, model, workspace), 201)
    return id
  }
  const allow = async (
    kind: Kind,
    key: string,
    alias: string,
    allowed: string[],
    workspace?: string,
  ) => ok(await call('PUT', `/${kind}-type/${key}`, typeModel(kind, alias, allowed), workspace))
  const post = (kind: Kind, of: string, name: string, parent: string | null, workspace?: string) =>
    call(
      'POST',
      `/${kind}`,
      {
        [REF[kind]]: { id: of },
        parent: parent ? { id: parent } : null,
        values: [],
        variants: [{ culture: null, segment: null, name }],
      },
      workspace,
    )
  const item = async (...args: Parameters<typeof post>) =>
    (await ok(await post(...args), 201)).headers.get('umb-generated-resource') as string
  const under = (kind: Kind, how: 'move' | 'copy', key: string, to: string, workspace?: string) =>
    call(
      how === 'move' ? 'PUT' : 'POST',
      `/${kind}/${key}/${how}`,
      {
        target: { id: to },
        ...(how === 'copy' ? { relateToOriginal: false, includeDescendants: false } : {}),
      },
      workspace,
    )
  return { admin, call, ok, opened, publish, allows, type, allow, post, item, under }
}

const refusal = async (answer: Response) => {
  const said = await answer.text()
  expect(answer.status, said).toBe(400)
  return said
}

for (const place of ['Main', 'a workspace'] as const) {
  const inPlace = async (s: Awaited<ReturnType<typeof site>>) =>
    place === 'Main' ? undefined : s.opened('Notices')

  describe(`a type made in ${place} (${dialectUnderTest}, story 912)`, () => {
    for (const kind of ['document', 'media'] as const) {
      const noun = kind === 'document' ? 'page' : 'media'

      test(`a ${noun} type allowing itself keeps it`, async () => {
        const s = await site()
        const at = await inPlace(s)
        const id = crypto.randomUUID()
        await s.ok(
          await s.call('POST', `/${kind}-type`, { id, ...typeModel(kind, 'notice', [id]) }, at),
          201,
        )
        expect(await s.allows(kind, id, at)).toEqual([id])
        await s.allow(kind, id, 'notice', [id], at)
        expect(await s.allows(kind, id, at)).toEqual([id])
        const top = await s.item(kind, id, 'Top', null, at)
        await s.item(kind, id, 'Below', top, at)
        if (at) {
          await s.publish(at)
          expect(await s.allows(kind, id)).toEqual([id])
        }
      })

      test(`a ${noun} type naming one that does not exist is refused, and not made`, async () => {
        const s = await site()
        const at = await inPlace(s)
        const [id, none] = [crypto.randomUUID(), crypto.randomUUID()]
        const model = { id, ...typeModel(kind, 'notice', [id, none]) }
        expect(await refusal(await s.call('POST', `/${kind}-type`, model, at))).toContain(none)
        expect((await s.call('GET', `/${kind}-type/${id}`, undefined, at)).status).toBe(404)

        const there = await s.type(kind, 'notice', [], at)
        const changed = { ...typeModel(kind, 'notice', [none]), name: 'Changed' }
        const put = await s.call('PUT', `/${kind}-type/${there}`, changed, at)
        expect(await refusal(put)).toContain(none)
        const read = await s.call('GET', `/${kind}-type/${there}`, undefined, at)
        expect(((await read.json()) as { name: string }).name).toBe('notice')
      })

      test(`a ${noun} type imported from its own file keeps allowing itself`, async () => {
        const s = await site()
        const first = await s.type(kind, 'notice', [])
        await s.allow(kind, first, 'notice', [first])
        const xml = await (await s.call('GET', `/${kind}-type/${first}/export`)).text()
        await s.ok(await s.call('DELETE', `/${kind}-type/${first}`))
        const at = await inPlace(s)
        const file = crypto.randomUUID()
        const form = new FormData()
        form.set('Id', file)
        form.set('File', new File([xml], 'notice.udt'))
        await s.ok(await s.admin.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
        const back = await s.call('POST', `/${kind}-type/import`, { file: { id: file } }, at)
        const key = (await s.ok(back, 201)).headers.get('umb-generated-resource') as string
        expect(await s.allows(kind, key, at)).toEqual([key])
      })
    }

    test('an element type has nothing beneath it, itself included', async () => {
      const s = await site()
      const at = await inPlace(s)
      const id = crypto.randomUUID()
      const element = { isElement: true, allowedAsRoot: false }
      await s.ok(
        await s.call(
          'POST',
          '/document-type',
          { id, ...typeModel('document', 'card', [id], element) },
          at,
        ),
        201,
      )
      expect(await s.allows('document', id, at)).toEqual([])
    })
  })
}

for (const kind of ['document', 'media'] as const) {
  const HOW = kind === 'document' ? (['move', 'copy'] as const) : (['move'] as const)

  describe(`where a ${kind} goes in a workspace (${dialectUnderTest}, story 912)`, () => {
    test('of a type made there: only where that type allows it, as in Main', async () => {
      const s = await site()
      const answers: string[][] = []
      for (const at of [undefined, await s.opened('Notices')]) {
        const alias = at ? 'notice' : 'poster'
        const type = await s.type(kind, alias, [], at)
        const [one, two] = [
          await s.item(kind, type, `One ${alias}`, null, at),
          await s.item(kind, type, `Two ${alias}`, null, at),
        ]
        const said = [await refusal(await s.post(kind, type, 'Below', one, at))]
        for (const how of HOW) said.push(await refusal(await s.under(kind, how, two, one, at)))
        for (const words of said) expect(words).toContain(`\\"${alias}\\" isn't allowed under`)
        answers.push(said.map((words) => words.replaceAll(alias, 'type')))
        await s.allow(kind, type, alias, [type], at)
        await s.item(kind, type, 'Below', one, at)
        for (const how of [...HOW].reverse())
          await s.ok(await s.under(kind, how, two, one, at), how === 'copy' ? 201 : 200)
      }
      expect(answers[1]).toEqual(answers[0] as string[])
    })

    test('of Main’s types: as the workspace has them, both ways', async () => {
      const s = await site()
      const type = await s.type(kind, 'poster', [])
      const [one, two] = [
        await s.item(kind, type, 'One', null),
        await s.item(kind, type, 'Two', null),
      ]
      const at = await s.opened('Notices')
      await s.allow(kind, type, 'poster', [type], at)
      await refusal(await s.post(kind, type, 'Below', one))
      await s.item(kind, type, 'Below', one, at)
      for (const how of [...HOW].reverse())
        await s.ok(await s.under(kind, how, two, one, at), how === 'copy' ? 201 : 200)

      await s.allow(kind, type, 'poster', [type])
      const other = await s.opened('Strict')
      await s.allow(kind, type, 'poster', [], other)
      await refusal(await s.post(kind, type, 'Below', one, other))
      for (const how of HOW) await refusal(await s.under(kind, how, two, one, other))
      await s.item(kind, type, 'Below', one)
    })

    test('at the top level: as the workspace’s type says', async () => {
      const s = await site()
      const type = await s.type(kind, 'poster', [])
      const at = await s.opened('Notices')
      const model = { ...typeModel(kind, 'poster', []), allowedAsRoot: false }
      await s.ok(await s.call('PUT', `/${kind}-type/${type}`, model, at))
      expect(await refusal(await s.post(kind, type, 'Top', null, at))).toContain('top level')
      await s.item(kind, type, 'Top', null)
    })
  })
}

test('from the command line, here and in a workspace (story 912)', async () => {
  const here = localSite('type-allows-itself')
  made.push(here.dir)
  await (await bootstrapDatabase(here.config)).db.close()
  const run = (...args: string[]) =>
    cliLive(here, [...args, '-o', 'json'], { CROMBOLO_WORKSPACES: 'true' })
  const ok = (...args: string[]) => {
    const done = run(...args)
    expect(done.code, done.err).toBe(0)
    return JSON.parse(done.out)
  }
  for (const [alias, where] of [
    ['notice', []],
    ['poster', ['--workspace', 'Posters']],
  ] as const) {
    ok('types', 'new', 'content-type', alias, '--at-root', '--allow-child', alias, ...where)
    ok('content', 'new', `/${alias} one`, '--type', alias, '--set', 'title=One', ...where)
    ok('content', 'new', `/${alias} one/below`, '--type', alias, '--set', 'title=Below', ...where)
    ok('content', 'new', `/${alias} two`, '--type', alias, '--set', 'title=Two', ...where)
    ok('content', 'move', `/${alias} two`, '--to', `/${alias} one`, ...where)
  }
  ok('types', 'new', 'content-type', 'flyer', '--at-root', '--workspace', 'Posters')
  ok('content', 'new', '/Flyer', '--type', 'flyer', '--workspace', 'Posters')
  for (const how of ['move', 'copy']) {
    const refused = run(
      ...['content', how, '/Flyer', '--to', '/poster one', '--workspace', 'Posters'],
    )
    expect(refused.code).not.toBe(0)
    expect(refused.err).toContain("isn't allowed under")
  }
})
