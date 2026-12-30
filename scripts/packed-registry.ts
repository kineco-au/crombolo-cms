/**
 * This commit's @crombolo packages as a release would publish them, served from a registry
 * of their own, and a running site's administrator signed in: what trying a release before it
 * is on npm needs (stories 536 and 601).
 */
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { deriveChallenge, generateToken, parseCookies } from '@crombolo/auth'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'
import { ROOT } from './packages.ts'

export const NPM = 'https://registry.npmjs.org'
const PACKED = join(ROOT, 'output', 'packages')
const SECURITY = `${managementApiPath(DEFAULT_BACKOFFICE_PATH)}/security/back-office`

/** Packs every package as `release:publish` does, publishing none. */
export function packAll(): void {
  const pack = Bun.spawnSync(
    ['bun', 'run', 'scripts/publish-packages.ts', '--dry-run', '--pack-all'],
    { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' },
  )
  if (pack.exitCode !== 0)
    throw new Error(`Packing failed:\n${pack.stdout.toString()}${pack.stderr.toString()}`)
}

/** Throws with what was answered unless it has the status wanted. */
export async function answered(response: Response, status: number): Promise<Response> {
  if (response.status !== status)
    throw new Error(
      `${response.url} answered ${response.status}, not ${status}: ${await response.text()}`,
    )
  return response
}

const tarballManifest = (file: string): { name: string; version: string } => {
  const read = Bun.spawnSync(['tar', '-xzOf', file, 'package/package.json'])
  return JSON.parse(read.stdout.toString())
}

/**
 * A registry of the packed @crombolo packages, which passes every other request to npm. Its
 * own packuments name only the packed version, so nothing of crombolo comes from npm.
 */
export function packedRegistry(): { url: string; stop(): void } {
  const packed = new Map<string, { version: string; file: string; manifest: object }>()
  for (const file of readdirSync(PACKED).filter((name) => name.endsWith('.tgz'))) {
    const path = join(PACKED, file)
    const manifest = tarballManifest(path)
    packed.set(manifest.name, { version: manifest.version, file: path, manifest })
  }
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      const url = new URL(request.url)
      const path = decodeURIComponent(url.pathname.slice(1))
      if (path.startsWith('-/')) {
        const found = [...packed.values()].find((p) => p.file.endsWith(path.slice(2)))
        return found ? new Response(Bun.file(found.file)) : new Response(null, { status: 404 })
      }
      const own = packed.get(path)
      if (own) {
        const bytes = readFileSync(own.file)
        return Response.json({
          name: path,
          'dist-tags': { latest: own.version },
          versions: {
            [own.version]: {
              ...own.manifest,
              dist: {
                tarball: `${url.origin}/-/${own.file.split('/').pop()}`,
                integrity: `sha512-${createHash('sha512').update(bytes).digest('base64')}`,
                shasum: createHash('sha1').update(bytes).digest('hex'),
              },
            },
          },
        })
      }
      if (path.startsWith('@crombolo/')) return new Response(null, { status: 404 })
      const upstream = await fetch(`${NPM}${url.pathname}${url.search}`, {
        headers: { accept: request.headers.get('accept') ?? 'application/json' },
      })
      return new Response(upstream.body, {
        status: upstream.status,
        headers: { 'content-type': upstream.headers.get('content-type') ?? 'application/json' },
      })
    },
  })
  return { url: `http://localhost:${server.port}`, stop: () => server.stop(true) }
}

/**
 * A client of the running site signed in as its administrator, or as somebody else, as the back
 * office signs in: the login, then the authorization code exchanged, its cookies kept between calls.
 */
export async function administrator(
  origin: string,
  password: string,
  username = 'admin@crombolo.local',
) {
  const cookies = new Map<string, string>()
  const call = async (path: string, init: RequestInit = {}) => {
    const headers = new Headers(init.headers)
    if (cookies.size > 0)
      headers.set(
        'cookie',
        [...cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
      )
    const response = await fetch(`${origin}${path}`, { ...init, headers, redirect: 'manual' })
    for (const header of response.headers.getSetCookie())
      for (const [name, value] of parseCookies(header.split(';')[0] ?? ''))
        if (value === '') cookies.delete(name)
        else cookies.set(name, value)
    return response
  }
  const login = await call(`${SECURITY}/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username, password }),
  })
  await answered(login, 200)
  const redirectUri = `${origin}${DEFAULT_BACKOFFICE_PATH}/oauth_complete`
  const verifier = generateToken(96)
  const authorize = await call(
    `${SECURITY}/authorize?${new URLSearchParams({
      client_id: 'umbraco-back-office',
      redirect_uri: redirectUri,
      scope: 'offline_access',
      response_type: 'code',
      code_challenge: deriveChallenge(verifier),
      code_challenge_method: 'S256',
    })}`,
  )
  const location = authorize.headers.get('location')
  if (!location)
    throw new Error(`Signing in answered ${authorize.status}: ${await authorize.text()}`)
  const code = new URL(location, origin).searchParams.get('code')
  // Since 0.103 the session is the whole sign-in; a release before it exchanges a code for tokens.
  if (!code) return call
  const token = await call(`${SECURITY}/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: 'umbraco-back-office',
      redirect_uri: redirectUri,
      grant_type: 'authorization_code',
      code,
      code_verifier: verifier,
    }).toString(),
  })
  await answered(token, 200)
  return call
}
