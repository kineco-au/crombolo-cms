/**
 * Story 386 end to end: a workspace opened and changed with the real command line on a
 * site in a folder, pushed to another copy run with `crombolo start`, and pushed again by its
 * link with no site named (story 730), where it waits unmerged while the live site serves what it did, and merged there from the command
 * line, signed in as its administrator, with nothing asked.
 *
 * Named `*.integration.ts`, so `bun test` does not collect it: it spawns
 * processes and boots servers. `bun run test:integration` runs it, and CI does.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { publishedBeside } from '../support/published.ts'
import { BackOffice, SECURITY, WORKSPACES } from './support/back-office.ts'

const ROOT = resolve(import.meta.dir, '..', '..')
const CLI = join(ROOT, 'packages/cli/bin/crombolo.ts')
const PASSWORD = 'integration-password'
const REMOTE = '/crombolo/remote/v1/environments/production'

const TEMPLATE = `import type { PageProps } from '@crombolo/crombolo'

export default function Page({ model }: PageProps) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
`

let dir: string

function environment(): Record<string, string> {
  const inherited = { ...(process.env as Record<string, string>) }
  for (const name of [
    'CROMBOLO_SQLITE_FILE',
    'CROMBOLO_COMPONENTS_DIR',
    'CROMBOLO_SCHEMA_DIR',
    'CROMBOLO_MEDIA_DIR',
    'CROMBOLO_CSS_DIR',
    'CROMBOLO_SCRIPTS_DIR',
    'CROMBOLO_SITE_NAME',
    'CROMBOLO_PROFILE',
    'CROMBOLO_PROFILE_URL',
  ])
    delete inherited[name]
  return {
    ...inherited,
    CROMBOLO_DB: 'sqlite',
    CROMBOLO_LOGS_DIR: join(dir, 'logs'),
    CROMBOLO_LOG_TO_CONSOLE: 'false',
    CROMBOLO_ADMIN_PASSWORD: PASSWORD,
    CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
    CROMBOLO_CLI_ACCESS: 'open',
  }
}

async function ran(cwd: string, args: string[]) {
  const proc = Bun.spawn(['bun', CLI, ...args], {
    cwd,
    env: environment(),
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  return { code: await proc.exited, out, err }
}

async function ok(cwd: string, ...args: string[]) {
  const { code, out, err } = await publishedBeside(args, (each) => ran(cwd, each))
  expect(code, `crombolo ${args.join(' ')}\n${out}${err}`).toBe(0)
}

/** One copy of the site, running, with a signed-in administrator's session. */
class Site extends BackOffice {
  proc: ReturnType<typeof Bun.spawn> | undefined

  constructor(readonly root: string) {
    super()
  }

  async start() {
    const proc = Bun.spawn(['bun', CLI, 'start'], {
      cwd: this.root,
      env: {
        ...environment(),
        NODE_ENV: 'production',
        PORT: '0',
        CROMBOLO_WORKSPACES: 'true',
        CROMBOLO_SCHEMA_WRITABLE: 'true',
        CROMBOLO_REMOTE_ACCESS: 'all',
      },
      stdout: 'pipe',
      stderr: 'pipe',
    })
    this.proc = proc
    const decoder = new TextDecoder()
    let banner = ''
    for await (const chunk of proc.stdout as ReadableStream<Uint8Array>) {
      banner += decoder.decode(chunk)
      if (banner.includes('└─')) break
    }
    const url = /site\s+(http:\/\/\S+)/.exec(banner)?.[1] ?? ''
    if (!url) throw new Error(`the site did not start:\n${banner}`)
    void (async () => {
      for await (const _ of proc.stdout as ReadableStream<Uint8Array>);
    })().catch(() => {})
    this.origin = new URL(url).origin
    await this.signIn(PASSWORD)
  }

  /** A change made in a workspace and merged here, taken over the remote protocol. */
  async changeMade(name: string, title: string) {
    const workspace = (await (await this.call('POST', WORKSPACES, { name })).json()) as {
      key: string
    }
    await this.title(title, workspace.key)
    const merged = await this.call('POST', `${WORKSPACES}/${workspace.key}/publish`, { accept: [] })
    expect(merged.status, await merged.clone().text()).toBe(200)
    const list = (await (await this.send(`${REMOTE}/changes`)).json()) as {
      items: Array<{ id: string; key: string; name: string }>
    }
    const change = list.items.find((c) => c.name === name) as { id: string; key: string }
    const taken = await this.send(`${REMOTE}/changes/${change.id}/bundle`)
    expect(taken.status).toBe(200)
    return {
      key: change.key,
      bytes: new Uint8Array(await taken.arrayBuffer()),
      sha: taken.headers.get('crombolo-sha256') as string,
    }
  }

  put(change: { bytes: Uint8Array; sha: string }, query = '') {
    return this.send(`${REMOTE}/changes${query}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/gzip', 'crombolo-sha256': change.sha },
      body: change.bytes as Uint8Array<ArrayBuffer>,
    })
  }

  async stop() {
    this.proc?.kill()
    await this.proc?.exited
  }
}

let served: Site
const local = () => join(dir, 'local')

/** The real command line in the local site's folder, with workspaces on there. */
async function crombolo(...args: string[]) {
  const proc = Bun.spawn(['bun', CLI, ...args, '-o', 'json'], {
    cwd: local(),
    env: {
      ...environment(),
      CROMBOLO_WORKSPACES: 'true',
      CROMBOLO_CREDENTIALS: 'file',
      CROMBOLO_CREDENTIALS_FILE: join(dir, 'credentials'),
    },
    stdin: 'ignore',
    stdout: 'pipe',
    stderr: 'pipe',
  })
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  const code = await proc.exited
  expect(code, `crombolo ${args.join(' ')}\n${out}${err}`).toBe(0)
  return JSON.parse(out) as Record<string, unknown>
}

beforeAll(async () => {
  mkdirSync(join(ROOT, 'output'), { recursive: true })
  dir = mkdtempSync(join(ROOT, 'output', 'workspace-cli-'))
  mkdirSync(local())
  await ok(local(), 'init', '--name', 'Harbour', '--empty')
  await ok(local(), 'types', 'new', 'content-type', 'textPage', '--name', 'Text page', '--at-root')
  writeFileSync(join(local(), 'components', 'content-types', 'textPage.tsx'), TEMPLATE)
  await ok(local(), 'content', 'new', '/Home', '--type', 'textPage', '--set', 'title=Home')
  cpSync(local(), join(dir, 'served'), { recursive: true })
  served = new Site(join(dir, 'served'))
  await served.start()
  // The command line signed in there as the administrator, by the device grant, as
  // `crombolo login` signs in, and kept where the command line reads sign-ins.
  const form = (path: string, fields: Record<string, string>) =>
    fetch(`${served.origin}${SECURITY}/${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
    })
  const codes = (await (await form('device', { client_id: REMOTE_CLIENT_ID })).json()) as {
    device_code: string
    user_code: string
  }
  const decided = await served.call('POST', `${SECURITY}/device/decide`, {
    userCode: codes.user_code,
    approve: true,
  })
  expect(decided.status, await decided.clone().text()).toBeLessThan(300)
  const tokens = (await (
    await form('token', {
      grant_type: DEVICE_CODE_GRANT,
      device_code: codes.device_code,
      client_id: REMOTE_CLIENT_ID,
    })
  ).json()) as { access_token: string; refresh_token: string; expires_in: number }
  writeFileSync(
    join(dir, 'credentials'),
    JSON.stringify({
      [served.origin]: JSON.stringify({
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
        expiresAt: Date.now() + tokens.expires_in * 1000,
        tokenUrl: `${served.origin}${SECURITY}/token`,
        clientId: REMOTE_CLIENT_ID,
      }),
    }),
  )
  writeFileSync(join(dir, 'profiles'), `[served]\nurl = "${served.origin}"\n`)
}, 180_000)

afterAll(async () => {
  await served?.stop()
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('a workspace from the command line, to a running site', () => {
  test('opened and changed here, pushed there unmerged, and merged there', async () => {
    await crombolo(
      'content',
      'update',
      '/Home',
      '--set',
      'title=Spring sale',
      '--workspace',
      'Spring sale',
      '--new',
    )
    const listed = (await crombolo('workspace', 'list')) as {
      items: Array<{ key: string; name: string }>
    }
    const mine = listed.items.find((w) => w.name === 'Spring sale') as { key: string }
    expect(mine).toBeDefined()
    const check = (await crombolo('workspace', 'check', mine.key)) as { ok: boolean; where: string }
    expect(check.ok).toBe(true)
    expect(check.where).toContain('› workspace')

    const pushed = (await crombolo(
      'workspace',
      'push',
      mine.key,
      '--to',
      'served',
      '--to-env',
      'production',
      '--yes',
    )) as { workspace: string; to: string; name: string; editable: boolean }
    expect(pushed.to).toBe('served › production (main)')
    // Story 729: under its own name, locked until opened to work in.
    expect(pushed).toMatchObject({ name: 'Spring sale', editable: false })
    expect(await served.live()).not.toContain('Spring sale')

    // Story 730: linked, the next push names no site and updates the one workspace there.
    await crombolo(
      'content',
      'update',
      '/Home',
      '--set',
      'title=Spring sale, extended',
      '--workspace',
      'Spring sale',
    )
    const again = (await crombolo('workspace', 'push', mine.key, '--yes')) as {
      workspace: string
      linked: boolean
    }
    expect(again).toMatchObject({ workspace: pushed.workspace, linked: true })
    const status = (await crombolo('workspace', 'status', mine.key)) as { linked: unknown }
    expect(status.linked).toMatchObject({
      site: new URL(served.origin).host,
      environment: 'production',
      toSend: 0,
      toBring: 0,
      asked: true,
    })
    // The hosted end knows this one by its name alone, never by its folder.
    const theirs = (await (
      await served.call('GET', `${WORKSPACES}/${pushed.workspace}/link`)
    ).json()) as { link: { site: { address: string | null } } }
    expect(theirs.link.site.address).toBeNull()
    expect(await served.live()).not.toContain('Spring sale')

    const merged = (await crombolo(
      'workspace',
      'publish',
      pushed.workspace,
      '--profile',
      'served',
      '--env',
      'production',
      '--yes',
    )) as { published: boolean; where: string }
    expect(merged.published).toBe(true)
    expect(merged.where).toContain('served › production › workspace')
    await served.liveSays('Spring sale, extended')
  }, 120_000)

  // Story 732: what was merged there is brought first, then the two are opened, linked.
  test('started from the running site, it is level with it and pushes there with no site named', async () => {
    const from = ['workspace', 'open', 'Summer', '--from', 'served', '--from-env', 'production']
    const dry = (await crombolo(...from)) as { key: null; changes: unknown[] }
    expect(dry.key).toBeNull()
    expect(dry.changes).toHaveLength(1)
    const opened = (await crombolo(...from, '--publish', '--yes')) as {
      key: string
      partner: string
      applied: string[]
      linked: boolean
    }
    expect(opened).toMatchObject({ linked: true })
    expect(opened.applied).toHaveLength(1)
    const home = (await crombolo('content', 'show', '/Home')) as {
      values: Array<{ property: string; value: unknown }>
    }
    expect(home.values.find((v) => v.property === 'title')?.value).toBe('Spring sale, extended')

    await crombolo('content', 'update', '/Home', '--set', 'title=Summer', '--workspace', 'Summer')
    expect(await crombolo('workspace', 'push', 'Summer', '--yes')).toMatchObject({
      to: 'served › production (main)',
      workspace: opened.partner,
      linked: true,
      toSend: 0,
    })
    expect(await served.live()).not.toContain('Summer')
  }, 120_000)
})
