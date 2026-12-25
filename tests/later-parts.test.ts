/**
 * Story 821: what a server loads only when first needed — the assistant's tools, the checks
 * of a Sigstore signature, and Tailwind's compiler — and what becomes of a request that
 * needs one that cannot be loaded.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  createKeyPair,
  loadConfig,
  packageDigest,
  provenanceProblem,
  SiteTailwind,
  type SiteTailwindOptions,
  signPathWithKey,
  VERSION,
  verifyProvenance,
  verifyProvenanceWith,
} from '@crombolo/server'
import { installedRelease, LaterPartError, laterPart } from '../packages/server/src/later-part.ts'
import { createMcpEndpoint } from '../packages/server/src/mcp-endpoint.ts'
import { sourceOf } from '../packages/server/src/sigstore.ts'
import { tailwindClassesResponse } from '../packages/server/src/tailwind.ts'

const FIXTURES = join(import.meta.dir, 'fixtures', 'sigstore')
const recorded = JSON.parse(readFileSync(join(FIXTURES, 'npm-provenance.sigstore.json'), 'utf8'))
const trustedRoot = JSON.parse(readFileSync(join(FIXTURES, 'trusted-root.json'), 'utf8'))

const dirs: string[] = []
afterEach(() => {
  while (dirs.length > 0) rmSync(dirs.pop() as string, { recursive: true, force: true })
})
const folder = () => {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'later-parts-'))
  dirs.push(dir)
  return dir
}

const unloadable = laterPart('The part', () => Promise.reject(new Error('Cannot find module')))
const upgraded = laterPart(
  'The part',
  () => Promise.resolve({} as never),
  () => '999.0.0',
)
const RESTART =
  'Crombolo has been upgraded since this server started, so the server needs a restart'

/** What a process of its own has loaded of the three once `script` has run, by name. */
function loadedBy(script: string) {
  const probe = Bun.spawnSync(
    [
      process.execPath,
      '-e',
      `${script}
      const files = Object.keys(require.cache)
      console.log('LOADED' + JSON.stringify({
        server: files.some((file) => file.endsWith('/packages/server/src/server.ts')),
        tools: files.some((file) => /@modelcontextprotocol|packages\\/mcp\\/src\\/(index|server)\\.ts/.test(file)),
        signatures: files.some((file) => /@sigstore|packages\\/server\\/src\\/sigstore\\.ts/.test(file)),
        tailwind: files.some((file) => /node_modules\\/tailwindcss\\/.*js$/.test(file)),
      }))
      process.exit(0)`,
    ],
    {
      cwd: process.cwd(),
      env: { ...process.env, CROMBOLO_DB: 'sqlite', CROMBOLO_SQLITE_FILE: ':memory:' },
      stdout: 'pipe',
      stderr: 'pipe',
    },
  )
  const line = probe.stdout
    .toString()
    .split('\n')
    .find((one) => one.startsWith('LOADED'))
  if (!line) throw new Error(`${probe.stdout}${probe.stderr}`)
  return JSON.parse(line.slice('LOADED'.length))
}

const started = (tailwind: boolean) => {
  const site = folder()
  mkdirSync(join(site, 'components'), { recursive: true })
  return loadedBy(`
    const { bootServer, ORIGIN } = await import(${JSON.stringify(join(import.meta.dir, 'support/harness.ts'))})
    const server = await bootServer({ config: {
      siteDir: ${JSON.stringify(site)},
      componentsDir: ${JSON.stringify(join(site, 'components'))},
      styles: { tailwind: ${tailwind} },
      remote: { enabled: true, access: 'all', environment: 'production', protected: false, approvals: false, maxUploadBytes: 1024 },
    } })
    await (await server.fetch(new Request(ORIGIN + '/'))).text()
    const refused = await server.fetch(new Request(ORIGIN + '/crombolo/mcp', { method: 'POST' }))
    if (refused.status !== 401) throw new Error('The endpoint answered ' + refused.status)
  `)
}

describe('a server that has started', () => {
  test('would be seen to have loaded the tools', () => {
    expect(loadedBy("await import('@crombolo/mcp')").tools).toBe(true)
  })

  test('has loaded none of them where Tailwind is off', () => {
    expect(started(false)).toEqual({
      server: true,
      tools: false,
      signatures: false,
      tailwind: false,
    })
  }, 60_000)

  test('has loaded Tailwind alone where it is on', () => {
    expect(started(true)).toEqual({ server: true, tools: false, signatures: false, tailwind: true })
  }, 60_000)
})

/** A package holding a signature made in CI: npm's, recorded, so its chain is good. */
function signedInCi() {
  const dir = folder()
  writeFileSync(join(dir, 'package.json'), '{ "name": "@acme/crm", "version": "1.2.0" }\n')
  writeFileSync(
    join(dir, 'provenance.json'),
    JSON.stringify({
      format: 1,
      digest: packageDigest(dir),
      signature: recorded,
      source: sourceOf(recorded),
      links: {},
    }),
  )
  return dir
}

describe('a part', () => {
  test('is loaded once, by two that need it at the same time too, and kept', async () => {
    let loads = 0
    const part = laterPart('The part', async () => {
      await Bun.sleep(5)
      return { load: ++loads }
    })
    const [one, other] = await Promise.all([part(), part()])
    expect(one).toBe(other)
    expect(await part()).toBe(one)
    expect(loads).toBe(1)
  })

  test('that could not be loaded is tried again the next time', async () => {
    let loads = 0
    const part = laterPart('The part', async () => {
      if (++loads === 1) throw new Error('/site/node_modules/x is not there')
      return 'loaded'
    })
    const both = await Promise.allSettled([part(), part()])
    expect(both.map((one) => one.status)).toEqual(['rejected', 'rejected'])
    const failed = (both[0] as PromiseRejectedResult).reason
    expect(failed).toBeInstanceOf(LaterPartError)
    expect(failed.message).toBe('The part could not be loaded')
    expect(await part()).toBe('loaded')
    expect(loads).toBe(2)
  })

  test('of another release than the server is not loaded, and one loaded before is kept', async () => {
    let installed: string | undefined = '999.0.0'
    let loads = 0
    const part = laterPart(
      'The part',
      async () => ++loads,
      () => installed,
    )
    await expect(part()).rejects.toThrow(RESTART)
    installed = undefined
    await expect(part()).rejects.toThrow(RESTART)
    expect(loads).toBe(0)
    installed = VERSION
    expect(await part()).toBe(1)
    installed = '999.0.0'
    expect(await part()).toBe(1)
  })

  test('whose packages are replaced as it loads is not used', async () => {
    let installed = VERSION
    const part = laterPart(
      'The part',
      async () => {
        installed = '999.0.0'
        return 'some of each'
      },
      () => installed,
    )
    await expect(part()).rejects.toThrow(RESTART)
  })

  test('is held to the release on disk', () => {
    expect(installedRelease()).toBe(VERSION)
    expect(installedRelease(join(folder(), 'package.json'))).toBeUndefined()
  })
})

describe('a signature whose checks could not be loaded', () => {
  const policies = (['optional', 'required'] as const).map((signatures) => ({
    signatures,
    sources: [],
  }))

  test('is unchecked, never signed or unsigned, and refused under every policy', async () => {
    const dir = signedInCi()
    for (const [sigstore, said] of [
      [unloadable, 'The part could not be loaded'],
      [upgraded, RESTART],
    ] as const) {
      const result = await verifyProvenanceWith(dir, { trustedRoot }, { sigstore })
      expect(result).toMatchObject({ state: 'unchecked', reason: said })
      for (const policy of policies)
        expect(provenanceProblem(result, policy)).toContain('could not be checked right now')
    }
  })

  test('is unchecked however good the key signature beside it is', async () => {
    const dir = signedInCi()
    await signPathWithKey(dir, createKeyPair('release laptop'))
    const result = await verifyProvenanceWith(dir, { trustedRoot }, { sigstore: unloadable })
    expect(result.state).toBe('unchecked')
    expect(result.key).toBeUndefined()
  })

  test('is unchecked even where the rest of the check would pass', async () => {
    const result = await verifyProvenanceWith(
      signedInCi(),
      {},
      { sigstore: unloadable, verifySignature: () => {} },
    )
    expect(result.state).toBe('unchecked')
  })

  test('does not matter to a package signed with a key alone, or not at all', async () => {
    const dir = folder()
    writeFileSync(join(dir, 'package.json'), '{ "name": "@acme/crm", "version": "1.2.0" }\n')
    const check = () => verifyProvenanceWith(dir, {}, { sigstore: unloadable })
    expect((await check()).state).toBe('unsigned')
    await signPathWithKey(dir, createKeyPair('release laptop'))
    expect((await check()).state).toBe('signed')
  })

  test('two checked at once, the first there are, are both checked', () => {
    const [good, swapped] = [signedInCi(), signedInCi()]
    const file = join(swapped, 'provenance.json')
    const provenance = JSON.parse(readFileSync(file, 'utf8'))
    provenance.signature.dsseEnvelope.payload = Buffer.from('{}').toString('base64')
    writeFileSync(file, JSON.stringify(provenance))
    const loaded = loadedBy(`
      const { verifyProvenance } = await import('@crombolo/server')
      const trustedRoot = await Bun.file(${JSON.stringify(join(FIXTURES, 'trusted-root.json'))}).json()
      const results = await Promise.all(
        ${JSON.stringify([good, swapped])}.map((dir) => verifyProvenance(dir, { trustedRoot })),
      )
      const reasons = results.map((result) => result.reason)
      // npm's own signature: its chain is good, and it is not over a bundle.
      if (!reasons[0].includes('not a Crombolo bundle signature')) throw new Error(reasons[0])
      if (!reasons[1].includes('does not check out')) throw new Error(reasons[1])
    `)
    expect(loaded.signatures).toBe(true)
  }, 60_000)

  test('a check that loads and fails is invalid, as ever', async () => {
    const result = await verifyProvenance(signedInCi(), {
      trustedRoot: { ...trustedRoot, certificateAuthorities: [] },
    })
    expect(result.state).toBe('invalid')
  })
})

describe("the assistant's endpoint", () => {
  const endpoint = (load?: () => Promise<never>) =>
    createMcpEndpoint({
      auth: {
        resolveAgentToken: async () => ({ user: { id: 1 }, agent: { toolSet: 'read' } }),
      } as never,
      backOfficePath: '/crombolo',
      siteDir: process.cwd(),
      version: VERSION,
      toolSets: () => ['read'],
      run: async () => ({ ok: true, json: { tools: [] }, text: '' }),
      load,
    })
  const list = () => {
    const url = new URL('http://localhost/crombolo/mcp')
    const request = new Request(url, {
      method: 'POST',
      headers: {
        authorization: 'Bearer token',
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list' }),
    })
    return [request, url] as const
  }

  test('answers two first requests at once', async () => {
    const mcp = endpoint()
    const answers = await Promise.all([mcp.handle(...list()), mcp.handle(...list())])
    for (const answer of answers)
      expect(await answer?.json()).toMatchObject({ id: 1, result: { tools: [] } })
  })

  test('answers 503 where they cannot be loaded, saying when a restart is what it needs', async () => {
    const failed = await endpoint(unloadable).handle(...list())
    expect(failed?.status).toBe(503)
    expect(failed?.headers.get('access-control-allow-origin')).toBe('*')
    expect(await failed?.json()).toMatchObject({ detail: 'The part could not be loaded.' })
    const changed = await endpoint(upgraded).handle(...list())
    expect(changed?.status).toBe(503)
    expect(await changed?.json()).toMatchObject({ detail: `${RESTART}.` })
  })
})

describe('Tailwind', () => {
  function site(load?: SiteTailwindOptions['load']) {
    const dir = folder()
    mkdirSync(join(dir, 'components'))
    writeFileSync(join(dir, 'components', 'page.tsx'), '<p className="p-4" />')
    const { siteDir, componentsDir, stylesheetsDir } = loadConfig({
      siteDir: dir,
      componentsDir: join(dir, 'components'),
      stylesheetsDir: join(dir, 'css'),
    })
    const problems: unknown[] = []
    const styles = new SiteTailwind({
      siteDir,
      componentsDir,
      stylesheetsDir,
      load,
      onProblem: (problem) => problems.push(problem),
    })
    return { styles, problems }
  }
  const classes = (styles: SiteTailwind) =>
    tailwindClassesResponse(new Request('http://localhost/'), styles)

  test('makes the styles and the class list asked for at once, both the first', async () => {
    const { styles } = site()
    const [, list] = await Promise.all([styles.refresh(), styles.classList(), styles.refresh()])
    expect(styles.current()?.css).toContain('.p-4')
    expect(list.classes.length).toBeGreaterThan(1_000)
  })

  test('that cannot be loaded fails that build, blames no stylesheet, and is tried again', async () => {
    let tries = 0
    const { styles, problems } = site(async () => {
      if (++tries <= 2) throw new LaterPartError('Tailwind could not be loaded')
      return await import(Bun.resolveSync('tailwindcss', join(process.cwd(), 'packages/server')))
    })
    const both = await Promise.allSettled([styles.refresh(), styles.refresh()])
    expect(both.map((one) => one.status)).toEqual(['rejected', 'rejected'])
    expect(problems).toEqual([])
    expect(styles.problem()).toBeUndefined()
    await styles.refresh()
    expect(styles.current()?.css).toContain('.p-4')
  })

  test("that cannot be loaded answers the editor's class list with 503", async () => {
    const failed = await classes(site(unloadable).styles)
    expect(failed.status).toBe(503)
    const changed = await classes(site(upgraded).styles)
    expect(await changed.json()).toMatchObject({ status: 503, detail: `${RESTART}.` })
  })
})
