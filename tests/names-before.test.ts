/**
 * Story 794: a site of 0.110 and one of now, either side of the word. What this command line
 * reads of the older one is asked under that site's names and read under today's; what would
 * publish there is refused before anything is sent. And nothing a person reads, in the back
 * office or from the server and the command line, still says that a workspace is merged.
 */
import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { classify } from '../packages/cli/src/classify.ts'
import { CliError } from '../packages/cli/src/errors.ts'
import {
  answerNow,
  historyNow,
  pathBefore,
  throughNamesBefore,
} from '../packages/cli/src/support/names-before.ts'
import { ROOT } from '../scripts/packages.ts'

describe('a site from before 0.111, asked by this command line', () => {
  const asked: string[] = []
  const site = (answers: Record<string, unknown>) =>
    throughNamesBefore(async (method, path) => {
      asked.push(`${method} ${path}`)
      return Response.json(answers[path] ?? {})
    }, 'Riverside')

  test('is read by its own names: a plan, a page’s kept comments, and nothing else renamed', () => {
    expect(pathBefore('workspaces/a1/publish')).toBe('workspaces/a1/merge')
    expect(pathBefore('workspaces/publish')).toBe('workspaces/merge')
    expect(pathBefore('comments/published?page=x&take=5')).toBe('comments/merged?page=x&take=5')
    for (const path of ['workspaces/a1/link', 'changes?stage=true', 'comments?page=published'])
      expect(pathBefore(path)).toBe(path)
  })

  test('is never asked to publish: refused saying which to upgrade, with nothing sent', async () => {
    asked.length = 0
    const call = site({})
    for (const path of ['workspaces/a1/publish', 'workspaces/publish']) {
      const error = await call('POST', path, {}).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(CliError)
      expect((error as CliError).message).toContain('Riverside runs a crombolo from before 0.111')
      expect((error as CliError).message).toContain('Nothing was written.')
      expect((error as CliError).hint).toContain('Upgrade that site first')
    }
    expect(asked).toEqual([])
    await call('GET', 'workspaces/a1/publish')
    await call('PUT', 'changes?stage=true', new Uint8Array())
    expect(asked).toEqual(['GET workspaces/a1/merge', 'PUT changes?stage=true'])
  })

  test('answers in today’s names: states, kinds, how a link ended, and what a page’s history holds', async () => {
    const call = site({
      'changes?skip=0&take=500': {
        items: [
          { key: 'c1', kind: 'merge' },
          { key: 'c2', kind: 'edit' },
        ],
      },
      workspaces: { items: [{ key: 'w1', state: 'merged', request: { state: 'merged' } }] },
      'workspaces/w1/link': {
        workspace: { name: 'Spring', state: 'merged' },
        link: null,
        ended: { how: 'merged' },
      },
      'workspaces/w1/request': { request: null, past: [{ state: 'merged' }] },
      'comments/merged?page=x': { threads: [{ merge: { id: 'm1', name: 'Spring' } }] },
      'workflows-switch': { on: false, merged: ['Spring'] },
    })
    const read = async (path: string) => (await call('GET', path)).json()
    expect(await read('changes?skip=0&take=500')).toEqual({
      items: [
        { key: 'c1', kind: 'published-workspace' },
        { key: 'c2', kind: 'edit' },
      ],
    })
    expect(await read('workspaces')).toEqual({
      items: [{ key: 'w1', state: 'published', request: { state: 'published' } }],
    })
    expect(await read('workspaces/w1/link')).toMatchObject({
      workspace: { state: 'published' },
      ended: { how: 'published' },
    })
    expect(await read('workspaces/w1/request')).toMatchObject({ past: [{ state: 'published' }] })
    expect(await read('comments/published?page=x')).toEqual({
      threads: [{ workspace: { id: 'm1', name: 'Spring' } }],
    })
    expect(await read('workflows-switch')).toEqual({ on: false, published: ['Spring'] })
    expect(
      historyNow({
        merges: [{ id: 'm1' }],
        versions: [{ id: '1', merge: 'm1' }, { id: '2' }],
        removed: [{ merge: 'm1' }],
      } as Record<string, unknown>),
    ).toEqual({
      workspaces: [{ id: 'm1' }],
      versions: [{ id: '1', workspace: 'm1' }, { id: '2' }],
      removed: [{ workspace: 'm1' }],
    })
  })

  test('a word of a person’s own in what it answers is left as they wrote it', () => {
    const diff = { pages: [{ key: 'p1', fields: [{ now: 'merged', state: 'merged' }] }] }
    expect(answerNow('workspaces/w1/diff', structuredClone(diff))).toEqual(diff)
  })
})

const MERGE = '`--merge` has gone: publish with `crombolo workspace publish`.'

describe('a command or flag by its name before', () => {
  test.each([
    ['command workspace:merge not found', 'This is now `crombolo workspace publish`.'],
    ['command workspace:merge:Spring not found', 'This is now `crombolo workspace publish`.'],
    ['Nonexistent flag: --merge\nSee more help with --help', MERGE],
    ['Nonexistent flags: --merge, --loud', MERGE],
    ['Nonexistent flag: --merged', '`--merged` is now `--published`.'],
  ])('%s', (said, now) => {
    const failure = classify(new Error(said))
    expect([failure.kind, failure.message]).toEqual(['usage', now])
  })
})

/** Each string of a program, its comments left out, and what a template holds of code too. */
function stringsIn(source: string): string[] {
  const found: string[] = []
  let at = 0
  const quoted = (quote: string) => {
    let text = ''
    for (at += 1; at < source.length && source[at] !== quote && source[at] !== '\n'; at += 1) {
      if (source[at] === '\\') at += 1
      text += source[at]
    }
    at += 1
    found.push(text)
  }
  const template = () => {
    let text = ''
    for (at += 1; at < source.length && source[at] !== '`'; ) {
      if (source[at] === '\\') at += 2
      else if (source.startsWith('${', at)) {
        at += 2
        code('}')
        text += '§'
      } else {
        text += source[at]
        at += 1
      }
    }
    at += 1
    found.push(text)
  }
  /** After what a `/` begins a regular expression, rather than divides. */
  const begins = () => /(?:^|[(,=:[!&|?{};>]|\breturn|\bcase)\s*$/.test(source.slice(at - 40, at))
  function code(until?: string) {
    let depth = 0
    while (at < source.length) {
      const c = source[at] as string
      if (source.startsWith('//', at)) at = source.indexOf('\n', at) + 1 || source.length
      else if (source.startsWith('/*', at)) at = source.indexOf('*/', at) + 2
      else if (c === '"' || c === "'") quoted(c)
      else if (c === '`') template()
      else if (c === '/' && begins()) {
        let inClass = false
        for (at += 1; at < source.length; at += 1) {
          if (source[at] === '\\') at += 1
          else if (source[at] === '[') inClass = true
          else if (source[at] === ']') inClass = false
          else if ((source[at] === '/' && !inClass) || source[at] === '\n') break
        }
        at += 1
      } else {
        if (c === '{') depth += 1
        if (c === '}' && until && depth-- === 0) {
          at += 1
          return
        }
        at += 1
      }
    }
  }
  code()
  return found
}

/** Whether a string speaks of merging, alone or in a sentence: no class, path, id or name in code. */
const saysMerge = (text: string): boolean =>
  !/:host|\{\s*display:/.test(text) &&
  (/^(?:Merg(?:e|es|ed|ing))\b…?$/.test(text.trim()) ||
    (/\s/.test(text.trim()) &&
      /(?<![-\w./$#"=:])merg(?:e|es|ed|ing)\b(?![-\w/=("])/i.test(
        text.replace(/\b(?:class|id|aria-controls)=(["'])[^"']*\1|`[^`]*`/g, ''),
      )))

/** Merges that are not a workspace's: two versions of a file, a translation job's command. */
const OTHERS = [
  /^packages\/cli\/src\/commands\/translation\//,
  /^packages\/cli\/src\/commands\/workspace\/(?:resolve|sync)\.ts$/,
  /^packages\/backoffice-host\/plugin\/localizations\//,
  /^packages\/data\/src\/schema\//,
  // The audit log's names before, which its filter finds.
  /^packages\/data\/src\/audit\.ts$/,
]

describe('nothing says a workspace is merged', () => {
  test('the scan reads strings, and only what one says', () => {
    const said = stringsIn(
      [
        '// merge it\nconst a = \'Merge\'; /* merged */ const b = `<p class="merge">$',
        "{c ? 'x' : `merge it`}</p>`",
      ].join(''),
    )
    expect(said.filter(saysMerge)).toEqual(['Merge', 'merge it'])
    expect(saysMerge('Nothing to merge.')).toBe(true)
    expect(saysMerge('crombolo.merge.approvals.')).toBe(false)
  })

  test('in the back office, the server’s messages, its e-mails and the command line', () => {
    const says: string[] = []
    for (const from of [
      'packages/backoffice-host/plugin',
      'packages/server/src',
      'packages/content/src',
      'packages/data/src',
      'packages/api-management/src',
      'packages/cli/src',
      'packages/mcp/src',
      'packages/transfer/src',
      'packages/core/src',
    ])
      for (const name of readdirSync(join(ROOT, from), { recursive: true }) as string[]) {
        const path = relative(ROOT, join(ROOT, from, name))
        if (!/\.(?:ts|js)$/.test(path) || OTHERS.some((other) => other.test(path))) continue
        for (const text of stringsIn(readFileSync(join(ROOT, path), 'utf8')))
          if (saysMerge(text)) says.push(`${path}: ${text.trim().slice(0, 120)}`)
      }
    expect(says).toEqual([])
  })
})
