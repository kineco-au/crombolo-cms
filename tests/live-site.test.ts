/**
 * Story 545: the live site's state for the back office's switcher. `GET <plugin>/api/live-site`
 * says what the last real call learned and sends the live site nothing; `POST …/check` asks an
 * extension first and, unless it gives a reason, makes one status call under the time limit,
 * shared by checks made at once. The live site answers `GET <api>/environments/{id}/status`
 * behind the `live-site` capability; one without it is checked by its discovery.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import type { Principal } from '@crombolo/api-management'
import {
  createMembersClient,
  firstAnswers,
  LIVE_SITE_CAPABILITY,
  type LiveSiteStatus,
  liveSiteLink,
  liveSiteStateAnswer,
  liveSiteStatus,
  REMOTE_API_PATH,
  REMOTE_DISCOVERY_PATH,
} from '@crombolo/server'
import { askInTime, mayOpenLiveSide } from '../packages/server/src/live-site.ts'
import type { SiteBackOfficeConfig } from '../packages/server/src/site-backoffice.ts'
import {
  BACKOFFICE,
  type Harness,
  ORIGIN,
  signedInServer,
  signInAsGroup,
  V1,
} from './support/harness.ts'

const CLIENT = { id: 'crombolo-back-office-working-copy', secret: 'a-working-copy-secret-1' }
const PLUGIN = `${BACKOFFICE}/crombolo/api`

const open: Harness[] = []
const served: Array<ReturnType<typeof Bun.serve>> = []
afterEach(async () => {
  while (served.length > 0) served.pop()?.stop(true)
  while (open.length > 0)
    await open
      .pop()
      ?.db.close()
      .catch(() => {})
})

/** How the address the working copy calls behaves: as the live site, hung, or an older release. */
type FrontMode = 'up' | 'hang' | 'older'

async function sites(
  options: {
    secret?: string
    timeoutMs?: number
    backoffice?: SiteBackOfficeConfig
    names?: { here?: string; live?: string }
  } = {},
) {
  const live = await signedInServer({
    config: {
      dialect: 'sqlite',
      sqliteFile: ':memory:',
      apiClient: CLIENT,
      remote: {
        enabled: true,
        environment: 'live',
        protected: false,
        approvals: false,
        maxUploadBytes: 1024 ** 2,
        access: 'content',
      },
    },
  })
  open.push(live)
  const front = { mode: 'up' as FrontMode, asked: [] as string[] }
  const server = Bun.serve({
    port: 0,
    hostname: '127.0.0.1',
    fetch: async (request) => {
      front.asked.push(new URL(request.url).pathname)
      if (front.mode === 'hang') return new Promise<Response>(() => {})
      const answer = await live.server.fetch(request)
      if (front.mode !== 'older' || new URL(request.url).pathname !== REMOTE_DISCOVERY_PATH)
        return answer
      const found = (await answer.json()) as { capabilities: string[] }
      found.capabilities = found.capabilities.filter((name) => name !== LIVE_SITE_CAPABILITY)
      return Response.json(found)
    },
  })
  served.push(server)
  const address = `http://127.0.0.1:${server.port}`
  const copy = await signedInServer({
    config: {
      liveSite: {
        address,
        client: { id: CLIENT.id, secret: options.secret ?? CLIENT.secret },
        ...(options.timeoutMs ? { timeoutMs: options.timeoutMs } : {}),
        ...(options.names ? { names: options.names } : {}),
      },
      ...(options.backoffice ? { backoffice: options.backoffice } : {}),
    },
  })
  open.push(copy)
  const state = (h = copy) => h.json<LiveSiteStatus>(`${PLUGIN}/live-site`)
  const check = async (h = copy) => {
    const response = await h.post(`${PLUGIN}/live-site/check`, {})
    expect(response.status).toBe(200)
    return (await response.json()) as LiveSiteStatus
  }
  return { live, copy, front, address, state, check }
}

const NAMES = { here: 'This site', live: 'Live site' }

describe('the status the back office reads', () => {
  test('before any call it is unknown, and reading it sends the live site nothing', async () => {
    const { front, state } = await sites()
    expect(await state()).toEqual({ names: NAMES, state: 'unknown' })
    expect(await state()).toEqual({ names: NAMES, state: 'unknown' })
    expect(front.asked).toEqual([])
  })

  test('a check asks the live site, and reading it again says what it learned, asking nothing', async () => {
    const { front, state, check } = await sites({ names: { live: 'www' } })
    const checked = await check()
    expect(checked).toMatchObject({ names: { here: 'This site', live: 'www' }, state: 'answering' })
    expect(Date.parse(checked.checkedAt as string)).not.toBeNaN()
    expect(front.asked).toContain(`${REMOTE_API_PATH}/environments/live/status`)
    const asked = front.asked.length
    expect(await state()).toEqual(checked)
    expect(front.asked.length).toBe(asked)
  }, 30_000)

  test('what members learn is what the switcher shows: one client for the live site', async () => {
    const { copy, front, state } = await sites()
    expect((await copy.call(`${V1}/filter/member?skip=0&take=1`)).status).toBe(200)
    expect(front.asked.length).toBeGreaterThan(0)
    expect((await state()).state).toBe('answering')
  }, 30_000)

  test('a live site that refuses this site’s account is refused, in words', async () => {
    const { address, check } = await sites({ secret: 'not-the-secret' })
    const checked = await check()
    expect(checked.state).toBe('refused')
    expect(checked.reason).toBe(
      `${address} refused this site's service account, ${CLIENT.id}: check liveSite.client.`,
    )
  }, 30_000)

  test('a live site that hangs past the time limit is not answering, and checks at once share one call', async () => {
    const { front, check } = await sites({ timeoutMs: 300 })
    front.mode = 'hang'
    const started = Date.now()
    const [one, two] = await Promise.all([check(), check()])
    expect(Date.now() - started).toBeLessThan(3000)
    expect(one.state).toBe('not-answering')
    expect(one.reason).toBeUndefined()
    expect(two).toEqual(one)
    expect(front.asked).toEqual([REMOTE_DISCOVERY_PATH])
  }, 30_000)

  test('a live site on an earlier release is checked by its discovery alone', async () => {
    const { front, check } = await sites()
    front.mode = 'older'
    expect((await check()).state).toBe('answering')
    expect(front.asked).toEqual([REMOTE_DISCOVERY_PATH])
  }, 30_000)

  test('the site’s own code saying the live site is asleep is shown, and nothing is sent', async () => {
    const { front, state, check } = await sites({
      backoffice: {
        liveSite: {
          state: () => ({
            reason: 'Asleep until someone visits',
            action: { label: 'Wake it', href: 'https://host.example/wake' },
          }),
          between: () => ({ label: '3 waiting', href: 'section/changes' }),
        },
      },
    })
    const checked = await check()
    expect(checked).toMatchObject({
      names: NAMES,
      state: 'not-answering',
      reason: 'Asleep until someone visits',
      action: { label: 'Wake it', href: 'https://host.example/wake' },
      between: { label: '3 waiting', href: 'section/changes' },
    })
    expect(await state()).toMatchObject({ state: 'not-answering', between: checked.between })
    expect(front.asked).toEqual([])
  })

  test('code that fails or is late is no answer, and the live site is asked', async () => {
    const { front, check } = await sites({
      backoffice: {
        liveSite: {
          state: () => new Promise(() => {}),
          between: () => {
            throw new Error('it broke')
          },
        },
      },
    })
    const checked = await check()
    expect(checked.state).toBe('answering')
    expect(checked.between).toBeUndefined()
    expect(front.asked.length).toBeGreaterThan(0)
  }, 30_000)

  test('the site’s own code saying this site needs attention is read with the rest (830)', async () => {
    let asked = 0
    const { state, check } = await sites({
      backoffice: {
        liveSite: {
          between: () => ({ label: '3 waiting', href: 'section/changes' }),
          attention: () => {
            asked += 1
            return { label: `Storage ${asked}0% full`, href: 'https://host.example/storage' }
          },
        },
      },
    })
    expect(await state()).toMatchObject({
      between: { label: '3 waiting', href: 'section/changes' },
      attention: { label: 'Storage 10% full', href: 'https://host.example/storage' },
    })
    expect((await check()).attention).toEqual({
      label: 'Storage 20% full',
      href: 'https://host.example/storage',
    })
  }, 30_000)

  test('attention that fails, is late or has a refused link says nothing, and between stays (830)', async () => {
    for (const attention of [
      () => {
        throw new Error('it broke')
      },
      () => new Promise(() => {}),
      () => ({ label: 'Pay now', href: 'javascript:alert(1)' }),
      () => ({ label: '<b>Full</b>', href: '//evil.example' }),
    ]) {
      const { state } = await sites({
        backoffice: {
          liveSite: { between: () => ({ label: '3 waiting', href: 'section/changes' }), attention },
        },
      })
      const read = await state()
      expect(read).not.toHaveProperty('attention')
      expect(read.between).toEqual({ label: '3 waiting', href: 'section/changes' })
    }
  }, 60_000)

  test('is for someone signed in, and is not there without a live site', async () => {
    const { copy } = await sites()
    const anonymous = await copy.server.fetch(new Request(`${ORIGIN}${PLUGIN}/live-site`))
    expect(anonymous.status).toBe(401)
    const plain = await signedInServer({})
    open.push(plain)
    expect((await plain.call(`${PLUGIN}/live-site`)).status).toBe(204)
    expect((await plain.post(`${PLUGIN}/live-site/check`, {})).status).toBe(204)
  }, 30_000)

  test('a live-side address opens on a reload, and nothing else under live does (story 556)', async () => {
    const plain = await signedInServer({})
    open.push(plain)
    const page = (path: string) => plain.server.fetch(new Request(`${ORIGIN}${BACKOFFICE}${path}`))
    const live = await page('/live/section/member-management')
    expect(live.status).toBe(200)
    expect(live.headers.get('content-type')).toContain('text/html')
    expect((await page('/live/home')).status).toBe(404)
  }, 30_000)

  test('a check is for someone who may open the live side; reading is for anyone signed in', async () => {
    const { copy, front, state } = await sites()
    // Story 546: Writers hold Content, which has a section there; this group holds none.
    const writer = await signInAsGroup(copy, 'sensitiveData')
    open.push(writer)
    expect((await writer.post(`${PLUGIN}/live-site/check`, {})).status).toBe(403)
    expect((await state(writer)).state).toBe('unknown')
    expect(front.asked).toEqual([])
  }, 30_000)

  test('who may open the live side: Members, Content, Media, Form entries, or a live or both section of an extension they hold', () => {
    const person = (allowedSections: string[], permissions: string[] = []) =>
      ({ allowedSections, permissions, isAdmin: false }) as unknown as Principal
    const sections = [
      { alias: 'Acme.Section.Queue', side: 'live' },
      { alias: 'Acme.Section.Both', side: 'both' },
      { alias: 'Acme.Section.Here' },
    ]
    // Story 546: Content and Media have sections on the live side too.
    expect(mayOpenLiveSide(person(['site']), sections)).toBe(true)
    expect(mayOpenLiveSide(person(['Umb.Section.Media']), [])).toBe(true)
    expect(mayOpenLiveSide(person(['settings']), sections)).toBe(false)
    expect(mayOpenLiveSide(person(['members']), [])).toBe(true)
    expect(mayOpenLiveSide(person(['Umb.Section.Members']), [])).toBe(true)
    expect(mayOpenLiveSide(person(['Acme.Section.Queue']), sections)).toBe(true)
    expect(mayOpenLiveSide(person(['Acme.Section.Both']), sections)).toBe(true)
    expect(mayOpenLiveSide(person(['Acme.Section.Here']), sections)).toBe(false)
    // Story 547: Approvals is on the live side for form entries, not page approvals.
    expect(mayOpenLiveSide(person(['approvals']), [])).toBe(false)
    expect(mayOpenLiveSide(person([], ['Crombolo.FormEntry.Read']), [])).toBe(true)
  })
})

describe('/health on a working copy (545)', () => {
  const health = async (h: Harness) =>
    (
      (await (await h.server.fetch(new Request(`${ORIGIN}/health`))).json()) as {
        members: { status: string; state: string; since: string | null }
      }
    ).members

  test('never calls the live site, and says what the last call learned', async () => {
    const { copy, front, check } = await sites({ timeoutMs: 300 })
    for (let i = 0; i < 5; i++) expect(await health(copy)).toMatchObject({ state: 'unknown' })
    await Bun.sleep(100)
    expect(front.asked).toEqual([])
    await check()
    const asked = front.asked.length
    expect(await health(copy)).toMatchObject({ status: 'answering', state: 'answering' })
    front.mode = 'hang'
    await check()
    const down = await health(copy)
    expect(down).toMatchObject({ status: 'degraded', state: 'not-answering' })
    expect(down.since).not.toBeNull()
    expect(front.asked.length).toBe(asked + 1)
  }, 30_000)
})

describe('the live site’s status route', () => {
  test('is offered as a capability, answers the signed-in account, and no one else', async () => {
    const { live, address } = await sites()
    const discovery = (await (
      await live.server.fetch(new Request(`${ORIGIN}${REMOTE_DISCOVERY_PATH}`))
    ).json()) as { capabilities: string[] }
    expect(discovery.capabilities).toContain(LIVE_SITE_CAPABILITY)
    const anonymous = await live.server.fetch(
      new Request(`${ORIGIN}${REMOTE_API_PATH}/environments/live/status`),
    )
    expect(anonymous.status).toBe(401)
    const client = createMembersClient({ source: address, client: CLIENT })
    expect(client.outcome()).toEqual({ state: 'unknown' })
    const response = await client.remote(LIVE_SITE_CAPABILITY, 'GET', 'status')
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      status: 'answering',
      environment: 'live',
      toReview: 0,
    })
    expect(await client.status()).toMatchObject({ state: 'answering', toReview: 0 })
  }, 30_000)

  test('a client speaking in other words shares what it has heard', async () => {
    const { address } = await sites()
    const client = createMembersClient({ source: address, client: CLIENT })
    const other = client.speaking({
      what: 'things',
      setting: 'liveSite.client',
      notAnswering: (source) => `${source} is quiet`,
    })
    await other.status()
    expect(client.outcome().state).toBe('answering')
    expect(client.reachability().lastAnswered).toBeDefined()
  }, 30_000)
})

describe('what an extension answers, cleaned', () => {
  test('a reason, and an action only where its link may be followed', () => {
    expect(
      liveSiteStateAnswer({
        reason: '  Restoring\n a backup ',
        action: { label: 'See', href: '/status' },
      }),
    ).toEqual({
      reason: 'Restoring a backup',
      action: { label: 'See', href: '/status' },
    })
    expect(
      liveSiteStateAnswer({
        reason: 'Asleep',
        action: { label: 'Go', href: 'javascript:alert(1)' },
      }),
    ).toEqual({ reason: 'Asleep' })
    for (const nothing of [undefined, null, {}, { reason: ' ' }, { reason: 3 }, 'asleep'])
      expect(liveSiteStateAnswer(nothing)).toBeUndefined()
  })

  test('a label and link, or nothing', () => {
    expect(liveSiteLink({ label: '3 waiting', href: 'section/changes' })).toEqual({
      label: '3 waiting',
      href: 'section/changes',
    })
    expect(liveSiteLink({ label: 'x'.repeat(100), href: 'https://a.example' })?.label).toHaveLength(
      60,
    )
    for (const nothing of [
      { label: '', href: '/a' },
      { label: 'A', href: '//evil.example' },
      { label: 'A', href: 'data:text/html,x' },
      { label: 'A' },
    ])
      expect(liveSiteLink(nothing)).toBeUndefined()
  })

  test('attention is a label and link as between is: text, cut at 60, only where a link may go (830)', () => {
    expect(
      liveSiteStatus(
        NAMES,
        { state: 'answering', at: 0 },
        { attention: { label: 'Storage nearly full', href: '/a' } },
      ),
    ).toMatchObject({ attention: { label: 'Storage nearly full', href: '/a' } })
    expect(
      liveSiteStatus(NAMES, { state: 'answering', at: 0 }, { state: { reason: 'Asleep' } }),
    ).not.toHaveProperty('attention')
    expect(
      liveSiteStatus(
        NAMES,
        { state: 'unknown' },
        {
          state: { reason: 'Asleep' },
          attention: { label: 'Card declined', href: 'https://host.example/billing' },
        },
      ).attention,
    ).toEqual({ label: 'Card declined', href: 'https://host.example/billing' })
  })

  test('the first attention is shown, the site’s own before any extension’s (830)', () => {
    expect(
      firstAnswers([
        { between: { label: 'A', href: '/a' } },
        { attention: { label: 'Full', href: '/full' } },
        { attention: { label: 'Later', href: '/later' } },
      ]),
    ).toEqual({
      between: { label: 'A', href: '/a' },
      attention: { label: 'Full', href: '/full' },
    })
    expect(firstAnswers([{}, {}])).toEqual({})
  })

  test('the first of each kind is shown, in install order', () => {
    expect(
      firstAnswers([
        { between: { label: 'A', href: '/a' } },
        { state: { reason: 'Asleep' }, between: { label: 'B', href: '/b' } },
        { state: { reason: 'Updating' } },
      ]),
    ).toEqual({ state: { reason: 'Asleep' }, between: { label: 'A', href: '/a' } })
  })

  test('a late answer is none, and the handler is told to stop', async () => {
    let aborted = false
    const answer = await askInTime(
      (signal) =>
        new Promise((resolve) => {
          signal.addEventListener('abort', () => {
            aborted = true
          })
          setTimeout(() => resolve({ reason: 'late' }), 500)
        }),
      liveSiteStateAnswer,
      50,
    )
    expect(answer).toBeUndefined()
    expect(aborted).toBe(true)
  })

  test('the status says a refusal’s reason, never a call’s for not answering', () => {
    expect(liveSiteStatus(NAMES, { state: 'refused', at: 0, reason: 'No' }, {})).toEqual({
      names: NAMES,
      state: 'refused',
      reason: 'No',
      checkedAt: '1970-01-01T00:00:00.000Z',
    })
    expect(liveSiteStatus(NAMES, { state: 'not-answering', at: 0, reason: 'x' }, {})).toEqual({
      names: NAMES,
      state: 'not-answering',
      checkedAt: '1970-01-01T00:00:00.000Z',
    })
  })

  test('the entries waiting there are said while it answers, and not before one is learned (547)', () => {
    expect(liveSiteStatus(NAMES, { state: 'answering', at: 0, toReview: 3 }, {}).toReview).toBe(3)
    expect(liveSiteStatus(NAMES, { state: 'answering', at: 0 }, {})).not.toHaveProperty('toReview')
    expect(
      liveSiteStatus(NAMES, { state: 'not-answering', at: 0, toReview: 3 }, {}),
    ).not.toHaveProperty('toReview')
  })
})
