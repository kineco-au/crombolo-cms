/**
 * A site in English, German and French, each on a hostname of its own, with a media type
 * that varies by language or not, and a page showing one item everywhere media can be (story 581).
 */
import { expect } from 'bun:test'
import { existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository, DocumentRepository } from '@crombolo/data'
import { type CromboloConfig, encodePng, syncSchemaDirectory } from '@crombolo/server'
import { BACKOFFICE, type Harness, signedInServer, V1 } from './harness.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

export const EN = 'en-US'
export const DE = 'de-DE'
export const FR = 'fr-FR'
export const WORKSPACES = `${BACKOFFICE}/crombolo/api/workspaces`
const HOSTS: Record<string, string> = {
  [EN]: 'en.example.com',
  [DE]: 'de.example.com',
  [FR]: 'fr.example.com',
}

/** How the brochure type is declared. */
export interface BrochureType {
  varies: boolean
  leaveOut?: boolean
  /** The properties marked to vary; the file, its facts and its alternative text by default. */
  properties?: readonly string[]
}

const FACTS = ['umbracoFile', 'umbracoExtension', 'umbracoBytes', 'umbracoWidth', 'umbracoHeight']

export const brochureTs = ({ varies, leaveOut, properties }: BrochureType) => {
  const marked = properties ?? [...FACTS, 'altText']
  const vary = (alias: string) =>
    varies && marked.includes(alias) ? ', variesByCulture: true' : ''
  return `import { imageCropper, labelBytes, labelPixels, label, mediaType, textstring } from '@crombolo/crombolo/schema'

export const brochure = mediaType({
  name: 'Brochure',
  allowAtRoot: true,
${varies ? '  variesByCulture: true,\n' : ''}${leaveOut ? '  leaveOutWhereMissing: true,\n' : ''}  properties: {
    umbracoFile: { type: imageCropper, name: 'File'${vary('umbracoFile')} },
    umbracoExtension: { type: label, name: 'Type'${vary('umbracoExtension')} },
    umbracoBytes: { type: labelBytes, name: 'Size'${vary('umbracoBytes')} },
    umbracoWidth: { type: labelPixels, name: 'Width'${vary('umbracoWidth')} },
    umbracoHeight: { type: labelPixels, name: 'Height'${vary('umbracoHeight')} },
    altText: { type: textstring, name: 'Alternative text'${vary('altText')} },
    credit: { type: textstring, name: 'Credit'${vary('credit')} },
  },
})
`
}

const from = "from '@crombolo/crombolo/schema'"
const FILES = {
  'schema/schema.ts': SCHEMA_TS,
  'components/data-types/mediaTree.type.ts': `import { dataType } ${from}

export const mediaTree = dataType({
  name: 'Media tree',
  editor: 'Umbraco.MultiNodeTreePicker',
  editorUi: 'Umb.PropertyEditorUi.ContentPicker',
  config: { startNode: { type: 'media' } },
})
`,
  'components/data-types/inner.type.ts': `import { dataType } ${from}
import { figure } from '../../components/content-types/figure.type.ts'

export const inner = dataType({
  name: 'Inner',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: figure }],
})
`,
  'components/data-types/blocks.type.ts': `import { dataType } ${from}
import { figure } from '../../components/content-types/figure.type.ts'
import { panel } from '../../components/content-types/panel.type.ts'

export const blocks = dataType({
  name: 'Blocks',
  editor: 'Umbraco.BlockList',
  editorUi: 'Umb.PropertyEditorUi.BlockList',
  blocks: [{ element: figure }, { element: panel }],
})
`,
  'components/content-types/figure.type.ts': `import { blockType, imageMediaPicker } ${from}

export const figure = blockType({
  name: 'Figure',
  properties: { image: { type: imageMediaPicker, name: 'Image' } },
})
`,
  'components/content-types/panel.type.ts': `import { blockType } ${from}
import { inner } from '../../components/data-types/inner.type.ts'

export const panel = blockType({
  name: 'Panel',
  properties: { inside: { type: inner, name: 'Inside' } },
})
`,
  'components/content-types/figure.tsx': `export default async function Figure({ content: model }) {
  const [image] = await model.media('image')
  return <b>{image ? image.name + '=' + image.url : 'none'}</b>
}
`,
  'components/content-types/panel.tsx': `import { Blocks } from '@crombolo/crombolo'
export default function Panel({ content: model }) {
  return <Blocks items={model.value('inside')} />
}
`,
}

const pageTs = (name: string, alias: string, varies: boolean) => `import {
  imageMediaPicker, multipleMediaPicker, multiUrlPicker, pageType, richtext, textstring,
} ${from}
import { blocks } from '../../components/data-types/blocks.type.ts'
import { mediaTree } from '../../components/data-types/mediaTree.type.ts'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
${varies ? '  variesByCulture: true,\n' : ''}  properties: {
    one: { type: imageMediaPicker, name: 'One' },
    several: { type: multipleMediaPicker, name: 'Several' },
    body: { type: richtext, name: 'Body' },
    links: { type: multiUrlPicker, name: 'Links' },
    tree: { type: mediaTree, name: 'Tree' },
    blocks: { type: blocks, name: 'Blocks' },
    ask: { type: textstring, name: 'Ask' },
  },
})
`

const VIEW = `import { Blocks } from '@crombolo/crombolo'
import { site } from '@crombolo/crombolo/server'

export default async function Page({ model }) {
  const one = await model.value('one')
  const several = await model.media('several')
  const links = await model.value('links')
  const tree = await model.value('tree')
  const asked = model.text('ask') ? await site().media.get(model.text('ask')) : undefined
  return (
    <main>
      <i id="one">{one ? one.name + '=' + one.url + '=' + one.media.text('altText') : 'none'}</i>
      <i id="crop">{one?.cropUrl({ crop: 'thumb', cacheBuster: false }) ?? 'none'}</i>
      <i id="several">{(several ?? []).map((m) => m.name + '=' + m.url).join(' ')}</i>
      <div id="body">{await model.html('body')}</div>
      <i id="links">{(links ?? []).map((l) => l.name + '=' + l.url).join(' ')}</i>
      <i id="tree">{(tree ?? []).map((m) => m.name + '=' + m.url).join(' ')}</i>
      <div id="blocks"><Blocks items={model.value('blocks')} /></div>
      <i id="site">{asked?.ok ? asked.value.name + '=' + asked.value.url : 'none'}</i>
    </main>
  )
}
`

/** Names, or alternative texts: one for every language, or one for each. */
export type Words = string | Record<string, string>
export const entries = (words: Words | undefined): Array<[string | null, string]> =>
  words === undefined ? [] : typeof words === 'string' ? [[null, words]] : Object.entries(words)

/** A PNG of a size of its own, so one file is told from another. */
export const picture = (width = 16, height = 8) =>
  encodePng({
    width,
    height,
    data: new Uint8Array(width * height * 4).fill(200),
  }) as Uint8Array<ArrayBuffer>

export interface MediaResponse {
  id: string
  values: Array<{ alias: string; culture: string | null; segment: string | null; value: unknown }>
  variants: Array<{ culture: string | null; name: string }>
}

export async function mediaLanguageSite(
  options: {
    type: BrochureType
    config?: Partial<CromboloConfig>
    /** Extra schema files, by their path. */
    files?: Record<string, string>
    /** English alone where false; those named, where not German and French both. */
    languages?: boolean | ReadonlyArray<typeof DE | typeof FR>
    /** A site to move content to and from: its folder its own, and a remote (stage 2). */
    whole?: boolean
  } = { type: { varies: false } },
) {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = mkdtempSync(join(process.cwd(), 'output', 'media-languages-'))
  writeFiles(root, {
    ...FILES,
    'components/media-types/brochure.type.ts': brochureTs(options.type),
    'components/content-types/home.type.ts': pageTs('Home', 'home', true),
    'components/content-types/home.tsx': VIEW,
    'components/content-types/plain.type.ts': pageTs('Plain', 'plain', false),
    'components/content-types/plain.tsx': VIEW,
    ...options.files,
  })
  const h = await signedInServer({
    config: {
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      mediaDir: join(root, 'media'),
      deliveryApi: { enabled: true, media: { enabled: true } },
      workspaces: true,
      ...(options.whole
        ? {
            siteDir: root,
            stylesheetsDir: join(root, 'css'),
            scriptsDir: join(root, 'scripts'),
            publicDir: join(root, 'public'),
            componentsCacheDir: join(root, '.cache', 'components'),
            schemaWritable: true,
            cliTokens: true,
            remote: {
              enabled: true,
              environment: 'production',
              protected: false,
              approvals: false,
              maxUploadBytes: 16 * 1024 ** 2,
              access: 'all' as const,
            },
          }
        : {}),
      ...options.config,
    },
  })
  const db = h.server.db
  const done = async (response: Response, status = 200) => {
    expect(response.status, await response.clone().text()).toBe(status)
    return response
  }
  const language = async (isoCode: string, name: string, isMandatory = false) =>
    done(
      await h.post(`${V1}/language`, {
        isoCode,
        name,
        isDefault: false,
        isMandatory,
        fallbackIsoCode: null,
      }),
      201,
    )
  const languages = Array.isArray(options.languages)
    ? options.languages
    : options.languages === false
      ? []
      : [DE, FR]
  for (const iso of languages) await language(iso, iso === DE ? 'German' : 'French')
  const typeKey = async (alias: string, kind: 'document' | 'media' = 'document') =>
    (await new ContentTypeRepository(db, { kind }).byAlias(alias))?.key as string

  const upload = async (
    name: string,
    body: Uint8Array<ArrayBuffer> = picture(),
    as: Harness = h,
  ) => {
    const id = crypto.randomUUID()
    const form = new FormData()
    form.set('Id', id)
    form.set('File', new File([body], name))
    await done(await as.call(`${V1}/temporary-file`, { method: 'POST', body: form }), 201)
    return id
  }
  /** An `umbracoFile` value naming a new upload. */
  const file = async (
    culture: string | null,
    name: string,
    more: {
      body?: Uint8Array<ArrayBuffer>
      crops?: unknown[]
      focalPoint?: unknown
      as?: Harness
    } = {},
  ) => ({
    alias: 'umbracoFile',
    culture,
    segment: null,
    value: {
      src: '',
      temporaryFileId: await upload(name, more.body, more.as),
      crops: more.crops ?? [],
      focalPoint: more.focalPoint ?? null,
    },
  })
  const text = (alias: string, words: Words | undefined) =>
    entries(words).map(([culture, value]) => ({ alias, culture, segment: null, value }))
  const variants = (names: Words) =>
    entries(names).map(([culture, name]) => ({ culture, segment: null, name }))
  const send = (
    method: string,
    path: string,
    body?: unknown,
    { workspace, as = h }: { workspace?: string; as?: Harness } = {},
  ) =>
    as.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  type Where = { workspace?: string; as?: Harness }
  /** The answer to an item being made. */
  const tryCreate = async (
    names: Words,
    values: unknown[] = [],
    where: Where & { parent?: string; type?: string } = {},
  ) =>
    send(
      'POST',
      `${V1}/media`,
      {
        mediaType: { id: where.type ?? (await typeKey('brochure', 'media')) },
        parent: where.parent ? { id: where.parent } : null,
        values,
        variants: variants(names),
      },
      where,
    )
  const create = async (...args: Parameters<typeof tryCreate>) =>
    (await done(await tryCreate(...args), 201)).headers.get('umb-generated-resource') as string
  const read = async (key: string, where: Where = {}) =>
    (await (
      await done(await send('GET', `${V1}/media/${key}`, undefined, where))
    ).json()) as MediaResponse
  /** An item's names and values by language, empty ones left out. */
  const held = async (key: string, where: Where = {}) => {
    const media = await read(key, where)
    return {
      names: Object.fromEntries(media.variants.map((v) => [v.culture ?? 'all', v.name])),
      values: Object.fromEntries(
        media.values.flatMap((v) =>
          v.value === null || v.value === ''
            ? []
            : [[v.culture ? `${v.alias}@${v.culture}` : v.alias, v.value]],
        ),
      ) as Record<string, unknown>,
    }
  }
  const src = async (key: string, culture: string | null = null, where: Where = {}) =>
    (
      (await read(key, where)).values.find(
        (v) => v.alias === 'umbracoFile' && v.culture === culture,
      )?.value as { src?: string } | undefined
    )?.src ?? ''
  const trySave = (key: string, names: Words, values: unknown[], where: Where = {}) =>
    send('PUT', `${V1}/media/${key}`, { values, variants: variants(names) }, where)
  const save = async (...args: Parameters<typeof trySave>) => done(await trySave(...args))

  const pick = (mediaKey: string, more: Record<string, unknown> = {}) => ({
    key: crypto.randomUUID(),
    mediaKey,
    mediaTypeAlias: 'brochure',
    crops: [],
    focalPoint: null,
    ...more,
  })
  const blockValue = (type: string, alias: string, value: unknown) => ({
    key: crypto.randomUUID(),
    contentTypeKey: type,
    values: [
      {
        alias,
        culture: null,
        segment: null,
        value,
        editorAlias: alias === 'image' ? 'Umbraco.MediaPicker3' : 'Umbraco.BlockList',
      },
    ],
  })
  const blockList = (...contentData: Array<ReturnType<typeof blockValue>>) => ({
    layout: { 'Umbraco.BlockList': contentData.map((c) => ({ contentKey: c.key })) },
    contentData,
    settingsData: [],
    expose: contentData.map((c) => ({ contentKey: c.key, culture: null, segment: null })),
  })
  /** The values putting these items everywhere a page can show media. */
  const everywhere = async (keys: readonly string[], srcs: readonly string[] = []) => {
    const [figure, panel] = [await typeKey('figure'), await typeKey('panel')]
    const udi = (key: string) => `umb://media/${key.replaceAll('-', '')}`
    const figures = keys.map((key) => blockValue(figure, 'image', [pick(key)]))
    const nested = keys.map((key) => blockValue(figure, 'image', [pick(key)]))
    return {
      one: [pick(keys[0] as string)],
      several: keys.map((key) => pick(key)),
      body: {
        markup: `<p>${keys
          .map(
            (key, n) =>
              `<img src="${srcs[n] ?? '/media/old.png'}?width=9" alt="a" data-udi="${udi(key)}" />`,
          )
          .join('')}${keys.map((key) => `<a href="/{localLink:${udi(key)}}">m</a>`).join('')}</p>`,
        blocks: null,
      },
      links: keys.map((key) => ({
        name: 'Link',
        type: 'media',
        unique: key,
        url: null,
        target: null,
        queryString: null,
        icon: null,
        published: true,
      })),
      tree: keys.map(udi).join(','),
      blocks: blockList(...figures, blockValue(panel, 'inside', blockList(...nested))),
      ask: keys[0] as string,
    }
  }
  /** A page made and published, in each language on its host or, plain, in one for all. */
  const page = async (
    values: Record<string, unknown>,
    { plain = false, name = 'Home' }: { plain?: boolean; name?: string } = {},
  ) => {
    const cultures = plain ? [null] : options.languages === false ? [EN] : [EN, DE, FR]
    const made = await done(
      await h.post(`${V1}/document`, {
        documentType: { id: await typeKey(plain ? 'plain' : 'home') },
        parent: null,
        template: null,
        values: Object.entries(values).map(([alias, value]) => ({
          alias,
          culture: null,
          segment: null,
          value,
        })),
        variants: cultures.map((culture) => ({ culture, segment: null, name })),
      }),
      201,
    )
    const key = made.headers.get('umb-generated-resource') as string
    await done(
      await h.put(`${V1}/document/${key}/publish`, {
        publishSchedules: cultures.map((culture) => ({ culture })),
      }),
    )
    await done(
      await h.put(`${V1}/document/${key}/domains`, {
        defaultIsoCode: null,
        domains: (options.languages === false ? [EN] : [EN, DE, FR]).map((isoCode) => ({
          domainName: HOSTS[isoCode],
          isoCode,
        })),
      }),
    )
    return key
  }
  /** What a visitor to a language's host is shown, by the id of each place on the page. */
  const shown = async (culture: string, path = '/') => {
    const response = await h.server.fetch(new Request(`http://${HOSTS[culture]}${path}`))
    const html = await response.text()
    expect(response.status, html).toBe(200)
    return Object.fromEntries(
      [...html.matchAll(/<(i|div) id="(\w+)">([\s\S]*?)<\/\1>/g)].map((m) => [
        m[2] as string,
        (m[3] as string).replaceAll('&amp;', '&').trim(),
      ]),
    )
  }
  const delivery = (path: string, headers: Record<string, string> = {}) =>
    h.server.fetch(new Request(`http://localhost/umbraco/delivery/api/v2${path}`, { headers }))
  const served = async (url: string, headers: Record<string, string> = {}) =>
    (await h.server.fetch(new Request(`http://localhost${url}`, { headers }))).status
  /** Whether the store still holds the file served at an address. */
  const stored = (url: string) =>
    existsSync(join(root, 'media', ...url.replace(/^\/media\//, '').split('/')))

  /** The brochure type as its file now says, synced as a deploy does. */
  const retype = async (type: BrochureType) => {
    writeFiles(root, { 'components/media-types/brochure.type.ts': brochureTs(type) })
    const report = await syncSchemaDirectory(db, h.server.config, {
      nodeId: h.server.config.nodeId,
      revision: h.server.config.schemaRevision,
    })
    // The running site watches its files, and may have applied the change first.
    expect(['applied', 'skipped-same'], JSON.stringify(report)).toContain(report.action)
    await h.server.poll()
  }
  const workspace = async (name = 'Spring') =>
    ((await (await done(await send('POST', WORKSPACES, { name }), 201)).json()) as { key: string })
      .key
  const repo = () =>
    new DocumentRepository(db, { nodeState: h.server.schema.nodeState, kind: 'media' })
  const close = async () => {
    await db.close().catch(() => {})
    rmSync(root, { recursive: true, force: true })
  }
  return {
    h,
    db,
    root,
    send,
    done,
    language,
    typeKey,
    upload,
    file,
    text,
    tryCreate,
    create,
    read,
    held,
    src,
    trySave,
    save,
    pick,
    everywhere,
    page,
    shown,
    delivery,
    served,
    stored,
    retype,
    workspace,
    repo,
    close,
  }
}

export type MediaLanguageSite = Awaited<ReturnType<typeof mediaLanguageSite>>
