/**
 * Stories 790 and 791 on another site: a release made, settled, scheduled, taken off its time, a
 * workspace taken out and the rest published, and what is scheduled listed, each with `--profile`.
 */
import { afterEach, expect, setDefaultTimeout, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { DEVICE_CODE_GRANT, REMOTE_CLIENT_ID } from '@crombolo/auth'
import { fileKeychain, saveSignIn } from '@crombolo/server/remote-credentials'
import type { ShownConflict, ShownRelease } from '../packages/cli/src/support/releases.ts'
import { commandBeside } from './support/command.ts'
import { type Harness, ORIGIN, V1 } from './support/harness.ts'
import { closeSites, site } from './support/waiting-workspaces.ts'

afterEach(closeSites)

setDefaultTimeout(240_000)

const AT = '2090-03-01T09:00:00Z'
const SECURITY = `${V1}/security/back-office`

/** A device sign-in's access token for whoever `who` is signed in as. */
async function deviceToken(who: Harness): Promise<string> {
  const form = async (path: string, fields: Record<string, string>) =>
    (
      await who.server.fetch(
        new Request(`${ORIGIN}${SECURITY}/${path}`, {
          method: 'POST',
          headers: { 'content-type': 'application/x-www-form-urlencoded' },
          body: new URLSearchParams({ client_id: REMOTE_CLIENT_ID, ...fields }).toString(),
        }),
      )
    ).json()
  const codes = (await form('device', {})) as { device_code: string; user_code: string }
  await who.post(`${SECURITY}/device/decide`, { userCode: codes.user_code, approve: true })
  const { access_token } = (await form('token', {
    grant_type: DEVICE_CODE_GRANT,
    device_code: codes.device_code,
  })) as { access_token: string }
  return access_token
}

test('a release from the command line on another site (stories 790, 791)', async () => {
  const s = await site()
  mkdirSync(join(process.cwd(), 'output'), { recursive: true })
  const dir = mkdtempSync(join(process.cwd(), 'output', 'releases-remote-'))
  const listening = Bun.serve({ port: 0, fetch: (request) => s.admin.server.fetch(request) })
  try {
    const origin = `http://localhost:${listening.port}`
    writeFileSync(join(dir, 'profiles'), `[prod]\nurl = "${origin}"\n`)
    for (const [name, who] of [
      ['editor', s.people.editor],
      ['other', s.people.other],
      ['writer', s.people.writer],
    ] as const)
      await saveSignIn(fileKeychain(join(dir, name)), origin, {
        accessToken: await deviceToken(who),
        refreshToken: '',
        expiresAt: Date.now() + 60 * 60_000,
        tokenUrl: `${origin}/token`,
        clientId: REMOTE_CLIENT_ID,
      })
    const as =
      (who: string) =>
      (...args: string[]) =>
        commandBeside([...args, '--profile', 'prod'], {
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
            CROMBOLO_CREDENTIALS_FILE: join(dir, who),
            CROMBOLO_TOKEN: '',
            CROMBOLO_ID_TOKEN: '',
          },
        })
    const run = as('editor')
    const ok = async (...args: string[]) => {
      const done = await run(...args)
      expect(done.code, `${args.join(' ')}\n${done.out}${done.err}`).toBe(0)
      return done.out
    }
    const json = async <T>(...args: string[]) => JSON.parse(await ok(...args, '-o', 'json')) as T
    const shown = async () =>
      (await json<{ release: ShownRelease }>('release', 'show', 'Spring opening')).release

    const [home, hours, later] = [
      await s.page('note', 'Home'),
      await s.page('note', 'Hours'),
      await s.page('note', 'Later'),
    ]
    await s.workspace('Spring menu', [[home, 'Home with a menu']])
    await s.workspace('Opening hours', [[home, 'Home until six']])
    await s.workspace('Footer links', [[hours, 'Hours in the footer']])
    await s.workspace('Timed', [[later, 'Later on']])

    const names = 'Spring menu,Opening hours,Footer links'
    const tried = await json<{ made: boolean; conflicts: ShownConflict[] }>(
      ...['release', 'new', 'Spring opening', '--add', names, '--dry-run'],
    )
    expect([tried.made, tried.conflicts.length]).toEqual([false, 1])
    expect(await ok('release', 'new', 'Spring opening', '--add', names)).toContain('1 conflict')
    const early = await run('release', 'publish', 'Spring opening', '--yes')
    expect(early.code, early.out + early.err).not.toBe(0)
    expect(await ok('release', 'settle', 'Spring opening', '--take', 'Spring menu')).toContain(
      'Spring opening  ready',
    )

    await ok('release', 'publish', 'Spring opening', '--at', AT, '--yes')
    await ok('workspace', 'publish', 'Timed', '--at', AT, '--yes')
    expect(await shown()).toMatchObject({
      state: 'scheduled',
      goLive: { at: new Date(AT).toISOString() },
    })
    const listed = await json<{ releases: ShownRelease[]; scheduled: Array<{ name: string }> }>(
      ...['release', 'list'],
    )
    expect(listed.releases.map((r) => [r.name, r.state])).toEqual([['Spring opening', 'scheduled']])
    expect(listed.scheduled.map((w) => w.name)).toEqual(['Timed'])
    const timed = await json<{ items: Array<{ name: string }>; others: unknown[] }>(
      ...['workspace', 'list', '--scheduled'],
    )
    expect(timed.items.map((w) => w.name).sort()).toEqual([
      'Footer links',
      'Opening hours',
      'Spring menu',
      'Timed',
    ])
    expect(timed.others).toEqual([])

    // Someone who may open none of them: whose each is, and no name.
    for (const args of [
      ['release', 'list'],
      ['workspace', 'list', '--scheduled'],
    ])
      for (const more of [[], ['-o', 'json']]) {
        const seen = await as('other')(...args, ...more)
        expect(seen.code, seen.err).toBe(0)
        expect(seen.out).toContain('editor@example.com')
        expect(seen.out + seen.err).not.toMatch(/Spring menu|Opening hours|Footer links|Timed/)
      }

    // Story 856: whoever has no Releases there is refused, a dry run too.
    for (const args of [
      ['new', 'Theirs'],
      ['new', 'Theirs', '--dry-run'],
      ['rename', 'Spring opening', 'Theirs'],
      ['delete', 'Spring opening', '--yes'],
      ['publish', 'Spring opening', '--dry-run'],
      ['publish', 'Spring opening', '--at', AT, '--yes'],
      ['unschedule', 'Spring opening'],
    ]) {
      const refused = await as('writer')('release', ...args)
      expect(refused.code, refused.out + refused.err).toBe(4)
      expect(refused.err).toContain('needs the Releases section')
    }

    await ok('release', 'unschedule', 'Spring opening')
    expect(await shown()).toMatchObject({ state: 'ready' })
    await ok('release', 'remove', 'Spring opening', 'Footer links')
    await ok('release', 'new', 'Later')
    await ok('release', 'rename', 'Later', 'Summer')
    await ok('release', 'add', 'Summer', 'Footer links')
    await ok('release', 'delete', 'Summer', '--yes')
    expect((await shown()).workspaces.map((w) => w.name).sort()).toEqual([
      'Opening hours',
      'Spring menu',
    ])
    const done = await json<{ published: boolean; changeId: string }>(
      ...['release', 'publish', 'Spring opening', '--yes'],
    )
    expect(done).toMatchObject({ published: true, changeId: expect.any(String) })
    expect((await s.inMain(home)).body).toBe('Home with a menu')
    expect((await s.inMain(hours)).body).toBe('Hours first')
    const after = await json<{ releases: unknown[]; published: ShownRelease[] }>('release', 'list')
    expect([after.releases.length, after.published.map((r) => r.name)]).toEqual([
      0,
      ['Spring opening'],
    ])
  } finally {
    await listening.stop(true)
    rmSync(dir, { recursive: true, force: true })
  }
})
