/**
 * `site().members` (story 207): members read and changed by the site's own code,
 * acting as whoever is asking. A member reaches their own record, as far as their
 * member type lets them; a job or an event handler acts as the API user the
 * config's `members.actAs` names; a back-office user has their Members permissions.
 * docs/rendering.md, "Members".
 */
import type { Principal } from '@crombolo/api-management'
import { hashPassword, passwordConfigJson } from '@crombolo/auth'
import {
  DEFAULT_PASSWORD_CONFIGURATION,
  type DocumentValue,
  dateFromText,
  type FieldError,
  hasAccessToSensitiveData,
  isValidPassword,
  normaliseUuid,
  ObjectTypes,
  Outcome,
  ok,
  type PropertyTypeModel,
  sectionKey,
} from '@crombolo/core'
import {
  ContentTypeRepository,
  DataTypeRepository,
  type Db,
  type DocumentRepositoryOptions,
  keepScratchRecord,
  type MemberCredentials,
  MemberRepository,
  type ScratchPlace,
  StaleRevisionError,
  scratchMemberBy,
  scratchRecord,
  WriteRejectedError,
} from '@crombolo/data'
import {
  inScratch,
  markPersonal,
  recordIntercepted,
  type SiteMember,
  type SiteMembers,
} from '@crombolo/render'
import { recordAudit } from './adapters/audit.ts'
import { MANAGED_MEMBER, mayChange } from './managed-members.ts'
import { temporaryIn, temporaryRefusal } from './scratch-refusals.ts'
import { apiUserPrincipal, NO_VISIT, siteWriteScope } from './site-content.ts'

/** What a job or an event handler is told where the site names nobody for it to act as. */
export const JOBS_REACH_NO_MEMBERS =
  "This site's jobs cannot reach members: name an API user in the config's members.actAs."

export interface SiteMembersDeps {
  db: Db
  nodeState?: DocumentRepositoryOptions['nodeState']
  nodeId?: string
  /** The API user jobs and event handlers act as, from `members.actAs`. */
  actAs?: string
  groups?: { selfService?: readonly string[]; managed?: readonly string[] }
  /** Story 726: the member type `register` makes when none is named. */
  registrationType?: string
  /** Story 726: where a wrapped action's member writes go off the live site. */
  scratch?: {
    here(start: boolean): ScratchPlace | undefined
    /** Story 733: the visit, for code wrapped or not. */
    visiting?(): ScratchPlace | undefined
  }
}

/** A member as a visit's scratch store holds them (story 726). */
export interface ScratchMember {
  /** The store made them: there is no live member of this key. */
  made: boolean
  deleted: boolean
  type: string
  typeKey: string
  name: string
  email: string
  username: string
  approved: boolean
  /** Group names. */
  groups: string[]
  values: DocumentValue[]
  /** Story 733: what they sign in with, for the visit alone, as a live member's is kept. */
  password?: { hash: string; config: string }
  /** Changed with the password, which ends a session begun before it. */
  stamp?: string
}

/** What a member write in a wrapped action does, as the page lists it. */
export const SCRATCH_MEMBER_WORDS = {
  register: 'Register a member',
  update: 'Change a member',
  join: 'Add a member to groups',
  leave: 'Take a member out of groups',
  delete: 'Delete a member',
} as const

export const EMAIL_TAKEN = 'Another member has that e-mail address.'
export const USERNAME_TAKEN = 'Another member has that sign-in name.'

/** Who is asking, as `site.members` acts for them. */
export type MembersCaller =
  | { kind: 'member'; key: string; name: string; email: string; username: string }
  | { kind: 'user'; principal: Principal }

type Asking = MembersCaller | undefined

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const EMAIL = /^[^\s@]+@[^\s@]+$/
const MAX_PAGE = 500

const lower = (text: string) => text.trim().toLowerCase()
const includes = (list: readonly string[], name: string) =>
  list.some((entry) => lower(entry) === lower(name))

const mayUseMembers = (principal: Principal) =>
  (principal.allowedSections ?? []).some((s) => sectionKey(s) === sectionKey('members'))

/** Why a value cannot be a property of this storage; undefined when it can. Pure. */
export function shapeProblem(value: unknown, storage: string): string | undefined {
  if (value === null || value === undefined) return undefined
  switch (storage) {
    case 'Integer':
      return typeof value === 'boolean' || Number.isInteger(value)
        ? undefined
        : 'must be a whole number, or true or false'
    case 'Decimal':
      return typeof value === 'number' && Number.isFinite(value) ? undefined : 'must be a number'
    case 'Date':
      return value instanceof Date || (typeof value === 'string' && dateFromText(value))
        ? undefined
        : 'must be a date'
    case 'Nvarchar':
      return typeof value === 'string' || Array.isArray(value) ? undefined : 'must be text'
    default:
      return typeof value === 'string' || typeof value === 'object' ? undefined : 'must be text'
  }
}

/** Groups the config lists that do not exist, which the log and health say. */
export async function unknownMemberGroups(
  db: Db,
  groups: SiteMembersDeps['groups'],
): Promise<string[]> {
  const listed = [...(groups?.selfService ?? []), ...(groups?.managed ?? [])]
  if (listed.length === 0) return []
  const known = await groupKeysByName(db)
  return [...new Set(listed.filter((name) => !known.has(lower(name))))]
}

async function groupKeysByName(db: Db): Promise<Map<string, string>> {
  const rows = await db.q
    .selectFrom('node')
    .select(['unique_id', 'text'])
    .where('node_object_type', '=', ObjectTypes.MemberGroup)
    .execute()
  return new Map(rows.map((row) => [lower(row.text ?? ''), normaliseUuid(String(row.unique_id))]))
}

/** Builds `site().members` for a caller, looked up when asked. */
export function createSiteMembers(deps: SiteMembersDeps) {
  const { db } = deps
  const members = new MemberRepository(db, { nodeState: deps.nodeState, nodeId: deps.nodeId })
  const types = new ContentTypeRepository(db, { kind: 'member' })
  const dataTypes = new DataTypeRepository(db)
  const selfService = deps.groups?.selfService ?? []
  const managed = deps.groups?.managed ?? []

  return (askingFor: () => Promise<Asking>): SiteMembers => {
    /** A job or an event handler is the API user, whoever queued it; anything else is who asked. */
    const caller = async (): Promise<MembersCaller | Outcome<403>> => {
      if (siteWriteScope()?.source === 'job') {
        const principal = deps.actAs
          ? await apiUserPrincipal(db, deps.actAs, { used: !deps.scratch?.here(false)?.held })
          : undefined
        if (!principal) return Outcome.forbidden(JOBS_REACH_NO_MEMBERS)
        return allowedUser(principal)
      }
      markPersonal()
      const asking = await askingFor()
      if (!asking) return Outcome.forbidden('Nobody is signed in.')
      return asking.kind === 'user' ? allowedUser(asking.principal) : asking
    }
    const allowedUser = (principal: Principal): MembersCaller | Outcome<403> =>
      mayUseMembers(principal)
        ? { kind: 'user', principal }
        : Outcome.forbidden('This user may not use Members.')

    const notTheirs = () => Outcome.forbidden('A member reaches their own record only.')
    const isSelf = (who: MembersCaller, key: string) =>
      who.kind === 'member' && normaliseUuid(who.key) === normaliseUuid(key)
    /** Story 445: a member a directory keeps is changed only by a request its client signed. */
    const keptOutside = (who: MembersCaller, member: MemberCredentials) =>
      !mayChange(member, who.kind === 'user' ? who.principal : undefined)

    /** A write's caller: only in a route, an action, a job, an event or a back-office screen. */
    const writer = async (): Promise<MembersCaller | Outcome<403>> => {
      const who = await caller()
      if (who instanceof Outcome) return who
      if (who.kind === 'member' && !siteWriteScope())
        return Outcome.forbidden(
          'A page render reads members and never changes them: write from an action, a route, a job or an event.',
        )
      return who
    }

    const mayRead = (who: MembersCaller, p: PropertyTypeModel) =>
      who.kind === 'member'
        ? p.memberCanView === true
        : p.isSensitive !== true || hasAccessToSensitiveData(who.principal.groups ?? [])
    const mayWrite = (who: MembersCaller, p: PropertyTypeModel) =>
      who.kind === 'member' ? p.memberCanEdit === true : mayRead(who, p)

    const shown = async (who: MembersCaller, member: MemberCredentials): Promise<SiteMember> => {
      const readable = new Set(
        (await types.resolveProperties(member.contentTypeKey))
          .filter((p) => mayRead(who, p))
          .map((p) => p.alias),
      )
      const stored = readable.size > 0 ? await members.content.byKey(member.key) : undefined
      return {
        key: member.key,
        type: member.contentTypeAlias,
        name: member.name,
        username: member.username,
        email: member.email,
        groups: member.roles,
        approved: member.isApproved,
        properties: Object.fromEntries(
          (stored?.values ?? [])
            .filter((v) => readable.has(v.alias) && !v.culture && !v.segment && !v.environment)
            .map((v) => [v.alias, v.value]),
        ),
      }
    }

    const audit = async (
      who: MembersCaller,
      action: string,
      member: { key: string; name: string },
      what: string,
    ) => {
      const scope = siteWriteScope()
      const through = scope ? `, through ${scope.via}` : ''
      await recordAudit(db, {
        category: 'member',
        action,
        source: scope?.source ?? 'request',
        userKey: who.kind === 'user' ? who.principal.id : null,
        userName: who.kind === 'user' ? who.principal.name : who.name,
        entityType: 'Member',
        entityKey: member.key,
        entityName: member.name,
        detail: `${who.kind === 'member' ? 'As the member: ' : ''}${what}${through}`,
      })
    }

    // Story 726: a wrapped action's member writes off the live site, kept in the visit's store.
    const NOWHERE: ScratchPlace = { visit: '', workspace: '' }
    const scratching = () => (deps.scratch && inScratch() ? deps.scratch : undefined)
    /**
     * Story 733: the store a member is in, for a write that is not a wrapped action's: only
     * the store has one it made, and one it changed is as the visit sees them there.
     */
    const holding = async (key: string) => {
      const wrapped = scratching()
      if (wrapped) return wrapped
      return (await heldAt(deps.scratch?.visiting?.(), key)) ? deps.scratch : undefined
    }
    /** Where a read looks first: any member the store holds in an action, one it made in a page. */
    const lookIn = () => scratching()?.here(false) ?? deps.scratch?.visiting?.()
    const seenHere = (held: ScratchMember | undefined) =>
      held && (inScratch() || siteWriteScope() || held.made) ? held : undefined
    const heldAt = (place: ScratchPlace | undefined, key: string) =>
      place && UUID.test(key)
        ? scratchRecord<ScratchMember>(db, place, 'member', normaliseUuid(key)).then((r) => r?.data)
        : Promise.resolve(undefined)
    const shownHeld = async (
      who: MembersCaller,
      key: string,
      held: ScratchMember,
    ): Promise<SiteMember> => {
      const readable = new Set(
        (await types.resolveProperties(held.typeKey))
          .filter((p) => mayRead(who, p))
          .map((p) => p.alias),
      )
      return {
        key,
        type: held.type,
        name: held.name,
        username: held.username,
        email: held.email,
        groups: held.groups,
        approved: held.approved,
        properties: Object.fromEntries(
          held.values
            .filter((v) => readable.has(v.alias) && !v.culture && !v.segment && !v.environment)
            .map((v) => [v.alias, v.value]),
        ),
      }
    }
    /** The member as the store has them, else as the live site does; undefined when neither. */
    const baseOf = async (place: ScratchPlace, key: string) => {
      const held = await heldAt(place, key)
      if (held) return held.deleted ? undefined : { held, live: undefined }
      const member = UUID.test(key) ? await members.byKey(key) : undefined
      const stored = member ? await members.content.byKey(member.key) : undefined
      if (!member || !stored) return undefined
      const base: ScratchMember = {
        made: false,
        deleted: false,
        type: member.contentTypeAlias,
        typeKey: member.contentTypeKey,
        name: member.name,
        email: member.email,
        username: member.username,
        approved: member.isApproved,
        groups: [...member.roles],
        values: stored.values.map((v) => ({ ...v })),
      }
      return { held: base, live: member }
    }
    const keep = async (
      key: string,
      member: ScratchMember,
      does: keyof typeof SCRATCH_MEMBER_WORDS,
    ) => {
      const place = deps.scratch?.here(true)
      if (!place) return Outcome.forbidden(NO_VISIT)
      await keepScratchRecord(db, place, {
        kind: 'member',
        key: normaliseUuid(key),
        email: member.email,
        username: member.username,
        data: member,
      })
      recordIntercepted({ does: SCRATCH_MEMBER_WORDS[does], shows: member.email })
      return ok({ key: normaliseUuid(key) })
    }
    /** Whether an e-mail address or sign-in name is a real member's, or the visit's own one's. */
    const taken = async (field: 'email' | 'username', value: string, exceptKey?: string) => {
      if (await members.taken(field, value, exceptKey)) return true
      const place = scratching()?.here(false)
      const held = place ? await scratchMemberBy<ScratchMember>(db, place, field, value) : undefined
      return Boolean(
        held &&
          !held.data.deleted &&
          (!exceptKey || normaliseUuid(held.key) !== normaliseUuid(exceptKey)),
      )
    }

    /** Properties given for a member, each held to who may write it and to its storage. */
    const checkedProperties = async (
      may: (property: PropertyTypeModel) => boolean,
      typeKey: string,
      properties: Readonly<Record<string, unknown>> | undefined,
      scratch: boolean,
    ): Promise<{ set: Map<string, unknown>; errors: FieldError[] } | Outcome<403>> => {
      const byAlias = new Map((await types.resolveProperties(typeKey)).map((p) => [p.alias, p]))
      const set = new Map<string, unknown>()
      const errors: FieldError[] = []
      for (const [alias, value] of Object.entries(properties ?? {})) {
        const property = byAlias.get(alias)
        if (!property) {
          errors.push({ field: alias, message: `A member has no "${alias}".` })
          continue
        }
        if (!may(property)) return Outcome.forbidden(`"${alias}" may not be changed here.`)
        const storage = (await dataTypes.byKey(property.dataTypeKey))?.dbType ?? 'Ntext'
        const temporary = scratch
          ? undefined
          : await temporaryIn(db, deps.scratch?.visiting?.(), value)
        if (temporary) {
          errors.push({ field: alias, message: temporaryRefusal(temporary) })
          continue
        }
        const problem = shapeProblem(value, storage)
        if (problem) errors.push({ field: alias, message: `${property.name} ${problem}.` })
        else set.set(alias, value)
      }
      return { set, errors }
    }
    const valuesOf = (set: ReadonlyMap<string, unknown>): DocumentValue[] =>
      [...set]
        .filter(([, value]) => value !== null && value !== undefined)
        .map(([alias, value]) => ({ alias, culture: null, segment: null, value }))

    const find = async (
      allowed: (who: MembersCaller) => boolean,
      look: () => Promise<MemberCredentials | undefined>,
      held?: () => Promise<{ key: string; member: ScratchMember } | undefined>,
    ) => {
      const who = await caller()
      if (who instanceof Outcome) return who
      if (!allowed(who)) return notTheirs()
      const fromStore = await held?.()
      if (fromStore)
        return fromStore.member.deleted
          ? Outcome.notFound('There is no such member.')
          : ok(await shownHeld(who, fromStore.key, fromStore.member))
      const member = await look()
      if (!member) return Outcome.notFound('There is no such member.')
      // Found by what the visit's own copy of them no longer holds, or deleted there.
      if (seenHere(await heldAt(lookIn(), member.key)))
        return Outcome.notFound('There is no such member.')
      return ok(await shown(who, member))
    }
    /** A member the store made, as the checks of a change read one. */
    const emptyOf = (key: string, held: ScratchMember) =>
      ({
        key: normaliseUuid(key),
        contentTypeKey: held.typeKey,
        contentTypeAlias: held.type,
        name: held.name,
        email: held.email,
        username: held.username,
        isApproved: held.approved,
        isLockedOut: false,
        roles: held.groups,
      }) as unknown as MemberCredentials

    /** The visit's member a read names by key, e-mail or sign-in name. */
    const heldBy = (field: 'key' | 'email' | 'username', value: string) => async () => {
      const place = lookIn()
      if (!place) return undefined
      const record =
        field === 'key'
          ? UUID.test(value)
            ? await scratchRecord<ScratchMember>(db, place, 'member', normaliseUuid(value))
            : undefined
          : await scratchMemberBy<ScratchMember>(db, place, field, value)
      return record && seenHere(record.data) ? { key: record.key, member: record.data } : undefined
    }

    const regroup = async (key: string, names: readonly string[], joining: boolean) => {
      const who = await writer()
      if (who instanceof Outcome) return who
      if (who.kind === 'member' && !isSelf(who, key)) return notTheirs()
      const open = who.kind === 'member' ? selfService : [...selfService, ...managed]
      const closed = names.filter((name) => !includes(open, name))
      if (closed.length > 0)
        return Outcome.forbidden(
          `This site's code may not change who is in ${closed.map((n) => `"${n}"`).join(', ')}.`,
        )
      const scratch = await holding(key)
      if (scratch) {
        const base = await baseOf(scratch.here(false) ?? NOWHERE, key)
        if (!base) return Outcome.notFound('There is no such member.')
        if (base.live && keptOutside(who, base.live)) return Outcome.forbidden(MANAGED_MEMBER)
        const keys = await groupKeysByName(db)
        if (names.some((name) => !keys.has(lower(name))))
          return Outcome.notFound('One of those groups no longer exists.')
        const groups = joining
          ? [...base.held.groups, ...names.filter((n) => !includes(base.held.groups, n))]
          : base.held.groups.filter((g) => !includes(names, g))
        return keep(key, { ...base.held, groups }, joining ? 'join' : 'leave')
      }
      const member = UUID.test(key) ? await members.byKey(key) : undefined
      if (!member) return Outcome.notFound('There is no such member.')
      if (keptOutside(who, member)) return Outcome.forbidden(MANAGED_MEMBER)
      const keys = await groupKeysByName(db)
      const wanted = names.map((name) => keys.get(lower(name)))
      if (wanted.some((k) => k === undefined))
        return Outcome.notFound('One of those groups no longer exists.')
      const before = (await members.groupKeys(member.key)).map(normaliseUuid)
      const after = joining
        ? [...new Set([...before, ...(wanted as string[])])]
        : before.filter((k) => !wanted.includes(k))
      if (after.length !== before.length) {
        await members.setGroups(member.key, after)
        await audit(who, joining ? 'JoinGroup' : 'LeaveGroup', member, names.join(', '))
      }
      return ok({ key: member.key })
    }

    return {
      async register(input) {
        const scope = siteWriteScope()
        if (!scope)
          return Outcome.forbidden(
            'A page render reads members and never changes them: write from an action, a route, a job or an event.',
          )
        // Whoever posts is registering themselves, so may set what they could change afterwards.
        let may = (property: PropertyTypeModel) => property.memberCanEdit === true
        if (scope.source === 'job') {
          const who = await caller()
          if (who instanceof Outcome) return who
          may = (property) => mayWrite(who, property)
        }
        const errors: FieldError[] = []
        const email = String(input?.email ?? '').trim()
        const username = String(input?.username ?? '').trim() || email
        const name = String(input?.name ?? '').trim() || username
        if (!EMAIL.test(email))
          errors.push({ field: 'email', message: 'That is not an e-mail address.' })
        else if (await taken('email', email)) errors.push({ field: 'email', message: EMAIL_TAKEN })
        if (username !== email && (await taken('username', username)))
          errors.push({ field: 'username', message: USERNAME_TAKEN })
        if (input?.password !== undefined && !isValidPassword(input.password))
          errors.push({
            field: 'password',
            message: `A password must be at least ${DEFAULT_PASSWORD_CONFIGURATION.minimumPasswordLength} characters.`,
          })
        const alias = input?.type ?? deps.registrationType ?? 'Member'
        const type = await types.byAlias(alias)
        if (!type) errors.push({ field: 'type', message: `There is no member type "${alias}".` })
        const key = crypto.randomUUID()
        let values: DocumentValue[] = []
        if (type && input?.properties) {
          const scratch = scratching() !== undefined
          const checked = await checkedProperties(may, type.key, input.properties, scratch)
          if (checked instanceof Outcome) return checked
          errors.push(...checked.errors)
          values = valuesOf(checked.set)
          const content = {
            key,
            contentTypeKey: type.key,
            componentKey: null,
            parentKey: null,
            values,
            variants: [{ culture: null, segment: null, name }],
          }
          for (const error of await members.content.validate(content, null))
            if (!errors.some(({ field }) => field === error.alias))
              for (const message of error.messages) errors.push({ field: error.alias, message })
        }
        if (errors.length > 0 || !type)
          return Outcome.unprocessableContent(errors, 'This member could not be registered.')
        if (scratching())
          return (
            await keep(
              key,
              {
                made: true,
                deleted: false,
                type: type.alias,
                typeKey: type.key,
                name,
                email,
                username,
                approved: true,
                groups: [],
                values,
                ...(input.password !== undefined
                  ? {
                      password: {
                        hash: await hashPassword(input.password),
                        config: passwordConfigJson(),
                      },
                    }
                  : {}),
                stamp: crypto.randomUUID(),
              },
              'register',
            )
          ).isOk()
            ? ok({ key, name, email, username })
            : Outcome.forbidden(NO_VISIT)
        const created = await members.create(
          {
            key,
            contentTypeKey: type.key,
            componentKey: null,
            parentKey: null,
            values,
            variants: [{ culture: null, segment: null, name }],
          },
          {
            email,
            username,
            isApproved: true,
            isLockedOut: false,
            ...(input.password !== undefined
              ? {
                  passwordHash: await hashPassword(input.password),
                  passwordConfig: passwordConfigJson(),
                }
              : {}),
            groupKeys: [],
          },
        )
        const through = `, through ${scope.via}`
        await recordAudit(db, {
          category: 'member',
          action: 'Register',
          source: scope.source,
          userKey: null,
          userName: name,
          entityType: 'Member',
          entityKey: created.key,
          entityName: name,
          detail: `Registered${through}`,
        })
        return ok({ key: created.key, name, email, username })
      },

      async me() {
        const who = await caller()
        if (who instanceof Outcome) return who
        if (who.kind !== 'member') return Outcome.forbidden('No member is signed in.')
        const held = seenHere(await heldAt(lookIn(), who.key))
        if (held && !held.deleted) return ok(await shownHeld(who, normaliseUuid(who.key), held))
        const member = held ? undefined : await members.byKey(who.key)
        return member ? ok(await shown(who, member)) : Outcome.forbidden('No member is signed in.')
      },

      get: (key) =>
        find(
          (who) => who.kind === 'user' || isSelf(who, key),
          async () => (UUID.test(key) ? members.byKey(key) : undefined),
          heldBy('key', key),
        ),
      byEmail: (email) =>
        find(
          (who) => who.kind === 'user' || lower(who.email) === lower(email),
          () => members.byEmail(email.trim()),
          heldBy('email', email),
        ),
      byUsername: (username) =>
        find(
          (who) => who.kind === 'user' || lower(who.username) === lower(username),
          () => members.byUsername(username.trim()),
          heldBy('username', username),
        ),

      async list(options = {}) {
        const who = await caller()
        if (who instanceof Outcome) return who
        if (who.kind === 'member') return notTheirs()
        const after = options.after === undefined ? 0 : Number(options.after)
        if (!Number.isSafeInteger(after) || after < 0)
          return Outcome.badRequest('That is not a place in the list: pass `next` as it was given.')
        const take = Math.trunc(Math.min(Math.max(options.take ?? 100, 1), MAX_PAGE))
        const page = await members.after({
          group: options.group,
          type: options.type,
          approved: options.approved,
          text: options.text,
          since: options.since,
          after,
          take,
        })
        const items: SiteMember[] = []
        for (const member of page.items) items.push(await shown(who, member))
        return ok({ items, next: page.next === undefined ? null : String(page.next) })
      },

      async update(key, change) {
        const who = await writer()
        if (who instanceof Outcome) return who
        if (who.kind === 'member' && !isSelf(who, key)) return notTheirs()
        const scratch = await holding(key)
        const base = scratch ? await baseOf(scratch.here(false) ?? NOWHERE, key) : undefined
        const member = scratch
          ? base && { ...(base.live ?? emptyOf(key, base.held)), name: base.held.name }
          : UUID.test(key)
            ? await members.byKey(key)
            : undefined
        const stored = scratch
          ? base && { values: base.held.values, revision: undefined }
          : member
            ? await members.content.byKey(member.key)
            : undefined
        if (!member || !stored) return Outcome.notFound('There is no such member.')
        if ((!scratch || base?.live) && keptOutside(who, member))
          return Outcome.forbidden(MANAGED_MEMBER)
        const currentEmail = base?.held.email ?? member.email

        const errors: FieldError[] = []
        const email = change.email?.trim()
        if (email !== undefined && email !== currentEmail) {
          if (who.kind === 'member')
            errors.push({ field: 'email', message: 'You cannot change your e-mail address here.' })
          else if (!EMAIL.test(email))
            errors.push({ field: 'email', message: 'That is not an e-mail address.' })
          else if (await taken('email', email, member.key))
            errors.push({ field: 'email', message: EMAIL_TAKEN })
        }
        const name = change.name?.trim()
        if (name === '') errors.push({ field: 'name', message: 'A name is needed.' })

        const checked = await checkedProperties(
          (property) => mayWrite(who, property),
          member.contentTypeKey,
          change.properties,
          scratch !== undefined,
        )
        if (checked instanceof Outcome) return checked
        const { set } = checked
        errors.push(...checked.errors)
        const values: DocumentValue[] = [
          ...stored.values.filter(
            (v) => !(set.has(v.alias) && !v.culture && !v.segment && !v.environment),
          ),
          ...valuesOf(set),
        ]
        const content = {
          key: member.key,
          contentTypeKey: member.contentTypeKey,
          componentKey: null,
          parentKey: null,
          values,
          variants: [{ culture: null, segment: null, name: name || member.name }],
        }
        for (const error of await members.content.validate(content, null))
          for (const message of error.messages) errors.push({ field: error.alias, message })
        if (errors.length > 0)
          return Outcome.unprocessableContent(errors, 'Some of this could not be saved.')
        if (scratch && base)
          return keep(
            member.key,
            { ...base.held, name: name || base.held.name, email: email ?? currentEmail, values },
            'update',
          )
        try {
          const saved = await members.update(
            member.key,
            { ...content, expectedRevision: stored.revision },
            {
              email: email ?? member.email,
              username: member.username,
              isApproved: member.isApproved,
              isLockedOut: member.isLockedOut,
            },
          )
          if (!saved) return Outcome.notFound('There is no such member.')
        } catch (error) {
          if (error instanceof StaleRevisionError || error instanceof WriteRejectedError)
            return Outcome.badRequest('This could not be saved just now. Try again.')
          throw error
        }
        const changed = [
          ...(name !== undefined ? ['name'] : []),
          ...(email !== undefined ? ['email'] : []),
          ...set.keys(),
        ]
        await audit(who, 'Save', member, changed.join(', ') || 'nothing')
        return ok({ key: member.key })
      },

      addToGroups: (key, groups) => regroup(key, groups, true),
      removeFromGroups: (key, groups) => regroup(key, groups, false),

      async delete(key) {
        const who = await writer()
        if (who instanceof Outcome) return who
        if (who.kind === 'member')
          return Outcome.forbidden('A member cannot delete their account: queue a job that does.')
        const scratch = await holding(key)
        if (scratch) {
          const base = await baseOf(scratch.here(false) ?? NOWHERE, key)
          if (!base) return Outcome.notFound('There is no such member.')
          if (base.live && keptOutside(who, base.live)) return Outcome.forbidden(MANAGED_MEMBER)
          return keep(key, { ...base.held, deleted: true }, 'delete')
        }
        const member = UUID.test(key) ? await members.byKey(key) : undefined
        if (member && keptOutside(who, member)) return Outcome.forbidden(MANAGED_MEMBER)
        if (!member || !(await members.delete(member.key)))
          return Outcome.notFound('There is no such member.')
        await audit(who, 'Delete', member, 'deleted')
        return ok({ key: member.key })
      },
    }
  }
}
