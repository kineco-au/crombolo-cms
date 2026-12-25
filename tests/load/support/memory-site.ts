/**
 * The site a memory test runs, built into an image as an operator's pipeline builds one: the
 * Harbourstone demo with its redirects extension, made up to 1,000 pages and 200 media items,
 * on the image a release would publish. It carries a second copy of the content, every
 * generated page revised, as a site package to import.
 */
import { cpSync, mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { packedRegistry } from '../../../scripts/packed-registry.ts'

const ROOT = resolve(import.meta.dir, '..', '..', '..')
const DEMO = join(ROOT, 'sites', 'harbourstone')
export const IMAGE = 'crombolo:memory-test'
/** Where the image keeps the package to import. */
export const REVISED = '/home/crombolo/revised.tgz'
/** Its size, where a larger one is measured: docs/testing.md, "A site within 512 MB". */
export const PAGES = Number(Bun.env.CROMBOLO_MEMORY_SITE_PAGES ?? 1_000)
export const MEDIA = 200
const SECTIONS = 20
const CONTEXT = join(ROOT, 'output', 'memory-site')

const PROSE =
  'The wind comes off the firth before it is light, and the casks nearest the door take the salt first. ' +
  'Nothing here is hurried: the wash rests, the spirit is cut narrow, and the warehouse keeps its own time. '

/** The pages the demo has already. */
const demoPages = readdirSync(join(DEMO, 'content', 'pages'), { recursive: true }).filter((f) =>
  `${f}`.endsWith('.ts'),
).length
const demoMedia = readdirSync(join(DEMO, 'content', 'media')).filter((f) => f.endsWith('.jpg'))

const page = (depth: number, order: number, title: string, photo: string, revised: boolean) => {
  const up = '../'.repeat(depth)
  return `import { html, page } from '@crombolo/crombolo/content'
import { contentPage } from '${up}components/content-types/contentPage.type.ts'
import { highlight } from '${up}components/content-types/highlight.type.ts'

export default page(contentPage, {
  name: '${title}',
  order: ${order},
  values: {
    eyebrow: 'The journal',
    title: '${title}${revised ? ', revised' : ''}',
    standfirst: '${PROSE}',
    heroImage: '/${photo}',
    sectionHeading: 'What the log says',
    bodyText: html\`${`<p>${PROSE.repeat(2)}</p>`.repeat(4)}\`,
    highlights: [
      { type: highlight, values: { heading: 'Cask', detail: 'Number ${order}, a refill hogshead.' } },
      { type: highlight, values: { heading: 'Strength', detail: '46%, as it is bottled here.' } },
    ],
    highlightsImage: '/${photo}',
  },
})
`
}

/** The generated content files below `into`, and the live path of each page. */
function writeContent(into: string, revised: boolean): string[] {
  const photos: string[] = []
  mkdirSync(join(into, 'media', 'journal'), { recursive: true })
  for (let n = demoMedia.length; n < MEDIA; n++) {
    const photo = `journal/photo-${n}.jpg`
    cpSync(
      join(DEMO, 'content', 'media', demoMedia[n % demoMedia.length] as string),
      join(into, 'media', photo),
    )
    photos.push(photo)
  }
  const home = join(into, 'pages', 'harbourstone')
  const paths = ['/journal/']
  mkdirSync(join(home, 'journal'), { recursive: true })
  const write = (path: string, depth: number, order: number, title: string) =>
    writeFileSync(
      join(home, `${path}.ts`),
      page(depth, order, title, photos[order % photos.length] as string, revised),
    )
  write('journal', 3, 90, 'Journal')
  const wanted = PAGES - demoPages - 1
  for (let n = 0; n < wanted; n++) {
    const section = `journal/year-${n % SECTIONS}`
    if (n < SECTIONS) {
      mkdirSync(join(home, section), { recursive: true })
      write(section, 4, n, `Year ${n}`)
      paths.push(`/${section}/`)
    } else {
      write(`${section}/entry-${n}`, 5, n, `Entry ${n}`)
      paths.push(`/${section}/entry-${n}/`)
    }
  }
  return paths
}

const WORKFLOW = `import { workflow } from '@crombolo/crombolo/schema'
import { contentPage } from '../content-types/contentPage.type.ts'

export const journalReview = workflow({
  name: 'Journal review',
  appliesTo: { contentTypes: [contentPage] },
  publishersMaySkip: false,
  selfApproval: 'allowed',
  stages: [{ alias: 'review', name: 'Review', approvers: ['admin'], sendBack: 'editor' }],
})
`

const DOCKERFILE = `FROM crombolo:local AS site
ARG REGISTRY
RUN BUN_CONFIG_REGISTRY=$REGISTRY crombolo init --name Harbourstone --template demo/harbourstone
COPY --chown=crombolo site/ /site/
RUN export BUN_CONFIG_REGISTRY=$REGISTRY NPM_CONFIG_REGISTRY=$REGISTRY CROMBOLO_NPM_REGISTRY=$REGISTRY \\
  && crombolo install --production

FROM site AS revised
COPY --chown=crombolo revised/ /site/
RUN crombolo site build --with-media --out /home/crombolo/package \\
  && tar -czf /home/crombolo/revised.tgz -C /home/crombolo/package --transform 's,^\\.,package,' .

FROM site
COPY --from=revised /home/crombolo/revised.tgz /home/crombolo/revised.tgz
`

const sh = async (command: string[]) => {
  const proc = Bun.spawn(command, { cwd: ROOT, stdout: 'pipe', stderr: 'pipe' })
  const [out, err] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
  ])
  if ((await proc.exited) !== 0) throw new Error(`${command.join(' ')}\n${out}${err}`)
}

/** Builds the image, and answers the live path of every page made. */
export async function buildMemorySite(): Promise<string[]> {
  rmSync(CONTEXT, { recursive: true, force: true })
  const paths = writeContent(join(CONTEXT, 'site', 'content'), false)
  writeContent(join(CONTEXT, 'revised', 'content'), true)
  mkdirSync(join(CONTEXT, 'site', 'components', 'workflows'), { recursive: true })
  writeFileSync(join(CONTEXT, 'site', 'components', 'workflows', 'journalReview.ts'), WORKFLOW)
  writeFileSync(join(CONTEXT, 'Dockerfile'), DOCKERFILE)
  await sh(['bun', 'run', 'image:build'])
  const registry = packedRegistry()
  try {
    await sh([
      'docker',
      'build',
      '--add-host',
      'host.docker.internal:host-gateway',
      '--build-arg',
      `REGISTRY=${registry.url.replace('localhost', 'host.docker.internal')}`,
      '--tag',
      IMAGE,
      CONTEXT,
    ])
  } finally {
    registry.stop()
  }
  return paths
}

export function removeMemorySite() {
  Bun.spawnSync(['docker', 'image', 'rm', IMAGE], { stdout: 'ignore', stderr: 'ignore' })
  rmSync(CONTEXT, { recursive: true, force: true })
}
