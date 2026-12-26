/**
 * Back-office users from the command line (story 151), through the same user
 * port the Management API uses, so a rule the back office keeps — who may act
 * on an admin, what an invite is — is the rule here too. It opens the site's
 * database directly, not through the server, so it works when the site will not
 * boot; in a container it runs through `docker exec`.
 */
import {
  NewOwnerRefused,
  type Principal,
  type StrandedOwner,
  type UserGroupPort,
  type UserPort,
  type UserStatus,
  WorkspacesNeedNewOwner,
} from '@crombolo/api-management'
import { AuthStore } from '@crombolo/auth'
import { KNOWN_PERMISSIONS, ROOT_ACCESS } from '@crombolo/core'
import {
  type Db,
  SUPER_USER_KEY,
  type UserGroupRecord,
  UserGroupRepository,
  UserRepository,
} from '@crombolo/data'
import {
  bootstrapDatabase,
  type CromboloConfig,
  createNodeLookup,
  createServer,
  createUserPorts,
  createWorkspaceHandover,
  MediaFileStore,
  mediaStoreFor,
  ownsOpenWorkspaces,
  type ServerHandle,
  TwoFactorService,
  type UserAdminError,
  userRefusal,
  type WorkspaceHandover,
  workspacesOn,
} from '@crombolo/server'
import { CliError } from '../errors.ts'
import { signedInPerson } from './acting.ts'

/** The operator: an administrator who is nobody in particular, so no rule about acting on oneself applies. */
const CLI_PRINCIPAL_ID = '00000000-0000-4000-8000-0000000c1c1e'

const principal = (id: string): Principal =>
  ({
    id,
    userName: 'crombolo',
    name: 'The command line',
    email: '',
    isAdmin: true,
    languageIsoCode: undefined,
    avatarUrls: [],
    allowedSections: [],
    permissions: [],
    groupKeys: [],
    groups: [
      { key: 'admin', alias: 'admin', defaults: [...KNOWN_PERMISSIONS], granular: new Map() },
    ],
    startNodes: {
      document: ROOT_ACCESS,
      media: ROOT_ACCESS,
      element: ROOT_ACCESS,
      blueprint: ROOT_ACCESS,
    },
    hasAccessToAllLanguages: true,
    languages: [],
  }) as unknown as Principal

/** Sees every user, the built-in administrator included, as only that administrator may. */
export const OBSERVER = principal(SUPER_USER_KEY)
/** Acts on any user, the built-in administrator included. */
export const OPERATOR = principal(CLI_PRINCIPAL_ID)

/** Whom a `users` command acts as (story 356): the person signed in, or the command line. */
export const actingPrincipal = (): Principal => signedInPerson() ?? OPERATOR

/** Whom a `users` command reads as: the person signed in, or the command line, which sees everyone. */
export const readingPrincipal = (): Principal => signedInPerson() ?? OBSERVER

export interface People {
  config: CromboloConfig
  db: Db
  users: UserPort
  groups: UserGroupPort
  repository: UserRepository
  twoFactor: TwoFactorService
  /** Story 682: hands open workspaces over as a change takes their owner's rights away. */
  handover: (() => WorkspaceHandover | undefined) | undefined
  /** Closes the database, and the site when a change to rights needed it. */
  close(): Promise<void>
}

/**
 * Story 682: a change to rights that takes them from someone owning open workspaces is
 * checked by the site itself, which knows what each workspace's merge would do: it is
 * started only then, so commands still work on a site that will not boot.
 */
function handoverFor(db: Db, config: CromboloConfig) {
  const plain = createWorkspaceHandover({ db, merge: () => undefined, schema: () => undefined })
  let site: Promise<ServerHandle> | undefined
  const handover: WorkspaceHandover = {
    async change(asked) {
      if (!(await ownsOpenWorkspaces(db, asked.people))) return plain.change(asked)
      site ??= createServer({ ...config, role: 'web' }, { watchSiteFiles: false, besideSite: true })
      return (await site).workspaceHandover.change(asked)
    },
  }
  return {
    handover: workspacesOn(config) ? () => handover : undefined,
    close: async () => {
      if (site) await (await site).close()
    },
  }
}

export async function openPeople(config: CromboloConfig): Promise<People> {
  const { db } = await bootstrapDatabase(config)
  const store = new AuthStore(db)
  const rights = handoverFor(db, config)
  const { users, groups } = createUserPorts(db, {
    handover: rights.handover,
    auditSource: 'cli',
    config: {
      ...config,
      // Never sent: a link is printed by the command that makes it.
      sendUserLink: async () => {},
    },
    mediaFiles: new MediaFileStore(await mediaStoreFor(config)),
    nodes: createNodeLookup(db),
    endSessions: async (userId) => {
      await store.endAllSessionsForUser(userId)
    },
  })
  return {
    config,
    db,
    users,
    groups,
    repository: new UserRepository(db),
    twoFactor: new TwoFactorService(db, { secretKey: config.secretKey, issuer: config.siteName }),
    handover: rights.handover,
    close: async () => {
      await rights.close()
      await db.close()
    },
  }
}

/**
 * Story 682: a change to a group its file makes, tried on the database before the file is
 * written: refused when it would strand open workspaces, unless `newOwner` is given, who
 * takes them now. The change itself is left to the file's sync.
 */
export async function rehearseGroupChange(
  config: CromboloConfig,
  alias: string,
  change: (tx: Db, group: UserGroupRecord) => Promise<void>,
  newOwner?: string,
): Promise<void> {
  const people = await openPeople(config)
  try {
    const handing = people.handover?.()
    const group = await new UserGroupRepository(people.db).byAlias(alias)
    if (!handing || !group) return
    const members = (await people.repository.all())
      .filter((u) => u.groupKeys.includes(group.key))
      .map((u) => u.key)
    await handing.change({
      by: actingPrincipal(),
      people: members,
      newOwner,
      keep: false,
      made: () => true,
      apply: async (tx) => {
        const now = await new UserGroupRepository(tx).byAlias(alias)
        if (now) await change(tx, now)
      },
    })
  } catch (error) {
    throw handoverRefusal(error) ?? error
  } finally {
    await people.close()
  }
}

/** A user by e-mail or username, whatever the casing; `not_found` otherwise. */
export async function userNamed(people: People, who: string) {
  const wanted = who.trim().toLowerCase()
  const row = await people.db.q
    .selectFrom('user_account')
    .select('key')
    .where((eb) =>
      eb.or([
        eb(eb.fn('lower', ['email']), '=', wanted),
        eb(eb.fn('lower', ['login']), '=', wanted),
      ]),
    )
    .executeTakeFirst()
  const key = row?.key
  const user = key ? await people.repository.byKey(String(key)) : undefined
  if (!user)
    throw new CliError('not_found', `No user "${who}".`, {
      hint: '`crombolo users list` lists them.',
    })
  return user
}

/** A user port status other than `Success`, as a failure; `who` names them in a refusal that does. */
export function checkStatus(status: UserStatus, who?: string): void {
  const refusal = userRefusal(status, who)
  if (refusal) throw cliRefusal(refusal)
}

/** A refusal from the user core, as the command line reports one. */
export const cliRefusal = (error: UserAdminError): CliError =>
  new CliError(error.kind, error.message, error.hint ? { hint: error.hint } : undefined)

const STATE_WORDS: Record<StrandedOwner['workspaces'][number]['state'], string> = {
  open: 'open',
  waiting: 'waiting for approval',
  approved: 'approved',
  'sent-back': 'sent back',
}

/**
 * Story 682: a change refused for the open workspaces it would strand, listing them and who
 * could take them all over; undefined for any other failure.
 */
export function handoverRefusal(error: unknown): CliError | undefined {
  if (error instanceof NewOwnerRefused) return new CliError('refused', error.message)
  if (!(error instanceof WorkspacesNeedNewOwner)) return undefined
  const lines = error.owners.map(
    (o) =>
      `${o.owner.name}'s workspaces need a new owner: ${o.workspaces
        .map((w) => `"${w.name}" (${STATE_WORDS[w.state]})`)
        .join(', ')}.`,
  )
  const [first, ...rest] = error.owners
  const who = (first?.candidates ?? [])
    .filter((c) => rest.every((o) => o.candidates.some((other) => other.key === c.key)))
    .map((c) => c.email || c.name)
  return new CliError('refused', `Nothing was changed. ${lines.join(' ')}`, {
    hint: `Give --new-owner <user>, who takes all of them${who.length > 0 ? `: ${who.join(', ')}` : ''}.`,
    details: { owners: error.owners },
  })
}

export function describeUser(user: {
  key: string
  name: string
  email: string
  userName: string
}): string {
  return `${user.name} <${user.email || user.userName}>`
}
