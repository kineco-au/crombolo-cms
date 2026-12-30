/**
 * Story 907: answering one conflict settles that one alone: the others are still asked, and still
 * stop the publish, for a page's fields, languages, names and access, a Library item's and media's.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { NodeRepository } from '@crombolo/data'
import { readChangeBundle } from '@crombolo/transfer'
import { keptFor, keptWithout } from '../packages/data/src/kept-bases.ts'
import { aboutMain } from './support/about-main.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { DA, EN, languageSite } from './support/language-site.ts'
import { remoteAs } from './support/remote-as.ts'

setDefaultTimeout(60_000)

const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const closing: Array<() => Promise<void>> = []
afterEach(async () => {
  while (closing.length > 0) await closing.pop()?.()
})

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC',
  'base64',
)

type Side = 'mine' | 'theirs'
interface Item {
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; segment: string | null; name: string }>
}

async function site() {
  const s = await languageSite({ varies: true, workspaces: true, remote: true })
  closing.push(s.close)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    s.h.call(path, {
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
  const made = async (response: Response) =>
    (await ok(response, 201)).headers.get('umb-generated-resource') as string
  const opened = async (name: string) =>
    ((await (await ok(await send('POST', WORKSPACES, { name }), 201)).json()) as { key: string })
      .key
  const item = async (path: string, key: string, workspace?: string) =>
    (await (
      await ok(await send('GET', `${V1}/${path}/${key}`, undefined, workspace))
    ).json()) as Item
  /** An item as Main or a workspace has it: values by field, names by language. */
  const read = async (path: string, key: string, workspace?: string) => {
    const { values, variants } = await item(path, key, workspace)
    return Object.fromEntries([
      ...values.map((v) => [`${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}`, v.value]),
      ...variants.map((v) => [v.culture ? `@name:${v.culture}` : '@name', v.name]),
    ]) as Record<string, unknown>
  }
  /** Writes these fields over what stands there. */
  const write = async (
    path: string,
    key: string,
    fields: Record<string, unknown>,
    workspace?: string,
  ) => {
    const now = await item(path, key, workspace)
    for (const [field, value] of Object.entries(fields)) {
      if (field.startsWith('@name')) {
        const variant = now.variants.find((v) => (v.culture ?? '') === field.slice(6))
        if (variant) variant.name = String(value)
        continue
      }
      const [alias = '', culture = ''] = field.split('|')
      now.values = now.values.filter((v) => v.alias !== alias || (v.culture ?? '') !== culture)
      now.values.push({ alias, culture: culture || null, segment: null, value })
    }
    await ok(await send('PUT', `${V1}/${path}/${key}`, now, workspace))
  }
  const asked = async (workspace: string) =>
    (
      (await (await ok(await send('GET', `${WORKSPACES}/${workspace}/publish`))).json()) as {
        conflicts: Array<{ key: string; field: string }>
      }
    ).conflicts
      .map((c) => c.field)
      .sort()
  const answer = async (workspace: string, page: string, answers: Record<string, Side>) =>
    ok(await send('POST', `${WORKSPACES}/${workspace}/conflicts`, { page, answers }))
  const publish = (workspace: string) =>
    send('POST', `${WORKSPACES}/${workspace}/publish`, { accept: ['publishes-shared-draft'] })
  const diff = async (workspace: string, page: string) =>
    (await (
      await ok(await send('GET', `${WORKSPACES}/${workspace}/changes/diff?page=${page}`))
    ).json()) as { changedInMain: boolean; clashes: Array<{ id: string }> }
  const page = () => s.create({ [EN]: 'Home', [DA]: 'Hjem' }, { [EN]: 'Hello', [DA]: 'Hej' })
  /** A page whose every field Main and a workspace each changed. */
  const clashing = async () => {
    const home = await page()
    const spring = await opened('Spring')
    await write('document', home, all('Mine'), spring)
    await write('document', home, all('Theirs'))
    return { home, spring }
  }
  return { ...s, send, ok, made, opened, read, write, asked, answer, publish, diff, page, clashing }
}

const TITLE_EN = `title|${EN}|`
const TITLE_DA = `title|${DA}|`
const NAME_EN = `@name:${EN}`
const FIELDS = [NAME_EN, 'footer||', TITLE_DA, TITLE_EN].sort()
const all = (value: string) => Object.fromEntries(FIELDS.map((f) => [f, `${value} ${f}`]))
const without = (...fields: string[]) => FIELDS.filter((f) => !fields.includes(f))

describe('what is kept for a field', () => {
  const now = (...fields: string[]) => new Set(fields)
  const kept = {
    [TITLE_EN]: { base: 'Hello', property: 7 },
    [TITLE_DA]: { base: 'Hej', property: 7 },
    [NAME_EN]: { base: 'Home' },
  }

  test('is found under a new alias, and where it began or stopped varying by language', () => {
    const under = (alias: string, ...fields: string[]) =>
      Object.fromEntries(keptFor(kept, now(...fields), new Map([[7, alias]]), EN))
    expect(under('title', TITLE_EN, TITLE_DA, NAME_EN)).toEqual({
      [TITLE_EN]: 'Hello',
      [TITLE_DA]: 'Hej',
      [NAME_EN]: 'Home',
    })
    expect(under('heading', `heading|${DA}|`, 'title||')).toEqual({ [`heading|${DA}|`]: 'Hej' })
    expect(under('title', 'title||', '@name')).toEqual({ 'title||': 'Hello', '@name': 'Home' })
    const whole = { 'title||': { base: 'Hello' }, '@name': { base: 'Home' } }
    expect(
      Object.fromEntries(keptFor(whole, now(TITLE_EN, TITLE_DA, NAME_EN), new Map(), EN)),
    ).toEqual({ [TITLE_EN]: 'Hello', [NAME_EN]: 'Home' })
  })

  test('goes with a language that is deleted', () => {
    const left = keptWithout(JSON.stringify(kept), 'da-dk') as string
    expect(Object.keys(JSON.parse(left))).toEqual([TITLE_EN, NAME_EN])
    expect(keptWithout(left, EN)).toBeNull()
  })
})

describe(`answering one conflict (${dialectUnderTest})`, () => {
  test('of a page leaves the others asked, and each side is as it was answered', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    const left = [...FIELDS]
    const sides: Array<[string, Side]> = [
      [TITLE_EN, 'mine'],
      ['footer||', 'theirs'],
      [NAME_EN, 'mine'],
      [TITLE_DA, 'theirs'],
    ]
    for (const [field, side] of sides) {
      expect(await s.asked(spring), field).toEqual(left)
      expect((await s.publish(spring)).status).toBe(409)
      expect((await s.diff(spring, home)).clashes.map((c) => c.id).sort()).toEqual(left)
      await s.answer(spring, home, { [field]: side })
      left.splice(left.indexOf(field), 1)
    }
    expect(await s.asked(spring)).toEqual([])
    await s.ok(await s.publish(spring))
    expect(await s.read('document', home)).toMatchObject({
      [TITLE_EN]: `Mine ${TITLE_EN}`,
      'footer||': 'Theirs footer||',
      [NAME_EN]: `Mine ${NAME_EN}`,
      [TITLE_DA]: `Theirs ${TITLE_DA}`,
    })
  })

  test('is asked again only where Main changes that field after, and the others stay asked', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    await s.write('document', home, { [TITLE_DA]: 'Later' })
    expect(await s.asked(spring)).toEqual(without(TITLE_EN))
    await s.write('document', home, { [TITLE_EN]: 'Later' })
    expect(await s.asked(spring)).toEqual(FIELDS)
    // Main going back to what the workspace began from leaves nothing to ask of that field.
    await s.write('document', home, { [TITLE_DA]: 'Hej' })
    expect(await s.asked(spring)).toEqual(without(TITLE_DA))
  })

  test('leaves the page behind Main, and bringing it up to date asks for the rest', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    expect((await s.diff(spring, home)).changedInMain).toBe(true)
    const update = (body: object) =>
      s.send('POST', `${WORKSPACES}/${spring}/changes/update`, { page: home, ...body })
    const refused = await s.ok(await update({}), 409)
    expect(
      ((await refused.json()) as { clashes: Array<{ id: string }> }).clashes
        .map((c) => c.id)
        .sort(),
    ).toEqual(without(TITLE_EN))
    await s.ok(await update({ keep: 'main' }))
    expect(await s.asked(spring)).toEqual([])
    expect((await s.diff(spring, home)).changedInMain).toBe(false)
    expect(await s.read('document', home, spring)).toMatchObject({
      [TITLE_EN]: `Mine ${TITLE_EN}`,
      [TITLE_DA]: `Theirs ${TITLE_DA}`,
      'footer||': 'Theirs footer||',
    })
  })

  test('and then undoing the page’s changes leaves nothing asked, then or once it is changed again', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    await s.ok(await s.send('DELETE', `${WORKSPACES}/${spring}/changes`, { page: home }))
    expect(await s.asked(spring)).toEqual([])
    await s.write('document', home, { [TITLE_DA]: 'Again' }, spring)
    expect(await s.asked(spring)).toEqual([])
  })

  test('and then copying it to another workspace asks the rest there, and the same here', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    const autumn = await s.opened('Autumn')
    await s.ok(
      await s.send('POST', `${WORKSPACES}/${spring}/changes/copy`, {
        page: home,
        to: autumn,
        confirm: true,
      }),
    )
    expect(await s.asked(autumn)).toEqual(without(TITLE_EN))
    expect(await s.asked(spring)).toEqual(without(TITLE_EN))
  })

  test('outlives a property that no longer varies by language', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { 'footer||': 'mine', [NAME_EN]: 'mine' })
    expect(await s.asked(spring)).toEqual([TITLE_DA, TITLE_EN])
    await s.vary(true, false)
    expect(await s.asked(spring)).toEqual(['title||'])
    expect(await s.read('document', home, spring)).toMatchObject({ 'title||': `Mine ${TITLE_EN}` })
    await s.answer(spring, home, { 'title||': 'mine' })
    expect(await s.asked(spring)).toEqual([])
  })

  test('and taking the workspace to another site says what each was begun from', async () => {
    aboutMain('1123')
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    const taken = await s.ok(await (await remoteAs(s.h))(`workspaces/${spring}/change`))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'answers-apart-'))
    closing.push(async () => rmSync(dir, { recursive: true, force: true }))
    await new Bun.Archive(await taken.bytes()).extract(dir)
    const [page] = readChangeBundle(join(dir, 'package')).change.pages
    const began = page?.before?.values.map((v) => [`${v.alias}|${v.culture ?? ''}|`, v.value])
    expect(Object.fromEntries(began ?? [])).toEqual({
      [TITLE_EN]: `Theirs ${TITLE_EN}`,
      [TITLE_DA]: 'Hej',
      'footer||': 'Footer',
    })
    expect(page?.before?.names).toEqual({ [EN]: 'Home', [DA]: 'Hjem' })
  })

  test('and an answer from a server before 0.116.0 leaves what was still asked, asked', async () => {
    const s = await site()
    const { home, spring } = await s.clashing()
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    await s.write('document', home, { [TITLE_DA]: 'Later' })
    // It begins again from Main's latest, and knows nothing of what is kept.
    const node = await new NodeRepository(s.db).byKey(home)
    const head = await s.repo().sharedHeadEvent(node?.id as number)
    await s.db.q.updateTable('workspace_document').set({ base_event_id: head }).execute()
    expect(await s.asked(spring)).toEqual(without(TITLE_EN))
  })

  test('leaves where the page is to be settled by itself', async () => {
    const s = await site()
    const [one, two] = [await s.page(), await s.page()]
    const { home, spring } = await s.clashing()
    const move = async (to: string, workspace?: string) =>
      s.ok(await s.send('PUT', `${V1}/document/${home}/move`, { target: { id: to } }, workspace))
    await move(one, spring)
    await move(two)
    const blockers = async () =>
      (
        (await (await s.ok(await s.send('GET', `${WORKSPACES}/${spring}/publish`))).json()) as {
          pending: Array<{ conflict?: string }>
        }
      ).pending.filter((p) => p.conflict?.includes('was moved in Main since'))
    expect(await blockers()).toHaveLength(1)
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    expect(await blockers()).toHaveLength(1)
    expect(await s.asked(spring)).toEqual(without(TITLE_EN))
    await s.answer(spring, home, { [TITLE_DA]: 'mine', 'footer||': 'mine', [NAME_EN]: 'mine' })
    expect(await s.asked(spring)).toEqual([])
    expect(await blockers()).toHaveLength(1)
  })

  test('is so for who may see a page, beside a field', async () => {
    const s = await site()
    const home = await s.page()
    const spring = await s.opened('Spring')
    for (const name of ['Gold', 'Silver'])
      await s.ok(await s.send('POST', `${V1}/member-group`, { name }), 201)
    for (const [name, workspace] of [
      ['Gold', spring],
      ['Silver', undefined],
    ] as const) {
      await s.write('document', home, { [TITLE_EN]: name }, workspace)
      await s.ok(
        await s.send(
          'POST',
          `${V1}/document/${home}/public-access`,
          {
            memberGroupNames: [name],
            memberUserNames: [],
            loginDocument: { id: home },
            errorDocument: { id: home },
          },
          workspace,
        ),
        201,
      )
    }
    expect(await s.asked(spring)).toEqual(['@access', TITLE_EN])
    await s.answer(spring, home, { [TITLE_EN]: 'mine' })
    expect(await s.asked(spring)).toEqual(['@access'])
    expect((await s.publish(spring)).status).toBe(409)
    await s.answer(spring, home, { '@access': 'theirs' })
    expect(await s.asked(spring)).toEqual([])
  })

  test('of a Library item leaves the others asked', async () => {
    const s = await site()
    const key = await s.made(
      await s.send('POST', `${V1}/element`, {
        documentType: { id: s.elementKey },
        parent: null,
        values: [{ alias: 'title', culture: null, segment: null, value: 'Nine' }],
        variants: [{ culture: null, segment: null, name: 'Hours' }],
      }),
    )
    const spring = await s.opened('Spring')
    await s.write('element', key, { 'title||': 'Ten', '@name': 'Mine' }, spring)
    await s.write('element', key, { 'title||': 'Eight', '@name': 'Theirs' })
    expect(await s.asked(spring)).toEqual(['@name', 'title||'])
    await s.answer(spring, key, { 'title||': 'mine' })
    expect(await s.asked(spring)).toEqual(['@name'])
    expect((await s.publish(spring)).status).toBe(409)
    await s.answer(spring, key, { '@name': 'theirs' })
    await s.ok(await s.publish(spring))
    expect(await s.read('element', key)).toMatchObject({ 'title||': 'Ten', '@name': 'Theirs' })
  })

  test('of a media item leaves the others asked', async () => {
    const s = await site()
    const file = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', file)
    form.set('File', new File([PIXEL], 'loaf.png'))
    await s.ok(await s.h.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
    const picture = { src: '', temporaryFileId: file, crops: [], focalPoint: null }
    const key = await s.made(
      await s.send('POST', `${V1}/media`, {
        mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
        parent: null,
        values: [
          { alias: 'umbracoFile', culture: null, segment: null, value: picture },
          { alias: 'altText', culture: null, segment: null, value: 'A loaf' },
        ],
        variants: [{ culture: null, segment: null, name: 'Loaf' }],
      }),
    )
    const spring = await s.opened('Spring')
    await s.write('media', key, { 'altText||': 'Mine', '@name': 'Mine' }, spring)
    await s.write('media', key, { 'altText||': 'Theirs', '@name': 'Theirs' })
    expect(await s.asked(spring)).toEqual(['@name', 'altText||'])
    await s.answer(spring, key, { '@name': 'mine' })
    expect(await s.asked(spring)).toEqual(['altText||'])
    expect((await s.publish(spring)).status).toBe(409)
  })

  test('of two workspaces, where the first is published, leaves the second’s others asked', async () => {
    const s = await site()
    const home = await s.page()
    const [first, second] = [await s.opened('First'), await s.opened('Second')]
    await s.write('document', home, all('First'), first)
    await s.write('document', home, all('Second'), second)
    await s.ok(await s.publish(first))
    expect(await s.asked(second)).toEqual(FIELDS)
    await s.answer(second, home, { [NAME_EN]: 'theirs' })
    expect(await s.asked(second)).toEqual(without(NAME_EN))
  })
})
