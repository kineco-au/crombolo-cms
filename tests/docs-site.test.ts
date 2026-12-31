/**
 * The Crombolo demo's generated pages: the guides and walkthroughs rendered from
 * Markdown, a page for each template, and that what is committed is what the
 * build writes today.
 */
import { describe, expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { SETTINGS } from '@crombolo/server'
import { buildManifest } from '../packages/cli/src/manifest.ts'
import {
  DEMO_DOCS_FOLDERS,
  DEMO_PAGES_DIR,
  DEMO_TEMPLATES_PAGE,
  DOCS_DIR,
  type DocsPage,
  demoDocs,
  docsSections,
  GENERATED_HEADER,
  parseGuide,
  renderMarkdown,
  templateInfos,
  walkthroughOf,
  withDemoTemplates,
} from '../scripts/docs-site.ts'
import { outOfDate } from '../scripts/generated.ts'
import { ROOT } from '../scripts/packages.ts'
import { listSites } from '../scripts/sites.ts'
import type { WalkthroughStep } from '../sites/crombolo-demo/components/shared/walkthrough.tsx'

const everyPage = (pages: readonly DocsPage[]): DocsPage[] =>
  pages.flatMap((page) => [page, ...everyPage(page.children)])

describe('the guides', () => {
  test('Markdown headings get ids, unique on the page, for "On this page"', () => {
    const html = renderMarkdown('## Set it up\n\ntext\n\n## Set it up\n\n### The `crombolo` file\n')
    expect(html).toContain('<h2 id="set-it-up">Set it up</h2>')
    expect(html).toContain('<h2 id="set-it-up-2">Set it up</h2>')
    expect(html).toContain('<h3 id="the-crombolo-file">The <code>crombolo</code> file</h3>')
  })

  test('a guide must say what it is, and leave the page title to the page', () => {
    const ok = parseGuide('a.md', '---\ntitle: A\nsummary: About a.\norder: 2\n---\n\n## One\n')
    expect(ok).toMatchObject({ title: 'A', summary: 'About a.', order: 2, body: '## One' })
    expect(() => parseGuide('b.md', '## No front matter\n')).toThrow('no front matter')
    expect(() => parseGuide('c.md', '---\ntitle: C\norder: 1\n---\n')).toThrow('"summary"')
    expect(renderMarkdown('## Páginas y tamaños\n')).toContain('<h2 id="paginas-y-tamanos">')
    expect(() => parseGuide('d.md', '---\ntitle: D\nsummary: d\norder: 1\n---\n# D\n')).toThrow(
      'start at ##',
    )
  })

  test('names only settings there are (story 612)', () => {
    const known = new Set<string>(SETTINGS.map((s) => s.env))
    // Given to the backup command, not read; and an old setting the remotes guide says what replaced.
    for (const env of ['BACKUP_STAMP', 'BACKUP_REASON', 'REMOTE_ENABLED'])
      known.add(`CROMBOLO_${env}`)
    const missing: string[] = []
    for (const name of readdirSync(DOCS_DIR, { recursive: true }) as string[]) {
      if (!name.endsWith('.md')) continue
      const text = readFileSync(join(DOCS_DIR, name), 'utf8')
      for (const [env] of text.matchAll(/\bCROMBOLO_[A-Z0-9_]*[A-Z0-9]\b/g))
        if (!known.has(env)) missing.push(`${name}: ${env}`)
    }
    expect(missing).toEqual([])
  })

  test('every guide in the repository is well formed', () => {
    const { guides, walkthroughs } = docsSections()
    expect(guides.children.length).toBeGreaterThan(8)
    for (const page of [...guides.children, ...walkthroughs.children]) {
      expect([page.path, Boolean(page.standfirst && page.body)]).toEqual([page.path, true])
      expect(page.editUrl).toContain(`/sites/crombolo-demo/docs/${page.path}.md`)
    }
  })
})

describe('a guide’s Spanish (story 753)', () => {
  test('is a file of its own where it has one, with the same headings, code and links', () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'docs-sources-'))
    const guide = (body: string) => `---\ntitle: T\nsummary: S\norder: 1\n---\n\n${body}\n`
    const spanish = (body: string) =>
      writeFileSync(join(dir, 'guides', 'es', 'a.md'), guide(body).replace('T\n', 'Título\n'))
    try {
      mkdirSync(join(dir, 'guides', 'es'), { recursive: true })
      const text = '## One\n\n[Here](/docs/guides/a/).\n\n```sh\nbun start\n```'
      writeFileSync(join(dir, 'guides', 'a.md'), guide(text))
      expect(docsSections(dir).guides.children[0]?.spanish).toBeUndefined()
      spanish(text.replace('One', 'Uno').replace('Here', 'Aquí'))
      const [page] = docsSections(dir).guides.children
      expect(page?.spanish).toMatchObject({ title: 'Título', summary: 'S' })
      expect(page?.spanish?.body).toContain('<h2 id="uno">Uno</h2>')
      spanish(text.replace('## One', 'One'))
      expect(() => docsSections(dir)).toThrow('guides/es/a.md: it has not the same headings')
      spanish(text.replace('start', 'dev'))
      expect(() => docsSections(dir)).toThrow('not the same blocks of code')
      spanish(text.replace('guides/a', 'guides/b'))
      expect(() => docsSections(dir)).toThrow('not the same links')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

describe('the generated pages', () => {
  test('the demo lists the templates there are today, in both languages', () => {
    const text = readFileSync(join(DEMO_PAGES_DIR, DEMO_TEMPLATES_PAGE), 'utf8')
    expect(withDemoTemplates(text) === text, 'the templates changed: run `bun run generate`').toBe(
      true,
    )
    expect(text.match(/alias: 'templates',[^`]*`[^`]*demo\/crombolo/g)).toHaveLength(2)
  })

  test('the demo’s documentation is what the build writes today, file for file', async () => {
    const stale = outOfDate({ files: demoDocs(await buildManifest()), folders: DEMO_DOCS_FOLDERS })
    expect(stale, 'the pages changed: run `bun run generate`').toEqual([])
  })

  test('says it is generated, and what to edit instead', () => {
    const guide = readFileSync(join(DEMO_PAGES_DIR, 'documentation/guides/remotes.ts'), 'utf8')
    expect(guide.split('\n')[0]).toBe(
      `${GENERATED_HEADER} from sites/crombolo-demo/docs/guides/remotes.md: edit that, not this file.`,
    )
  })
})

describe('Getting started (story 256)', () => {
  test('a page for every template the command line offers', () => {
    const templates = docsSections().templates
    const offered = [
      'basic',
      'next',
      ...listSites()
        .filter((s) => s.distribute)
        .map((s) => s.id),
    ]
    expect(templateInfos().map((t) => t.id)).toEqual(offered)
    expect(templates.children).toHaveLength(offered.length)
    for (const [i, id] of offered.entries()) {
      const page = templates.children[i]
      expect(page?.body).toContain(`init --template ${id}`)
      // Every one of them has its own words, from its TEMPLATE.md
      expect(page?.body).toContain('id="what-is-in-it"')
    }
    expect(templates.children.find((p) => p.slug === 'next')?.body).toContain('bun run dev')
    const spa = templates.children.find((p) => p.slug === 'demo-harbourstone-spa')?.body
    expect(spa).toContain('bun run dev')
    expect(spa).toContain('http://localhost:3001/')
  })
})

describe('a walkthrough', () => {
  const MARKDOWN = [
    'Why we are here.',
    '## Up and running',
    '### Make it',
    'One sentence.',
    '```sh\nbunx crombolo init\n```',
    "> You'll see `done`.",
    '> **Note the password.** It is shown once.',
    '### Change a view',
    'Write it.',
    '```tsx components/page.tsx\nexport default () => null\n```',
    '## Up and running',
    "### You're done",
    'Well done.',
  ].join('\n\n')

  test('is stages of steps, each with its words, code, what to expect and what to note', () => {
    const walk = walkthroughOf('w.md', MARKDOWN)
    expect(walk.intro).toBe('<p>Why we are here.</p>')
    expect(walk.stages.map((s) => s.id)).toEqual(['up-and-running', 'up-and-running-2'])
    const [make, view] = walk.stages[0]?.steps ?? []
    expect(make).toEqual({
      id: 'make-it',
      title: 'Make it',
      text: '<p>One sentence.</p>',
      code: [{ lang: 'sh', text: 'bunx crombolo init' }],
      see: '<p>You&#39;ll see <code>done</code>.</p>',
      note: '<p><strong>Note the password.</strong> It is shown once.</p>',
    })
    expect(view?.code).toEqual([
      { lang: 'tsx', file: 'components/page.tsx', text: 'export default () => null' },
    ])
    expect(walk.stages[1]?.steps[0]).toMatchObject({ title: "You're done", code: [] })
  })

  test('has the same ids as the page body, so a link to a stage finds it', () => {
    const body = renderMarkdown(MARKDOWN)
    for (const stage of walkthroughOf('w.md', MARKDOWN).stages) {
      expect(body).toContain(`<h2 id="${stage.id}">`)
      for (const step of stage.steps) expect(body).toContain(`<h3 id="${step.id}">`)
    }
  })

  test('may offer one choice, with steps shown for one option only', () => {
    const markdown = [
      '## Start',
      '### Start Postgres [Postgres]',
      'Start it.',
      '### Make it [SQLite]',
      'Make it.',
      '### Make it [Postgres]',
      'Make it on Postgres.',
      '### Run it',
      'Run it.',
    ].join('\n\n')
    const walk = walkthroughOf('w.md', markdown, 'Database: SQLite, Postgres')
    expect(walk.choice).toEqual({ name: 'Database', options: ['SQLite', 'Postgres'] })
    expect(walk.stages[0]?.steps.map((s) => [s.id, s.title, s.only])).toEqual([
      ['start-postgres-postgres', 'Start Postgres', 'Postgres'],
      ['make-it-sqlite', 'Make it', 'SQLite'],
      ['make-it-postgres', 'Make it', 'Postgres'],
      ['run-it', 'Run it', undefined],
    ])
    expect(() => walkthroughOf('w.md', markdown, 'Database: SQLite, MySQL')).toThrow(
      'is for "Postgres", which is not a choice',
    )
    expect(() => walkthroughOf('w.md', markdown)).toThrow('which is not a choice')
    expect(() => walkthroughOf('w.md', markdown, 'Database')).toThrow('"Name: one, another"')
  })

  test('refuses a step with nothing to say, and anything between a stage and its steps', () => {
    const [step] = walkthroughOf('w.md', '## A\n\n### B\n\n```sh\nx\n```').stages[0]?.steps ?? []
    expect(step).toMatchObject({ title: 'B', text: '', code: [{ lang: 'sh', text: 'x' }] })
    expect(() => walkthroughOf('w.md', '## A\n\n### B\n\n> Seen.')).toThrow(
      'the step "B" says nothing',
    )
    expect(() => walkthroughOf('w.md', '## A\n\nStray.\n\n### B\n\nb')).toThrow(
      'a stage holds only steps',
    )
    expect(() => walkthroughOf('w.md', '## A\n\n## B\n\n### C\n\nc')).toThrow(
      'the stage "A" has no steps',
    )
  })

  test('each starts from one that sets up a site, and says what each command will show', () => {
    const { children } = docsSections().walkthroughs
    expect(children.map((page) => [page.slug, page.start])).toEqual([
      ['your-first-site', undefined],
      ['pages-and-blocks', 'your-first-site'],
      ['a-contact-form-in-the-back-office', 'your-first-site'],
      ['a-contact-form', 'your-first-site'],
      ['work-in-a-workspace-in-the-back-office', 'your-first-site'],
      ['work-in-a-workspace', 'your-first-site'],
      ['request-to-publish-in-the-back-office', 'work-in-a-workspace-in-the-back-office'],
      ['set-up-approvals-in-the-back-office', 'your-first-site'],
      ['set-up-approvals', 'your-first-site'],
      ['send-for-approval-in-the-back-office', 'set-up-approvals-in-the-back-office'],
      ['send-for-approval', 'set-up-approvals'],
      ['review-and-approve-in-the-back-office', 'send-for-approval-in-the-back-office'],
      ['review-and-approve', 'send-for-approval'],
      ['when-the-usual-way-wont-do-in-the-back-office', 'set-up-approvals-in-the-back-office'],
      ['when-the-usual-way-wont-do', 'send-for-approval'],
      ['release-workspaces-together-in-the-back-office', 'your-first-site'],
      ['release-workspaces-together', 'your-first-site'],
      ['webhooks-in-the-back-office', 'your-first-site'],
      ['webhooks', 'your-first-site'],
      ['ship-the-site', 'your-first-site'],
      ['a-site-in-several-languages-in-the-back-office', 'your-first-site'],
      ['a-site-in-several-languages', 'your-first-site'],
      ['members-only-pages-in-the-back-office', 'your-first-site'],
      ['members-only-pages', 'your-first-site'],
      ['run-on-postgres', 'your-first-site'],
      ['back-up-and-restore', 'your-first-site'],
      ['deploy-from-ci', 'your-first-site'],
      ['a-sign-up-form', 'members-only-pages'],
      ['harbourstone', undefined],
      ['harbourstone-with-nextjs', undefined],
      ['connect-shopify', 'harbourstone'],
      ['connect-claude', 'your-first-site'],
      ['your-first-server-action', 'members-only-pages'],
      ['an-endpoint-of-your-own', 'your-first-site'],
      ['send-an-old-address-on', 'members-only-pages'],
      ['change-an-action-in-a-workspace', 'your-first-server-action'],
      ['try-it-without-sending-anything', 'change-an-action-in-a-workspace'],
      ['an-application-form', 'members-only-pages'],
      ['work-on-pages-from-the-command-line', 'your-first-site'],
      ['move-media-in-and-out', 'your-first-site'],
      ['undo-a-published-workspace-in-the-back-office', 'work-in-a-workspace-in-the-back-office'],
      ['undo-a-published-workspace', 'your-first-site'],
      ['connect-google-analytics', 'your-first-site'],
      ['connect-google-analytics-in-the-back-office', 'your-first-site'],
      ['add-an-extension', 'your-first-site'],
      ['add-an-extension-in-the-back-office', 'your-first-site'],
      ['help-visitors-find-things', 'your-first-site'],
      ['help-visitors-find-things-in-the-back-office', 'your-first-site'],
      ['go-back-and-plan-ahead-in-the-back-office', 'your-first-site'],
      ['use-your-content-in-an-app', 'your-first-site'],
    ])
    for (const page of children)
      for (const step of page.walkthrough?.stages.flatMap((s) => s.steps) ?? [])
        if (step.code.length > 0) expect(step.see, `${page.slug}: ${step.title}`).toBeTruthy()
  })

  /** A walkthrough of one step, and its Spanish beside it. */
  const writeBoth = (dir: string, name: string, front: string, spanish = 'Hazlo.') => {
    mkdirSync(join(dir, 'walkthroughs', 'es'), { recursive: true })
    writeFileSync(
      join(dir, 'walkthroughs', `${name}.md`),
      `---\ntitle: ${name}\nsummary: S.\n${front}---\n\n## One\n\n### Do\n\nIt.\n`,
    )
    writeFileSync(
      join(dir, 'walkthroughs', 'es', `${name}.md`),
      `---\ntitle: ${name} ES\nsummary: R.\n---\n\n## Uno\n\n### Haz\n\n${spanish}\n`,
    )
  }

  test('says its way, and a pair names each other, one each way (story 737)', () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'docs-sources-'))
    try {
      writeBoth(dir, 'a', 'order: 1\nsite: A\n')
      expect(() => docsSections(dir)).toThrow('"way" is command-line or back-office')
      writeBoth(dir, 'a', 'order: 1\nsite: A\nway: command-line\npair: b\n')
      expect(() => docsSections(dir)).toThrow('are not a pair, one each way')
      writeBoth(dir, 'b', 'order: 1\nstart: a\nway: command-line\npair: a\n')
      expect(() => docsSections(dir)).toThrow('are not a pair, one each way')
      writeBoth(dir, 'b', 'order: 1\nstart: a\nway: back-office\npair: a\n')
      expect(docsSections(dir).walkthroughs.children.map((p) => [p.slug, p.way, p.pair])).toEqual([
        ['a', 'command-line', 'b'],
        ['b', 'back-office', 'a'],
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('has its Spanish from a file of its own, step for step and with the same code (story 737)', () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'docs-sources-'))
    const front = 'order: 1\nsite: A\nway: command-line\n'
    try {
      writeBoth(dir, 'a', front)
      const [page] = docsSections(dir).walkthroughs.children
      expect(page?.spanish).toMatchObject({ title: 'a ES', summary: 'R.' })
      expect(page?.spanish?.body).toContain('Hazlo.')
      expect(page?.spanish?.walkthrough?.stages[0]?.steps[0]?.title).toBe('Haz')
      writeBoth(dir, 'a', front, 'Hazlo.\n\n### Otra vez\n\nY otra.')
      expect(() => docsSections(dir)).toThrow('the stage "Uno" has not as many steps')
      writeBoth(dir, 'a', front, 'Hazlo.\n\n```sh\nbun start\n```')
      expect(() => docsSections(dir)).toThrow('the step "Haz" has not the same code')
      writeBoth(dir, 'a', front, 'Hazlo con `bun start`.')
      expect(() => docsSections(dir)).toThrow('does not quote the same code and links')
      rmSync(join(dir, 'walkthroughs', 'es', 'a.md'))
      expect(() => docsSections(dir)).toThrow('walkthroughs/es/a.md is not there')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('is refused when it starts from one that sets up no site', () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'docs-sources-'))
    try {
      writeBoth(dir, 'a', 'order: 1\nstart: gone\nway: command-line\n')
      expect(() => docsSections(dir)).toThrow('starts from "gone", which sets up no site')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('may start from one that builds on a site, but not round in a circle (story 688)', () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'docs-sources-'))
    const write = (name: string, front: string) =>
      writeBoth(dir, name, `${front}way: command-line\n`)
    try {
      write('site', 'order: 1\nsite: A site\n')
      write('first', 'order: 2\nstart: site\n')
      write('second', 'order: 3\nstart: first\n')
      expect(docsSections(dir).walkthroughs.children.map((p) => [p.slug, p.start])).toEqual([
        ['site', undefined],
        ['first', 'site'],
        ['second', 'first'],
      ])
      write('first', 'order: 2\nstart: second\n')
      expect(() => docsSections(dir)).toThrow('starts from "second", which sets up no site')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('is refused when it sets up a site and names none, or a feature there is not (story 613)', () => {
    const dir = mkdtempSync(join(ROOT, 'output', 'docs-sources-'))
    const topic = (front: string) => writeBoth(dir, 'a', `order: 1\nway: command-line\n${front}`)
    try {
      topic('')
      expect(() => docsSections(dir)).toThrow('sets up a site, and names none')
      topic('site: A\nfeature: gone\n')
      expect(() => docsSections(dir)).toThrow('sets up the feature "gone", which is not there')
      topic('site: A\nfeature: webhooks\n')
      expect(docsSections(dir).walkthroughs.children[0]).toMatchObject({
        site: 'A',
        features: ['webhooks'],
      })
      topic('site: A\nfeature: webhooks, languages\n')
      expect(docsSections(dir).walkthroughs.children[0]?.features).toEqual([
        'webhooks',
        'languages',
      ])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  test('"Your first site" goes from nothing to signed in', () => {
    const walk = docsSections().walkthroughs.children[0]?.walkthrough
    expect(walk?.stages.map((s) => s.title)).toEqual(['Before you start', 'Up and running'])
    const [before, first] = walk?.stages ?? []
    // Before anything is made: the system, Bun at 1.3 or later, and Docker only for Postgres
    expect(before?.steps.map((s) => [s.title, s.only])).toEqual([
      ['Check your system', undefined],
      ['Check Bun', undefined],
      ['Check Docker', 'Postgres'],
    ])
    expect(before?.steps[0]?.text).toMatch(/macOS[\s\S]*Linux[\s\S]*WSL 2/)
    expect(before?.steps[1]?.text).toContain('Bun 1.3 or later')
    const commands = (steps: WalkthroughStep[]) =>
      steps.flatMap((s) => s.code.map((c) => c.text)).join('\n')
    // SQLite unless the reader picks Postgres, which starts a database and says so to init
    expect(walk?.choice).toEqual({ name: 'Database', options: ['SQLite', 'Postgres'] })
    const steps = (option: string) =>
      (first?.steps ?? []).filter((s) => !s.only || s.only === option)
    const init = (option: string) =>
      commands(steps(option).filter((s) => s.title === 'Make the site'))
    // It builds every page itself, so it starts with none (story 341)
    expect(init('SQLite')).toMatch(/init --name "Riverside Bakery" --empty$/)
    expect(init('SQLite')).not.toContain('--postgres')
    expect(init('Postgres')).toContain('init --name "Riverside Bakery" --postgres')
    expect(commands(steps('Postgres'))).toContain('docker run')
    expect(commands(steps('SQLite'))).not.toContain('docker run')
    // The password is noted where it is shown, and the first stage ends signed in
    const start = first?.steps.find((s) => s.code.some((c) => c.text === 'bun start'))
    expect(start?.note).toContain('Make a note of the username and password')
    const welcome = first?.steps.at(-1)
    expect(welcome?.code).toEqual([])
    expect(welcome?.text).toContain('Welcome to your new Crombolo site')
    expect(welcome?.text).toContain('href="http://localhost:8080/crombolo"')
    expect(welcome?.text).toContain('Signing in')
  })
})
