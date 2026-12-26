/**
 * A site whose extensions its host installs (story 824), and a registry stub with versions of
 * one shop extension for it.
 */
import { readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  type CromboloConfig,
  type ExtensionHost,
  installExtension,
  removeExtension,
} from '@crombolo/crombolo/host'
import { fixtureDir, integrityOf, packDirectory, siteDeclaring } from './bundles.ts'
import type { FakeHost } from './extension-host.ts'
import { npmSearch } from './npm-search.ts'

export interface ShopVersion {
  version: string
  permissions?: Record<string, unknown>
  /** No server half: a menu entry alone. */
  screens?: boolean
  /** The package's name, `@acme/shop` unless given. */
  name?: string
  /** The CMS it says it needs; this one unless given, and `null` says nothing. */
  needs?: string | null
}

const SERVER = (version: string) => `import { route } from '@crombolo/common'
export function shop(settings) {
  return {
    id: 'shop',
    section: 'settings',
    capabilities: ['api'],
    routes: [route('about', { GET: () => Response.json({ version: '${version}', settings }) }, { audience: 'backoffice' })],
  }
}
`

export function shopPackage({
  version,
  permissions,
  screens,
  needs,
  name = '@acme/shop',
}: ShopVersion) {
  const site = siteDeclaring('host-shop', {
    [name]: {
      json: {
        version,
        ...(screens ? {} : { exports: './index.js' }),
        ...(needs === undefined
          ? {}
          : { peerDependencies: needs === null ? {} : { '@crombolo/crombolo': needs } }),
        peerDependenciesMeta: { '@crombolo/crombolo': { optional: true } },
        crombolo: {
          id: 'shop',
          name: 'Shop',
          schemaVersion: 4,
          permissions: permissions ?? { 'content.read': 'Shows pages' },
          ...(screens
            ? {
                extensions: [
                  { type: 'menuItem', alias: 'shop.m', name: 'Shop', meta: { label: 'Shop' } },
                ],
              }
            : {
                server: 'shop',
                settings: {
                  greeting: { label: 'Greeting', type: 'text', default: 'hello' },
                  key: { label: 'Key', type: 'text', secret: true },
                },
              }),
        },
      },
      ...(screens ? {} : { files: { 'index.js': SERVER(version) } }),
    },
  })
  try {
    const dir = fixtureDir(site, name)
    return {
      json: JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
        name: string
        version: string
      },
      tarball: packDirectory(dir),
    }
  } finally {
    rmSync(site, { recursive: true, force: true })
  }
}

/** A registry of whatever is published to it, which it also finds by search. */
export function registryStub() {
  const packages = new Map<
    string,
    Map<string, { json: object; tarball: Uint8Array<ArrayBuffer> }>
  >()
  /** What is asked of it, in order: a package's name, or a tarball's path. */
  const asked: string[] = []
  let marked: string | undefined
  let afterRead: (() => void) | undefined
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      const path = decodeURIComponent(url.pathname.slice(1))
      if (path === '-/v1/search')
        return npmSearch(
          url,
          [...packages].map(([name, versions]) => ({
            name,
            version: [...versions.keys()].at(-1),
            description: `The ${name}`,
            keywords: ['crombolo-extension'],
          })),
        )
      asked.push(path)
      const file = /^-\/(.+)\/([^/]+)\.tgz$/.exec(path)
      if (file) {
        const found = packages.get(file[1] as string)?.get(file[2] as string)
        return found ? new Response(found.tarball) : new Response('Not Found', { status: 404 })
      }
      const versions = packages.get(path)
      if (!versions) return new Response('Not Found', { status: 404 })
      const answer = Response.json({
        name: path,
        'dist-tags': { latest: marked ?? [...versions.keys()].at(-1) },
        versions: Object.fromEntries(
          [...versions].map(([version, { json, tarball }]) => [
            version,
            {
              ...json,
              dist: {
                tarball: `${url.origin}/-/${path}/${version}.tgz`,
                integrity: integrityOf(tarball),
              },
            },
          ]),
        ),
      })
      afterRead?.()
      return answer
    },
  })
  return {
    url: `http://localhost:${server.port}`,
    asked,
    /** Marks a version as the latest, as a publisher can; the last published otherwise. */
    markLatest(version: string | undefined) {
      marked = version
    },
    /** Runs once a package has been read, as someone publishing just then. */
    onceRead(then: () => void) {
      afterRead = () => {
        afterRead = undefined
        then()
      }
    },
    clear() {
      packages.clear()
      asked.length = 0
      marked = undefined
      afterRead = undefined
    },
    publish({ json, tarball }: ReturnType<typeof shopPackage>) {
      const versions = packages.get(json.name) ?? new Map()
      versions.set(json.version, { json, tarball })
      packages.set(json.name, versions)
      return integrityOf(tarball)
    },
    stop: () => server.stop(true),
  }
}

/** Has the host put files in place, and take them out, in each server's own folder. */
export function movesFiles(host: FakeHost, registry: string, ...folders: string[]): void {
  host.does = async (request) => {
    for (const siteDir of folders) {
      if (request.what === 'remove') removeExtension(siteDir, request.id)
      if (request.what !== 'install' && request.what !== 'upgrade') continue
      const landed = await installExtension(siteDir, {
        name: request.package,
        version: request.version,
        integrity: request.integrity,
        registry,
      })
      if (!landed.ok) throw new Error(landed.problems.join('; '))
    }
  }
}

export const hostSite = (): string => siteDeclaring('host-site', {})

export const hostConfig = (
  siteDir: string,
  registry: string,
  host: ExtensionHost,
): Partial<CromboloConfig> => ({
  siteDir,
  componentsDir: join(siteDir, 'components'),
  sqliteFile: join(siteDir, 'site.sqlite'),
  npmRegistry: registry,
  runtimeInstalls: false,
  installsElsewhere: { message: 'Somewhere else.' },
  installsThrough: host,
})

/** Rewrites what one server holds of an installed version, its record and lockfile aside. */
export function changeLanded(siteDir: string, change: (json: Record<string, unknown>) => void) {
  const file = join(fixtureDir(siteDir, '@acme/shop'), 'package.json')
  const json = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>
  change(json)
  // Replaced, not written into: bun may have linked it to its cache, which later installs read.
  rmSync(file)
  writeFileSync(file, JSON.stringify(json))
}
