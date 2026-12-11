/**
 * Story 484: the command line trusts a remote only for itself. What a remote says about
 * itself is taken for the one host asked, or the host a person confirmed it answers as.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CliError } from '../packages/cli/src/errors.ts'
import type { HostedSite } from '../packages/cli/src/profiles/choose.ts'
import { addProfile, readProfiles } from '../packages/cli/src/profiles/profiles-file.ts'
import { ciTokenSource } from '../packages/cli/src/remote/ci.ts'
import {
  type Discovery,
  discover,
  RemoteAnswersAs,
  type RemoteError,
} from '../packages/cli/src/remote/client.ts'
import { answersAsRefusal, discoverSite, pinCommand } from '../packages/cli/src/support/remote.ts'

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})

const A = 'https://a.example'
const B = 'https://b.example'
const WWW = 'https://www.a.example'

/** A remote's answer with every address on `origin`, as an honest one gives it. */
const answer = (origin: string, change: (body: Discovery) => void = () => {}): Discovery => {
  const body: Discovery = {
    protocol: 'crombolo-remote',
    versions: ['1'],
    name: 'A site',
    api: `${origin}/crombolo/remote/v1`,
    auth: {
      deviceAuthorization: `${origin}/device`,
      token: `${origin}/umbraco/management/api/v1/security/back-office/token`,
      clientId: 'cli',
      grantType: 'device',
      ci: {
        tokenExchange: `${origin}/crombolo/remote/v1/token`,
        grantType: 'exchange',
        subjectTokenType: 'jwt',
        audience: origin,
        issuers: [],
      },
    },
    capabilities: [],
    environments: [{ id: 'production', name: 'Production', protected: false }],
  }
  change(body)
  return body
}

/** Sites by origin: a discovery answer, or the address one redirects to. */
const web = (sites: Record<string, Discovery | string>) => {
  const asked: string[] = []
  const http = (async (input: string | URL | Request) => {
    const url = new URL(String(input))
    asked.push(url.href)
    const site = sites[url.origin]
    if (site === undefined) return new Response('Not Found', { status: 404 })
    if (typeof site === 'string')
      return new Response(null, { status: 301, headers: { location: `${site}${url.pathname}` } })
    return Response.json(site)
  }) as typeof fetch
  return { http, asked }
}

const refusalOf = (run: Promise<unknown>) =>
  run.then(
    () => undefined,
    (error: unknown) => error,
  )

describe('story 484: a discovery answer is believed for one host', () => {
  test('an answer wholly on the host asked is taken', async () => {
    const { http } = web({ [A]: answer(A) })
    expect((await discover(A, http)).api).toBe(`${A}/crombolo/remote/v1`)
  })

  test('one naming another host for part of itself is refused, and never offered', async () => {
    for (const change of [
      (body: Discovery) => {
        body.api = `${B}/crombolo/remote/v1`
      },
      (body: Discovery) => {
        body.auth.token = `${B}/token`
      },
      (body: Discovery) => {
        body.auth.deviceAuthorization = `${B}/device`
      },
      (body: Discovery) => {
        if (body.auth.ci) body.auth.ci.tokenExchange = `${B}/token`
      },
      (body: Discovery) => {
        ;(body.auth as unknown as { people: unknown }).people = { tokenExchange: `${B}/token` }
      },
    ]) {
      const { http } = web({ [A]: answer(A, change) })
      const error = (await refusalOf(discover(A, http))) as RemoteError
      expect(error).not.toBeInstanceOf(RemoteAnswersAs)
      expect(error.problem.code).toBe('remote-mixed-hosts')
      expect(error.problem.items).toEqual([B])
    }
  })

  test("one wholly on another host, or redirecting there, is a person's to confirm", async () => {
    const cases: Array<Record<string, Discovery | string>> = [
      { [A]: answer(WWW) },
      { [A]: WWW, [WWW]: answer(WWW) },
    ]
    for (const sites of cases) {
      const { http, asked } = web(sites)
      const error = (await refusalOf(discover(A, http))) as RemoteAnswersAs
      expect(error).toBeInstanceOf(RemoteAnswersAs)
      expect(error.host).toBe('www.a.example')
      // The redirect is not followed: nothing is asked of the other host.
      expect(asked.every((url) => url.startsWith(A))).toBe(true)
    }
  })

  test('another host that is not HTTPS is refused outright', async () => {
    const { http } = web({ [A]: 'http://www.a.example' })
    const error = (await refusalOf(discover(A, http))) as RemoteError
    expect(error).not.toBeInstanceOf(RemoteAnswersAs)
    expect(error.problem.code).toBe('insecure-remote')
  })

  test('confirmed, the redirect to that host is followed and taken, and a third is refused', async () => {
    const { http, asked } = web({ [A]: WWW, [WWW]: answer(WWW) })
    expect((await discover(A, http, 'www.a.example')).api).toBe(`${WWW}/crombolo/remote/v1`)
    expect(asked).toEqual([
      `${A}/.well-known/crombolo-remote`,
      `${WWW}/.well-known/crombolo-remote`,
    ])

    const moved = web({ [A]: WWW, [WWW]: answer(B) })
    expect(await refusalOf(discover(A, moved.http, 'www.a.example'))).toBeInstanceOf(
      RemoteAnswersAs,
    )
    const away = web({ [A]: B, [B]: answer(WWW) })
    expect(await refusalOf(discover(A, away.http, 'www.a.example'))).toBeInstanceOf(RemoteAnswersAs)
    expect(away.asked).toEqual([`${A}/.well-known/crombolo-remote`])
  })

  test('story 561: pinned to a host serving many remotes, the site’s own answer is read and taken', async () => {
    const site = answer(B, (body) => {
      body.api = `${B}/v1/remote/sites/a-site`
    })
    const { http, asked } = web({ [A]: site, [B]: answer(B, (body) => (body.environments = [])) })
    const found = await discover(A, http, 'b.example')
    expect(found.api).toBe(`${B}/v1/remote/sites/a-site`)
    expect(found.environments.map((e) => e.id)).toEqual(['production'])
    expect(asked).toEqual([`${A}/.well-known/crombolo-remote`])

    const mixed = answer(B, (body) => {
      body.auth.token = `${WWW}/token`
    })
    const refused = (await refusalOf(
      discover(A, web({ [A]: mixed }).http, 'b.example'),
    )) as RemoteError
    expect(refused.problem.code).toBe('remote-mixed-hosts')
    const plain = (await refusalOf(
      discover('http://a.example', web({}).http, 'b.example'),
    )) as RemoteError
    expect(plain.problem.code).toBe('insecure-remote')
  })
})

describe('story 484: confirmed once, then kept in the profile', () => {
  const profiles = () => {
    const dir = mkdtempSync(join(tmpdir(), 'crombolo-hosts-'))
    dirs.push(dir)
    const file = join(dir, 'profiles')
    addProfile({ name: 'live', url: A }, file)
    return file
  }
  const site = (file: string): HostedSite => {
    const profile = readProfiles(file).find((p) => p.name === 'live') as {
      url: string
      answersAs?: string
    }
    return {
      kind: 'hosted',
      name: 'live',
      url: profile.url,
      profile: true,
      ...(profile.answersAs ? { answersAs: profile.answersAs } : {}),
    }
  }

  test('a yes saves the host; after it nobody is asked, and a third host is refused', async () => {
    const file = profiles()
    const { http } = web({ [A]: WWW, [WWW]: answer(WWW) })
    const questions: string[] = []
    const ask = async (asked: string, host: string) => {
      questions.push(`${asked} -> ${host}`)
      return true
    }
    const first = await discoverSite(site(file), { http, ask, file })
    expect(first.api).toBe(`${WWW}/crombolo/remote/v1`)
    expect(questions).toEqual(['a.example -> www.a.example'])
    expect(readFileSync(file, 'utf8')).toContain('answers-as = "www.a.example"')
    expect(site(file).answersAs).toBe('www.a.example')

    // With nobody to ask, the saved host is the confirmation.
    const again = await discoverSite(site(file), { http, file })
    expect(again.api).toBe(first.api)

    // A host it was not confirmed for is never offered again: the pin is the answer.
    const moved = web({ [A]: WWW, [WWW]: B, [B]: answer(B) })
    const error = (await refusalOf(
      discoverSite(site(file), { http: moved.http, ask, file }),
    )) as CliError
    expect(error).toBeInstanceOf(CliError)
    expect(questions).toHaveLength(1)
    expect(site(file).answersAs).toBe('www.a.example')
  })

  test('a no sends nothing and saves nothing', async () => {
    const file = profiles()
    const { http, asked } = web({ [A]: WWW, [WWW]: answer(WWW) })
    const error = (await refusalOf(
      discoverSite(site(file), { http, ask: async () => false, file }),
    )) as CliError
    expect(error.message).toContain('Nothing was sent to www.a.example')
    expect(asked.some((url) => url.startsWith(WWW))).toBe(false)
    expect(site(file).answersAs).toBeUndefined()
  })

  test('with nobody to ask it is refused, with the command that saves the host', async () => {
    const file = profiles()
    const { http, asked } = web({ [A]: WWW, [WWW]: answer(WWW) })
    const error = (await refusalOf(discoverSite(site(file), { http, file }))) as CliError
    expect(error).toBeInstanceOf(CliError)
    expect(error.message).toContain('a.example answers as www.a.example')
    expect(error.hint).toContain(
      'crombolo profile add live https://a.example --answers-as www.a.example --force',
    )
    expect(pinCommand('live', A, 'www.a.example')).toBe(
      'crombolo profile add live https://a.example --answers-as www.a.example --force',
    )
    expect(asked.some((url) => url.startsWith(WWW))).toBe(false)

    // An address from the environment has no profile to keep it: it is set right there.
    const fromEnvironment = answersAsRefusal(
      { name: 'a.example', url: A, profile: false },
      'www.a.example',
    )
    expect(fromEnvironment.hint).toContain('set CROMBOLO_PROFILE_URL to https://www.a.example')
  })

  test('a profile keeps its host as written, and refuses one that is not a host', () => {
    const file = profiles()
    addProfile({ name: 'live', url: A, answersAs: 'www.a.example' }, file)
    expect(readProfiles(file)).toEqual([{ name: 'live', url: A, answersAs: 'www.a.example' }])
    addProfile({ name: 'odd', url: B, answersAs: 'https://x.example/path' }, file)
    expect(() => readProfiles(file)).toThrow('which is not a host')
  })
})

describe("story 484: in CI the audience is the remote's own origin", () => {
  test('whatever audience the remote names, the token is asked for its origin', async () => {
    const discovery = answer(A, (body) => {
      if (body.auth.ci) body.auth.ci.audience = B
    })
    const audiences: string[] = []
    const posted: string[] = []
    const http = (async (input: string | URL | Request) => {
      posted.push(String(input))
      return Response.json({ access_token: 't', expires_in: 600 })
    }) as typeof fetch
    const source = ciTokenSource(
      discovery,
      async (audience) => {
        audiences.push(audience)
        return 'identity'
      },
      http,
    )
    expect(await source(false)).toBe('t')
    expect(audiences).toEqual([A])
    expect(posted).toEqual([`${A}/crombolo/remote/v1/token`])
  })
})
