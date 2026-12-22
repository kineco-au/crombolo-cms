/**
 * Story 735: a browser of its own at a started site, with no JavaScript: the cookies it is
 * given are kept, and a form is posted as the page drew it, hidden fields and all. On a site
 * whose workspaces have hosts of their own it is on one of those by the request's `Host`.
 */
import { expect } from 'bun:test'

export interface Listed {
  does: string
  shows?: string
  email?: { id: string }
}

export interface Answered<T> {
  ok: boolean
  status?: number
  value: T
  intercepted?: Listed[]
}

/** Text as a page says it, its entities read back. */
export const unescaped = (html: string) =>
  html
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&#x27;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&')

/** The hidden fields of the page's form that posts to `address`, or undefined where none does. */
export function hiddenFields(html: string, address: string): Record<string, string> | undefined {
  for (const [, attributes, inner] of html.matchAll(/<form\b([^>]*)>(.*?)<\/form>/gs)) {
    if (!unescaped(attributes as string).includes(`action="${address}"`)) continue
    const fields: Record<string, string> = {}
    for (const [input] of (inner as string).matchAll(/<input\b[^>]*>/g)) {
      if (!/type="hidden"/.test(input)) continue
      const name = /name="([^"]*)"/.exec(input)?.[1]
      if (name) fields[name] = unescaped(/value="([^"]*)"/.exec(input)?.[1] ?? '')
    }
    return fields
  }
  return undefined
}

/** Waits until something is so, as a site takes a change another process made. */
export async function until(what: string, so: () => Promise<boolean> | boolean) {
  for (let n = 0; n < 120; n++) {
    if (await so()) return
    await Bun.sleep(500)
  }
  throw new Error(`never: ${what}`)
}

export class Visitor {
  readonly jar = new Map<string, string>()

  /** `origin` is where the site listens; `host` the address it is asked for by, its own without. */
  constructor(
    readonly origin: string,
    readonly host = new URL(origin).host,
  ) {}

  /** A visitor who follows a workspace's address, as `crombolo workspace address` prints it. */
  static async at(origin: string, address: string): Promise<Visitor> {
    const url = new URL(address)
    const visitor = new Visitor(origin, url.host)
    const let_in = await visitor.fetch(url.pathname + url.search)
    expect(let_in.status, `${address}: ${await let_in.clone().text()}`).toBe(303)
    return visitor
  }

  async fetch(path: string, init: RequestInit = {}): Promise<Response> {
    const asked = new URL(path, `http://${this.host}`)
    const headers = new Headers({ 'sec-fetch-dest': 'document', accept: 'text/html' })
    for (const [name, value] of new Headers(init.headers)) headers.set(name, value)
    headers.set('host', this.host)
    if (this.jar.size > 0)
      headers.set('cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '))
    const response = await fetch(new URL(asked.pathname + asked.search, this.origin), {
      ...init,
      headers,
      redirect: 'manual',
    })
    for (const set of response.headers.getSetCookie()) {
      const pair = set.split(';')[0] ?? ''
      const name = pair.slice(0, pair.indexOf('='))
      const value = pair.slice(name.length + 1)
      if (value === '' || /Max-Age=0/i.test(set)) this.jar.delete(name)
      else this.jar.set(name, value)
    }
    return response
  }

  async text(path: string): Promise<string> {
    return (await (await this.fetch(path)).text()).replaceAll('<!-- -->', '')
  }

  /** The hidden fields of the form on `page` that posts to an action, failing where there is none. */
  async drawn(page: string, action: string): Promise<Record<string, string>> {
    const html = await this.text(page)
    const fields = hiddenFields(html, `/crombolo/actions/${action}`)
    if (!fields) throw new Error(`${this.host}${page} has no form for ${action}:\n${html}`)
    return fields
  }

  /** Posts fields to an action, as a form's submission or asking for its answer as JSON. */
  send(action: string, fields: Record<string, string>, as: 'form' | 'json' = 'json') {
    return this.fetch(`/crombolo/actions/${action}`, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        'sec-fetch-site': 'same-origin',
        ...(as === 'json' ? { accept: 'application/json' } : {}),
      },
    })
  }

  /** Posts the form for an action that `page` draws, and reads what the action answered. */
  async act<T = Record<string, unknown>>(
    page: string,
    action: string,
    fields: Record<string, string> = {},
  ): Promise<Answered<T>> {
    const posted = await this.send(action, { ...(await this.drawn(page, action)), ...fields })
    const said = await posted.text()
    expect(posted.status, `${this.host} ${action}: ${said}`).toBe(200)
    return JSON.parse(said) as Answered<T>
  }

  /** Posts the same form with no script, and reads the page it comes back to. */
  async submit(page: string, action: string, fields: Record<string, string> = {}) {
    const posted = await this.send(
      action,
      { ...(await this.drawn(page, action)), ...fields },
      'form',
    )
    expect(posted.status, `${this.host} ${action}: ${await posted.clone().text()}`).toBe(303)
    return this.text(posted.headers.get('location') ?? page)
  }

  /** Posts one of Crombolo's own member forms, answering where it sends the browser. */
  async member(path: string, fields: Record<string, string>): Promise<string> {
    const answer = await this.fetch(`/umbraco/members/${path}`, {
      method: 'POST',
      body: new URLSearchParams(fields),
      headers: {
        'content-type': 'application/x-www-form-urlencoded',
        origin: `http://${this.host}`,
      },
    })
    expect(answer.status, `${this.host} ${path}: ${await answer.clone().text()}`).toBe(303)
    return answer.headers.get('location') ?? ''
  }
}
