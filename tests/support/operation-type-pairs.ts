/**
 * Story 938: every pair of operations on a type: a field removed, added again, renamed and moved,
 * the type deleted and made again, and what was done undone, with an item of it to lose text from.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { typeTemplateKey } from '@crombolo/core'
import { WorkspaceFileRepository, WorkspaceRepository } from '@crombolo/data'
import { settleAnswers } from './answers.ts'
import { dialectUnderTest } from './db.ts'
import { BACKOFFICE } from './harness.ts'
import { settled, type Where } from './operation-pairs.ts'
import { breaks, type Fault, type Rule, readOnce, reasonOf } from './operation-rules.ts'
import {
  changesOf,
  closeChanges,
  publishedAtOnce,
  reverted,
  savedStart,
  waitingPublished,
  waitingUndo,
} from './operation-site.ts'
import { expectUndamaged } from './undamaged.ts'
import { makeType, PAGE, property, type TypeKind } from './workspace-definition-tries.ts'
import { ACCEPT, type OperationsSite, operationsSite, WORKSPACES } from './workspace-operations.ts'

const ELEMENT: TypeKind = { ...PAGE, element: true }
const MEDIA: TypeKind = {
  ...PAGE,
  path: 'media-type',
  T: 'MediaType',
  ref: 'mediaType',
  allowed: 'allowedMediaTypes',
}
const TYPES = {
  page: PAGE,
  composition: PAGE,
  block: ELEMENT,
  media: MEDIA,
  /** With blocks of it on a live page, and no item of its own (story 1063). */
  'in blocks': ELEMENT,
  /** With nothing made of it yet, so that it can be deleted. */
  unused: PAGE,
  /** With a template beside it, and nothing made of it (story 1205). */
  'with a template': PAGE,
  /** With a file beside it that the site reads as it starts (story 1220). */
  'with a start-up file': PAGE,
} as const
export type Of = keyof typeof TYPES
const itemKind = (of: Of) =>
  of === 'block' || of === 'in blocks' ? 'element' : of === 'media' ? 'media' : 'document'

/** What a place has: the type, its fields, and the text of each item, a line for each. */
type Lines = ReadonlyMap<string, string>

export interface TypeSite {
  s: OperationsSite
  of: Of
  /** The type its fields are on, and the one the items are made of. */
  type: string
  alias: string
  made: string
  items: string[]
  /** The items the workspace made. */
  madeThere: Set<string>
  other: string
  workspace?: string
  faults: Fault[]
  steps: string[]
}
interface Model {
  id: string
  alias: string
  name: string
  properties: Array<ReturnType<typeof property>>
  containers: Array<{ id: string; name: string }>
}

const at = (t: TypeSite) => `/${TYPES[t.of].path}`
const EXTRA = /^(extra|renamed)/
/** A data type whose editor keeps a line of text otherwise than a text box does (story 1142). */
const AS_LINES = '5d0b8a51-6a0e-4a0b-9d0c-7f1142000001'

/** An item's text by field, or nothing where there is none. */
async function valuesAt(s: OperationsSite, path: string, workspace: string | undefined) {
  const read = await s.send('GET', path, undefined, workspace)
  if (!read.ok) {
    await read.text()
    if (read.status === 404) return undefined
    throw new Error(`${path} was answered ${read.status}.`)
  }
  const { values, isTrashed } = (await read.json()) as {
    values: Array<{ alias: string; value: unknown }>
    isTrashed?: boolean
  }
  if (isTrashed) return undefined
  return values.flatMap(({ alias, value }) =>
    value === null || value === '' ? [] : [[alias, String(value)] as const],
  )
}

/** The fields, words apart, that have an item's text. */
export const linesOf = (t: TypeSite, workspace?: string): Promise<Lines> =>
  readOnce(t.s, `lines ${[workspace, t.type, ...t.items, '', ...t.madeThere]}`, () =>
    readLines(t, workspace),
  )

/** Which folder the type is in, and whether its template is beside it. */
async function placesOf(s: OperationsSite, workspace?: number): Promise<Lines> {
  const under = 'components/content-types/'
  const files = workspace
    ? [...(await new WorkspaceFileRepository(s.db).files(workspace, (p) => p.startsWith(under)))]
        .map(([path]) => path.slice(under.length))
        .filter((path) => /(^|\/)kept\.(type\.ts|tsx)$/.test(path))
    : [...new Bun.Glob('**/kept.{type.ts,tsx}').scanSync(join(s.h.server.config.siteDir, under))]
  const lines = new Map<string, string>()
  const type = files.find((path) => path.endsWith('.type.ts'))
  if (type) lines.set('the folder', dirname(type))
  const template = files.find((path) => path.endsWith('.tsx'))
  if (template)
    lines.set('the template', type && dirname(type) === dirname(template) ? 'beside it' : template)
  return lines
}

/** The start-up file as it is in Main or a workspace. */
async function codeIn(s: OperationsSite, workspace?: number): Promise<string | undefined> {
  if (workspace) {
    const changes = await new WorkspaceFileRepository(s.db).changes(workspace, CODE)
    const own = changes.find(({ path }) => path === CODE)
    if (own) return own.now ?? undefined
  }
  const file = join(s.h.server.config.siteDir, CODE.slice('site/'.length))
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

async function readLines(t: TypeSite, workspace?: string): Promise<Lines> {
  const { s } = t
  const lines = new Map<string, string>()
  const answer = await s.send('GET', `${at(t)}/${t.type}`, undefined, workspace)
  // One deleted with an item of it left is still read by its id.
  const rows = await s.db.q
    .selectFrom('content_type')
    .innerJoin('node', 'node.id', 'content_type.node_id')
    .select(['content_type.retired_at', 'content_type.workspace_id'])
    .where((eb) =>
      eb.or([eb('node.unique_id', '=', t.type), eb('content_type.origin_key', '=', t.type)]),
    )
    .execute()
  const own = workspace && (await new WorkspaceRepository(s.db).byKey(workspace))?.id
  const mine = rows.filter((row) => own && Number(row.workspace_id) === own)
  const shown = mine.length > 0 ? mine : rows.filter((row) => row.workspace_id === null)
  const deleted = shown.length > 0 && shown.every((row) => row.retired_at !== null)
  if (deleted) await answer.text()
  else if (answer.ok) {
    const model = (await answer.json()) as Model
    lines.set('the type', 'there')
    for (const { alias, name, container, dataType } of model.properties) {
      const group =
        model.containers.find((c) => c.id === (container as { id: string } | null)?.id)?.name ??
        'none'
      lines.set(`field ${alias}`, `${name} in ${group}`)
      if (dataType.id === AS_LINES) lines.set(`field editor ${alias}`, 'lines')
    }
  } else if (answer.status !== 404) throw new Error(`The type was answered ${answer.status}.`)
  else await answer.text()
  if (t.of === 'with a template')
    for (const [line, says] of await placesOf(s, own || undefined)) lines.set(line, says)
  if (t.of === 'with a start-up file') {
    const code = await codeIn(s, own || undefined)
    if (code !== undefined) lines.set('the code', code)
  }
  for (const [n, key] of t.items.entries()) {
    const path = `/${itemKind(t.of)}/${key}`
    const has = await valuesAt(s, path, workspace)
    const live = t.of === 'media' ? undefined : await valuesAt(s, `${path}/published`, undefined)
    // In a workspace an item is live as it is there, once that is published (793).
    const serves = workspace && has && (live || t.madeThere.has(key)) ? has : live
    for (const [says, values] of [
      ['has', has],
      ['serves', serves],
    ] as const) {
      if (says === 'serves' && t.of === 'media') continue
      if (!values) lines.set(`item ${n + 1} ${says}`, 'nothing')
      for (const [alias, value] of values ?? []) lines.set(`item ${n + 1} ${says} ${alias}`, value)
    }
  }
  return lines
}

const differ = (should: Lines, is: Lines): string[] =>
  [...new Set([...should.keys(), ...is.keys()])].flatMap((line) =>
    should.get(line) === is.get(line)
      ? []
      : [`${line} is ${is.get(line) ?? 'not there'}, not ${should.get(line) ?? 'not there'}`],
  )

const model = (t: TypeSite, workspace?: string) => t.s.read<Model>(`${at(t)}/${t.type}`, workspace)
const save = (t: TypeSite, next: Model, workspace?: string) =>
  t.s.send('PUT', `${at(t)}/${t.type}`, next, workspace)
const fieldOf = (lines: Lines) =>
  [...lines.keys()].map((l) => l.replace('field ', '')).find((alias) => EXTRA.test(alias))

const item = async (t: TypeSite, title: string, workspace?: string) => {
  const kind = itemKind(t.of)
  const key = t.s.keyOf(
    await t.s.ok(
      'POST',
      `/${kind}`,
      {
        [TYPES[t.of].ref]: { id: t.made },
        parent: null,
        values: ['words', 'extra'].map((alias) => ({
          alias,
          culture: null,
          segment: null,
          value: `${title}: ${alias}`,
        })),
        variants: [{ culture: null, segment: null, name: title }],
      },
      workspace,
    ),
  )
  if (kind !== 'media' && !workspace)
    await t.s.ok('PUT', `/${kind}/${key}/publish`, { publishSchedules: [{ culture: null }] })
  return key
}

interface TypeOperation {
  says: string
  /** What has to have been done before it. */
  needs?: string
  run(t: TypeSite, now: Lines, workspace?: string): Promise<Response>
  /** The lines as it should leave them, or why it is refused. */
  meant(t: TypeSite, now: Lines, kept: Lines): Lines | string
}
const NO_TYPE = 'the type is gone'
const NO_FIELD = 'the field is gone'
const NO_TEMPLATE = 'the template is gone'
const NO_CODE = 'the start-up file is gone'
const CODE = 'site/routes/kept.ts'
/** Tried on a type that has a template beside it, and no other is. */
export const TEMPLATED = ['move to a folder', 'delete the template']
/** Tried in a workspace alone, which is where such a file is changed. */
const CODED = ['write its code', 'delete its code']
const codeAfter = (now: Lines) => `export default ${(now.get('the code')?.length ?? 0) + 1}\n`
const putCode = (t: TypeSite, text: string | null, workspace?: string) =>
  t.s.send('PUT', `${WORKSPACES}/${workspace}/site-files`, {
    path: CODE.slice('site/'.length),
    text,
  })

/** The lines of one field, under another name or none. */
function fieldTo(now: Lines, from: string, to: string | undefined): Map<string, string> {
  const next = new Map<string, string>()
  for (const [line, says] of now) {
    const words = line.split(' ')
    const of = words.at(-1) === from && /^(field|item)$/.test(words[0] as string)
    if (!of) next.set(line, says)
    else if (to) next.set([...words.slice(0, -1), to].join(' '), says)
  }
  return next
}

export const TYPE_OPERATIONS: Record<string, TypeOperation> = {
  remove: {
    says: 'the field removed',
    async run(t, now, workspace) {
      const whole = await model(t, workspace)
      const properties = whole.properties.filter((p) => p.alias !== fieldOf(now))
      return save(t, { ...whole, properties }, workspace)
    },
    meant: (_t, now) => {
      if (!now.has('the type')) return NO_TYPE
      const alias = fieldOf(now)
      return alias ? fieldTo(now, alias, undefined) : NO_FIELD
    },
  },
  'add again': {
    says: 'the field added again',
    needs: 'remove',
    async run(t, _now, workspace) {
      const whole = await model(t, workspace)
      return save(
        t,
        {
          ...whole,
          properties: [...whole.properties, { ...property('extra', 'Extra'), sortOrder: 1 }],
        },
        workspace,
      )
    },
    meant: (_t, now, kept) => {
      if (!now.has('the type')) return NO_TYPE
      if (now.has('field extra')) return 'it is there'
      const next = new Map(now).set('field extra', 'Extra in none')
      // Its text comes back with it (docs/schema-as-code.md, "Removal is retirement").
      if (!now.has('field renamed'))
        for (const [line, says] of kept) if (/^item .* extra$/.test(line)) next.set(line, says)
      return next
    },
  },
  rename: {
    says: 'the field renamed',
    async run(t, now, workspace) {
      const whole = await model(t, workspace)
      const alias = fieldOf(now)
      const properties = whole.properties.map((p) =>
        p.alias === alias ? { ...p, alias: renamedOf(alias) } : p,
      )
      return save(t, { ...whole, properties }, workspace)
    },
    meant: (_t, now) => {
      if (!now.has('the type')) return NO_TYPE
      const alias = fieldOf(now)
      return alias ? fieldTo(now, alias, renamedOf(alias)) : NO_FIELD
    },
  },
  move: {
    says: 'the field moved to another group',
    async run(t, now, workspace) {
      const whole = await model(t, workspace)
      const id = crypto.randomUUID()
      const alias = fieldOf(now)
      return save(
        t,
        {
          ...whole,
          containers: [
            ...whole.containers,
            {
              id,
              parent: null,
              name: `Group ${whole.containers.length + 1}`,
              type: 'Group',
              sortOrder: whole.containers.length,
            } as never,
          ],
          properties: whole.properties.map((p) =>
            p.alias === alias ? { ...p, container: { id } as never } : p,
          ),
        },
        workspace,
      )
    },
    meant: (_t, now) => {
      if (!now.has('the type')) return NO_TYPE
      const alias = fieldOf(now)
      if (!alias) return NO_FIELD
      const says = now.get(`field ${alias}`) as string
      const [, name, group] = /^(.*) in (?:Group (\d+)|none)$/.exec(says) ?? []
      return new Map(now).set(`field ${alias}`, `${name} in Group ${Number(group ?? 0) + 1}`)
    },
  },
  'another editor': {
    says: 'the field given another editor',
    async run(t, now, workspace) {
      const whole = await model(t, workspace)
      const alias = fieldOf(now)
      const { dataType } = property('extra', 'Extra')
      const properties = whole.properties.map((p) =>
        p.alias === alias
          ? { ...p, dataType: p.dataType.id === AS_LINES ? dataType : { id: AS_LINES } }
          : p,
      )
      return save(t, { ...whole, properties }, workspace)
    },
    meant: (_t, now) => {
      if (!now.has('the type')) return NO_TYPE
      const alias = fieldOf(now)
      if (!alias) return NO_FIELD
      const next = new Map(now)
      if (!next.delete(`field editor ${alias}`)) next.set(`field editor ${alias}`, 'lines')
      return next
    },
  },
  delete: {
    says: 'the type deleted',
    run: (t, _now, workspace) => t.s.send('DELETE', `${at(t)}/${t.type}`, undefined, workspace),
    meant: (t, now) => {
      if (!now.has('the type')) return NO_TYPE
      if (t.items.length > 0 && t.of !== 'composition') return 'items are made of it'
      if (t.of === 'in blocks') return 'a page has blocks of it'
      if (t.of === 'composition') return 'others are built from it (972)'
      return new Map()
    },
  },
  'make again': {
    says: 'the type made again by its name, with an item of it',
    needs: 'delete',
    async run(t, _now, workspace) {
      const of = TYPES[t.of]
      const answer = await t.s.send(
        'POST',
        at(t),
        {
          ...bodyOf(of),
          id: crypto.randomUUID(),
          alias: t.alias,
          name: t.alias,
          properties: FIELDS(),
        },
        workspace,
      )
      if (!answer.ok) return answer
      t.type = t.s.keyOf(answer)
      t.made = t.type
      const made = await item(t, 'Made after', workspace)
      t.items.push(made)
      if (workspace) t.madeThere.add(made)
      return answer
    },
    meant: (t, now) => {
      if (now.has('the type')) return 'its name is taken'
      const n = t.items.length
      const live = t.of !== 'media'
      return new Map([
        ['the type', 'there'],
        ['field words', 'Words in none'],
        ['field extra', 'Extra in none'],
        ...['words', 'extra'].flatMap((alias) => [
          [`item ${n} has ${alias}`, `Made after: ${alias}`] as const,
          ...(live ? [[`item ${n} serves ${alias}`, `Made after: ${alias}`] as const] : []),
        ]),
      ])
    },
  },
  'move to a folder': {
    says: 'the type moved to a folder',
    run: (t, now, workspace) =>
      t.s.send(
        'POST',
        `${BACKOFFICE}/crombolo/api/types/tree-move`,
        { kind: 'pages', alias: t.alias, folder: folderAfter(now) },
        workspace,
      ),
    meant: (_t, now) => new Map(now).set('the folder', folderAfter(now)),
  },
  'delete the template': {
    says: 'its template deleted',
    run: (t, _now, workspace) =>
      t.s.send('DELETE', `/template/${typeTemplateKey(t.type)}`, undefined, workspace),
    meant: (_t, now) =>
      now.has('the template')
        ? new Map([...now].filter(([line]) => line !== 'the template'))
        : NO_TEMPLATE,
  },
  'write its code': {
    says: 'its start-up file written',
    run: (t, now, workspace) => putCode(t, codeAfter(now), workspace),
    meant: (_t, now) => new Map(now).set('the code', codeAfter(now)),
  },
  'delete its code': {
    says: 'its start-up file deleted',
    run: (t, _now, workspace) => putCode(t, null, workspace),
    meant: (_t, now) =>
      now.has('the code') ? new Map([...now].filter(([line]) => line !== 'the code')) : NO_CODE,
  },
  undo: {
    says: 'what was done to it undone',
    // Asked by the runner, which knows what is undone.
    run: async () => new Response(null, { status: 204 }),
    meant: (_t, now) => now,
  },
}
const folderAfter = (now: Lines) => (now.get('the folder') === 'Deep' ? 'Deeper' : 'Deep')
const renamedOf = (alias?: string) =>
  alias === 'extra' || !alias ? 'renamed' : `renamed${Number(alias.slice(7) || 1) + 1}`
const FIELDS = () => [property('words', 'Words'), { ...property('extra', 'Extra'), sortOrder: 1 }]
const bodyOf = (of: TypeKind) => ({
  description: null,
  icon: 'icon-document',
  allowedAsRoot: !of.element,
  variesByCulture: false,
  variesBySegment: false,
  isElement: of.element,
  allowedInLibrary: of.element,
  containers: [],
  compositions: [],
  [of.allowed]: [],
  parent: null,
})

export interface TypePair {
  of: Of
  where: Where
  first: string
  then: string
}
export const typeIdOf = ({ of, where, first, then }: TypePair) =>
  `types ${where}: ${of}: ${first}, then ${then}`

export function typePairs(where: Where): TypePair[] {
  const names = Object.keys(TYPE_OPERATIONS)
  return (Object.keys(TYPES) as Of[]).flatMap((of) =>
    names.flatMap((first) => names.map((then) => ({ of, where, first, then }))),
  )
}

/** Why a pair isn't tried; undefined for one that is. */
export function whyNotTyped({ of, where, first, then }: TypePair): string | undefined {
  if ([first, then].some((name) => (of === 'with a template') !== TEMPLATED.includes(name)))
    return 'a type is moved with its template, and that deleted, on one that has one'
  const coded = [first, then].map((name) => CODED.includes(name))
  if (of !== 'with a start-up file' && coded.includes(true))
    return 'the site’s own code is changed alike whatever is beside it'
  if (of === 'with a start-up file') {
    if (where !== 'in one workspace') return 'the site’s own code is changed in a workspace alone'
    if (!coded.includes(true) || [first, then].some((n, i) => !coded[i] && n !== 'undo'))
      return 'the rest is tried on a type without'
  }
  if ([first, then].includes('another editor') && of !== 'page' && of !== 'composition')
    return 'what a field holds is converted alike for each, so a page’s own and one it is built with'
  const across = where !== 'published, then published' && where !== 'in one workspace'
  if (first === 'make again' && of !== 'unused') return 'a type with items is not deleted'
  if (then === 'make again' && of !== 'unused') return 'a type with items is not deleted'
  if (first === 'delete' && of !== 'unused' && then !== 'undo')
    return 'it is refused, so the second is done to the type as it was'
  if (first === 'delete' && of !== 'unused') return 'it is refused, so there is nothing to undo'
  if (across && first === 'undo' && then === 'undo') return 'each undoes work of its own place'
  return undefined
}

/** A live page with a block of a type, in a field that no longer offers it. */
async function pageWithBlock(s: OperationsSite, block: string): Promise<void> {
  const list = crypto.randomUUID()
  const editor = (blocks: unknown[]) => ({
    name: 'Blocks',
    parent: null,
    editorAlias: 'Umbraco.BlockList',
    editorUiAlias: 'Umb.PropertyEditorUi.BlockList',
    values: [{ alias: 'blocks', value: blocks }],
  })
  await s.ok('POST', '/data-type', { id: list, ...editor([{ contentElementTypeKey: block }]) })
  const page = await makeType(s, PAGE, undefined, { properties: [property('list', 'List', list)] })
  const contentKey = crypto.randomUUID()
  const value = {
    layout: { 'Umbraco.BlockList': [{ contentKey }] },
    contentData: [
      {
        key: contentKey,
        contentTypeKey: block,
        values: [{ alias: 'words', culture: null, segment: null, value: 'In a block' }],
      },
    ],
    settingsData: [],
    expose: [{ contentKey, culture: null, segment: null }],
  }
  const key = s.keyOf(
    await s.ok('POST', '/document', {
      documentType: { id: page },
      parent: null,
      values: [{ alias: 'list', culture: null, segment: null, value }],
      variants: [{ culture: null, segment: null, name: 'Has a block' }],
    }),
  )
  await s.ok('PUT', `/document/${key}/publish`, { publishSchedules: [{ culture: null }] })
  await s.ok('PUT', `/data-type/${list}`, editor([]))
}

export async function typeSite(of: Of): Promise<TypeSite> {
  const saved = await savedStart(`type ${of}`, async () => {
    const s = await operationsSite()
    const kind = TYPES[of]
    await s.ok('POST', '/data-type', {
      id: AS_LINES,
      name: 'As lines',
      parent: null,
      editorAlias: 'Umbraco.MultipleTextstring',
      editorUiAlias: 'Umb.PropertyEditorUi.MultipleTextString',
      values: [],
    })
    const composed = of === 'composition'
    const type = await makeType(s, kind, undefined, {
      alias: 'kept',
      name: 'kept',
      properties: composed ? FIELDS().slice(1) : FIELDS(),
    })
    const made = composed
      ? await makeType(s, kind, undefined, {
          compositions: [{ documentType: { id: type }, compositionType: 'Composition' }],
        })
      : type
    const t = { s, of, type, made } as TypeSite
    if (of === 'in blocks') await pageWithBlock(s, type)
    if (of === 'with a template') await s.ok('POST', '/template', { name: 'kept', alias: 'kept' })
    const items = ['unused', 'in blocks', 'with a template', 'with a start-up file'].includes(of)
      ? []
      : [await item(t, 'Kept')]
    const other = await s.opened('Other')
    await makeType(s, PAGE, other)
    await closeChanges(s)
    return { s, more: { type, made, items, other } }
  })
  const s = await operationsSite({ from: saved.saved })
  return {
    s,
    of,
    alias: 'kept',
    faults: [],
    steps: [],
    madeThere: new Set(),
    ...saved.more,
    items: [...saved.more.items],
  }
}

const flag = (t: TypeSite, rule: Rule, says: readonly string[]) =>
  t.faults.push(...breaks(rule, says))

async function refusedOr(t: TypeSite, answer: Response, before: Lines, workspace?: string) {
  if (answer.status < 300) return undefined
  const reason = await reasonOf(answer)
  if (answer.status >= 500) {
    flag(t, 'server error', [`${answer.status} ${reason}`])
    return reason
  }
  if (!reason) flag(t, 'refused', [`${answer.status} with no reason`])
  flag(
    t,
    'half done',
    differ(before, await linesOf(t, workspace)).map((says) => `refused, and ${says}`),
  )
  return reason
}

/** Asks to undo a change, and publishes what that makes, with Main as it was until then (story 1119). */
async function undonePublished(t: TypeSite, change: string, main: Lines, says: string) {
  const answer = await reverted(t.s, change)
  const waits = await waitingUndo(answer)
  if (!waits) return answer
  t.steps.push(`${says}: done, and waits`)
  flag(
    t,
    'quiet',
    differ(main, await linesOf(t)).map((l) => `Main, before the undo is published: ${l}`),
  )
  const published = await waitingPublished(t.s, waits)
  if (!published.ok) await (await t.s.send('DELETE', `${WORKSPACES}/${waits}`)).text()
  return published
}

/** What an undo puts back, over what was done since. */
function undone(before: Lines, after: Lines, now: Lines): Lines {
  const next = new Map(now)
  for (const line of new Set([...before.keys(), ...after.keys()])) {
    if (before.get(line) === after.get(line)) continue
    const was = before.get(line)
    if (was === undefined) next.delete(line)
    else next.set(line, was)
  }
  return next
}

interface Did {
  before: Lines
  after: Lines
  change?: string
}

/** Where the workspace's own change of the type is, if it has one. */
async function changedThere(t: TypeSite, workspace = t.workspace): Promise<string | undefined> {
  if (!workspace) return undefined
  const { changes } = await t.s.read<{ changes: Array<{ path: string }> }>(
    `${WORKSPACES}/${workspace}/files`,
  )
  return changes.find((c) => /kept\.type\.ts$/.test(c.path) || c.path === CODE)?.path
}

async function step(
  t: TypeSite,
  name: string,
  { workspace, kept, undoes }: { workspace?: string; kept: Lines; undoes?: Did },
): Promise<Did> {
  const { s } = t
  const main = await linesOf(t)
  const other = await linesOf(t, t.other)
  const now = workspace ? await linesOf(t, workspace) : main
  const had = await changesOf(s)
  const operation = TYPE_OPERATIONS[name] as TypeOperation
  const where = workspace ? 'in the workspace' : 'published'
  const expected =
    name === 'undo'
      ? undoes
        ? undone(undoes.before, undoes.after, now)
        : main
      : name === 'delete' && !workspace && now.has('the type') && (await changedThere(t))
        ? 'a workspace is changing it (376)'
        : operation.meant(t, now, kept)
  // One that can't be made has nothing to send: the type or the field is gone.
  if (
    expected === NO_TYPE ||
    expected === NO_FIELD ||
    expected === NO_TEMPLATE ||
    expected === NO_CODE ||
    expected === 'it is there'
  ) {
    t.steps.push(`${where}, ${name}: ${expected}`)
    return { before: now, after: now }
  }
  let answer: Response
  if (name !== 'undo' && workspace) answer = await operation.run(t, now, workspace)
  else if (name !== 'undo')
    answer = (
      await publishedAtOnce(s, async (own) => ({ answer: await operation.run(t, now, own) }))
    ).answer
  else if (workspace) {
    const path = await changedThere(t, workspace)
    if (!path) {
      t.steps.push(`${where}, undo: the workspace has no change of it`)
      return { before: now, after: now }
    }
    answer = await s.send('DELETE', `${WORKSPACES}/${workspace}/changes`, { path })
  } else if (!undoes?.change) {
    t.steps.push(`${where}, undo: nothing was recorded`)
    if (undoes && differ(undoes.before, undoes.after).length > 0)
      flag(t, 'undone', ['no change was recorded, so there is nothing to undo'])
    return { before: now, after: now }
  } else answer = await undonePublished(t, undoes.change, now, `${where}, undo`)
  // What it made is an item of it now, so it is seen in each place.
  const meant = name === 'make again' ? operation.meant(t, new Map(), kept) : expected
  const reason = await refusedOr(t, answer, now, workspace)
  await closeChanges(s)
  const after = await linesOf(t, workspace)
  t.steps.push(`${where}, ${name}: ${reason === undefined ? 'done' : `refused: ${reason}`}`)
  if (workspace)
    flag(
      t,
      'quiet',
      differ(seenBy(main, t), await linesOf(t)).map((l) => `Main: ${l}`),
    )
  flag(
    t,
    'quiet',
    differ(seenBy(workspace ? other : undefined, t), await linesOf(t, t.other))
      .filter(() => workspace !== undefined)
      .map((l) => `another workspace: ${l}`),
  )
  if (reason === undefined) {
    if (typeof meant === 'string') flag(t, 'meant', [`done, though ${meant}`])
    else if (name === 'undo') flag(t, 'undone', differ(seenBy(meant, t), after))
    else flag(t, 'meant', differ(seenBy(meant, t), after))
  } else if (name === 'undo' && t.madeThere.size > 0 && /is used by/.test(reason)) {
    // It is refused while an item made since is of it.
  } else if (typeof expected !== 'string' && t.faults.length === 0)
    flag(t, 'refused', [`${name} was refused: ${reason}`])
  const change = (await changesOf(s)).find((each) => !had.includes(each))
  return { before: now, after, ...(change ? { change } : {}) }
}

/** Lines read before an item was made, with what they say of it: that it isn't there. */
function seenBy(lines: Lines | undefined, t: TypeSite): Lines {
  const next = new Map(lines)
  for (const n of t.items.keys())
    if (![...next.keys()].some((line) => line.startsWith(`item ${n + 1} `)))
      for (const says of t.of === 'media' ? ['has'] : ['has', 'serves'])
        next.set(`item ${n + 1} ${says}`, 'nothing')
  return next
}

async function publish(t: TypeSite, workspace: string, start: Lines, alone: boolean) {
  const { s } = t
  const at = `${WORKSPACES}/${workspace}`
  const main = await linesOf(t)
  const here = await linesOf(t, workspace)
  const began = seenBy(start, t)
  interface View {
    findings: Array<{ id: string }>
    conflicts: unknown[]
    toAccept: Array<{ accept: string }>
    files?: { conflicts: Array<{ path: string }>; items: Array<{ id: string }> }
  }
  const view = async () => (await (await s.send('GET', `${at}/publish`)).json()) as View
  let plan = await view()
  const asked = [
    ...plan.findings.map((f) => f.id),
    ...plan.toAccept.map((a) => a.accept),
    ...(plan.files?.conflicts ?? []).map((c) => c.path),
  ]
  // One field changed in both is asked (998): answered with the workspace's, its fields and text are.
  const answered = (plan.files?.conflicts ?? []).some(({ path }) => /kept\.type\.ts$/.test(path))
  const keptTemplate = (plan.files?.conflicts ?? []).some(({ path }) => /kept\.tsx$/.test(path))
  const inBoth = [...began.keys()].some((line) => {
    const [b, m, o] = [began, here, main].map(
      (l) => `${l.get(line)} ${l.get(line.replace('field ', 'field editor '))}`,
    )
    return line.startsWith('field ') && m !== b && o !== b && m !== o
  })
  // One deleted on a side, or made on both, is asked about whole.
  const throughout = [began, here, main].every((lines) => lines.has('the type'))
  if (answered && throughout && !inBoth)
    flag(t, 'published', ['its file was asked about, though no field was changed in both'])
  for (const { path } of plan.files?.conflicts ?? [])
    await reasonOf(await s.send('POST', `${at}/files/resolve`, { path, side: 'mine' }))
  if (plan.files?.conflicts.length) plan = await view()
  const accept = [
    ...ACCEPT,
    ...plan.findings.map((f) => f.id),
    ...plan.toAccept.map((a) => a.accept),
  ]
  const reason = await refusedOr(t, await s.send('POST', `${at}/publish`, { accept }), main)
  await closeChanges(s)
  t.steps.push(
    `publish: ${reason === undefined ? 'done' : `refused: ${reason}`}${asked.length ? ` (asked: ${asked.join(', ')})` : ''}`,
  )
  if (reason !== undefined) {
    if (alone && t.faults.length === 0) flag(t, 'refused', [`publishing was refused: ${reason}`])
    return
  }
  const after = await linesOf(t)
  for (const line of new Set([...began.keys(), ...here.keys(), ...main.keys(), ...after.keys()])) {
    const [b, m, o, n] = [began, here, main, after].map((l) => l.get(line))
    // A type deleted there goes whole, though Main changed it since, where that was asked.
    const whole = asked.length > 0 && began.has('the type') && !here.has('the type')
    if (whole && n === m) continue
    const mine =
      line === 'the template'
        ? keptTemplate
        : answered && /^(field|item)/.test(line) && here.has('the type')
    const right = mine
      ? n === m
      : m === o
        ? n === m
        : m === b
          ? n === o
          : o === b
            ? n === m
            : n === m || n === o
    if (!right)
      flag(t, 'published', [
        `${line} is ${n ?? 'not there'}, not ${(m === b && !mine ? o : m) ?? 'not there'}`,
      ])
    else if (m !== o && m !== b && o !== b && asked.length === 0)
      flag(t, 'unasked', [`${line} was changed in both, and nothing was asked`])
  }
}

/** Undoes the publish of a start-up file, which is as it was before. */
async function publishUndone(t: TypeSite, before: Lines, had: readonly string[]) {
  const change = (await changesOf(t.s)).find((each) => !had.includes(each))
  if (!change) return
  const now = await linesOf(t)
  const answer = await undonePublished(t, change, now, 'undo the publish')
  const reason = await refusedOr(t, answer, now)
  await closeChanges(t.s)
  t.steps.push(`publish the undo: ${reason === undefined ? 'done' : `refused: ${reason}`}`)
  const none =
    /^Nothing it changed is left to revert/.test(reason ?? '') && differ(before, now).length === 0
  if (none) return
  if (reason !== undefined) flag(t, 'refused', [`undoing the publish was refused: ${reason}`])
  else flag(t, 'undone', differ(before, await linesOf(t)))
}

/** Another workspace changes the type's words and an item's, and publishes: the rest is as it was. */
async function publishAnother(t: TypeSite) {
  const { s } = t
  const before = await linesOf(t)
  const here = await s.opened('After')
  flag(
    t,
    'quiet',
    differ(before, await linesOf(t, here)).map((l) => `a workspace opened after: ${l}`),
  )
  const said = await makeType(s, PAGE, here).then(
    () => undefined,
    (error: Error) =>
      /"detail\\*":\\*"(.*?),\\*"operationStatus/.exec(error.message)?.[1] ?? error.message,
  )
  if (said !== undefined) {
    flag(t, 'refused', [`another workspace can’t make a type: ${said.replaceAll(/[\\"]/g, '')}`])
    return
  }
  flag(
    t,
    'quiet',
    differ(before, await linesOf(t, here)).map((l) => `one that changes another type: ${l}`),
  )
  const key = t.items.at(-1)
  const should = new Map(before)
  if (key && before.has(`item ${t.items.length} has words`)) {
    const path = `/${itemKind(t.of)}/${key}`
    const now = await s.read<{ values: Array<{ alias: string }> }>(path, here)
    const values = now.values.map((v) => (v.alias === 'words' ? { ...v, value: 'After' } : v))
    await s.ok('PUT', path, { ...now, values }, here)
    for (const says of ['has', 'serves'])
      if (should.has(`item ${t.items.length} ${says} words`))
        should.set(`item ${t.items.length} ${says} words`, 'After')
  }
  const reason = await refusedOr(
    t,
    await s.send('POST', `${WORKSPACES}/${here}/publish`, { accept: [...ACCEPT] }),
    before,
  )
  t.steps.push(`another publish: ${reason === undefined ? 'done' : `refused: ${reason}`}`)
  if (reason !== undefined) flag(t, 'refused', [`another publish was refused: ${reason}`])
  else
    flag(
      t,
      'published',
      differ(should, await linesOf(t)).map((l) => `after another: ${l}`),
    )
}

export async function triedTypes(pair: TypePair): Promise<{ faults: Fault[]; steps: string[] }> {
  const t = await typeSite(pair.of)
  const { s } = t
  const [one, two] = {
    'published, then published': [false, false],
    'in one workspace': [true, true],
    'in a workspace, then published by another': [true, false],
    'published by another, then in a workspace': [false, true],
  }[pair.where] as [boolean, boolean]
  try {
    const kept = await linesOf(t)
    const earlier: { did?: Did } = {}
    const needs = TYPE_OPERATIONS[pair.first]?.needs
    if (needs) await step(t, needs, { kept })
    if (one !== two) {
      const and = TYPE_OPERATIONS[pair.then]?.needs
      if (and && and !== needs && and !== pair.first) await step(t, and, { kept })
    }
    const undoesOwn = pair.then === 'undo' && one === two
    if (pair.first === 'undo' && !one) earlier.did = await step(t, 'rename', { kept })
    else if (pair.then === 'undo' && !two && !undoesOwn)
      earlier.did = await step(t, 'rename', { kept })
    const workspace = one || two ? await s.opened('Here') : undefined
    t.workspace = workspace
    let began = await linesOf(t)
    const inWorkspace = (there: boolean) => (there && workspace ? { workspace } : {})
    if (
      workspace &&
      ((pair.first === 'undo' && one) || (pair.then === 'undo' && two && !undoesOwn))
    )
      await step(t, 'rename', { kept, workspace })
    const did = await step(t, pair.first, {
      kept,
      ...inWorkspace(one),
      ...(pair.first === 'undo' && earlier.did ? { undoes: earlier.did } : {}),
    })
    // What the workspace does next, it does to Main as it is now.
    if (!one && two) began = await linesOf(t)
    await step(t, pair.then, {
      kept: did.before.size > kept.size ? did.before : kept,
      ...inWorkspace(two),
      ...(pair.then === 'undo' && !two ? { undoes: undoesOwn ? did : (earlier.did as Did) } : {}),
    })
    const had = await changesOf(s)
    if (workspace) await publish(t, workspace, began, one === two)
    if (pair.of === 'with a start-up file') await publishUndone(t, began, had)
    await publishAnother(t)
  } finally {
    await expectUndamaged(s.h).catch((error: Error) => {
      const [, ...says] = error.message.split('\n')
      flag(t, 'damage', says.length > 0 ? says : [error.message])
    })
    flag(t, 'server error', await settleAnswers())
    await s.close().catch(() => {})
  }
  const seen = new Set<string>()
  return {
    steps: t.steps,
    faults: t.faults.filter(({ rule, says }) => {
      const id = `${rule}: ${says}`
      return !seen.has(id) && seen.add(id)
    }),
  }
}

/** 933: a type deleted by a publish, made again by its name in a workspace, then another publishes. */
export async function typeMadeAgain(): Promise<{ faults: Fault[]; steps: string[] }> {
  const t = await typeSite('unused')
  const { s } = t
  try {
    const kept = await linesOf(t)
    for (const operation of ['delete', 'make again']) {
      const workspace = await s.opened(operation)
      t.workspace = workspace
      const began = await linesOf(t)
      await step(t, operation, { kept, workspace })
      await publish(t, workspace, began, true)
    }
    await publishAnother(t)
    await expectUndamaged(s.h)
  } finally {
    await s.close().catch(() => {})
  }
  return { steps: t.steps, faults: t.faults }
}

const SAY = Bun.env.CROMBOLO_PAIRS === 'say'
const ONLY = Bun.env.CROMBOLO_PAIRS_ONLY ? new RegExp(Bun.env.CROMBOLO_PAIRS_ONLY) : undefined

/** A file's pairs, a test each. */
export function tryTypePairs(where: Where): void {
  describe(`types ${where} (${dialectUnderTest}, story 938)`, () => {
    for (const pair of typePairs(where)) {
      const id = typeIdOf(pair)
      if (whyNotTyped(pair) || (ONLY && !ONLY.test(id))) continue
      test(`${pair.of}: ${pair.first}, then ${pair.then}`, async () => {
        const { faults, steps } = await triedTypes(pair)
        if (SAY) console.log(`PAIR ${JSON.stringify({ id, steps, faults })}`)
        const left = settled(id, faults)
        expect(left.length === 0 ? '' : [...steps, ...left].join('\n')).toBe('')
      })
    }
  })
}
