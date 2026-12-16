import type { PageProps } from '@crombolo/crombolo'
import { LanguageSwitch } from './language-switch.tsx'
import { Logo } from './logo.tsx'
import { ROLES, type Role } from './paths.ts'
import { pathEnd, roleColumns, rolePage, settingsPage } from './role-links.ts'

const ARROW =
  'after:translate-y-0.5 after:border-4 after:border-transparent after:border-t-current [&::-webkit-details-marker]:hidden'
const LINK =
  'text-ink no-underline hover:text-terracotta aria-[current=page]:font-semibold aria-[current=page]:text-terracotta'

/** Whose path this page is on, if it is on one. */
function roleOf(props: PageProps): Role | undefined {
  const { model } = props
  const within = (alias: string) => {
    const page = settingsPage(props, alias)
    return page ? model.path.split(',').includes(String(page.id)) : false
  }
  if (within('editorsPage')) return 'editors'
  if (within('developersPage') || within('guidePage')) return 'developers'
  return ROLES.find((role) => String(model.value('role')) === role)
}

/** The header: a menu for each role, then the main menu's links, all without a script. */
export function SiteHeader(props: PageProps & { siteName: string }) {
  const { model, nav, menu, dictionary, siteName } = props
  const home = nav.root()[0]
  const search = home && nav.children(home).find((page) => page.contentType.alias === 'searchPage')
  const guide = settingsPage(props, 'guidePage')
  const ancestry = model.path.split(',')
  const current = roleOf(props)
  const links = menu('main').map((link) => ({
    label: link.label,
    href: link.url ?? undefined,
    current:
      link.content && ancestry.includes(String(link.content.id)) ? ('page' as const) : undefined,
  }))
  const Search = ({ wide }: { wide?: boolean }) =>
    search ? (
      <search class={wide ? 'block sm:hidden' : 'hidden flex-none sm:block'}>
        <form action={search.url} method="get">
          <input
            class={`${wide ? 'w-full' : 'w-40'} rounded border border-line bg-white px-2.5 py-1.5 text-sm placeholder:text-muted focus:border-green focus:outline-none`}
            type="search"
            name="q"
            placeholder={dictionary('search.placeholder')}
            aria-label={dictionary('search.placeholder')}
          />
        </form>
      </search>
    ) : null
  return (
    <header class="relative z-20 border-b border-line bg-paper">
      <div class="mx-auto flex max-w-7xl items-center gap-x-3 px-5 py-3 sm:gap-x-5">
        <a
          class="flex flex-none items-center gap-2 font-serif text-xl font-bold text-ink no-underline sm:text-2xl"
          href={home?.url}
        >
          <Logo />
          {siteName}
        </a>
        <nav
          class="hidden items-center gap-x-5 whitespace-nowrap xl:flex"
          aria-label={dictionary('nav.primary')}
        >
          {ROLES.map((role) => (
            <details name="role-menu">
              <summary
                class={`flex cursor-pointer list-none items-center gap-1.5 py-2 hover:text-terracotta ${ARROW} ${role === current ? 'font-semibold text-terracotta' : ''}`}
              >
                {dictionary(`role.${role}`)}
              </summary>
              <RolePanel {...props} role={role} />
            </details>
          ))}
          {links.map((link) => (
            <a class={LINK} href={link.href} aria-current={link.current}>
              {link.label}
            </a>
          ))}
        </nav>
        <div class="ms-auto flex flex-none items-center gap-2 sm:gap-3">
          <Search />
          <LanguageSwitch {...props} />
          {guide ? (
            <a
              class="hidden rounded bg-green px-4 py-1.5 whitespace-nowrap text-white no-underline hover:bg-green-deep sm:block"
              href={guide.url}
            >
              {dictionary('nav.start')}
            </a>
          ) : null}
          <details class="xl:hidden">
            <summary
              class={`flex cursor-pointer list-none items-center gap-1.5 rounded border border-line bg-white px-3 py-1.5 ${ARROW}`}
            >
              {dictionary('nav.menu')}
            </summary>
            <nav
              class="absolute inset-x-0 top-full max-h-[80vh] overflow-y-auto border-b border-line bg-paper px-5 pb-6 shadow-lg"
              aria-label={dictionary('nav.primary')}
            >
              {ROLES.map((role) => (
                <details class="border-b border-line" open={role === current}>
                  <summary
                    class={`flex cursor-pointer list-none items-center justify-between py-3.5 font-serif text-xl font-bold ${ARROW}`}
                  >
                    {dictionary(`role.${role}`)}
                  </summary>
                  <ul class="pb-3 ps-4">
                    <li>
                      <a class={`block py-2.5 ${LINK}`} href={rolePage(role, props)?.url}>
                        {dictionary('nav.overview')}
                      </a>
                    </li>
                    {roleColumns(role, props).map((column) => (
                      <li>
                        <a class={`block py-2.5 ${LINK}`} href={column.links[0]?.url}>
                          {column.label}
                        </a>
                      </li>
                    ))}
                  </ul>
                </details>
              ))}
              {links.map((link) => (
                <a
                  class={`block border-b border-line py-3.5 font-serif text-xl font-bold ${LINK}`}
                  href={link.href}
                  aria-current={link.current}
                >
                  {link.label}
                </a>
              ))}
              <div class="mt-5 grid gap-3">
                {guide ? (
                  <a class="btn-primary text-center sm:hidden" href={guide.url}>
                    {dictionary('nav.start')}
                  </a>
                ) : null}
                <Search wide />
              </div>
            </nav>
          </details>
        </div>
      </div>
    </header>
  )
}

/** One role's whole path under its menu, with its page at the top and where the path ends. */
function RolePanel(props: PageProps & { role: Role }) {
  const { role, model, dictionary } = props
  return (
    <div class="absolute inset-x-0 top-full border-b border-line bg-white whitespace-normal shadow-lg">
      <div class="mx-auto max-w-7xl px-5 pt-4 pb-7">
        <div class="mb-4 flex items-baseline justify-between gap-6">
          <a
            class="font-serif text-xl font-bold text-green no-underline hover:text-terracotta"
            href={rolePage(role, props)?.url}
          >
            {dictionary(`nav.${role}`)}
          </a>
          <a class="font-medium text-green hover:text-terracotta" href={pathEnd(role, props)?.url}>
            {dictionary(`nav.${role}End`)}
          </a>
        </div>
        <div class="grid grid-cols-4 gap-8">
          {roleColumns(role, props).map((column) => (
            <div>
              <p class="mb-1 border-b border-line pb-2 font-serif text-lg font-bold">
                {column.label}
              </p>
              <ul>
                {column.links.map((link) => (
                  <li>
                    <a
                      class={`block py-1.5 ${LINK}`}
                      href={link.url}
                      aria-current={link.url === model.url ? 'page' : undefined}
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
    </div>
  )
}
