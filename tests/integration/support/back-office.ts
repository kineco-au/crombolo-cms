/** The back office of a running site, signed in to as its administrator and used over HTTP. */
import { expect } from 'bun:test'
import { deriveChallenge, generateToken, parseCookies } from '@crombolo/auth'
import { DEFAULT_BACKOFFICE_PATH, managementApiPath } from '@crombolo/core'

const API = managementApiPath(DEFAULT_BACKOFFICE_PATH)
export const SECURITY = `${API}/security/back-office`
export const WORKSPACES = `${DEFAULT_BACKOFFICE_PATH}/crombolo/api/workspaces`

export class BackOffice {
  #cookies = new Map<string, string>()

  constructor(public origin = '') {}

  async send(path: string, init: RequestInit = {}): Promise<Response> {
    const headers = new Headers(init.headers)
    if (this.#cookies.size > 0)
      headers.set(
        'cookie',
        [...this.#cookies].map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('; '),
      )
    const response = await fetch(`${this.origin}${path}`, { ...init, headers, redirect: 'manual' })
    for (const header of response.headers.getSetCookie())
      for (const [name, value] of parseCookies(header.split(';')[0] ?? ''))
        if (value === '') this.#cookies.delete(name)
        else this.#cookies.set(name, value)
    return response
  }

  /** A call as the administrator, in a workspace when one is named; a page's save names its revision. */
  async call(method: string, path: string, body?: unknown, workspace?: string) {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      ...(workspace ? { 'crombolo-workspace': workspace } : {}),
    }
    if (/\/document\/[0-9a-f-]{36}$/.test(path) && method === 'PUT') {
      const etag = (await this.send(path, { headers })).headers.get('etag')
      if (etag) headers['if-match'] = etag
    }
    return this.send(path, {
      method,
      headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
  }

  async signIn(password: string) {
    const login = await this.send(`${SECURITY}/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ username: 'admin@crombolo.local', password }),
    })
    expect(login.status).toBe(200)
    const redirect = `${this.origin}${DEFAULT_BACKOFFICE_PATH}/oauth_complete`
    const verifier = generateToken(96)
    const authorize = await this.send(
      `${SECURITY}/authorize?${new URLSearchParams({
        client_id: 'umbraco-back-office',
        redirect_uri: redirect,
        scope: 'offline_access',
        response_type: 'code',
        code_challenge: deriveChallenge(verifier),
        code_challenge_method: 'S256',
      })}`,
    )
    const code = new URL(authorize.headers.get('location') as string).searchParams.get('code')
    const token = await this.send(`${SECURITY}/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        client_id: 'umbraco-back-office',
        redirect_uri: redirect,
        grant_type: 'authorization_code',
        code: code as string,
        code_verifier: verifier,
      }).toString(),
    })
    expect(token.status).toBe(200)
  }

  live = async (path = '/') => (await fetch(`${this.origin}${path}`)).text()

  async liveSays(text: string) {
    for (let n = 0; n < 60; n++) {
      if ((await this.live()).includes(text)) return
      await Bun.sleep(500)
    }
    expect(await this.live()).toContain(text)
  }

  async home() {
    const roots = (await (
      await this.call('GET', `${API}/tree/document/root?skip=0&take=10`)
    ).json()) as { items: Array<{ id: string }> }
    return roots.items[0]?.id as string
  }

  /** Sets Home's title and publishes it, in a workspace when one is named. */
  async title(value: string, workspace?: string) {
    const home = await this.home()
    const document = (await (
      await this.call('GET', `${API}/document/${home}`, undefined, workspace)
    ).json()) as Record<string, unknown> & { values: Array<{ alias: string }> }
    const saved = await this.call(
      'PUT',
      `${API}/document/${home}`,
      {
        ...document,
        values: document.values.map((v) => (v.alias === 'title' ? { ...v, value } : v)),
      },
      workspace,
    )
    expect(saved.status, await saved.clone().text()).toBe(200)
    const published = await this.call(
      'PUT',
      `${API}/document/${home}/publish`,
      { publishSchedules: [{ culture: null }] },
      workspace,
    )
    expect(published.status).toBe(200)
  }
}
