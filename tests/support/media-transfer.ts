/**
 * A hosted site for `media import` and `media export` with --profile (story 845): one in
 * English, German and French with a media type in each language, reached through a listener
 * that keeps what was asked of it and may answer in the site's place.
 */

import { expect } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { CliTokenPermissions, MediaPermissions, RemotePermissions } from '@crombolo/core'
import type { CromboloConfig } from '@crombolo/server'
import type { Ran } from './command.ts'
import { BACKOFFICE, type Harness, signInAsGroup, V1 } from './harness.ts'
import { mediaLanguageSite } from './media-languages.ts'
import { commandBesideLive } from './published.ts'

export const MEDIA_TRANSFER_TYPES = {
  'components/data-types/guideFile.type.ts': `import { dataType } from '@crombolo/crombolo/schema'

export const guideFile = dataType({
  name: 'Guide file',
  editor: 'Umbraco.UploadField',
  editorUi: 'Umb.PropertyEditorUi.UploadField',
  config: { fileExtensions: ['guide'] },
})
`,
  'components/media-types/guide.type.ts': `import { label, mediaType, textstring } from '@crombolo/crombolo/schema'
import { guideFile } from '../data-types/guideFile.type.ts'

export const guide = mediaType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  properties: {
    umbracoFile: { type: guideFile, name: 'File', variesByCulture: true },
    umbracoExtension: { type: label, name: 'Type', variesByCulture: true },
    altText: { type: textstring, name: 'Alternative text', variesByCulture: true },
  },
})
`,
}

const REVIEW = `import { workflow } from '@crombolo/crombolo/schema'

export const brand = workflow({
  name: 'Brand',
  appliesTo: { kinds: ['media'] },
  stages: [{ alias: 'review', approvers: ['editor'] }],
})
`

export interface HostedOptions {
  config?: Partial<CromboloConfig>
  remote?: Partial<CromboloConfig['remote']>
  /** Whether a workflow covers media. */
  covered?: boolean
  /** More of the site's files. */
  files?: Record<string, string>
}

export async function hostedMedia(
  cleanup: Array<() => Promise<unknown> | unknown>,
  options: HostedOptions = {},
) {
  const s = await mediaLanguageSite({
    type: { varies: false },
    whole: true,
    files: {
      ...MEDIA_TRANSFER_TYPES,
      ...options.files,
      ...(options.covered ? { 'components/workflows/brand.ts': REVIEW } : {}),
    },
    config: {
      ...options.config,
      remote: {
        enabled: true,
        environment: 'production',
        protected: false,
        approvals: false,
        maxUploadBytes: 100_000,
        access: 'all',
        ...options.remote,
      } as CromboloConfig['remote'],
    },
  })
  const asked: string[] = []
  const state: {
    instead?: (
      request: Request,
      asked: string,
    ) => Response | undefined | Promise<Response | undefined>
  } = {}
  const listening = Bun.serve({
    port: 0,
    // As the site's own listener answers what no route caught.
    error: () => new Response('Internal server error', { status: 500 }),
    async fetch(request) {
      const what = `${request.method} ${new URL(request.url).pathname.replace(/^.*\/environments\/production\//, '')}`
      asked.push(what)
      return (await state.instead?.(request, what)) ?? s.h.server.fetch(request)
    },
  })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'media-transfer-'))
  cleanup.push(async () => {
    await listening.stop(true)
    await s.close()
    rmSync(dir, { recursive: true, force: true })
  })
  writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "http://localhost:${listening.port}"\n`)
  const tokenFor = async (person: Harness) => {
    const made = await person.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'media' })
    expect(made.status, await made.clone().text()).toBeLessThan(300)
    return ((await made.json()) as { token: string }).token
  }
  const own = await tokenFor(s.h)
  const runAs = (token: string, args: readonly string[]): Promise<Ran> =>
    commandBesideLive([...args, '--profile', 'prod'], {
      cwd: dir,
      env: {
        ...process.env,
        CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
        CROMBOLO_TOKEN: token,
      },
    })
  const put = (path: string, body: string | Uint8Array) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), body)
  }
  /** The token of someone whose media starts at a folder. */
  const personAt = async (alias: string, folder: string) => {
    const made = await s.h.post(`${V1}/user-group`, {
      name: alias,
      alias,
      // A place under Content needs Content too (story 385).
      sections: ['Umb.Section.Content', 'Umb.Section.Media'],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: null,
      mediaRootAccess: false,
      mediaStartNode: { id: folder },
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [
        MediaPermissions.Read,
        MediaPermissions.Update,
        CliTokenPermissions.Create,
        RemotePermissions.Pull,
      ],
      permissions: [],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    return tokenFor(await signInAsGroup(s.h, alias, `${alias}@example.com`))
  }
  return {
    s,
    dir,
    put,
    /** What was asked of the site since the last call. */
    asked: () => asked.splice(0),
    state,
    run: (...args: string[]) => runAs(own, args),
    runAs,
    personAt,
    /** A route asked straight, as someone's token. */
    route: (path: string, init: RequestInit = {}, token = own) =>
      s.h.server.fetch(
        new Request(
          `http://localhost:${listening.port}/crombolo/remote/v1/environments/production/${path}`,
          {
            ...init,
            headers: { authorization: `Bearer ${token}`, ...(init.headers as object) },
          },
        ),
      ),
  }
}
