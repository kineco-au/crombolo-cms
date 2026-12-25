/**
 * Story 803: `console` is wrapped only while a page or a post is being looked into, writes just what
 * it did, and gives each line to the recorder of the code that wrote it and to no other.
 */
import { afterEach, describe, expect, test } from 'bun:test'
import { LINES_KEPT, type ReportLine } from '@crombolo/common'
import {
  LineRecorder,
  linesHere,
  linesOfMiddleware,
  lineText,
  MOST_LINE,
  outsideLines,
  recordLine,
  sendingLines,
  unheard,
  type WrittenLines,
} from '@crombolo/render'

const METHODS = [
  'log',
  'info',
  'debug',
  'dir',
  'table',
  'trace',
  'warn',
  'error',
  'assert',
] as const
/** `trace` is never wrapped: the wrapper would be in the stack it writes. */
const itself = () => METHODS.map((method) => Object.getOwnPropertyDescriptor(console, method))
const own = itself()
const same = () => {
  const now = itself()
  return now.every(
    (one, at) => one?.value === own[at]?.value && one?.writable === own[at]?.writable,
  )
}

const texts = (recorder: LineRecorder) => recorder.logs(lineText).lines.map(({ text }) => text)
const gate = () => Promise.withResolvers<void>()

afterEach(() => {
  METHODS.forEach((method, at) => {
    Object.defineProperty(console, method, own[at] as PropertyDescriptor)
  })
})

describe('console', () => {
  test('is the very same functions but while a recorder listens', async () => {
    const [one, two] = [new LineRecorder(), new LineRecorder()]
    expect(linesHere()).toBeUndefined()
    const [first, second] = [gate(), gate()]
    const a = one.run(() => first.promise)
    const b = two.run(() => second.promise)
    expect(same()).toBe(false)
    first.resolve()
    await a
    expect(same()).toBe(false)
    expect(console.trace).toBe(own[METHODS.indexOf('trace')]?.value)
    second.resolve()
    await b
    expect(same()).toBe(true)
    await expect(
      one.run(async () => {
        throw new Error('no')
      }),
    ).rejects.toThrow('no')
    expect(same()).toBe(true)
  })

  test('is let go of though the work never ends', async () => {
    const recorder = new LineRecorder(undefined, 20)
    void recorder.run(() => new Promise(() => {}))
    expect(same()).toBe(false)
    await Bun.sleep(60)
    expect(same()).toBe(true)
    expect(recorder.listens).toBe(false)
  })

  test('writes what it did, in its order, whoever is listening', async () => {
    const wrote: unknown[][] = []
    const write = (...args: unknown[]) => void wrote.push(args)
    Object.assign(console, { log: write, warn: write, error: write })
    const recorder = new LineRecorder()
    const thing = { a: 1 }
    await recorder.run(async () => {
      console.log('one %s', 'x', thing)
      console.warn('two')
      outsideLines(() => console.error('three'))
    })
    expect(wrote).toEqual([['one %s', 'x', thing], ['two'], ['three']])
    expect(wrote[0]?.[2]).toBe(thing)
    expect(texts(recorder)).toEqual(['two', 'one x { a: 1 }'])
    expect(console.log).toBe(write)
  })

  test('kept or changed by the site stays as the site has it', async () => {
    const wrote: unknown[] = []
    const write = (...args: unknown[]) => void wrote.push(...args)
    console.log = write
    const recorder = new LineRecorder()
    let kept: (...args: unknown[]) => void = write
    const patch = (...args: unknown[]) => kept('[site]', ...args)
    await recorder.run(async () => {
      kept = console.log
      console.log = patch
      console.log('patched')
    })
    // The site's own function is not taken away, and works with nobody listening.
    expect(console.log).toBe(patch)
    console.log('later')
    expect(wrote).toEqual(['[site]', 'patched', '[site]', 'later'])
    expect(texts(recorder)).toEqual(['[site] patched'])
    // One the site puts back is the first function again, not one wrapped twice.
    console.log = kept
    await new LineRecorder().run(async () => console.log('again'))
    expect(console.log).toBe(write)
  })

  test('throws what it threw, and runs none of the site’s code to be read', async () => {
    let asked = 0
    const thing = {
      get secret() {
        asked++
        return 1
      },
    }
    console.info = () => {
      throw new Error('closed')
    }
    console.log = () => {}
    const recorder = new LineRecorder()
    await recorder.run(async () => {
      expect(() => console.info('x')).toThrow('closed')
      console.log(thing)
    })
    expect(asked).toBe(0)
    expect(recorder.logs(lineText).site).toBe(2)
  })

  test('has a level for each method, and nothing for an assertion that holds', async () => {
    for (const method of METHODS) console[method] = () => {}
    const recorder = new LineRecorder()
    await recorder.run(async () => {
      console.debug('d')
      console.table([{ a: 1 }])
      console.warn('w')
      console.assert(true, 'held')
      console.assert(false, 'not held')
    })
    expect(recorder.logs(lineText).lines.map(({ level }) => level)).toEqual([
      'error',
      'warning',
      'info',
      'info',
    ])
    expect(texts(recorder)[0]).toBe('Assertion failed not held')
  })
})

describe('a line', () => {
  test('is only the recorder’s whose code wrote it, however the work overlaps', async () => {
    console.log = () => {}
    const [one, two] = [new LineRecorder(), new LineRecorder()]
    const turn = gate()
    const write = async (name: string) => {
      console.log(`${name} 1`)
      await turn.promise
      console.log(`${name} 2`)
      setTimeout(() => {}, 0)
    }
    const both = [one.run(() => write('one')), two.run(() => write('two'))]
    const other = write('somebody else')
    await one.run(async () => outsideLines(() => console.log('a job')))
    turn.resolve()
    await Promise.all([...both, other])
    expect(texts(one)).toEqual(['one 2', 'one 1'])
    expect(texts(two)).toEqual(['two 2', 'two 1'])
  })

  test('of Crombolo’s own is not taken for the site’s', async () => {
    console.info = () => {}
    const recorder = new LineRecorder()
    await recorder.run(async () => {
      unheard(() => console.info('printed by the log'))
      recordLine('crombolo', 'info', 'an event')
      await linesOfMiddleware('basket', async () => recordLine('site', 'warning', 'from it'))
    })
    const { lines, site, information } = recorder.logs(lineText)
    expect(lines).toMatchObject([
      { text: 'from it', middleware: 'basket', from: 'site' },
      { text: 'an event', from: 'crombolo' },
    ])
    expect([site, information]).toEqual([1, 1])
  })

  test('is one of the newest of its kind, and is cut to a size', async () => {
    const recorder = new LineRecorder()
    await recorder.run(async () => {
      recordLine('site', 'info', 'the first')
      for (let n = 0; n < LINES_KEPT + 5; n++) recordLine('crombolo', 'info', `own ${n}`)
      for (let n = 0; n < LINES_KEPT; n++) recordLine('site', 'info', `site ${n}`)
      recordLine('site', 'error', 'x'.repeat(MOST_LINE + 1))
    })
    const { lines, site, information } = recorder.logs(lineText)
    const by = (from: ReportLine['from']) => lines.filter((line) => line.from === from)
    expect([by('site').length, site]).toEqual([LINES_KEPT, LINES_KEPT + 2])
    expect([by('crombolo').length, information]).toEqual([LINES_KEPT, LINES_KEPT + 5])
    expect(by('site')[0]?.text).toEqual({
      $: 'text',
      start: 'x'.repeat(MOST_LINE),
      length: MOST_LINE + 1,
    })
    expect(by('site').at(-1)?.text).toBe('site 1')
    expect(new Set(lines.map(({ n }) => n)).size).toBe(lines.length)
  })

  test('goes with the oldest where those kept are too large together', async () => {
    const recorder = new LineRecorder(1_000)
    await recorder.run(async () => {
      for (const letter of 'abcd') recordLine('site', 'info', letter.repeat(400))
    })
    expect(texts(recorder).map((text) => String(text)[0])).toEqual(['d', 'c'])
    expect(recorder.logs(lineText).site).toBe(4)
  })
})

test('what after() writes is added to what is kept, which says when more is to come', async () => {
  const recorder = new LineRecorder()
  const kept: Array<{ texts: unknown[]; waiting?: true }> = []
  recorder.keep = async () => {
    const { lines, waiting } = recorder.logs(lineText)
    kept.push({ texts: lines.map(({ text }) => text), ...(waiting ? { waiting } : {}) })
  }
  recorder.asked()
  recorder.asked()
  await recorder.after(async () => recordLine('site', 'info', 'sent'), {})
  recorder.dropped()
  await Bun.sleep(0)
  expect(kept).toEqual([{ texts: ['sent'], waiting: true }, { texts: ['sent'] }])
})

test('another process sends all it wrote before its answer, with how many went', async () => {
  const here = new LineRecorder()
  const sent: WrittenLines[] = []
  await sendingLines(
    (lines) => void sent.push(lines),
    async (flush) => {
      recordLine('site', 'info', 'early')
      flush()
      expect(sent).toHaveLength(1)
      for (let n = 0; n < LINES_KEPT + 3; n++) recordLine('site', 'info', `n${n}`)
    },
  )
  for (const lines of sent) here.absorb(JSON.parse(JSON.stringify(lines)), 'audit')
  const { lines, site } = here.logs(lineText)
  expect(site).toBe(LINES_KEPT + 4)
  expect(lines[0]).toMatchObject({ text: `n${LINES_KEPT + 2}`, middleware: 'audit' })
  expect(same()).toBe(true)
})
