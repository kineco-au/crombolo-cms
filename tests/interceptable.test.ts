/**
 * Story 725: `interceptable` performs an operation on the live site and intercepts it
 * everywhere else, reading where it is from the request or job running; the line logged for
 * each; the card a page shows its poster afterwards, and the cookie that carries it there.
 */
import { afterAll, describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import {
  INTERCEPTED_HEADING,
  type InterceptPlace,
  interceptedCard,
  LIVE_PLACE,
  showsText,
} from '@crombolo/common'
import { interceptable } from '@crombolo/crombolo/server'
import {
  currentInterceptPlace,
  interceptedSoFar,
  interceptionScope,
  outsideInterception,
  recordIntercepted,
} from '@crombolo/render'
import {
  answerIntercepted,
  cardIn,
  INTERCEPTED_COOKIE,
  interceptedCookie,
  interceptIn,
  placeWords,
  readInterceptedCookie,
  withInterceptedCard,
} from '../packages/server/src/intercepted.ts'
import { configureLogging } from '../packages/server/src/logging.ts'

const PLACES: Array<[string, InterceptPlace, 'performed' | 'intercepted']> = [
  ['the live site', { preview: false, workspace: undefined }, 'performed'],
  ["Main's preview", { preview: true, workspace: undefined }, 'intercepted'],
  ["a workspace's site", { preview: false, workspace: 'Spring sale' }, 'intercepted'],
  ["a workspace's preview", { preview: true, workspace: 'Spring sale' }, 'intercepted'],
]

/** A helper wrapped once, as a site's mail module would be. */
const performed: string[] = []
function sendMail(to: string, subject: string) {
  return interceptable(
    'Send an email',
    async () => {
      performed.push(to)
      return { messageId: 'real' }
    },
    {
      shows: { to, subject },
      whenIntercepted: ({ preview, workspace }) => ({
        messageId: `intercepted ${preview} ${workspace ?? 'main'}`,
      }),
    },
  )
}

const at = <T>(place: InterceptPlace, run: () => T) =>
  interceptionScope({ place, intercepted: [] }, run)

describe('interceptable (story 725)', () => {
  for (const [name, place, expected] of PLACES)
    test(`from ${name}, a wrapped operation is ${expected}`, async () => {
      performed.length = 0
      const { answer, listed } = await at(place, async () => ({
        answer: await sendMail('ada@example.test', 'Welcome'),
        listed: [...interceptedSoFar()],
      }))
      if (expected === 'performed') {
        expect(answer).toEqual({ messageId: 'real' })
        expect(performed).toEqual(['ada@example.test'])
        expect(listed).toEqual([])
      } else {
        expect(answer).toEqual({
          messageId: `intercepted ${place.preview} ${place.workspace ?? 'main'}`,
        })
        expect(performed).toEqual([])
        expect(listed).toEqual([
          { does: 'Send an email', shows: '{"to":"ada@example.test","subject":"Welcome"}' },
        ])
      }
    })

  test('with no request and no job, it performs', async () => {
    performed.length = 0
    expect(await sendMail('bob@example.test', 'Hi')).toEqual({ messageId: 'real' })
    expect(performed).toEqual(['bob@example.test'])
    // And outside a place a request set, as crombolo's own handling runs inside middleware.
    await at({ preview: true, workspace: undefined }, () =>
      outsideInterception(() => sendMail('cy@example.test', 'Hi')),
    )
    expect(performed).toEqual(['bob@example.test', 'cy@example.test'])
  })

  test('it reads where it is through every await, and each request apart', async () => {
    const helper = async () => {
      await Bun.sleep(1)
      return interceptable('Charge a card', async () => 'charged', {
        whenIntercepted: () => 'not charged',
      })
    }
    const [live, preview] = await Promise.all([
      at(LIVE_PLACE, helper),
      at({ preview: true, workspace: undefined }, helper),
    ])
    expect(live).toBe('charged')
    expect(preview).toBe('not charged')
  })

  test('an operation that answers nothing needs no stand-in, and answers undefined', async () => {
    let ran = false
    const answer = await at({ preview: false, workspace: 'W' }, () =>
      interceptable('Ping the warehouse', async () => {
        ran = true
      }),
    )
    expect(answer).toBeUndefined()
    expect(ran).toBe(false)
    // A sync operation is performed on the live site, its answer given back.
    expect(
      await at(LIVE_PLACE, () => interceptable('Count', () => 3, { whenIntercepted: () => 0 })),
    ).toBe(3)
  })

  test('`shows` is text as it is, or JSON, and is left out when not given', async () => {
    const listed = await at({ preview: true, workspace: 'W' }, async () => {
      await interceptable('One', async () => {}, { shows: 'ada@example.test' })
      await interceptable('Two', async () => {})
      await interceptable('Three', async () => {}, { shows: [1, 2] })
      return [...interceptedSoFar()]
    })
    expect(listed).toEqual([
      { does: 'One', shows: 'ada@example.test' },
      { does: 'Two' },
      { does: 'Three', shows: '[1,2]' },
    ])
    expect(showsText(undefined)).toBeUndefined()
    expect(showsText(null)).toBeUndefined()
    expect(showsText(7)).toBe('7')
    const loop: Record<string, unknown> = {}
    loop.self = loop
    expect(showsText(loop)).toBe('[object Object]')
  })

  test('the types require `whenIntercepted` when the operation answers something', async () => {
    await at({ preview: true, workspace: undefined }, async () => {
      // @ts-expect-error an answer that is read needs a stand-in
      await interceptable('Charge a card', async () => ({ id: 'ch_1' }))
      await interceptable('Charge a card', async () => ({ id: 'ch_1' }), {
        // @ts-expect-error and a stand-in of the answer's own type
        whenIntercepted: () => 3,
      })
      const id: { id: string } = await interceptable(
        'Charge a card',
        async () => ({ id: 'ch_1' }),
        {
          whenIntercepted: () => ({ id: 'none' }),
        },
      )
      expect(id).toEqual({ id: 'none' })
      // Nothing answered: no stand-in is needed.
      await interceptable('Log a visit', async () => {})
      await interceptable('Log a visit', () => {}, { shows: 'x' })
    })
  })

  test('a stand-in may answer a promise, its type taken from the operation alone', async () => {
    interface Payment {
      id: string
      state: 'paid' | 'refunded'
    }
    const pay = async (): Promise<Payment> => ({ id: 'p_1', state: 'paid' })
    const find = async (): Promise<Payment | undefined> => undefined
    const later = async <T>(value: T): Promise<T> => value
    await at({ preview: true, workspace: undefined }, async () => {
      const paid: Payment = await interceptable('Take a payment', pay, {
        whenIntercepted: () => later({ id: 'none', state: 'paid' }),
      })
      expect(paid).toEqual({ id: 'none', state: 'paid' })
      const found: Payment | undefined = await interceptable('Read a payment', find, {
        whenIntercepted: () => later<Payment | undefined>(undefined),
      })
      expect(found).toBeUndefined()
      await interceptable('Take a payment', pay, {
        // @ts-expect-error a promise of another type is refused as the type is
        whenIntercepted: () => later(3),
      })
      await interceptable('Take a payment', pay, {
        // @ts-expect-error and one of a wider type, which the answer's reader could not expect
        whenIntercepted: () => later<Payment | undefined>(undefined),
      })
    })
  })

  // Never called: what it holds is what the visit's store answers, by type.
  test('a stand-in may answer what the scratch store does', () => {
    const own = () => [
      interceptable('Store a name', async () => ({ name: 'Ada' }), {
        whenIntercepted: ({ scratch }) => scratch.put('person', 'ada', { name: 'Ada' }),
      }),
      interceptable('Read a name', async (): Promise<{ name: string } | undefined> => undefined, {
        whenIntercepted: ({ scratch }) => scratch.get<{ name: string }>('person', 'ada'),
      }),
    ]
    expect(own).toBeFunction()
  })

  test('it is given words and a function', async () => {
    await expect(interceptable('', async () => {})).rejects.toThrow('as words')
    const notRun = 'no' as unknown as () => void
    await expect(interceptable('Send', notRun)).rejects.toThrow('as a function')
  })

  test('what another process intercepted is added to the request it was for', () => {
    const told: string[] = []
    const intercepted: { does: string }[] = []
    interceptionScope(
      { place: { preview: true, workspace: 'W' }, intercepted, record: (op) => told.push(op.does) },
      () => recordIntercepted({ does: 'Send an email' }),
    )
    expect(intercepted).toEqual([{ does: 'Send an email' }])
    expect(told).toEqual(['Send an email'])
    // Outside any request there is nobody to tell.
    recordIntercepted({ does: 'Lost' })
    expect(currentInterceptPlace()).toBeUndefined()
  })
})

describe('what is logged (story 725)', () => {
  const dir = mkdtempSync(join(process.cwd(), 'output', 'interceptable-logs-'))
  afterAll(() => rmSync(dir, { recursive: true, force: true }))

  test('one info line for each, naming the place and what it came from, never what it shows', async () => {
    mkdirSync(dir, { recursive: true })
    configureLogging({ logsDir: dir, level: 'info', console: false })
    const list: { does: string; shows?: string }[] = []
    await interceptIn(
      { preview: false, workspace: 'Spring sale' },
      'the action notes.save',
      async () => {
        await sendMail('secret@example.test', 'Private subject')
        await interceptable('Charge a card', async () => {}, { shows: 'ending 4242' })
      },
      list,
    )
    await interceptIn(LIVE_PLACE, 'the action notes.save', () => sendMail('a@b.c', 'Live'))
    expect(list.map((op) => op.does)).toEqual(['Send an email', 'Charge a card'])
    const lines = readdirSync(dir)
      .flatMap((file) => readFileSync(join(dir, file), 'utf8').split('\n'))
      .filter((line) => line.includes('crombolo.intercepted'))
      .map((line) => JSON.parse(line) as Record<string, unknown>)
    expect(lines).toHaveLength(2)
    expect(lines[0]).toMatchObject({
      '@mt': 'Intercepted "{does}" in {place}, from {from}',
      does: 'Send an email',
      place: 'the workspace "Spring sale"',
      from: 'the action notes.save',
    })
    expect(lines[0]?.['@l']).toBeUndefined()
    const text = lines.map((line) => JSON.stringify(line)).join('\n')
    expect(text).not.toContain('secret@example.test')
    expect(text).not.toContain('Private subject')
    expect(text).not.toContain('ending 4242')
  })

  test('each place in words', () => {
    expect(placeWords({ preview: true, workspace: undefined })).toBe("Main's preview")
    expect(placeWords({ preview: false, workspace: 'W' })).toBe('the workspace "W"')
    expect(placeWords({ preview: true, workspace: 'W' })).toBe('the preview of the workspace "W"')
    expect(placeWords(LIVE_PLACE)).toBe('the live site')
  })
})

describe('the card (story 725)', () => {
  const list = [
    { does: 'Register a member', shows: 'ada@example.test' },
    { does: 'Send an email', shows: '{"to":"<ada>"}' },
    { does: 'Ping' },
  ]

  test('lists each `does` with what it shows, escaped, and closes with its own button', () => {
    const card = interceptedCard(list)
    expect(card).toStartWith('<dialog open class="crombolo-intercepted"')
    expect(card).toContain(`<h2 id="crombolo-intercepted-heading">${INTERCEPTED_HEADING}</h2>`)
    expect(INTERCEPTED_HEADING).toBe('Intercepted, not performed')
    expect(card).toContain(
      '<li><span class="does">Register a member</span><span class="shows">ada@example.test</span></li>',
    )
    expect(card).toContain('{&quot;to&quot;:&quot;&lt;ada&gt;&quot;}')
    expect(card).toContain('<li><span class="does">Ping</span></li>')
    expect(card).toContain('<form method="dialog"><button aria-label="Close">')
    expect(card).not.toContain('<script')
    expect(card).toContain('#e8d5c6')
    expect(card).toContain('#54321f')
  })

  test('the cookie carries the list, signed and fresh, and nothing forged reads', () => {
    const set = interceptedCookie('a-secret', list, true)
    expect(set).toStartWith(`${INTERCEPTED_COOKIE}=`)
    expect(set).toContain('Max-Age=60; HttpOnly; SameSite=Lax; Secure')
    const value = (set.split(';')[0] as string).slice(INTERCEPTED_COOKIE.length + 1)
    expect(readInterceptedCookie('a-secret', value)).toEqual(list)
    expect(readInterceptedCookie('another', value)).toBeUndefined()
    expect(readInterceptedCookie('a-secret', `${value}x`)).toBeUndefined()
    expect(readInterceptedCookie('a-secret', undefined)).toBeUndefined()
  })

  test('a list too long for a cookie keeps what each does', () => {
    const long = Array.from({ length: 30 }, (_, n) => ({ does: `Op ${n}`, shows: 'x'.repeat(400) }))
    const set = interceptedCookie('s', long, false)
    expect(set.length).toBeLessThan(4096)
    const value = (set.split(';')[0] as string).slice(INTERCEPTED_COOKIE.length + 1)
    const read = readInterceptedCookie('s', value) as { does: string; shows?: string }[]
    expect(read.length).toBeGreaterThan(0)
    expect(read[0]).toEqual({ does: 'Op 0' })
  })

  test('a page gets it before its end; anything else is left as it is', async () => {
    const page = new Response('<html><body><p>Hi</p></body></html>', {
      headers: { 'content-type': 'text/html; charset=utf-8', 'content-length': '36' },
    })
    const shown = await withInterceptedCard(page, list)
    const html = await shown.text()
    expect(html).toMatch(/<p>Hi<\/p><dialog open[\s\S]*<\/dialog><\/body><\/html>$/)
    expect(shown.headers.get('content-length')).toBeNull()
    expect(shown.headers.get('cache-control')).toBe('private, no-store')
    const json = Response.json({ ok: true })
    expect(await withInterceptedCard(json, list)).toBe(json)
    const empty = new Response('<p>x</p>', { headers: { 'content-type': 'text/html' } })
    expect(await withInterceptedCard(empty, [])).toBe(empty)
  })

  test('a page that has the card already gets one card listing both', async () => {
    const page = `<html><body>${interceptedCard([{ does: 'First' }])}</body></html>`
    const both = cardIn(page, [{ does: 'Second', shows: 'more' }])
    expect(both.match(/<dialog/g)).toHaveLength(1)
    expect(both).toMatch(/First<\/span><\/li><li><span class="does">Second[\s\S]*more/)
    expect(cardIn('<p>part</p>', [{ does: 'Alone' }])).toMatch(/^<p>part<\/p><dialog open/)
  })

  test('a redirect carries the cookie to the page it goes to', async () => {
    const back = new Response(null, { status: 303, headers: { location: '/' } })
    const carried = await answerIntercepted(back, list, () => `${INTERCEPTED_COOKIE}=v`)
    expect(carried.status).toBe(303)
    expect(carried.headers.getSetCookie()).toEqual([`${INTERCEPTED_COOKIE}=v`])
    expect(await answerIntercepted(back, [], () => 'never')).toBe(back)
  })
})
