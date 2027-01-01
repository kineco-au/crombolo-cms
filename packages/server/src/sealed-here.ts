/**
 * What this site keeps sealed and can't open with its own secret key (story 1267): sealed
 * while the site was run with another. docs/operations.md, "A secret key that was changed".
 */
import {
  createExtensionRegistry,
  type ExtensionRegistry,
  readSettings,
} from '@crombolo/backoffice-host/registry'
import {
  CustomerSignInRepository,
  type Db,
  ExtensionSettingRepository,
  NodeRepository,
  readKeyValue,
  TwoFactorRepository,
  UserRepository,
  WebhookRepository,
} from '@crombolo/data'
import type { CromboloConfig } from './config.ts'
import { keptEmailKey } from './email-settings.ts'
import { keptClientSecrets } from './identity-provider-overrides.ts'
import { opensWith, usableSecretKey } from './secrets.ts'
import { SITE_KEY, SITE_KEY_WAYS } from './site-trust.ts'

export type SealedKind =
  | 'signing-key'
  | 'webhook'
  | 'extension-setting'
  | 'email-key'
  | 'sign-in-provider'
  | 'two-factor'
  | 'shop-sign-in'

/** Something sealed as it is stored: `ref` finds its name, or is it. */
export interface Sealed {
  kind: SealedKind
  ref: string
  sealed: readonly string[]
}

/** Something that can't be opened: what a person calls it, and what they do about it. */
export interface Unopened {
  kind: SealedKind
  name: string
  mend: string
}

/** Those of `kept` that a secret doesn't open. Pure. */
export const notOpenedWith = (kept: readonly Sealed[], secret: string): Sealed[] =>
  kept.filter(({ sealed }) => sealed.some((value) => !opensWith(value, secret)))

/** The people a line names before it only counts them. */
const PEOPLE_NAMED = 3

const TYPED_AGAIN = 'Type it again.'

interface Person {
  name: string
  /** The command that takes their second factor off. */
  reset: string
}

/** People's own things, each on its own, or as one entry where they are many. Pure. */
function ofPeople(
  kind: SealedKind,
  people: readonly Person[],
  what: string,
  mend: { one(person: Person): string; many: string },
): Unopened[] {
  if (people.length <= PEOPLE_NAMED)
    return people.map((person) => ({
      kind,
      name: `The ${what} of ${person.name}`,
      mend: mend.one(person),
    }))
  const first = people.slice(0, PEOPLE_NAMED).map(({ name }) => name)
  return [
    {
      kind,
      name: `The ${what}s of ${first.join(', ')} and ${people.length - first.length} more`,
      mend: mend.many,
    },
  ]
}

/** What a thing's `ref` is called: a webhook's own name, a person's, a setting's. */
export interface SealedNames {
  person(ref: string): Person | undefined
  setting(ref: string): string
}

/** What can't be opened as a person reads it, the signing key first. Pure. */
export function unopenedOf(sealed: readonly Sealed[], names: SealedNames): Unopened[] {
  const of = (kind: SealedKind) => sealed.filter((each) => each.kind === kind)
  const typed = (kind: SealedKind, name: (ref: string) => string) =>
    of(kind).map(({ ref }) => ({ kind, name: name(ref), mend: TYPED_AGAIN }))
  const people = (kind: SealedKind) =>
    [...new Set(of(kind).map(({ ref }) => ref))].flatMap((ref) => names.person(ref) ?? [])
  return [
    ...of('signing-key').map(({ kind }) => ({
      kind,
      name: 'The signing key',
      mend: SITE_KEY_WAYS,
    })),
    ...typed('webhook', (ref) => `The webhook "${ref}"`),
    ...typed('extension-setting', names.setting),
    ...typed('email-key', () => 'The e-mail key'),
    ...typed('sign-in-provider', (ref) => `The client secret of the sign-in provider "${ref}"`),
    ...ofPeople('two-factor', people('two-factor'), 'two-factor sign-in', {
      one: ({ reset }) => `To let them set it up again, run \`${reset}\`.`,
      many: 'To let them set it up again, run `crombolo users reset-2fa` or `crombolo members reset-2fa` for each.',
    }),
    ...ofPeople('shop-sign-in', people('shop-sign-in'), 'shop sign-in', {
      one: () => 'They need to sign in again.',
      many: 'They need to sign in again.',
    }),
  ]
}

/** One line for it: what can't be opened, and what to do. Pure. */
export const unopenedSays = ({ name, mend }: Unopened): string =>
  `${name} can't be opened with this site's secret key. ${mend}`

/** Everything kept sealed, but for what is short-lived. A table not made yet holds nothing. */
async function sealedHere(db: Db, config: CromboloConfig): Promise<Sealed[]> {
  const read = (work: Promise<Sealed[]>) => work.catch(() => [])
  const kinds = await Promise.all([
    read(
      readKeyValue(db, SITE_KEY).then((stored) =>
        stored
          ? [{ kind: 'signing-key', ref: '', sealed: [String(JSON.parse(stored).sealed)] }]
          : [],
      ),
    ),
    read(
      new WebhookRepository(db)
        .all()
        .then((rows) =>
          rows.flatMap(({ key, name, sealedHeaders }) =>
            sealedHeaders ? [{ kind: 'webhook', ref: name ?? key, sealed: [sealedHeaders] }] : [],
          ),
        ),
    ),
    read(
      new ExtensionSettingRepository(db).all().then((all) =>
        [...all].flatMap(([id, values]) =>
          Object.entries(values).flatMap(([key, value]): Sealed[] => {
            const sealed = (value as { sealed?: unknown } | null)?.sealed
            return typeof sealed === 'string'
              ? [{ kind: 'extension-setting', ref: `${id}:${key}`, sealed: [sealed] }]
              : []
          }),
        ),
      ),
    ),
    read(
      keptEmailKey(db, config).then((sealed) =>
        sealed ? [{ kind: 'email-key', ref: '', sealed: [sealed] }] : [],
      ),
    ),
    read(
      keptClientSecrets(db, config).then((kept) =>
        kept.map(({ name, sealed }) => ({ kind: 'sign-in-provider', ref: name, sealed: [sealed] })),
      ),
    ),
    read(
      new TwoFactorRepository(db).all().then((logins) =>
        logins.map(({ ownerKey, sealedSecret }) => ({
          kind: 'two-factor',
          ref: ownerKey,
          sealed: [sealedSecret],
        })),
      ),
    ),
    read(
      new CustomerSignInRepository(db).sealed().then((rows) =>
        rows.map(({ memberKey, tokens }) => ({
          kind: 'shop-sign-in',
          ref: memberKey,
          sealed: tokens,
        })),
      ),
    ),
  ])
  return kinds.flat()
}

/** The names of what was found: people from the database, a setting's from its extension. */
async function namesFor(
  db: Db,
  config: CromboloConfig,
  sealed: readonly Sealed[],
): Promise<SealedNames> {
  const keys = sealed
    .filter(({ kind }) => kind === 'two-factor' || kind === 'shop-sign-in')
    .map(({ ref }) => ref)
  const users = keys.length > 0 ? await new UserRepository(db).byKeys(keys) : []
  const members = keys.length > 0 ? await new NodeRepository(db).byKeys(keys) : []
  const people = new Map<string, Person>([
    ...members.map(
      (node) =>
        [
          node.key,
          { name: node.text ?? node.key, reset: `crombolo members reset-2fa ${node.key}` },
        ] as const,
    ),
    ...users.map(
      (user) =>
        [
          user.key,
          { name: user.name, reset: `crombolo users reset-2fa ${user.email || user.userName}` },
        ] as const,
    ),
  ])
  let registry: ExtensionRegistry | undefined
  return {
    person: (ref) => people.get(ref),
    setting(ref) {
      const [id = '', key = ''] = ref.split(':')
      registry ??= createExtensionRegistry(config.siteDir, { cache: false })
      const pkg = registry.bundles().bundles.find((each) => each.id === id)
      const declared = readSettings(pkg?.field.settings)
      const label = 'settings' in declared ? declared.settings[key]?.label : undefined
      return `${pkg?.name ?? id}'s setting ${label ?? key}`
    },
  }
}

/** What this site can't open with its secret key, by name; nothing where it has none to try. */
export async function unopenedHere(db: Db, config: CromboloConfig): Promise<Unopened[]> {
  const secret = usableSecretKey(config.secretKey)
  if (!secret) return []
  const sealed = notOpenedWith(await sealedHere(db, config), secret)
  return sealed.length === 0 ? [] : unopenedOf(sealed, await namesFor(db, config, sealed))
}
