/**
 * Story 910: synonyms in a workspace are for the languages it has: one it adds is offered and
 * taken, one it removes is not, and a publish says which would be left with no language.
 */

import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { SynonymGroup } from '@crombolo/core'
import { LanguageRepository, SearchSynonymRepository } from '@crombolo/data'
import { accessSite } from './support/access-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, ORIGIN, V1 } from './support/harness.ts'
import { memorySearch } from './support/memory-search.ts'
import { commandBesideLive } from './support/published.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api`
const cleanup: Array<() => unknown> = []
afterEach(async () => {
  while (cleanup.length > 0) await cleanup.pop()?.()
})

/** A site in English and Danish, whose site search takes synonyms. */
async function site() {
  const memory = memorySearch()
  memory.site.synonyms = async () => {}
  const s = await accessSite({
    workspaces: true,
    search: { site: () => memory.site },
    cliTokens: true,
    remote: {
      enabled: true,
      environment: 'production',
      protected: false,
      approvals: false,
      maxUploadBytes: 1024 ** 2,
      oidcIssuers: [],
    },
  } as never)
  cleanup.push(async () => {
    await s.h.db.close().catch(() => {})
    rmSync(s.root, { recursive: true, force: true })
  })
  s.h.server.jobs.stop()
  const { db } = s.h.server
  await new LanguageRepository(db).save({
    isoCode: 'da-DK',
    cultureName: 'Danish',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const opened = async (name: string) => {
    const made = await s.send('POST', `${API}/workspaces`, { name })
    expect(made.status).toBe(201)
    return ((await made.json()) as { key: string }).key
  }
  const language = async (isoCode: string, name: string, workspace: string) => {
    const body = { isoCode, name, isDefault: false, isMandatory: false, fallbackIsoCode: null }
    const made = await s.send('POST', `${V1}/language`, body, workspace)
    expect(made.status, await made.clone().text()).toBe(201)
  }
  const removed = async (isoCode: string, workspace: string) => {
    const gone = await s.send('DELETE', `${V1}/language/${isoCode}`, undefined, workspace)
    expect(gone.status, await gone.clone().text()).toBe(200)
  }
  const add = (words: string[], culture: string | null, workspace?: string) =>
    s.send('POST', `${API}/synonyms`, { words, culture }, workspace)
  const added = async (words: string[], culture: string | null, workspace?: string) => {
    const made = await add(words, culture, workspace)
    expect(made.status, await made.clone().text()).toBe(200)
    return (await made.json()) as SynonymGroup
  }
  const listed = async (workspace?: string) =>
    (await (await s.send('GET', `${API}/synonyms`, undefined, workspace)).json()) as {
      languages: string[]
      items: SynonymGroup[]
    }
  const publish = (workspace: string, accept: string[] = []) =>
    s.send('POST', `${API}/workspaces/${workspace}/publish`, { accept })
  const asked = async (workspace: string) =>
    (
      await s.h.json<{ toAccept: Array<{ id: string; says: string }> }>(
        `${API}/workspaces/${workspace}/publish`,
      )
    ).toAccept
  const inMain = async () =>
    (await new SearchSynonymRepository(db).all()).map((g) => [g.words, g.culture])
  return { ...s, opened, language, removed, add, added, listed, publish, asked, inMain }
}

const LEFT = 'synonyms-without-language:da-DK'

describe(`synonyms and a workspace's languages (${dialectUnderTest}, story 910)`, () => {
  test('one it adds is offered and taken there, and published with its language', async () => {
    const s = await site()
    const work = await s.opened('German')
    await s.language('de-DE', 'German', work)
    expect((await s.listed(work)).languages.sort()).toEqual(['da-DK', 'de-DE', 'en-US'])
    expect((await s.listed()).languages.sort()).toEqual(['da-DK', 'en-US'])

    const made = await s.added(['Versand', 'Lieferung'], 'DE-de', work)
    expect(made.culture).toBe('de-DE')
    const refused = await s.add(['Versand', 'Lieferung'], 'de-DE')
    expect(refused.status).toBe(400)
    expect(await refused.text()).toContain('The site has no language “de-DE”')

    expect(await s.asked(work)).toEqual([])
    expect((await s.publish(work)).status).toBe(200)
    expect(await s.inMain()).toEqual([[['Versand', 'Lieferung'], 'de-DE']])
  })

  test('one it removes is not offered or taken, and the publish names the synonyms left without it', async () => {
    const s = await site()
    await s.added(['levering', 'forsendelse'], 'da-DK')
    await s.added(['delivery', 'shipping'], 'en-US')
    const work = await s.opened('No Danish')
    await s.removed('da-DK', work)
    expect((await s.listed(work)).languages).toEqual(['en-US'])
    expect((await s.add(['tur', 'rejse'], 'da-DK', work)).status).toBe(400)

    const [left, ...rest] = await s.asked(work)
    expect(rest).toEqual([])
    expect(left?.id).toBe(LEFT)
    expect(left?.says).toContain('levering, forsendelse')
    expect(left?.says).not.toContain('delivery')
    expect((await s.publish(work)).status).toBe(409)
    expect(await s.inMain()).toHaveLength(2)
    expect((await s.publish(work, [LEFT])).status).toBe(200)
    expect((await s.listed()).languages).toEqual(['en-US'])
    // It is said once, by the publish that does it.
    const next = await s.opened('Next')
    await s.added(['voucher', 'gift card'], null, next)
    expect(await s.asked(next)).toEqual([])
  })

  test('with them removed there too, nothing is asked', async () => {
    const s = await site()
    const { id } = await s.added(['levering', 'forsendelse'], 'da-DK')
    await s.added(['delivery', 'shipping'], 'en-US')
    const work = await s.opened('No Danish')
    await s.removed('da-DK', work)
    const gone = await s.send('DELETE', `${API}/synonyms/${id}`, undefined, work)
    expect(gone.status).toBe(200)
    expect(await s.asked(work)).toEqual([])
    expect((await s.publish(work)).status).toBe(200)
    expect(await s.inMain()).toEqual([[['delivery', 'shipping'], 'en-US']])
  })

  test('written there for a language Main has lost since, or the workspace took back, they are named', async () => {
    const s = await site()
    const work = await s.opened('Danish words')
    await s.added(['levering', 'forsendelse'], 'da-DK', work)
    expect(await new LanguageRepository(s.h.server.db).delete('da-DK')).toBe('deleted')
    expect((await s.asked(work)).map((one) => one.id)).toEqual([LEFT])

    const back = await s.opened('German after all')
    await s.language('de-DE', 'German', back)
    await s.added(['Versand', 'Lieferung'], 'de-DE', back)
    await s.removed('de-DE', back)
    expect((await s.asked(back)).map((one) => one.id)).toEqual(['synonyms-without-language:de-DE'])
  })

  /** The two in a release, published in that order. */
  const released = async (s: Awaited<ReturnType<typeof site>>, workspaces: string[]) => {
    const made = await s.send('POST', `${API}/releases`, { name: 'Launch', workspaces })
    expect(made.status, await made.clone().text()).toBe(201)
    const { key } = (await made.json()) as { key: string }
    return (accept: string[] = []) => s.send('POST', `${API}/releases/${key}/publish`, { accept })
  }

  test('in a release, synonyms go with a language both workspaces add, and nothing is asked', async () => {
    const s = await site()
    const first = await s.opened('German')
    await s.language('de-DE', 'German', first)
    const second = await s.opened('German words')
    await s.language('de-DE', 'German', second)
    await s.added(['Versand', 'Lieferung'], 'de-DE', second)
    const publish = await released(s, [first, second])
    const done = await publish()
    expect(done.status, await done.clone().text()).toBe(200)
    expect((await s.listed()).languages.sort()).toEqual(['da-DK', 'de-DE', 'en-US'])
    expect(await s.inMain()).toEqual([[['Versand', 'Lieferung'], 'de-DE']])
  })

  test('in a release, a language the first removes leaves the synonyms of the second, which are named', async () => {
    const s = await site()
    const first = await s.opened('No Danish')
    await s.removed('da-DK', first)
    const second = await s.opened('Danish words')
    await s.added(['levering', 'forsendelse'], 'da-DK', second)
    expect(await s.asked(first)).toEqual([])
    expect(await s.asked(second)).toEqual([])
    const publish = await released(s, [first, second])
    const stopped = await publish()
    expect(stopped.status).toBe(409)
    expect(await stopped.text()).toContain('levering, forsendelse')
    expect((await s.listed()).languages.sort()).toEqual(['da-DK', 'en-US'])
    const done = await publish([LEFT])
    expect(done.status, await done.clone().text()).toBe(200)
    expect((await s.listed()).languages).toEqual(['en-US'])
    expect(await s.inMain()).toEqual([[['levering', 'forsendelse'], 'da-DK']])
  })

  test('a change from another site names its synonyms for a language this one lacks', async () => {
    const source = await site()
    const work = await source.opened('Danish words')
    await source.added(['levering', 'forsendelse'], 'da-DK', work)
    expect((await source.publish(work)).status).toBe(200)
    const changes = `${API}/changes`
    const { items } = (await (await source.send('GET', changes)).json()) as {
      items: Array<{ id: string }>
    }
    const authorization = `Bearer ${await source.h.bearer()}`
    const taken = await source.h.server.fetch(
      new Request(`${ORIGIN}${changes}/${items[0]?.id}/bundle`, { headers: { authorization } }),
    )
    expect(taken.status, await taken.clone().text()).toBe(200)
    const bytes = new Uint8Array(await taken.arrayBuffer())

    const target = await site()
    expect(await new LanguageRepository(target.h.server.db).delete('da-DK')).toBe('deleted')
    const put = await target.h.server.fetch(
      new Request(`${ORIGIN}${changes}?stage=true`, {
        method: 'PUT',
        body: bytes,
        headers: {
          'content-type': 'application/gzip',
          'crombolo-sha256': new Bun.CryptoHasher('sha256').update(bytes).digest('hex'),
          authorization: `Bearer ${await target.h.bearer()}`,
        },
      }),
    )
    expect(put.status, await put.clone().text()).toBe(200)
    const { workspace } = (await put.json()) as { workspace: string }
    expect((await target.asked(workspace)).map((one) => one.id)).toEqual([LEFT])
    expect((await target.publish(workspace)).status).toBe(409)
    expect((await target.publish(workspace, [LEFT])).status).toBe(200)
    expect(await target.inMain()).toEqual([[['levering', 'forsendelse'], 'da-DK']])
  })

  test('crombolo synonyms add --workspace takes the language it adds', async () => {
    const s = await site()
    const work = await s.opened('German')
    await s.language('de-DE', 'German', work)
    const listening = Bun.serve({ port: 0, fetch: (request) => s.h.server.fetch(request) })
    cleanup.push(() => listening.stop(true))
    const dir = mkdtempSync(join(process.cwd(), 'output', 'synonyms-languages-'))
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }))
    const profiles = join(dir, 'profiles')
    writeFileSync(profiles, `[prod]\nurl = "http://localhost:${listening.port}"\n`)
    const token = (
      (await (await s.h.post(`${API}/cli-tokens`, { name: 'words' })).json()) as { token: string }
    ).token
    const add = (...args: string[]) =>
      commandBesideLive(
        ['synonyms', 'add', 'Versand', 'Lieferung', '--culture', 'de-DE', ...args].concat(
          '--profile',
          'prod',
          '--env',
          'production',
          '-o',
          'json',
        ),
        {
          cwd: dir,
          env: {
            ...(process.env as Record<string, string>),
            CROMBOLO_PROFILES_FILE: profiles,
            CROMBOLO_TOKEN: token,
          },
        },
      )
    const main = await add()
    expect(main.code).not.toBe(0)
    expect(main.err).toContain('The site has no language “de-DE”')
    const there = await add('--workspace', 'German')
    expect(there.code, there.err).toBe(0)
    expect(JSON.parse(there.out)).toMatchObject({ culture: 'de-DE' })
  }, 240_000)
})
