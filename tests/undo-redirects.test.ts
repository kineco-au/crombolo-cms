/** Story 1119: an undo is published as any change is, so an address it takes away redirects. */
import { afterEach, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { ContentTypeRepository } from '@crombolo/data'
import { contentSite } from './support/content-site.ts'
import { dialectUnderTest } from './support/db.ts'
import { BACKOFFICE, V1 } from './support/harness.ts'
import { undone } from './support/undone.ts'

setDefaultTimeout(60_000)

const API = `${BACKOFFICE}/crombolo/api`
let site: Awaited<ReturnType<typeof contentSite>>
afterEach(() => site.close())

const saved = (name: string) => ({
  values: [{ alias: 'title', culture: null, segment: null, value: name }],
  variants: [{ culture: null, segment: null, name }],
})

/** Home, live, and what a workspace does to a page named or made there. */
async function begun() {
  site = await contentSite()
  const { h } = site
  const type = (await new ContentTypeRepository(h.server.db).byAlias('contentPage'))?.key
  const send = async (method: string, path: string, body: unknown, workspace?: string) => {
    const answer = await h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      body: JSON.stringify(body),
    })
    expect(answer.ok, `${method} ${path}: ${await answer.clone().text()}`).toBe(true)
    return answer
  }
  /** What `act` did in a workspace, published: the change it made. */
  const published = async (act: (workspace: string) => Promise<void>) => {
    const { key } = (await (await send('POST', `${API}/workspaces`, { name: 'Work' })).json()) as {
      key: string
    }
    await act(key)
    await send('POST', `${API}/workspaces/${key}/publish`, {})
    return (await h.json<{ items: Array<{ id: string }> }>(`${API}/changes`)).items[0]?.id as string
  }
  const make = async (name: string, parent: string | null, workspace: string) => {
    const made = await send(
      'POST',
      `${V1}/document`,
      { documentType: { id: type }, parent: parent && { id: parent }, ...saved(name) },
      workspace,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await send(
      'PUT',
      `${V1}/document/${key}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
    return key
  }
  let home = ''
  await published(async (w) => {
    home = await make('Home', null, w)
  })
  /** What a visitor is answered: the status, and where it is sent on to. */
  const visited = async (path: string) => {
    const answer = await h.server.fetch(
      new Request(`http://localhost${path}`, { redirect: 'manual' }),
    )
    return [answer.status, answer.headers.get('location')]
  }
  return { h, home, make, send, published, visited }
}

describe(`the addresses an undo changes (${dialectUnderTest}, story 1119)`, () => {
  test('a page renamed and undone: its address serves it, and the newer one is sent there once', async () => {
    const { h, home, make, send, published, visited } = await begun()
    let about = ''
    await published(async (w) => {
      about = await make('About', home, w)
    })
    const renamed = await published(async (w) => {
      await send('PUT', `${V1}/document/${about}`, saved('Contact'), w)
    })
    expect([await visited('/about'), await visited('/contact')]).toEqual([
      [301, '/contact'],
      [200, null],
    ])

    const { revertId } = await undone(h, renamed)
    const back = [
      [200, null],
      [301, '/about'],
    ]
    expect([await visited('/about'), await visited('/contact')]).toEqual(back)

    await undone(h, revertId)
    expect([await visited('/about'), await visited('/contact')]).toEqual([
      [301, '/contact'],
      [200, null],
    ])
  })

  test('a page the change made and undone: its address is not found, and is sent nowhere', async () => {
    const { h, home, make, published, visited } = await begun()
    const made = await published(async (w) => {
      await make('Offer', home, w)
    })
    expect(await visited('/offer')).toEqual([200, null])
    await undone(h, made)
    expect(await visited('/offer')).toEqual([404, null])
  })
})
