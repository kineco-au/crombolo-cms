/** Story 940: a sound site with something of every kind in it, to be damaged. */
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { ContentTypeRepository, type Db, NodeRepository, type NodeRow } from '@crombolo/data'
import type { CromboloConfig } from '@crombolo/server'
import { contentSite } from './content-site.ts'
import { BACKOFFICE, type Harness, V1 } from './harness.ts'

/** Statements a site could not make itself, past what the database holds its rows to. */
export async function damage(db: Db, ...statements: string[]): Promise<void> {
  const run = () =>
    db.transaction(async (tx) => {
      if (tx.dialect.name === 'postgres')
        await tx.exec('SET LOCAL session_replication_role = replica')
      for (const statement of statements) await tx.exec(statement)
    })
  await (db.withoutForeignKeys ? db.withoutForeignKeys(run) : run())
}

export async function filled(h: Harness) {
  const { db } = h.server
  const types = new ContentTypeRepository(db)
  const typeKey = async (alias: string) => (await types.byAlias(alias))?.key as string
  const send = async (method: string, path: string, body?: unknown, workspace?: string) => {
    const response = await h.call(path.startsWith(BACKOFFICE) ? path : `${V1}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    if (!response.ok)
      throw new Error(`${method} ${path}: ${response.status} ${await response.text()}`)
    return response
  }
  const made = async (path: string, body: unknown, workspace?: string) =>
    (await send('POST', path, body, workspace)).headers.get('umb-generated-resource') as string
  const nodes = new NodeRepository(db)
  const node = async (key: string) => (await nodes.byKey(key)) as NodeRow

  const page = async (
    name: string,
    given: {
      parent?: string
      values?: Record<string, unknown>
      type?: string
      workspace?: string
      cultures?: string[]
    } = {},
  ) =>
    made(
      '/document',
      {
        documentType: { id: await typeKey(given.type ?? 'contentPage') },
        parent: given.parent ? { id: given.parent } : null,
        values: Object.entries(given.values ?? {}).flatMap(([alias, value]) =>
          (given.cultures ?? [null]).map((culture) => ({ alias, culture, segment: null, value })),
        ),
        variants: (given.cultures ?? [null]).map((culture) => ({ culture, segment: null, name })),
      },
      given.workspace,
    )
  const publish = (key: string, cultures: Array<string | null> = [null], kind = 'document') =>
    send('PUT', `/${kind}/${key}/publish`, {
      publishSchedules: cultures.map((culture) => ({ culture })),
    })
  const media = async (name: string, parent?: string) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File(['A leaflet'], 'leaflet.txt'))
    const sent = await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
    if (!sent.ok) throw new Error(await sent.text())
    return made('/media', {
      mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.File },
      parent: parent ? { id: parent } : null,
      values: [
        { alias: 'umbracoFile', culture: null, segment: null, value: { temporaryFileId: id } },
      ],
      variants: [{ culture: null, segment: null, name }],
    })
  }
  const folder = (name: string, parent?: string) =>
    made('/element/folder', { name, parent: parent ? { id: parent } : null })
  const element = async (name: string, parent?: string) =>
    made('/element', {
      documentType: { id: await typeKey('highlight') },
      parent: parent ? { id: parent } : null,
      values: [{ alias: 'heading', culture: null, segment: null, value: name }],
      variants: [{ culture: null, segment: null, name }],
    })
  const workspace = async (name: string) =>
    (
      (await (await send('POST', `${BACKOFFICE}/crombolo/api/workspaces`, { name })).json()) as {
        key: string
      }
    ).key

  await send('POST', '/language', {
    name: 'German',
    isoCode: 'de-DE',
    isDefault: false,
    isMandatory: false,
    fallbackIsoCode: null,
  })
  const file = await media('Leaflet')
  const about = await page('About', { values: { title: 'About us' } })
  const team = await page('Team', { parent: about })
  const blocks = {
    layout: { 'Umbraco.BlockList': [{ contentKey: '6a1a3f3e-0000-4000-8000-000000000001' }] },
    contentData: [
      {
        key: '6a1a3f3e-0000-4000-8000-000000000001',
        contentTypeKey: await typeKey('highlight'),
        values: [
          {
            alias: 'heading',
            editorAlias: 'Umbraco.TextBox',
            culture: null,
            segment: null,
            value: 'Hi',
          },
        ],
      },
    ],
    settingsData: [],
    expose: [],
  }
  const home = await page('Home', {
    values: {
      title: 'Welcome',
      related: `umb://document/${about.replaceAll('-', '')}`,
      body: {
        markup: `<p><a href="/{localLink:umb://document/${team.replaceAll('-', '')}}">Team</a></p>`,
        blocks: { layout: {}, contentData: [], settingsData: [], expose: [] },
      },
      blocks,
    },
  })
  const signIn = await page('Sign in')
  const members = await page('Members')
  for (const key of [about, team, home, signIn, members]) await publish(key)
  await send('POST', '/member-group', { name: 'Readers' })
  await send('POST', `/document/${members}/public-access`, {
    loginDocument: { id: signIn },
    errorDocument: { id: about },
    memberUserNames: [],
    memberGroupNames: ['Readers'],
  })
  const news = await page('News', {
    type: 'news',
    values: { title: 'News' },
    cultures: ['en-US', 'de-DE'],
  })
  await publish(news, ['en-US', 'de-DE'])
  const promos = await folder('Promos')
  const offer = await element('Offer', promos)
  await publish(offer, [null], 'element')
  const gone = await page('Gone')
  await send('PUT', `/document/${gone}/move-to-recycle-bin`, {})
  const work = await workspace('Spring')
  const draft = await page('Draft', { parent: about, workspace: work })
  return {
    h,
    db,
    node,
    send,
    page,
    publish,
    media,
    folder,
    element,
    typeKey,
    keys: { file, about, team, home, signIn, members, news, promos, offer, gone, work, draft },
  }
}

export type Filled = Awaited<ReturnType<typeof filled>>

/** The site itself, its media in its own folder. */
export async function damageSite(config: Partial<CromboloConfig> = {}) {
  const dir = join(process.cwd(), 'output', `damage-${crypto.randomUUID().slice(0, 8)}`)
  mkdirSync(dir, { recursive: true })
  const site = await contentSite({ mediaDir: join(dir, 'media'), ...config })
  return { ...(await filled(site.h)), dir, close: site.close }
}
