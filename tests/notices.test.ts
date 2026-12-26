/** Story 858: how a host's notice is shown, and where its link goes. */
import { describe, expect, test } from 'bun:test'

// biome-ignore lint/suspicious/noExplicitAny: the back office's own scripts have no types
type Loose = any
const { linkGoes, shownAs } = (await import(
  '../packages/backoffice-host/plugin/notices-model.js'
)) as Loose

const AT = { origin: 'https://site.example', base: '/crombolo/' }

describe("a host's notice", () => {
  test('with nothing named is shown as it was', () => {
    expect(shownAs({ kind: 'success', message: 'Home is live.', link: null }, AT)).toEqual({
      color: 'positive',
      stays: false,
      own: false,
      data: { headline: 'Live', message: 'Home is live.' },
    })
    expect(shownAs({ kind: 'failure', message: 'Home waits.' }, AT)).toEqual({
      color: 'danger',
      stays: false,
      own: false,
      data: { headline: 'Not live yet', message: 'Home waits.' },
    })
  })

  test('takes the heading given, and for information needs none', () => {
    const headline = 'Waiting for someone to publish it'
    for (const kind of ['success', 'failure', 'info'])
      expect(shownAs({ kind, message: 'x', headline }, AT).data.headline).toBe(headline)
    expect(shownAs({ kind: 'info', message: 'Two pages wait.' }, AT)).toEqual({
      color: '',
      stays: false,
      own: true,
      data: { message: 'Two pages wait.' },
    })
  })

  test('with a link stays, and says its label and never its address', () => {
    const link = '/crombolo/section/work/site/boards?tab=publishing'
    const shown = shownAs({ kind: 'failure', message: 'It waits.', link }, AT)
    expect(shown).toEqual({
      color: 'danger',
      stays: true,
      own: true,
      data: {
        headline: 'Not live yet',
        message: 'It waits.',
        goes: { path: link },
        linkLabel: 'Open',
      },
    })
    expect(
      shownAs({ kind: 'failure', message: 'x', link, linkLabel: 'Go to Publishing' }, AT).data
        .linkLabel,
    ).toBe('Go to Publishing')
  })

  test('a back office path opens here, and anything else in a new tab', () => {
    expect(linkGoes('/crombolo/section/content#a', AT)).toEqual({
      path: '/crombolo/section/content#a',
    })
    expect(linkGoes('/crombolo/', AT)).toEqual({ path: '/crombolo/' })
    expect(linkGoes('/section/content?a=1', AT)).toEqual({ path: '/crombolo/section/content?a=1' })
    expect(linkGoes('/about', AT)).toEqual({ away: 'https://site.example/about' })
    expect(linkGoes('https://ci.example.com/run/1', AT)).toEqual({
      away: 'https://ci.example.com/run/1',
    })
  })

  test('one that would leave the site, or run, left by an earlier server is no link', () => {
    for (const link of [
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/.//evil.example',
      'javascript:alert(1)',
      'data:text/html,x',
      'section/content',
      null,
      undefined,
    ])
      expect(linkGoes(link, AT), String(link)).toBeUndefined()
    expect(shownAs({ kind: 'success', message: 'x', link: '//evil.example' }, AT).stays).toBe(false)
  })
})
