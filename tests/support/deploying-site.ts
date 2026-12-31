/**
 * A site deployed from its repository (story 837): pages, templates, a route and shared
 * components, with its own bundle packed as a deployment sends it, less what was deleted there.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { ContentTypeRepository } from '@crombolo/data'
import { type CromboloConfig, REMOTE_API_PATH } from '@crombolo/server'
import {
  type BundleFile,
  type ContentSet,
  loadBundle,
  writeBundle,
  writeBundlePackage,
} from '@crombolo/transfer'
import { exportSite } from '../../packages/server/src/site-file.ts'
import { writeNpmTarball } from '../../packages/server/src/tar.ts'
import {
  BACKOFFICE,
  giveAdminsInstallCode,
  type Harness,
  ORIGIN,
  signedInServer,
  V1,
} from './harness.ts'
import { pagesInMain } from './in-main.ts'
import { SCHEMA_TS, writeFiles } from './schema-files.ts'

const pageOf = (alias: string, name: string) =>
  `import { pageType, textstring } from '@crombolo/crombolo/schema'

export const ${alias} = pageType({
  name: '${name}',
  allowAtRoot: true,
  properties: { title: { type: textstring, name: 'Title' } },
})
`

export const OLD_ROUTE = 'components/routes/old.ts'
export const CARD = 'components/shared/card.tsx'
export const LONE = 'components/shared/lone.tsx'
export const PAGE_VIEW = 'components/content-types/contentPage.tsx'
export const NOTICE_VIEW = 'components/content-types/notice.tsx'

export const FILES: Record<string, string> = {
  'schema/schema.ts': SCHEMA_TS,
  'components/content-types/contentPage.type.ts': pageOf('contentPage', 'Page'),
  [PAGE_VIEW]: `import { Card } from '../shared/card'

export default () => (
  <main>
    <Card />
  </main>
)
`,
  'components/content-types/notice.type.ts': pageOf('notice', 'Notice'),
  [NOTICE_VIEW]: 'export default () => <aside />\n',
  [CARD]: 'export const Card = () => <p>Card</p>\n',
  [LONE]: 'export const Lone = () => <p>Lone</p>\n',
  [OLD_ROUTE]: `import { ok, route } from '@crombolo/crombolo/routes'

export const old = route('/api/old', { GET: () => ok({ by: 'old' }) })
`,
}

export const sha256 = (text: string | Uint8Array) =>
  new Bun.CryptoHasher('sha256').update(text).digest('hex')

/** The site's folder; `more` adds files to it. */
export function deployedFolder(more: Record<string, string> = {}, given?: string): string {
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const root = given ?? mkdtempSync(join(process.cwd(), 'output', 'deploying-'))
  writeFiles(root, { ...FILES, ...more })
  return root
}

/** This site's own bundle as its repository has it, after `change`. */
export async function deployment(
  h: Harness,
  change: (
    files: Map<string, string>,
    set: ContentSet,
    /** What isn't text, or is to be exactly these bytes. */
    bytes: Map<string, Uint8Array>,
  ) => void = () => {},
): Promise<Uint8Array> {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'deployment-'))
  try {
    const out = join(dir, 'site.tgz')
    await exportSite(h.server.db, h.server.config, { out })
    await new Bun.Archive(new Uint8Array(readFileSync(out))).extract(dir)
    const loaded = loadBundle(join(dir, 'package'))
    if (!loaded.set) throw new Error(JSON.stringify(loaded.problems))
    const texts = new Map<string, string>()
    for (const [path, onDisk] of loaded.files) texts.set(path, readFileSync(onDisk, 'utf8'))
    const bytes = new Map<string, Uint8Array>()
    change(texts, loaded.set, bytes)
    const payload = writeBundle(
      { ...loaded.set, manifest: { ...loaded.set.manifest, id: crypto.randomUUID() } },
      new Map(),
      [
        ...[...texts].map(([path, text]): BundleFile => ({ path, text })),
        ...[...bytes].map(([path, held]): BundleFile => ({ path, bytes: held })),
      ],
      { bundleType: 'site' },
    )
    const encoder = new TextEncoder()
    return writeNpmTarball(
      writeBundlePackage(payload, {
        name: 'riverside-site',
        version: '1.0.0',
        id: 'riverside-site',
        label: 'Riverside',
        private: true,
        peerRange: '>=0.0.0',
        bundleType: 'site',
      }).map((f) => ({ path: f.path, bytes: f.bytes ?? encoder.encode(f.text ?? '') })),
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

export interface Applied {
  title?: string
  code?: string
  detail?: string
  items?: string[]
  workspace: { key: string; name: string } | null
  change?: { id: string; name: string } | null
  notSent?: { message: string; items: string[] } | null
  request?: { workflows: string[] } | null
  deletes?: {
    deleted: string[]
    kept: Array<{ path: string; why: string; says: string; pages?: number; livePages?: number }>
    gone: string[]
  }
}

/** The site served, its administrator signed in and allowed to install code. */
export async function deployingSite(
  options: { files?: Record<string, string>; config?: Partial<CromboloConfig> } = {},
) {
  const root = deployedFolder(options.files)
  const h = await signedInServer({
    eachPublished: true,
    config: {
      siteDir: root,
      schemaDir: join(root, 'schema'),
      componentsDir: join(root, 'components'),
      componentsCacheDir: join(root, '.cache', 'components'),
      mediaDir: join(root, 'media'),
      stylesheetsDir: join(root, 'css'),
      scriptsDir: join(root, 'scripts'),
      publicDir: join(root, 'public'),
      schemaWritable: true,
      workspaces: true,
      runtimeInstalls: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 3,
        access: 'all',
      },
      ...options.config,
    },
  })
  await giveAdminsInstallCode(h)
  const send = (method: string, path: string, body?: unknown, workspace?: string) =>
    h.call(path, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(workspace ? { 'crombolo-workspace': workspace } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  const ok = async (response: Response) => {
    if (!response.ok) throw new Error(`${response.status} ${await response.text()}`)
    return response
  }
  /** A page of a type, live or taken down, in Main or in a workspace. */
  const page = async (alias: string, name: string, live = true, workspace?: string) => {
    if (!workspace) {
      const [made] = await pagesInMain(h, [
        { type: alias, name, values: { title: name }, ...(live ? {} : { down: true }) },
      ])
      return made as string
    }
    const type = (await new ContentTypeRepository(h.server.db).byAlias(alias))?.key as string
    const made = await ok(
      await send(
        'POST',
        `${V1}/document`,
        {
          documentType: { id: type },
          template: null,
          parent: null,
          values: [{ alias: 'title', culture: null, segment: null, value: name }],
          variants: [{ culture: null, segment: null, name }],
        },
        workspace,
      ),
    )
    return made.headers.get('umb-generated-resource') as string
  }
  /** A bundle applied as `site apply --profile` sends one. */
  const apply = async (bytes: Uint8Array, asked: Record<string, unknown> = {}, as = h) => {
    const response = await as.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/production/bundles`, {
        method: 'PUT',
        headers: {
          cookie: as.cookie(),
          'content-type': 'application/gzip',
          'crombolo-sha256': sha256(bytes),
          'crombolo-options': JSON.stringify({ workspace: 'Deploy', new: true, ...asked }),
        },
        body: new Blob([bytes as Uint8Array<ArrayBuffer>]),
      }),
    )
    return { status: response.status, body: (await response.json()) as Applied }
  }
  const workspaces = `${BACKOFFICE}/crombolo/api/workspaces`
  return {
    h,
    root,
    send,
    ok,
    page,
    apply,
    workspaces,
    editable: async (key: string) => ok(await send('POST', `${workspaces}/${key}/editable`, {})),
    diff: async (key: string) =>
      (await (await ok(await send('GET', `${workspaces}/${key}/diff`))).json()) as {
        files: Array<{ path: string; now?: string | null }>
      },
    publish: async (key: string, accept: string[] = []) => {
      const response = await send('POST', `${workspaces}/${key}/publish`, { accept })
      return { status: response.status, says: await response.text() }
    },
    text: (path: string) => readFileSync(join(root, path), 'utf8'),
    async close() {
      await h.db.close().catch(() => {})
      rmSync(root, { recursive: true, force: true })
    },
  }
}

export type DeployingSite = Awaited<ReturnType<typeof deployingSite>>
