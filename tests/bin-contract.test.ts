/**
 * Story 1155: what 0.117.1 answers of the recycle bin is answered still. The answers are
 * `tests/fixtures/bin-contract.json`, kept from that release: docs/testing.md, "The recycle bin's contract".
 */
import { beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DocumentPermissions, ElementPermissions } from '@crombolo/core'
import { WebhookDeliveryRepository } from '@crombolo/data'
import { REMOTE_DISCOVERY_PATH } from '@crombolo/server'
import { dialectUnderTest } from './support/db.ts'
import { V1 } from './support/harness.ts'
import { remoteAs } from './support/remote-as.ts'
import { closeSites, workspaceSite } from './support/workspace-site.ts'

setDefaultTimeout(120_000)
closeSites()

type Shape = string | Shape[] | { [field: string]: Shape }
interface Answer {
  status: number
  body: Shape
}
type Answers = Record<string, Answer>
interface Contract {
  answers: Record<string, Answers>
  webhooks: Record<string, string[]>
  capabilities: string[]
  commands: Record<string, { args: string[]; fields: string[] }>
  rights: string[]
}

const KEPT = join(import.meta.dir, 'fixtures/bin-contract.json')
const RECORDING = process.env.CROMBOLO_RECORD_BIN_CONTRACT === '1'
const KINDS = ['document', 'media', 'element', 'element/folder'] as const
type Kind = (typeof KINDS)[number]
const WEBHOOKS = ['Content', 'Media', 'Element'].flatMap((of) => [
  `Crombolo.${of}MovedToRecycleBin`,
  `Crombolo.${of}EmptiedRecycleBin`,
  `Crombolo.${of}Delete`,
])

/** What kind of value is in each field, an array by all that is in it. */
function shapeOf(value: unknown): Shape {
  if (value === null) return 'null'
  if (Array.isArray(value)) {
    const each = [...new Map(value.map((one) => [JSON.stringify(shapeOf(one)), shapeOf(one)]))]
    return each.sort(([a], [b]) => (a < b ? -1 : 1)).map(([, shape]) => shape)
  }
  if (typeof value !== 'object') return typeof value
  const fields = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
    a < b ? -1 : 1,
  )
  return Object.fromEntries(fields.map(([field, held]) => [field, shapeOf(held)]))
}

/** Where `now` no longer answers what `was` did; a field that is new is none. */
export function lost(was: Shape, now: Shape | undefined, at = ''): string[] {
  if (now === undefined) return [`${at} is gone`]
  if (Array.isArray(was)) {
    if (!Array.isArray(now)) return [`${at} is no list`]
    return was.flatMap((one) => {
      const each = now.map((held) => lost(one, held, `${at}[]`))
      return each.some((gone) => gone.length === 0) ? [] : (each[0] ?? [`${at}[] holds nothing`])
    })
  }
  if (typeof was === 'object') {
    if (typeof now !== 'object' || Array.isArray(now)) return [`${at} is ${JSON.stringify(now)}`]
    return Object.entries(was).flatMap(([field, held]) =>
      lost(held, (now as Record<string, Shape>)[field], `${at}.${field}`),
    )
  }
  return was === now ? [] : [`${at} is ${JSON.stringify(now)}, not ${was}`]
}

/** Every request of the recycle bin that 0.117.1's own clients make, of one kind, in order. */
async function asked(kind: Kind) {
  const s = await workspaceSite()
  const { h } = s
  const remote = await remoteAs(h)
  const answers: Answers = {}
  const keep = async (name: string, asking: Promise<Response>) => {
    const answer = await asking
    const text = await answer.text()
    let body: unknown = text
    try {
      body = text === '' ? null : JSON.parse(text)
    } catch {}
    answers[name] = { status: answer.status, body: shapeOf(body) }
    return body
  }
  const ok = async (method: string, path: string, body?: unknown) => {
    const answer = await s.send(h, method, `${V1}${path}`, body)
    expect(answer.status, `${method} ${path}: ${await answer.clone().text()}`).toBeLessThan(300)
    return answer
  }
  await ok('POST', '/webhook', {
    enabled: true,
    contentTypeKeys: [],
    headers: {},
    events: WEBHOOKS,
    url: 'http://127.0.0.1:9/hook',
  })
  const make = async (name: string, parent: string | null): Promise<string> =>
    kind === 'element/folder'
      ? ((
          await ok('POST', '/element/folder', { name, parent: parent ? { id: parent } : null })
        ).headers.get('umb-generated-resource') as string)
      : s.make(kind, name, parent)
  const holds = kind !== 'element'
  const place = holds ? await make('Place', null) : null
  const [first, second, third, fourth] = [
    await make('First', place),
    await make('Second', place),
    await make('Third', null),
    await make('Fourth', null),
  ] as [string, string, string, string]
  if (holds) await make('Within', first)
  const tree = kind === 'element/folder' ? 'element' : kind
  const bin = (key: string) => ok('PUT', `/${kind}/${key}/move-to-recycle-bin`, {})
  for (const key of [first, second, third, fourth]) await bin(key)
  const at = `${V1}/recycle-bin/${tree}`
  const one = `${V1}/recycle-bin/${kind}`
  const api = (method: string, path: string, body?: unknown) => s.send(h, method, path, body)
  const listed = { document: 'content', media: 'media', element: 'library' }[tree] as string

  await keep('root', api('GET', `${at}/root?skip=0&take=100`))
  await keep('children', api('GET', `${at}/children?parentId=${first}&skip=0&take=100`))
  await keep('siblings', api('GET', `${at}/siblings?target=${second}&before=5&after=5`))
  await keep('referenced-by', api('GET', `${at}/referenced-by?skip=0&take=20`))
  await keep('original-parent', api('GET', `${one}/${first}/original-parent`))
  await keep('original-parent at the top', api('GET', `${one}/${third}/original-parent`))
  await keep('protocol: list', remote('recycle-bin'))
  await keep('protocol: list of its kind', remote(`recycle-bin?kind=${listed}`))
  await keep('protocol: list of old ones', remote(`recycle-bin?kind=${listed}&olderThan=30`))
  await keep(
    'restore to where it was',
    api('PUT', `${one}/${first}/restore`, { target: place ? { id: place } : null }),
  )
  await bin(first)
  await keep('restore to the top', api('PUT', `${one}/${third}/restore`, { target: null }))
  await bin(third)
  await keep('protocol: restore', remote(`recycle-bin/${second}/restore`, 'POST', {}))
  await bin(second)
  await keep(
    'protocol: restore to the top',
    remote(`recycle-bin/${second}/restore`, 'POST', { target: null }),
  )
  await bin(second)
  await keep('delete one', api('DELETE', `${one}/${second}`))
  await keep('delete one that is gone', api('DELETE', `${one}/${second}`))
  const planned = (await keep(
    'protocol: what emptying would delete',
    remote('recycle-bin/plan-empty', 'POST', { kinds: [listed] }),
  )) as { items?: Array<{ key: string; kind: string }> }
  const given = (planned.items ?? []).filter(({ key }) => key === third)
  await keep(
    'protocol: empty',
    remote('recycle-bin/empty', 'POST', {
      items: given,
      ...(kind === 'media' ? { permanently: true } : {}),
    }),
  )
  await keep('empty', api('DELETE', at))
  await keep('root, emptied', api('GET', `${at}/root?skip=0&take=100`))

  await h.server.jobs.runEvents()
  const raised = (await new WebhookDeliveryRepository(h.server.db).all()).map(
    (sent) => `${sent.eventAlias} ${JSON.stringify(shapeOf(sent.payload))}`,
  )
  const discovery = (await (await h.call(REMOTE_DISCOVERY_PATH)).json()) as {
    capabilities?: string[]
  }
  return {
    answers,
    webhooks: [...new Set(raised)].sort(),
    capabilities: (discovery.capabilities ?? []).filter((each) => each.includes('recycle-bin')),
  }
}

interface Field {
  name: string
  type: string
  fields?: Field[]
  items?: Field
}
const fieldsOf = (fields: readonly Field[] = [], at = ''): string[] =>
  fields.flatMap((field) => [
    `${at}${field.name}: ${field.type}`,
    ...fieldsOf(field.fields ?? field.items?.fields, `${at}${field.name}.`),
  ])
/** The commands of the recycle bin, which are the MCP tools too, with their flags and what they answer. */
function commands(): Contract['commands'] {
  const { commands: all } = JSON.parse(
    readFileSync(join(import.meta.dir, '../docs/cli/clispec.json'), 'utf8'),
  ) as { commands: Array<{ name: string; args?: Field[]; output_fields?: Field[] }> }
  return Object.fromEntries(
    all
      .filter(({ name }) => name.startsWith('recycle-bin '))
      .map(({ name, args = [], output_fields }) => [
        name,
        { args: args.map((arg) => `${arg.name}: ${arg.type}`), fields: fieldsOf(output_fields) },
      ]),
  )
}
const rights = () =>
  [...Object.values(DocumentPermissions), ...Object.values(ElementPermissions)]
    .filter((verb) => verb.includes('RecycleBin'))
    .sort()

describe(`what names the recycle bin answers as 0.117.1 did (${dialectUnderTest}, story 1155)`, () => {
  const kept: Contract = existsSync(KEPT)
    ? JSON.parse(readFileSync(KEPT, 'utf8'))
    : { answers: {}, webhooks: {}, capabilities: [], commands: {}, rights: [] }
  beforeAll(() => {
    if (RECORDING) Object.assign(kept, { commands: commands(), rights: rights() })
  })

  for (const kind of KINDS)
    test(`${kind}: each request, and each webhook`, async () => {
      const now = await asked(kind)
      if (RECORDING) {
        kept.answers[kind] = now.answers
        kept.webhooks[kind] = now.webhooks
        kept.capabilities = now.capabilities
        writeFileSync(KEPT, `${JSON.stringify(kept, null, 2)}\n`)
      }
      const was = kept.answers[kind] as Answers
      const gone = Object.entries(was).flatMap(([name, { status, body }]) => {
        const answer = now.answers[name] as Answer
        return answer.status === status
          ? (body === 'null' && name.startsWith('restore') ? [] : lost(body, answer.body)).map(
              (said) => `${name}: ${said}`,
            )
          : [`${name}: ${answer.status}, not ${status} ${JSON.stringify(answer.body)}`]
      })
      expect(gone).toEqual([])
      expect(Object.keys(was).length).toBeGreaterThan(15)
      expect(now.webhooks).toEqual(kept.webhooks[kind] as string[])
      expect(now.capabilities).toEqual(expect.arrayContaining(kept.capabilities))
    })

  test('each command, its flags and what it answers', () => {
    const now = commands()
    expect(Object.keys(kept.commands)).toEqual(
      expect.arrayContaining(['recycle-bin empty', 'recycle-bin list', 'recycle-bin restore']),
    )
    for (const [name, was] of Object.entries(kept.commands)) {
      expect(now[name]?.args, name).toEqual(expect.arrayContaining(was.args))
      expect(now[name]?.fields, name).toEqual(expect.arrayContaining(was.fields))
    }
  })

  test('each right', () => {
    expect(kept.rights.length).toBeGreaterThan(0)
    expect(rights()).toEqual(expect.arrayContaining(kept.rights))
  })

  test('a field that is gone, of another kind or no longer in a list is a loss, and a new one is none', () => {
    const was = { items: [{ key: 'string', from: { gone: 'boolean' } }] }
    expect(lost(was, { items: [{ ...was.items[0], goesAt: 'null' }], hidden: 'number' })).toEqual(
      [],
    )
    expect(lost(was, { items: [{ key: 'string', from: {} }] })).toEqual([
      '.items[].from.gone is gone',
    ])
    expect(lost(was, { items: [] })).toEqual(['.items[] holds nothing'])
    expect(lost('string', 'null', '.name')).toEqual(['.name is "null", not string'])
  })
})
