import type { Link, PageProps, PublishedContent } from '@crombolo/crombolo'
import type { LabelledLink } from './link-list.tsx'
import { pathOf, type Role } from './paths.ts'

type Page = Pick<PageProps, 'nav' | 'settings' | 'dictionary'>

export interface RoleColumn {
  label: string
  links: LabelledLink[]
}

/** A page the site settings name: `editorsPage`, `guidePage` and the like. */
export const settingsPage = ({ settings }: Pick<Page, 'settings'>, alias: string) =>
  (settings?.value(alias) ?? undefined) as PublishedContent | undefined

export const rolePage = (role: Role, page: Page) => settingsPage(page, `${role}Page`)

/** Every feature, in the page tree's order. */
export function allFeatures({ nav }: Pick<Page, 'nav'>): PublishedContent[] {
  const home = nav.root()[0]
  const list = home && nav.children(home).find((p) => p.contentType.alias === 'featureList')
  return list ? nav.children(list) : []
}

/** The page listing the walkthroughs, on a site that has them. */
export function walkthroughList(nav: PageProps['nav']): PublishedContent | undefined {
  const home = nav.root()[0]
  return (
    home &&
    nav
      .children(home)
      .find((page) =>
        nav.children(page).some((child) => child.contentType.alias === 'walkthroughPage'),
      )
  )
}

/** The walkthroughs that set a feature up, as links; none on a site without them. */
export async function walkthroughsFor(
  feature: PublishedContent,
  nav: PageProps['nav'],
): Promise<Link[]> {
  const list = walkthroughList(nav)
  if (!list) return []
  const links: Link[] = []
  for (const page of nav.children(list)) {
    const sets = ((await page.value('features')) ?? []) as PublishedContent[]
    if (sets.some((set) => set.key === feature.key))
      links.push({
        name: page.text('title') || page.name,
        url: page.url,
        target: null,
        type: 'document',
        key: page.key,
      })
  }
  return links
}

const linkTo = (page: PublishedContent): LabelledLink => ({
  label: page.text('title') || page.name,
  url: page.url,
})

export const stageLinks = (stage: string, page: Page): LabelledLink[] =>
  allFeatures(page)
    .filter((feature) => String(feature.value('stage')) === stage)
    .map(linkTo)

/** What a role's menu lists: its stages, and for developers the guide and the documentation either side. */
export function roleColumns(role: Role, page: Page): RoleColumn[] {
  const { nav, settings, dictionary } = page
  const stages = pathOf(role, allFeatures(page)).map((stage) => ({
    label: dictionary(`stage.${stage.name}`),
    links: stage.features.map(linkTo),
  }))
  if (role === 'editors') return stages
  const below = (alias: string) => {
    const parent = settingsPage(page, alias)
    return parent ? nav.children(parent).map(linkTo) : []
  }
  const source = settings?.text('repositoryUrl')
  const walkthroughs = walkthroughList(nav)
  return [
    {
      label: dictionary('stage.start'),
      links: [...below('guidePage'), ...(walkthroughs ? [linkTo(walkthroughs)] : [])],
    },
    ...stages,
    {
      label: dictionary('stage.lookup'),
      links: [
        ...below('documentationPage'),
        ...(source ? [{ label: dictionary('nav.source'), url: source }] : []),
      ],
    },
  ]
}

/** Where a role's path ends: Contact for editors, Documentation for developers. */
export const pathEnd = (role: Role, page: Page) =>
  settingsPage(page, role === 'editors' ? 'contactPage' : 'documentationPage')
