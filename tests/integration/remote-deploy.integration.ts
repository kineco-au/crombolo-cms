/**
 * A template edited on one machine reaching a site running on another, with
 * the real command line against a real second server: `pull`, then the view
 * changed, generated and checked, then sent with `push` or with `bundle
 * deploy`. A push replaces the remote environment, and refuses a protected one
 * without `--force`; a deploy applies the committed site and restarts the
 * remote, leaving content the laptop never had where it was. Where the remote
 * holds pushes for approval, a push waits until someone signed in as
 * themselves approves it, and the job that pushed it cannot. A pull with
 * --lazy-media brings no media files, and `media fetch` then fetches them.
 *
 * The command line signs in as a CI job does (story 160), from an identity
 * token a test issuer here signs, and names its site as a CI job does (story
 * 352), with CROMBOLO_PROFILE_URL and no profile, because a person's sign-in is kept
 * in the operating system's keychain, which a test machine may not have.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: it spawns
 * processes and boots servers. `bun run test:integration` runs it, and CI does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { join, resolve } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { managementApiPath, RemotePermissions } from '@crombolo/core'
import { connect, RemoteTrustRepository } from '@crombolo/data'
import { fileKeychain, saveSignIn } from '@crombolo/server/remote-credentials'
import { exportJWK, generateKeyPair, SignJWT } from 'jose'
import { publishedBeside } from '../support/published.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const REPOSITORY = 'acme/harbour'
const PASSWORD = 'integration-password'
const SECURITY = `${managementApiPath('/umbraco')}/security/back-office`

const TEMPLATE = `import type { PageProps } from '@crombolo/crombolo'

export default function Page({ model }: PageProps) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <p class="edited">Changed on the laptop</p>
      </body>
    </html>
  )
}
`

interface Run {
  args: string[]
  code: number
  out: string
}

interface Serving {
  url: string
  stop(): Promise<void>
}

let dir: string
let issuer = ''
let issuerServer: ReturnType<typeof Bun.serve>
let signingKey: CryptoKey
const running: Serving[] = []

beforeAll(async () => {
  mkdirSync(join(ROOT, 'output'), { recursive: true })
  dir = mkdtempSync(join(ROOT, 'output', 'remote-deploy-'))
  const pair = await generateKeyPair('RS256')
  signingKey = pair.privateKey
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: 'test', alg: 'RS256', use: 'sig' }
  // A self-managed GitLab, as far as the remote can tell: discovery and its keys.
  issuerServer = Bun.serve({
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url)
      if (pathname === '/.well-known/openid-configuration')
        return Response.json({ issuer, jwks_uri: `${issuer}/jwks` })
      if (pathname === '/jwks') return Response.json({ keys: [jwk] })
      return new Response('Not Found', { status: 404 })
    },
  })
  issuer = `http://localhost:${issuerServer.port}`
})

afterAll(async () => {
  for (const server of [...running]) await server.stop()
  issuerServer?.stop(true)
  if (dir) rmSync(dir, { recursive: true, force: true })
})

const siteDir = (name: string) => join(dir, name)

function environment(site: string, extra: Record<string, string> = {}): Record<string, string> {
  const inherited = { ...(process.env as Record<string, string>) }
  for (const name of [
    'CROMBOLO_SQLITE_FILE',
    'CROMBOLO_COMPONENTS_DIR',
    'CROMBOLO_SCHEMA_DIR',
    'CROMBOLO_MEDIA_DIR',
    'CROMBOLO_CSS_DIR',
    'CROMBOLO_SCRIPTS_DIR',
    'CROMBOLO_SITE_NAME',
    'CROMBOLO_ID_TOKEN',
    'CROMBOLO_PROFILE',
    'CROMBOLO_PROFILE_URL',
    'CROMBOLO_PROFILE_ENVIRONMENT',
    'ACTIONS_ID_TOKEN_REQUEST_URL',
    'ACTIONS_ID_TOKEN_REQUEST_TOKEN',
  ])
    delete inherited[name]
  return {
    ...inherited,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_LOGS_DIR: join(dir, 'logs', site),
    CROMBOLO_LOG_TO_CONSOLE: 'false',
    CROMBOLO_ADMIN_PASSWORD: PASSWORD,
    CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
    ...extra,
  }
}

async function cli(site: string, args: string[], extra: Record<string, string> = {}): Promise<Run> {
  const proc = Bun.spawn(['bun', CLI, ...args], {
    cwd: siteDir(site),
    env: environment(site, extra),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const timer = setTimeout(() => proc.kill(), 120_000)
  try {
    const [out, err] = await Promise.all([
      new Response(proc.stdout).text(),
      new Response(proc.stderr).text(),
    ])
    return { args, code: await proc.exited, out: `${out}${err}` }
  } finally {
    clearTimeout(timer)
  }
}

async function ok(site: string, args: string[], extra: Record<string, string> = {}) {
  const run = await publishedBeside(args, async (each) => {
    const ran = await cli(site, each, extra)
    return { ...ran, err: ran.out }
  })
  expect(run.code, `crombolo ${args.join(' ')}\n${run.out}`).toBe(0)
  return run
}

function git(site: string, ...args: string[]) {
  const run = Bun.spawnSync(['git', ...args], {
    cwd: siteDir(site),
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'Laptop',
      GIT_AUTHOR_EMAIL: 'laptop@example.test',
      GIT_COMMITTER_NAME: 'Laptop',
      GIT_COMMITTER_EMAIL: 'laptop@example.test',
    },
  })
  expect(run.exitCode, `git ${args.join(' ')}\n${run.stderr.toString()}`).toBe(0)
}

const GUIDE_FILE = `import { dataType } from '@crombolo/crombolo/schema'

export const guideFile = dataType({
  name: 'Guide file',
  editor: 'Umbraco.UploadField',
  editorUi: 'Umb.PropertyEditorUi.UploadField',
  config: { fileExtensions: ['guide'] },
})
`
const GUIDE = `import { mediaType } from '@crombolo/crombolo/schema'
import { guideFile } from '../data-types/guideFile.type.ts'

export const guide = mediaType({
  name: 'Guide',
  allowAtRoot: true,
  variesByCulture: true,
  properties: { umbracoFile: { type: guideFile, name: 'File', variesByCulture: true } },
})
`

/** A new site with a page type and a published home page, made with the command line. */
async function newSite(name: string) {
  mkdirSync(siteDir(name))
  await ok(name, ['init', '--name', 'Harbour', '--empty'])
  await ok(name, ['types', 'new', 'content-type', 'textPage', '--name', 'Text page', '--at-root'])
  await ok(name, ['content', 'new', '/Home', '--type', 'textPage', '--set', 'title=Home'])
}

/** Every file called `name` in the site's folder, outside its packages. */
function filesNamed(site: string, name: string): string[] {
  const found: string[] = []
  const walk = (at: string) => {
    for (const entry of readdirSync(at)) {
      if (entry === 'node_modules') continue
      const path = join(at, entry)
      if (statSync(path).isDirectory()) walk(path)
      else if (entry === name) found.push(path)
    }
  }
  walk(siteDir(site))
  return found
}

function sqliteFileOf(site: string): string {
  const walk = (at: string): string | undefined => {
    for (const entry of readdirSync(at)) {
      if (entry === 'node_modules') continue
      const path = join(at, entry)
      if (statSync(path).isDirectory()) {
        const found = walk(path)
        if (found) return found
      } else if (entry.endsWith('.sqlite')) return path
    }
    return undefined
  }
  const file = walk(siteDir(site))
  if (!file) throw new Error(`${site} has no SQLite file`)
  return file
}

/** Trusts the test issuer's jobs on `main` of the repository, for `permissions`, before the site starts. */
async function trustCi(site: string, permissions: string[]) {
  const db = await connect({ dialect: 'sqlite', file: sqliteFileOf(site) })
  try {
    await new RemoteTrustRepository(db).create(
      {
        name: 'The laptop, as CI',
        issuer,
        repository: REPOSITORY,
        refKind: 'branch',
        refValue: 'main',
        permissions,
      },
      'integration test',
    )
  } finally {
    await db.close()
  }
}

/** Starts `site` with `crombolo start`, which supervises it, so a remote restart works. */
async function serve(site: string, extra: Record<string, string> = {}): Promise<Serving> {
  const proc = Bun.spawn(['bun', CLI, 'start'], {
    cwd: siteDir(site),
    env: { ...environment(site, extra), NODE_ENV: 'production', PORT: '0' },
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const timer = setTimeout(() => proc.kill(), 60_000)
  const decoder = new TextDecoder()
  let banner = ''
  for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
    banner += decoder.decode(chunk)
    if (banner.includes('└─')) break
  }
  clearTimeout(timer)
  const url = /site\s+(http:\/\/\S+)/.exec(banner)?.[1] ?? ''
  if (!url) {
    const error = await new Response(proc.stderr).text()
    await proc.exited
    throw new Error(`${site} did not start:\n${banner}${error}`)
  }
  // Keep reading, so a full pipe never stalls the server.
  void (async () => {
    for await (const _ of proc.stdout as ReadableStream<Uint8Array>);
  })().catch(() => {})
  const server: Serving = {
    url,
    async stop() {
      proc.kill()
      await proc.exited
      running.splice(running.indexOf(server), 1)
    },
  }
  running.push(server)
  return server
}

/** A remote that takes the test issuer's jobs, `protected` or not, holding pushes for approval or not. */
const remoteSettings = (isProtected: boolean, approvals = false) => ({
  CROMBOLO_REMOTE_ACCESS: 'all',
  CROMBOLO_REMOTE_ENVIRONMENT: 'production',
  CROMBOLO_REMOTE_PROTECTED: isProtected ? 'true' : 'false',
  CROMBOLO_REMOTE_APPROVALS: approvals ? 'true' : 'false',
  CROMBOLO_REMOTE_OIDC_ISSUERS: issuer,
})

/**
 * What the laptop's CI job carries for one command: the site it acts on, and
 * an identity token for its origin. Each is exchanged once, as a job's are, so
 * every command gets a fresh one.
 */
const identityFor = (server: Serving) => () => tokenFor(server)

async function tokenFor(server: Serving): Promise<Record<string, string>> {
  const now = Math.floor(Date.now() / 1000)
  const token = await new SignJWT({
    project_path: REPOSITORY,
    ref: 'main',
    ref_type: 'branch',
    pipeline_id: '42',
    job_id: '7',
  })
    .setProtectedHeader({ alg: 'RS256', kid: 'test' })
    .setIssuer(issuer)
    .setAudience(new URL(server.url).origin)
    .setIssuedAt(now)
    .setExpirationTime(now + 1800)
    .setJti(randomUUID())
    .sign(signingKey)
  return {
    CROMBOLO_ID_TOKEN: token,
    CROMBOLO_PROFILE_URL: server.url,
    CROMBOLO_PROFILE_ENVIRONMENT: 'production',
  }
}

/**
 * The site's administrator, signed in as a person is: a device code approved in
 * the back office, and the sign-in kept in a credentials file, which stands in
 * for the keychain a test machine may not have.
 */
async function administratorOf(server: Serving, name: string): Promise<Record<string, string>> {
  const origin = new URL(server.url).origin
  const form = (path: string, fields: Record<string, string>) =>
    fetch(`${origin}${SECURITY}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    })
  const codes = (await (await form('device', { client_id: REMOTE_CLIENT_ID })).json()) as {
    device_code: string
    user_code: string
  }
  const login = await fetch(`${origin}${SECURITY}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: 'admin@crombolo.local', password: PASSWORD }),
  })
  expect(login.status).toBe(200)
  const cookie = login.headers
    .getSetCookie()
    .map((header) => header.split(';')[0])
    .join('; ')
  const decided = await fetch(`${origin}${SECURITY}/device/decide`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify({ userCode: codes.user_code, approve: true }),
  })
  expect(decided.status).toBe(204)
  const tokens = (await (
    await form('token', {
      grant_type: DEVICE_CODE_GRANT,
      device_code: codes.device_code,
      client_id: REMOTE_CLIENT_ID,
    })
  ).json()) as { access_token: string }
  const file = join(dir, `${name}-credentials`)
  await saveSignIn(fileKeychain(file), origin, {
    accessToken: tokens.access_token,
    refreshToken: '',
    expiresAt: Date.now() + 60 * 60_000,
    tokenUrl: `${origin}${SECURITY}/token`,
    clientId: REMOTE_CLIENT_ID,
  })
  return {
    CROMBOLO_CREDENTIALS: 'file',
    CROMBOLO_CREDENTIALS_FILE: file,
    CROMBOLO_PROFILE_URL: server.url,
    CROMBOLO_PROFILE_ENVIRONMENT: 'production',
  }
}

async function page(server: Serving, path: string): Promise<{ status: number; html: string }> {
  const response = await fetch(new URL(path, server.url))
  return { status: response.status, html: await response.text() }
}

/** The laptop: a site of its own, replaced by a pull from the site `identity` names. */
async function laptopFrom(name: string, identity: () => Promise<Record<string, string>>) {
  await newSite(name)
  await ok(name, ['pull', '--yes', '--backup-taken'], await identity())
}

/**
 * The live site trusts the laptop's key, as its operator would: it is in
 * production, so it applies a site bundle only from a key it trusts (story 316).
 */
async function trustLaptop(live: string, laptop: string) {
  const key = JSON.parse((await ok(laptop, ['site', 'key', '-o', 'json'])).out) as {
    publicKey: string
  }
  await ok(live, ['keys', 'trust', 'Laptop', key.publicKey, '--site'])
}

/** The template changed, its model types generated, and the views checked. */
async function editTemplate(name: string) {
  writeFileSync(join(siteDir(name), 'components', 'content-types', 'textPage.tsx'), TEMPLATE)
  await ok(name, ['generate'])
  await ok(name, ['components', 'check'])
}

describe('a template edited locally and pushed to a remote', () => {
  test('push replaces the remote, and a protected one needs --force', async () => {
    await newSite('live-push')
    // A whole-site push changes structure, so it needs that right as well as pushing,
    // and it replaces templates, which are code (story 336).
    await trustCi('live-push', [
      RemotePermissions.Pull,
      RemotePermissions.Push,
      RemotePermissions.PushProtected,
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
    ])
    const live = await serve('live-push', remoteSettings(true))
    const identity = identityFor(live)
    expect((await page(live, '/')).html).toContain('<h1>Home</h1>')

    await laptopFrom('laptop-push', identity)
    await trustLaptop('live-push', 'laptop-push')
    await editTemplate('laptop-push')

    // A dry run says what it would replace, and sends nothing.
    const dry = await ok('laptop-push', ['push', '--dry-run'], await identity())
    expect(dry.out).toContain('Nothing was sent')
    expect((await page(live, '/')).html).not.toContain('Changed on the laptop')

    // The environment is protected: refused without --force, and nothing changes.
    const refused = await cli('laptop-push', ['push'], await identity())
    expect(refused.code, refused.out).not.toBe(0)
    expect((await page(live, '/')).html).not.toContain('Changed on the laptop')

    await ok('laptop-push', ['push', '--force', '--auto-approve'], await identity())
    const after = await page(live, '/')
    expect(after.status).toBe(200)
    expect(after.html).toContain('<h1>Home</h1>')
    expect(after.html).toContain('<p class="edited">Changed on the laptop</p>')
  }, 600_000)
})

describe('a template edited locally and deployed to a remote', () => {
  test('bundle deploy applies the committed site, restarts the remote, and keeps its content', async () => {
    await newSite('live-deploy')
    await trustCi('live-deploy', [
      RemotePermissions.Pull,
      RemotePermissions.Push,
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
      RemotePermissions.ApplyChanges,
    ])
    const live = await serve('live-deploy', remoteSettings(false))
    const identity = identityFor(live)

    await laptopFrom('laptop-deploy', identity)
    await trustLaptop('live-deploy', 'laptop-deploy')
    git('laptop-deploy', 'init', '--quiet', '--initial-branch', 'main')
    git('laptop-deploy', 'add', '-A')
    git('laptop-deploy', 'commit', '--quiet', '-m', 'pulled from live')

    // Written on the remote after the laptop pulled: the laptop never has it.
    await ok('live-deploy', [
      'content',
      'new',
      '/News',
      '--type',
      'textPage',
      '--set',
      'title=News',
    ])

    await editTemplate('laptop-deploy')
    // A deploy sends only what is committed.
    const dirty = await cli('laptop-deploy', ['site', 'deploy', '--yes'], await identity())
    expect(dirty.code, dirty.out).not.toBe(0)
    expect(dirty.out).toContain('not committed')
    git('laptop-deploy', 'add', '-A')
    git('laptop-deploy', 'commit', '--quiet', '-m', 'the page template says where it was changed')

    let deployed = await cli('laptop-deploy', ['site', 'deploy', '--yes'], await identity())
    // A change to the definitions raises the site's version first, which is committed in turn.
    if (deployed.code !== 0 && deployed.out.includes('not yet committed')) {
      git('laptop-deploy', 'add', '-A')
      git('laptop-deploy', 'commit', '--quiet', '-m', 'the raised version')
      deployed = await cli('laptop-deploy', ['site', 'deploy', '--yes'], await identity())
    }
    expect(deployed.code, deployed.out).toBe(0)
    // As the walkthrough says it: a site named by its address is called by its host alone.
    const said = deployed.out.split('\n').find((line) => line.startsWith('Deployed: ')) ?? ''
    expect(said.replace(/[0-9a-f-]{36}/, '…')).toStartWith(
      `Deployed: the change … is live on ${new URL(live.url).host}. `,
    )

    const home = await page(live, '/')
    expect(home.status).toBe(200)
    expect(home.html).toContain('<p class="edited">Changed on the laptop</p>')
    // What the remote had and the laptop did not is still there, in the new template.
    const news = await page(live, '/news')
    expect(news.status).toBe(200)
    expect(news.html).toContain('<h1>News</h1>')
    expect(news.html).toContain('Changed on the laptop')
  }, 600_000)
})

describe('media in two languages deployed to a remote', () => {
  test('each language gets its own file there, and one changed is the only one replaced', async () => {
    await newSite('live-guides')
    const typed = (path: string) => join(siteDir('live-guides'), path)
    for (const folder of ['components/data-types', 'components/media-types'])
      mkdirSync(typed(folder), { recursive: true })
    writeFileSync(typed('components/data-types/guideFile.type.ts'), GUIDE_FILE)
    writeFileSync(typed('components/media-types/guide.type.ts'), GUIDE)
    await ok('live-guides', ['languages', 'add', 'de-DE'])
    await trustCi('live-guides', [
      RemotePermissions.Pull,
      RemotePermissions.Push,
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
      RemotePermissions.ApplyChanges,
    ])
    const live = await serve('live-guides', remoteSettings(false))
    const identity = identityFor(live)
    await laptopFrom('laptop-guides', identity)
    await trustLaptop('live-guides', 'laptop-guides')

    const media = join(siteDir('laptop-guides'), 'content', 'media')
    mkdirSync(media, { recursive: true })
    writeFileSync(join(media, 'hours.guide'), 'open')
    writeFileSync(join(media, 'hours.de-DE.guide'), 'offen')
    git('laptop-guides', 'init', '--quiet', '--initial-branch', 'main')
    const deploy = async (message: string) => {
      git('laptop-guides', 'add', '-A')
      git('laptop-guides', 'commit', '--quiet', '-m', message)
      let sent = await cli('laptop-guides', ['site', 'deploy', '--yes'], await identity())
      if (sent.code !== 0 && sent.out.includes('not yet committed')) {
        git('laptop-guides', 'add', '-A')
        git('laptop-guides', 'commit', '--quiet', '-m', 'the raised version')
        sent = await cli('laptop-guides', ['site', 'deploy', '--yes'], await identity())
      }
      expect(sent.code, sent.out).toBe(0)
      return sent.out
    }
    const held = async (name: string) => {
      const out = join(dir, name)
      await ok('live-guides', ['media', 'export', '--out', out])
      return Object.fromEntries(
        readdirSync(out)
          .filter((file) => file.endsWith('.guide'))
          .map((file) => [file, readFileSync(join(out, file), 'utf8')]),
      )
    }

    await deploy('opening hours, in English and German')
    expect(await held('guides-first')).toEqual({
      'hours.guide': 'open',
      'hours.de-DE.guide': 'offen',
    })

    writeFileSync(join(media, 'hours.de-DE.guide'), 'länger offen')
    const said = await deploy('the German hours change')
    expect(await held('guides-second'), said).toEqual({
      'hours.guide': 'open',
      'hours.de-DE.guide': 'länger offen',
    })
  }, 600_000)
})

describe('a push to a remote that holds pushes for approval', () => {
  test('waits for someone signed in as themselves, and is applied once they approve it', async () => {
    await newSite('live-held')
    await trustCi('live-held', [
      RemotePermissions.Pull,
      RemotePermissions.Push,
      RemotePermissions.PushProtected,
      RemotePermissions.ApplyTypes,
      RemotePermissions.InstallCode,
    ])
    const live = await serve('live-held', remoteSettings(true, true))
    const identity = identityFor(live)

    await laptopFrom('laptop-held', identity)
    await trustLaptop('live-held', 'laptop-held')
    await editTemplate('laptop-held')

    // The push is sent and then waits: it says so, with the job, and does not end.
    const pushing = Bun.spawn(['bun', CLI, 'push', '--force', '--auto-approve', '--no-browser'], {
      cwd: siteDir('laptop-held'),
      env: environment('laptop-held', await identity()),
      stdin: 'ignore',
      stdout: 'pipe',
      stderr: 'pipe',
    })
    const timer = setTimeout(() => pushing.kill(), 300_000)
    const out = new Response(pushing.stdout).text()
    const decoder = new TextDecoder()
    let said = ''
    let job = ''
    try {
      for await (const chunk of pushing.stderr as ReadableStream<Uint8Array>) {
        said += decoder.decode(chunk)
        if (job) continue
        const waiting = /waiting\s+for someone else to approve it/.test(said)
        const id = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/.exec(said)?.[0]
        if (!waiting || !id) continue
        job = id
        expect((await page(live, '/')).html).not.toContain('Changed on the laptop')

        // The job that pushed it cannot approve it, and nor can any other job.
        const byCi = await cli('laptop-held', ['remote', 'approve', job], await identity())
        expect(byCi.code, byCi.out).not.toBe(0)
        expect((await page(live, '/')).html).not.toContain('Changed on the laptop')

        const administrator = await administratorOf(live, 'live-held')
        const approved = await ok(
          'live-held',
          ['remote', 'approve', job, '--comment', 'Checked the template'],
          administrator,
        )
        expect(approved.out).toContain('push queued: Checked the template')
      }
    } finally {
      clearTimeout(timer)
    }
    expect(job, said).not.toBe('')
    expect(await pushing.exited, `${said}${await out}`).toBe(0)

    const after = await page(live, '/')
    expect(after.status).toBe(200)
    expect(after.html).toContain('<p class="edited">Changed on the laptop</p>')
    const done = await ok(
      'live-held',
      ['remote', 'job', job],
      await administratorOf(live, 'live-held'),
    )
    expect(done.out).toContain('push done')
    expect(done.out).toContain('approved: Checked the template')
  }, 600_000)
})

describe('a site pulled without its media files', () => {
  test('pull --lazy-media brings none, and media fetch brings each once', async () => {
    await newSite('live-lazy')
    // The smallest PNG there is: one transparent pixel.
    const pixel = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    )
    mkdirSync(join(dir, 'lazy-upload', 'images'), { recursive: true })
    writeFileSync(join(dir, 'lazy-upload', 'images', 'pixel.png'), pixel)
    await ok('live-lazy', ['media', 'import', join(dir, 'lazy-upload')])
    const live = await serve('live-lazy', remoteSettings(false))

    // Signed in as a person: media fetch reads the sign-in the laptop keeps.
    const administrator = await administratorOf(live, 'laptop-lazy')
    await newSite('laptop-lazy')
    const pulled = await ok(
      'laptop-lazy',
      ['pull', '--yes', '--backup-taken', '--lazy-media'],
      administrator,
    )
    expect(pulled.out).toContain('1 file(s) fetched from')
    expect(filesNamed('laptop-lazy', 'pixel.png')).toEqual([])
    // The media item came with the pull; its file did not.
    const listed = await ok('laptop-lazy', ['media', 'list', '--under', '/images'], administrator)
    expect(listed.out).toContain('pixel.png')

    const fetched = await ok('laptop-lazy', ['media', 'fetch'], administrator)
    expect(fetched.out).toContain('1 fetched')
    const [file, ...more] = filesNamed('laptop-lazy', 'pixel.png')
    expect(more).toEqual([])
    expect(readFileSync(file as string).equals(pixel)).toBe(true)

    const again = await ok('laptop-lazy', ['media', 'fetch'], administrator)
    expect(again.out).toContain('0 fetched')
    expect(again.out).toContain('1 already here')
  }, 600_000)

  test('a media item in two languages: each file is fetched once, and shown in its language', async () => {
    const uploads = join(dir, 'lazy-languages')
    mkdirSync(uploads, { recursive: true })
    writeFileSync(join(uploads, 'hours.guide'), 'open')
    writeFileSync(join(uploads, 'hours.de-DE.guide'), 'offen')
    for (const site of ['live-languages', 'laptop-languages']) {
      await newSite(site)
      const at = (path: string) => join(siteDir(site), path)
      for (const folder of ['components/data-types', 'components/media-types'])
        mkdirSync(at(folder), { recursive: true })
      writeFileSync(at('components/data-types/guideFile.type.ts'), GUIDE_FILE)
      writeFileSync(at('components/media-types/guide.type.ts'), GUIDE)
    }
    await ok('live-languages', ['languages', 'add', 'de-DE'])
    await ok('live-languages', ['media', 'import', uploads])
    const live = await serve('live-languages', remoteSettings(false))
    const administrator = await administratorOf(live, 'laptop-languages')
    await ok('laptop-languages', ['pull', '--yes', '--backup-taken', '--lazy-media'], administrator)
    expect(filesNamed('laptop-languages', 'hours.guide')).toEqual([])
    const fetched = await ok('laptop-languages', ['media', 'fetch'], administrator)
    expect(fetched.out).toContain('2 fetched')
    const out = join(dir, 'lazy-languages-out')
    await ok('laptop-languages', ['media', 'export', '--out', out], administrator)
    expect(readFileSync(join(out, 'hours.guide'), 'utf8')).toBe('open')
    expect(readFileSync(join(out, 'hours.de-DE.guide'), 'utf8')).toBe('offen')
    const again = await ok('laptop-languages', ['media', 'fetch'], administrator)
    expect(again.out).toContain('2 already here')
  }, 600_000)
})
