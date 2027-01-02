/**
 * Makes the Members page members-only: a Members group, and the page kept for it,
 * with the Login page to sign in on. Who may see a page belongs to the site, not
 * to its content files, so this runs once the site's content is in. It is set in
 * a workspace and published; running it again changes nothing.
 */
const MEMBERS_PAGE = '066d33a9-72c0-49e7-92d2-e14722d71d65'
const LOGIN_PAGE = 'f9dd345b-bce2-4511-afde-f7c4bc01dbfe'
const GROUP = 'Members'
const WORKSPACE = 'Members only'

const crombolo = (...args: string[]) =>
  Bun.spawnSync(['bun', 'run', 'crombolo', ...args], {
    cwd: import.meta.dir,
    stdout: 'pipe',
    stderr: 'pipe',
  })

const required = ({ exitCode, stderr }: ReturnType<typeof crombolo>) => {
  if (exitCode === 0) return
  console.error(`The Members page could not be made members-only:\n${stderr}`)
  process.exit(1)
}

const groups = crombolo('members', 'groups', 'list', '-o', 'json')
if (!groups.stdout.toString().includes(`"${GROUP}"`)) crombolo('members', 'groups', 'new', GROUP)

const now = crombolo('content', 'access', 'show', MEMBERS_PAGE, '-o', 'json')
required(now)
if (JSON.parse(now.stdout.toString()).rule !== 'own') {
  required(
    crombolo(
      'content',
      'access',
      'set',
      MEMBERS_PAGE,
      '--group',
      GROUP,
      '--login-page',
      LOGIN_PAGE,
      '--no-access-page',
      LOGIN_PAGE,
      '--workspace',
      WORKSPACE,
      '--new',
    ),
  )
  required(crombolo('workspace', 'publish', WORKSPACE, '--yes'))
}
console.log(
  `The Members page is for the ${GROUP} group. Add a member to it in the back office to sign in as.`,
)
