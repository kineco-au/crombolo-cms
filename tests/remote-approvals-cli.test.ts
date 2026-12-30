/**
 * `crombolo remote trust add|groups|remove|enable|disable` and `remote approve|decline|job`
 * run against a hosted site answering in this process, signed in as its
 * administrator through a device sign-in kept in a credentials file of the test's own.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test'
import { randomUUID } from 'node:crypto'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { RemoteJobRepository, RemoteTrustRepository, type TrustRule } from '@crombolo/data'
import { fileKeychain, saveSignIn } from '@crombolo/server/remote-credentials'
import { ERROR_KINDS } from '../packages/cli/src/errors.ts'
import { commandBeside } from './support/command.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'

// Each test runs the CLI in a process of its own, which on a CI runner can take seconds.
setDefaultTimeout(60_000)

const SECRET = 'a-test-secret-key-that-is-long-enough-to-use'
const SECURITY = `${V1}/security/back-office`
const GITHUB = 'https://token.actions.githubusercontent.com'

let h: Harness
let colleague: Harness
let listening: ReturnType<typeof Bun.serve>
/** Story 788: what a site on 0.110.0 answers, which knows no times, and what it is asked. */
let older = false
let asked: string[] = []
let dir: string
let origin: string
let adminId: string
let colleagueId: string
let cliToken: string

/** A device sign-in's access token for whoever `who` is signed in as. */
async function deviceToken(who: Harness): Promise<string> {
  const form = (fields: Record<string, string>) =>
    who.server.fetch(
      new Request(`${ORIGIN}${SECURITY}/${fields.grant_type ? 'token' : 'device'}`, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams(fields).toString(),
      }),
    )
  const codes = (await (await form({ client_id: REMOTE_CLIENT_ID })).json()) as {
    device_code: string
    user_code: string
  }
  await who.post(`${SECURITY}/device/decide`, { userCode: codes.user_code, approve: true })
  const tokens = (await (
    await form({
      grant_type: DEVICE_CODE_GRANT,
      device_code: codes.device_code,
      client_id: REMOTE_CLIENT_ID,
    })
  ).json()) as { access_token: string }
  return tokens.access_token
}

const keep = (file: string, accessToken: string) =>
  saveSignIn(fileKeychain(join(dir, file)), origin, {
    accessToken,
    refreshToken: '',
    expiresAt: Date.now() + 60 * 60_000,
    tokenUrl: `${origin}/token`,
    clientId: REMOTE_CLIENT_ID,
  })

type Run = { code: number | null; out: string; err: string }

/** Spawned, not spawnSync: the hosted site answering it runs in this process. */
async function cli(
  args: string[],
  options: { credentials?: string; env?: Record<string, string> } = {},
): Promise<Run> {
  return commandBeside([...args, '--profile', 'prod'], {
    cwd: dir,
    env: {
      ...process.env,
      NO_COLOR: '1',
      CROMBOLO_LOG_TO_CONSOLE: 'false',
      CROMBOLO_PROFILES_FILE: join(dir, 'profiles'),
      CROMBOLO_PROFILE: '',
      CROMBOLO_PROFILE_URL: '',
      CROMBOLO_PROFILE_ENVIRONMENT: '',
      CROMBOLO_CREDENTIALS: 'file',
      CROMBOLO_CREDENTIALS_FILE: join(dir, options.credentials ?? 'credentials'),
      CROMBOLO_TOKEN: '',
      ACTIONS_ID_TOKEN_REQUEST_URL: '',
      ACTIONS_ID_TOKEN_REQUEST_TOKEN: '',
      CROMBOLO_ID_TOKEN: '',
      ...options.env,
    },
  })
}

async function ok(...args: string[]): Promise<Run> {
  const run = await cli(args)
  expect(run.code, `${args.join(' ')}: ${run.err}`).toBe(0)
  return run
}

const trust = () => new RemoteTrustRepository(h.server.db)
const jobs = () => new RemoteJobRepository(h.server.db)

const audited = async (action: string) =>
  (
    await h.server.db.q
      .selectFrom('audit_entry')
      .select('detail')
      .where('action', '=', action)
      .execute()
  ).map((a) => a.detail)

/** A push held for approval, as `requestedBy` started it. */
async function waitingPush(requestedBy = colleagueId): Promise<string> {
  const id = randomUUID()
  await jobs().create({
    id,
    kind: 'push',
    environment: 'production',
    requestedBy,
    requestedByName: requestedBy === adminId ? 'Administrator' : 'Colleague',
    options: {},
    state: 'approval-required',
    expiresAt: new Date(Date.now() + 60 * 60_000),
  })
  return id
}

beforeAll(async () => {
  h = await signedInServer({
    eachPublished: true,
    config: {
      secretKey: SECRET,
      cliTokens: true,
      remote: {
        enabled: true,
        environment: 'production',
        protected: true,
        approvals: true,
        maxUploadBytes: 1024 ** 2,
        oidcIssuers: [],
      },
    },
  })
  listening = Bun.serve({
    port: 0,
    fetch: async (request) => {
      asked.push(`${request.method} ${new URL(request.url).pathname}`)
      const answer = await h.server.fetch(request)
      if (!older || !answer.headers.get('content-type')?.includes('json')) return answer
      return new Response((await answer.text()).replace(/"workspace-schedules",?/, ''), {
        status: answer.status,
        headers: { 'content-type': 'application/json' },
      })
    },
  })
  origin = `http://localhost:${listening.port}`
  dir = mkdtempSync(join(process.cwd(), 'output', 'remote-cli-'))
  writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "${origin}"\n`)
  await keep('credentials', await deviceToken(h))
  adminId = (await h.json<{ id: string }>(`${V1}/user/current`)).id
  colleague = await signInAsGroup(h, 'admin', 'colleague@example.test')
  colleagueId = (await colleague.json<{ id: string }>(`${V1}/user/current`)).id
  const writer = await signInAsGroup(h, 'writer', 'writer@example.test')
  await keep('writer-credentials', await deviceToken(writer))
  cliToken = (
    (await (await h.post(`${BACKOFFICE}/crombolo/api/cli-tokens`, { name: 'remote' })).json()) as {
      token: string
    }
  ).token
}, 120_000)

afterAll(async () => {
  await listening?.stop(true)
  await h?.db.close().catch(() => {})
  if (dir) rmSync(dir, { recursive: true, force: true })
})

describe('remote trust', () => {
  test('add saves the rule on the site, says what it matches, and is audited', async () => {
    const added = await ok(
      'remote',
      'trust',
      'add',
      '--name',
      'Deploys',
      '--provider',
      'github',
      '--repository',
      'acme/site',
      '--branch',
      'main',
      '--may',
      'push',
      '--may',
      'push-protected',
    )
    expect(added.out).toContain(
      'added  Deploys: GitHub acme/site branch main; may push, push-protected; never used',
    )
    const rule = (await trust().all()).find((r) => r.name === 'Deploys')
    expect(rule).toMatchObject({
      issuer: GITHUB,
      repository: 'acme/site',
      refKind: 'branch',
      refValue: 'main',
      permissions: ['Crombolo.Remote.Push', 'Crombolo.Remote.PushProtected'],
      disabled: false,
    })
    expect((await audited('RemoteTrustRuleAdded')).join(' ')).toContain('Deploys: acme/site')
    await trust().remove(rule?.key as string)
  }, 30_000)

  test('add matches a tag or an environment, and gives the new key in JSON', async () => {
    const tagged = JSON.parse(
      (
        await ok(
          'remote',
          'trust',
          'add',
          '--name',
          'Releases',
          '--provider',
          'gitlab',
          '--repository',
          'acme/site',
          '--tag',
          'v1',
          '--may',
          'pull',
          '-o',
          'json',
        )
      ).out,
    ) as { key: string; name: string }
    expect(tagged.name).toBe('Releases')
    expect(await trust().byKey(tagged.key)).toMatchObject({
      issuer: 'https://gitlab.com',
      refKind: 'tag',
      refValue: 'v1',
    })
    const env = await ok(
      'remote',
      'trust',
      'add',
      '--name',
      'Staging',
      '--provider',
      'github',
      '--repository',
      'acme/site',
      '--environment',
      'staging',
      '--may',
      'install-code',
    )
    expect(env.out).toContain('Staging: GitHub acme/site environment staging; may install-code')
    for (const rule of await trust().all()) await trust().remove(rule.key)
  }, 30_000)

  test('add names the groups a rule acts as, and list shows them (story 655)', async () => {
    const added = await ok(
      'remote',
      'trust',
      'add',
      '--name',
      'Content',
      '--provider',
      'github',
      '--repository',
      'acme/site',
      '--branch',
      'main',
      '--may',
      'apply-changes',
      '--group',
      'editor',
      '--group',
      'writer',
    )
    expect(added.out).toContain('may apply-changes; as editor, writer;')
    // Said of the group that holds some of what is for trusted people only (story 853).
    expect(added.out).toMatch(/\n {2}editor has .*Form entries.* for trusted people only\.\n/)
    expect(added.out).not.toContain('writer has')
    const listed = await ok('remote', 'trust', 'list')
    expect(listed.out).toContain('as editor, writer')
    const admin = await cli([
      'remote',
      'trust',
      'add',
      '--name',
      'Everything',
      '--provider',
      'github',
      '--repository',
      'acme/site',
      '--branch',
      'main',
      '--may',
      'apply-changes',
      '--group',
      'admin',
    ])
    expect(admin.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(admin.err).toContain('A CI job cannot act as an administrator')
    const content = (await trust().all())[0] as TrustRule
    expect((await trust().all()).map((r) => r.name)).toEqual(['Content'])
    const regrouped = await ok(
      'remote',
      'trust',
      'groups',
      content.key.slice(0, 8),
      '--group',
      'editor',
    )
    expect(regrouped.out).toContain('changed  Content:')
    expect(regrouped.out).toContain('; as editor;')
    expect(regrouped.out).toContain('  editor has ')
    const json = await ok(
      'remote',
      'trust',
      'groups',
      content.key,
      '--group',
      'editor',
      '--group',
      'writer',
      '-o',
      'json',
    )
    expect(JSON.parse(json.out)).toMatchObject({
      groups: ['editor', 'writer'],
      trusted: [{ group: 'editor', areas: expect.arrayContaining(['Form entries']) }],
    })
    const refusedAdmin = await cli(['remote', 'trust', 'groups', content.key, '--group', 'admin'])
    expect(refusedAdmin.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(refusedAdmin.err).toContain('A CI job cannot act as an administrator')
    for (const rule of await trust().all()) await trust().remove(rule.key)
  }, 30_000)

  test('add refuses a rule without a branch, tag or environment, and saves nothing', async () => {
    const run = await cli([
      'remote',
      'trust',
      'add',
      '--name',
      'Loose',
      '--provider',
      'github',
      '--repository',
      'acme/site',
      '--may',
      'push',
    ])
    expect(run.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(run.err).toContain('Which branch, tag or environment?')
    expect(run.err).toContain('Pass one of --branch, --tag or --environment.')
    expect(await trust().all()).toHaveLength(0)
  }, 30_000)

  test('add refuses a provider the site does not trust and a verb it does not know', async () => {
    const base = ['remote', 'trust', 'add', '--name', 'Odd', '--repository', 'acme/site']
    const provider = await cli([
      ...base,
      '--provider',
      'https://ci.example',
      '--branch',
      'main',
      '--may',
      'push',
    ])
    expect(provider.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(provider.err).toContain('That rule cannot be saved')
    expect(provider.err).toContain('The provider must be one of:')
    const verb = await cli([...base, '--provider', 'github', '--branch', 'main', '--may', 'deploy'])
    expect(verb.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(verb.err).toContain('deploy')
    expect(await trust().all()).toHaveLength(0)
  }, 30_000)

  test('disable and enable a rule by the start of its key, and the site records each', async () => {
    const rule = await trust().create(
      {
        name: 'Nightly',
        issuer: GITHUB,
        repository: 'acme/site',
        refKind: 'branch',
        refValue: 'main',
        permissions: ['Crombolo.Remote.Pull'],
      },
      'test',
    )
    const disabled = await ok('remote', 'trust', 'disable', rule.key.slice(0, 8))
    expect(disabled.out).toContain('disabled  Nightly')
    expect((await trust().byKey(rule.key))?.disabled).toBe(true)
    expect((await ok('remote', 'trust', 'list')).out).toContain('may pull; disabled')
    const enabled = JSON.parse(
      (await ok('remote', 'trust', 'enable', rule.key.slice(0, 8), '-o', 'json')).out,
    )
    expect(enabled).toEqual({ key: rule.key, name: 'Nightly' })
    expect((await trust().byKey(rule.key))?.disabled).toBe(false)
    expect(await audited('RemoteTrustRuleDisabled')).toHaveLength(1)
    expect(await audited('RemoteTrustRuleEnabled')).toHaveLength(1)
    await trust().remove(rule.key)
  }, 30_000)

  test('remove forgets the rule, and a key that is not there is not found', async () => {
    const rule = await trust().create(
      {
        name: 'Old deploys',
        issuer: GITHUB,
        repository: 'acme/old',
        refKind: 'branch',
        refValue: 'main',
        permissions: ['Crombolo.Remote.Push'],
      },
      'test',
    )
    const removed = await ok('remote', 'trust', 'remove', rule.key)
    expect(removed.out).toContain('removed  Old deploys')
    expect(await trust().byKey(rule.key)).toBeUndefined()
    expect((await audited('RemoteTrustRuleDeleted')).join(' ')).toContain('Old deploys')
    for (const verb of ['remove', 'enable', 'disable']) {
      const gone = await cli(['remote', 'trust', verb, rule.key.slice(0, 8)])
      expect(gone.code, verb).toBe(ERROR_KINDS.not_found.exitCode)
      expect(gone.err).toContain(`No rule starts ${rule.key.slice(0, 8)}.`)
      expect(gone.err).toContain('`crombolo remote trust list` shows each rule')
    }
  }, 30_000)

  test('a start of a key that more than one rule shares is refused, and nothing changes', async () => {
    const made: string[] = []
    let shared: string | undefined
    while (!shared) {
      const rule = await trust().create(
        {
          name: `Rule ${made.length}`,
          issuer: GITHUB,
          repository: 'acme/site',
          refKind: 'branch',
          refValue: 'main',
          permissions: ['Crombolo.Remote.Pull'],
        },
        'test',
      )
      shared = made.find((key) => key[0] === rule.key[0])?.[0]
      made.push(rule.key)
    }
    for (const verb of ['remove', 'enable', 'disable']) {
      const run = await cli(['remote', 'trust', verb, shared])
      expect(run.code, verb).toBe(ERROR_KINDS.usage.exitCode)
      expect(run.err).toContain(`More than one rule starts ${shared}.`)
    }
    const rules = await trust().all()
    expect(rules).toHaveLength(made.length)
    expect(rules.every((r) => !r.disabled)).toBe(true)
    for (const key of made) await trust().remove(key)
  }, 60_000)

  test('someone who is not an administrator is refused each change', async () => {
    const rule = await trust().create(
      {
        name: 'Guarded',
        issuer: GITHUB,
        repository: 'acme/site',
        refKind: 'branch',
        refValue: 'main',
        permissions: ['Crombolo.Remote.Pull'],
      },
      'test',
    )
    for (const args of [
      ['remote', 'trust', 'disable', rule.key],
      ['remote', 'trust', 'remove', rule.key],
      [
        'remote',
        'trust',
        'add',
        '--name',
        'Mine',
        '--provider',
        'github',
        '--repository',
        'acme/site',
        '--branch',
        'main',
        '--may',
        'push',
      ],
    ]) {
      const run = await cli(args, { credentials: 'writer-credentials' })
      expect(run.code, args.join(' ')).toBe(ERROR_KINDS.refused.exitCode)
      expect(run.err).toContain('Only an administrator manages CI access')
    }
    expect(await trust().all()).toEqual([
      expect.objectContaining({ key: rule.key, disabled: false }),
    ])
    await trust().remove(rule.key)
  }, 60_000)

  test('a site named as an argument is refused, saying to use --profile', async () => {
    const run = await cli(['remote', 'trust', 'disable', 'abc', 'live'])
    expect(run.code).toBe(ERROR_KINDS.usage.exitCode)
    expect(run.err).toContain('--profile live')
  }, 30_000)
})

describe('remote approve and decline', () => {
  test("approve lets a colleague's push go ahead, keeping the comment", async () => {
    const id = await waitingPush()
    const run = await ok('remote', 'approve', id, '--comment', 'Checked the release notes')
    expect(run.out).toContain('push queued: Checked the release notes')
    expect(await jobs().get(id)).toMatchObject({
      state: 'queued',
      decidedBy: adminId,
      decisionComment: 'Checked the release notes',
    })
    expect((await audited('RemotePushApproved')).join(' ')).toContain(
      'Colleague: Checked the release notes',
    )
    const twice = await cli(['remote', 'decline', id])
    expect(twice.code).toBe(ERROR_KINDS.conflict.exitCode)
    expect(twice.err).toContain('This push is not waiting for approval')
  }, 30_000)

  test('decline refuses the push and says so in JSON, with what was said', async () => {
    const id = await waitingPush()
    const run = await ok('remote', 'decline', id, '--comment', 'Not before Monday', '-o', 'json')
    expect(JSON.parse(run.out)).toEqual({
      id,
      state: 'refused',
      environment: 'production',
      decisionComment: 'Not before Monday',
    })
    const job = await jobs().get(id)
    expect(job?.state).toBe('refused')
    expect(job?.problem).toMatchObject({ code: 'declined', detail: 'Not before Monday' })
  }, 30_000)

  test('decline without a comment says only that it is refused', async () => {
    const id = await waitingPush()
    const run = await ok('remote', 'decline', id)
    expect(run.out.trim()).toBe('push refused')
    expect((await jobs().get(id))?.decisionComment).toBeNull()
  }, 30_000)

  test('your own push is refused: someone else has to approve it', async () => {
    const id = await waitingPush(adminId)
    const run = await cli(['remote', 'approve', id])
    expect(run.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(run.err).toContain('Someone else has to approve your push')
    expect((await jobs().get(id))?.state).toBe('approval-required')
  }, 30_000)

  test('a command-line token is refused, as a decision needs a sign-in as yourself', async () => {
    const id = await waitingPush()
    const run = await cli(['remote', 'approve', id], { env: { CROMBOLO_TOKEN: cliToken } })
    expect(run.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(run.err).toContain('A command-line token cannot approve pushes')
    expect((await jobs().get(id))?.state).toBe('approval-required')
  }, 30_000)

  test('a job that is not a push is not found', async () => {
    const run = await cli(['remote', 'approve', randomUUID()])
    expect(run.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run.err).toContain('There is no such push')
  }, 30_000)
})

describe('remote job', () => {
  test('a finished push is reported with its run and the approval comment', async () => {
    const id = await waitingPush()
    await jobs().update(id, {
      state: 'done',
      runId: 'run-42',
      decisionComment: 'Checked the release notes',
    })
    const run = await ok('remote', 'job', id)
    expect(run.out).toContain('push done, run run-42')
    expect(run.out).toContain('approved: Checked the release notes')
    const shown = JSON.parse((await ok('remote', 'job', id, '-o', 'json')).out)
    expect(shown).toEqual({
      id,
      kind: 'push',
      state: 'done',
      environment: 'production',
      runId: 'run-42',
      decisionComment: 'Checked the release notes',
    })
  }, 30_000)

  test('a declined push fails, saying who declined it and why', async () => {
    const id = await waitingPush()
    await ok('remote', 'decline', id, '--comment', 'Not before Monday')
    const run = await cli(['remote', 'job', id])
    expect(run.code).toBe(ERROR_KINDS.refused.exitCode)
    expect(run.err).toContain('declined it: Not before Monday')
  }, 30_000)

  test('a job still waiting when the wait runs out times out, saying how to watch it again', async () => {
    const id = await waitingPush()
    const run = await cli(['remote', 'job', id, '--timeout', '1'])
    expect(run.code).toBe(ERROR_KINDS.timeout.exitCode)
    expect(run.err).toContain('Still approval-required when the wait ran out.')
    expect(run.err).toContain(`crombolo remote job ${id}`)
  }, 30_000)

  test('a job that is not there is not found', async () => {
    const run = await cli(['remote', 'job', randomUUID()])
    expect(run.code).toBe(ERROR_KINDS.not_found.exitCode)
    expect(run.err).toContain('There is no such job')
  }, 30_000)
})

describe('a workspace scheduled on another site (story 788)', () => {
  const AT = '2090-01-02T09:00:00.000Z'
  let key: string
  let home: string
  const goLive = async () =>
    (
      JSON.parse((await ok('workspace', 'status', 'Spring', '-o', 'json')).out) as {
        goLive: { at: string; by: { name: string } } | null
      }
    ).goLive

  beforeAll(async () => {
    const types = await h.json<{ items: Array<{ id: string }> }>(
      `${V1}/document-type/allowed-at-root?skip=0&take=1`,
    )
    const made = await h.post(`${V1}/document`, {
      documentType: { id: types.items[0]?.id },
      template: null,
      parent: null,
      values: [],
      variants: [{ culture: null, segment: null, name: 'Offers' }],
    })
    expect(made.status, await made.clone().text()).toBe(201)
    home = made.headers.get('umb-generated-resource') as string
    const opened = await h.post(`${BACKOFFICE}/crombolo/api/workspaces`, { name: 'Spring' })
    key = ((await opened.json()) as { key: string }).key
    const saved = await h.call(`${V1}/document/${home}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json', 'crombolo-workspace': key },
      body: JSON.stringify({
        template: null,
        values: [],
        variants: [{ culture: null, segment: null, name: 'Spring offers' }],
      }),
    })
    expect(saved.status, await saved.clone().text()).toBe(200)
  })

  test('a site that knows no times is refused one, and asked to publish nothing', async () => {
    older = true
    asked = []
    try {
      for (const args of [
        ['workspace', 'publish', 'Spring', '--at', AT, '--yes'],
        ['workspace', 'send', 'Spring', '--at', AT],
        ['workspace', 'unschedule', 'Spring', '--yes'],
      ]) {
        const run = await cli(args)
        expect(run.code, run.out + run.err).toBe(ERROR_KINDS.refused.exitCode)
        expect(run.err).toContain('needs a newer crombolo to schedule a workspace')
      }
      expect(asked.filter((one) => /\/(publish|send|unschedule)$/.test(one))).toEqual([])
    } finally {
      older = false
    }
  }, 60_000)

  test('by --profile: scheduled, listed, read back and taken off', async () => {
    await ok('workspace', 'publish', 'Spring', '--at', AT, '--yes')
    expect(await goLive()).toMatchObject({ at: AT })
    const listed = JSON.parse((await ok('workspace', 'list', '--scheduled', '-o', 'json')).out) as {
      items: Array<{ name: string }>
    }
    expect(listed.items.map((w) => w.name)).toEqual(['Spring'])
    await ok('workspace', 'unschedule', 'Spring', '--yes')
    expect(await goLive()).toBeNull()
  }, 60_000)
})
