/** Story 585: a translation job as XLIFF and back, formatting kept, and files it refuses. */
import { describe, expect, test } from 'bun:test'
import { readXliff, writeXliff, type XliffJob } from '@crombolo/transfer'

const job = (...units: XliffJob['items'][number]['units'][number][]): XliffJob => ({
  id: 'job-1',
  sourceLanguage: 'en',
  language: 'fr',
  items: [{ key: 'page-1', name: 'Home & "away"', units }],
})
const text = (value: string) => ({ label: 'Title', kind: 'text' as const, text: value })
const html = (value: string) => ({ label: 'Body', kind: 'html' as const, text: value })

/** The file as a tool gives it back: each source copied to its target, changed by `change`. */
const translated = (file: string, change: (inner: string) => string = (s) => s) =>
  file.replace(
    /<source[^>]*>([\s\S]*?)<\/source>/g,
    (source, inner: string) => `${source}<target>${change(inner)}</target>`,
  )
const back = (from: XliffJob, change?: (inner: string) => string) =>
  readXliff(from, translated(writeXliff(from), change)).items[0]

describe('a job as XLIFF', () => {
  test('comes back as it went', () => {
    const texts = [
      text('Fish & chips <now> "here"\nand there'),
      html(
        '<p>Daily <strong>sailings</strong> &amp; <a href="/x?a=1&amp;b=2">times</a><br>more&nbsp;</p>',
      ),
      html('<p>One</p><umb-rte-block data-content-key="k"></umb-rte-block><p>Caf&eacute;</p>'),
      html('<p>Never closed <em>here</p>'),
    ]
    expect(back(job(...texts))).toEqual(texts.map((t) => ({ text: t.text })))
  })

  test('holds only words: what a tag says is a code beside them', () => {
    const file = writeXliff(job(html('<p class="lead">Hello <b>you</b></p>')))
    const source = /<source[^>]*>([\s\S]*?)<\/source>/.exec(file)?.[1] as string
    expect(source.replace(/<[^>]*>/g, '')).toBe('Hello you')
    expect(source).not.toContain('lead')
  })

  test('takes translated words, split or reordered as a tool may', () => {
    const from = job(html('<p><b>Red</b> <i>boat</i></p>'))
    const moved = back(from, (s) =>
      s.replace(/(<pc id="2".*?<\/pc>) (<pc id="4".*?<\/pc>)/, '$2 $1').replace('boat', 'bateau'),
    )
    expect(moved).toEqual([{ text: '<p><i>bateau</i> <b>Red</b></p>' }])
    const split = writeXliff(job(text('One. Two.'))).replace(
      /<segment id="s1">.*<\/segment>/,
      '<segment><source>One.</source><target>Un.</target></segment><ignorable><source> </source></ignorable><segment><source>Two.</source><target>Deux.</target></segment>',
    )
    expect(readXliff(job(text('One. Two.')), split).items[0]).toEqual([{ text: 'Un. Deux.' }])
  })

  test('says why a text is not taken, and leaves one not translated', () => {
    const from = job(html('<p>Hello <b>you</b></p>'))
    const lost = back(from, (s) => s.replace(/<pc id="2".*?>(.*?)<\/pc>/, '$1'))
    expect(lost).toEqual([{ problem: expect.stringContaining('formatting') }])
    const invented = back(job(text('Hi')), () => '<ph id="9"/>Salut')
    expect(invented).toEqual([{ problem: expect.stringContaining('formatting') }])
    expect(readXliff(from, writeXliff(from)).items[0]).toEqual([undefined])
  })

  test('refuses a file that is not this job’s, or not XLIFF', () => {
    const mine = job(text('Hi'))
    const file = translated(writeXliff(mine))
    expect(() => readXliff({ ...mine, id: 'job-2' }, file)).toThrow('another job')
    expect(() => readXliff({ ...mine, language: 'de' }, file)).toThrow('is in fr')
    expect(() => readXliff(mine, '<a/>')).toThrow('not XLIFF 2')
    for (const bad of [
      '',
      'words',
      '<xliff version="2.0">',
      `<!DOCTYPE x [<!ENTITY a "b">]>${file}`,
    ])
      expect(() => readXliff(mine, bad)).toThrow('could not be read')
  })
})
