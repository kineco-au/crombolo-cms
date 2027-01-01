/**
 * Story 1125: what people read says that Main is read only and that a change is made in a
 * workspace, and names no button of the back office that is gone.
 */
import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { cmsGuide } from '../packages/cli/src/support/agents.ts'
import { ROOT } from '../scripts/packages.ts'

const GONE =
  /\*(Save and publish|Schedule publish|Save as new workspace|Save into workspace|Publish to Main)(…|\.\.\.)?\*/

/** What records what was so. */
const PAST = new Set(['release-notes.md'])

const GUIDES = 'sites/crombolo-demo/docs'

/** Pages whose new words the maintainer has still to approve. */
const TO_REWORD = new Set(
  [
    'a-contact-form-in-the-back-office',
    'a-site-in-several-languages-in-the-back-office',
    'go-back-and-plan-ahead-in-the-back-office',
    'members-only-pages-in-the-back-office',
    'pages-and-blocks',
    'send-for-approval-in-the-back-office',
    'set-up-approvals-in-the-back-office',
    'when-the-usual-way-wont-do-in-the-back-office',
    'work-in-a-workspace-in-the-back-office',
  ].flatMap((name) => [`walkthroughs/${name}.md`, `walkthroughs/es/${name}.md`]),
)

const read = (file: string) => readFileSync(join(ROOT, file), 'utf8')

const markdownIn = (dir: string) =>
  readdirSync(join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((f) =>
    f.endsWith('.md'),
  )

const rootDocs = readdirSync(join(ROOT, 'docs')).filter((f) => f.endsWith('.md') && !PAST.has(f))

/** A paragraph that names a button to say it has gone is no instruction. */
const goneIn = (text: string) =>
  text
    .split(/\n(?=\s*(?:[-|#]|\d+\.)|\s*\n)/)
    .map((part) => part.replace(/\s+/g, ' ').trim())
    .filter((part) => GONE.test(part) && !/\b(is|are) gone\b/.test(part))

describe('what people read', () => {
  test('a doc at the root names no button that is gone', () => {
    expect(rootDocs.length).toBeGreaterThan(30)
    expect(rootDocs.flatMap((f) => goneIn(read(`docs/${f}`)).map((p) => `${f}: ${p}`))).toEqual([])
  })

  test('a guide or walkthrough names none, but for those waiting for their words', () => {
    const named = markdownIn(GUIDES).filter((f) => goneIn(read(`${GUIDES}/${f}`)).length > 0)
    expect(named.filter((f) => !TO_REWORD.has(f))).toEqual([])
    expect([...TO_REWORD].filter((f) => !named.includes(f))).toEqual([])
  })

  test('workspaces.md opens with the rule, then which place takes what', () => {
    const text = read('docs/workspaces.md')
    const [opening = ''] = text.split(/^## /m)
    expect(opening).toContain('Main is read only')
    expect(/^## (.*)$/m.exec(text)?.[1]).toStartWith('Which place takes what')
  })

  test('no doc at the root says Main is read only by a setting', () => {
    const bySetting =
      /under the setting|with the setting, with a workflow|Main workspace-only|workspace-only Main|where Main takes changes only/i
    expect(
      rootDocs.filter((f) => bySetting.test(read(`docs/${f}`).replace(/\s+/g, ' '))),
    ).toEqual([])
  })
})

describe('a new site', () => {
  test('its guide for agents says where a change is made', () => {
    expect(cmsGuide()).toContain('Main is read only')
    expect(cmsGuide()).toContain('--workspace')
  })

  test('each README and template says a change is made in a workspace', () => {
    const sites = [
      ...['basic', 'next'].map((name) => `packages/cli/templates/${name}/files`),
      ...readdirSync(join(ROOT, 'sites')).map((name) => `sites/${name}`),
    ].filter((dir) => existsSync(join(ROOT, dir, 'README.md')))
    expect(sites.length).toBeGreaterThan(3)
    expect(sites.filter((dir) => !/workspace/i.test(read(`${dir}/README.md`)))).toEqual([])
  })
})
