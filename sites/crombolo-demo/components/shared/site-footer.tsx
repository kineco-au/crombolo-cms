import { usePage } from '@crombolo/crombolo'
import type { LabelledLink } from './link-list.tsx'
import { ROLES } from './paths.ts'
import { roleColumns, rolePage, settingsPage } from './role-links.ts'
import { SocialIcon } from './social-icon.tsx'

/** The footer: the site settings' words, each role's path, and the footer menu. */
export function SiteFooter({ siteName }: { siteName: string }) {
  const page = usePage()
  const { settings, dictionary, menu } = page
  const links = [
    { label: 'GitHub', url: settings?.text('repositoryUrl') },
    { label: 'Instagram', url: settings?.text('instagramUrl') },
    { label: 'X', url: settings?.text('xUrl') },
  ]
  const overview = (url?: string) => (url ? [{ label: dictionary('nav.overview'), url }] : [])
  const named = (alias: string) => {
    const found = settingsPage(page, alias)
    return found ? [{ label: found.name, url: found.url }] : []
  }
  const source = settings?.text('repositoryUrl')
  const columns: Array<{ label: string; links: LabelledLink[] }> = [
    ...ROLES.map((role) => ({
      label: dictionary(`role.${role}`),
      links: [
        ...overview(rolePage(role, page)?.url),
        ...(role === 'editors'
          ? roleColumns(role, page).map(({ label, links: [first] }) => ({
              label,
              url: first?.url ?? '',
            }))
          : [
              ...named('guidePage'),
              ...named('documentationPage'),
              ...(source ? [{ label: dictionary('nav.source'), url: source }] : []),
            ]),
      ],
    })),
    {
      label: dictionary('nav.more'),
      links: menu('footer').map((item) => ({ label: item.label, url: item.url ?? '' })),
    },
  ]
  return (
    <footer class="bg-panel py-10">
      <div class={`page-column grid grid-cols-1 gap-8 sm:grid-cols-2 lg:grid-cols-4`}>
        <div>
          <p class="mb-1 font-serif text-xl font-bold">{siteName}</p>
          <p>{settings?.text('tagline')}</p>
          <p class="mt-6 mb-2">{settings?.text('footerNote')}</p>
          <ul class="flex gap-4">
            {links.map(({ label, url }) => (
              <li>
                <SocialIcon name={label} url={url} />
              </li>
            ))}
          </ul>
        </div>
        {columns.map((column) => (
          <nav aria-label={column.label}>
            <p class="mb-1 font-semibold">{column.label}</p>
            <ul>
              {column.links.map(({ label, url }) => (
                <li>
                  <a class="block py-1 text-ink no-underline hover:text-terracotta" href={url}>
                    {label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </footer>
  )
}
