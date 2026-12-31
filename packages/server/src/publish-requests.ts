/**
 * Story 1138: a workspace asked to be published by someone who may not publish all it holds: which
 * groups may, who is told, and how the request ends. docs/workspaces.md, "Request to publish".
 */
import { hasSection, type Principal } from '@crombolo/api-management/domain'
import { AuthStore } from '@crombolo/auth'
import { inReleaseWords } from '@crombolo/content'
import { normaliseUuid, toSectionAliases } from '@crombolo/core'
import {
  ApprovalNoticeRepository,
  ChangeSourceRepository,
  type Db,
  PublishRequestRepository,
  UNDO_SOURCE,
  type UserGroupRecord,
  UserGroupRepository,
  UserRepository,
  type Workspace,
  WorkspaceGoLiveRepository,
  WorkspaceReleaseRepository,
  WorkspaceRepository,
  type WorkspaceRequest,
  WorkspaceRequestRepository,
  type WorkspaceUntil,
} from '@crombolo/data'
import { loadAccess } from './access.ts'
import { recordAudit } from './adapters/audit.ts'
import { ApprovalRefused, describeTime } from './approvals.ts'
import { readHeld } from './change-does.ts'
import { emailReady } from './email.ts'
import { IMPORT_SOURCE } from './import-source.ts'
import type { TellOptions } from './without-approval.ts'
import { GO_LIVE_REASONS, GO_LIVE_SAID } from './workspace-go-live.ts'
import { RequestRefused } from './workspace-requests.ts'
import { COVERED, mayUse, sentReadOnly } from './workspaces.ts'

export const ASKED_SAID = {
  readOnly: "Requested, so it can't be changed.",
  ci: 'CI cannot request a publish.',
  members: 'Only its members request a publish.',
  already: 'It was requested already.',
  elsewhere: 'A change from another site can’t be requested.',
  yourself: 'You may publish this yourself.',
  choose: 'Choose a group.',
  nobody: 'No group may publish all of it.',
  noGroup: (named: string) => `There is no group "${named}".`,
  mayNot: (name: string) => `"${name}" may not publish all of it.`,
  none: 'It was not requested.',
  notTheirs: 'Only whoever requested it can withdraw it.',
  mayNotSendBack: 'You may not send this back.',
  ended: 'This request has already ended.',
  alone: (name: string) => `"${name}" is requested: publish it on its own.`,
} as const

export interface GroupAsked {
  key: string
  name: string
  chosen: boolean
}

/** A request while it waits, as someone who may open the workspace reads it. */
export interface AskedView {
  by: { key: string; name: string }
  at: string
  note: string | null
  /** The groups told, by name. */
  groups: string[]
  publishAt: string | null
  /** Whether the reader is one of the people told. */
  told: boolean
  mayWithdraw: boolean
  mayPublish: boolean
  mayDecline: boolean
  /** Why the reader may not publish it, where they were told. */
  refusals: string[]
}

export interface PublishAsk {
  /** By key, alias or name; those they chose last time where left out. */
  groups?: readonly string[] | undefined
  note?: string | undefined
  at?: Date | undefined
  until?: WorkspaceUntil | null | undefined
  /** Says who would be told, and tells nobody. */
  check?: boolean
}

export type AskEnd =
  | { state: 'merged'; changeKey: string; note?: string | null }
  | { state: 'scheduled'; at: Date; note?: string | null }
  | { state: 'sent-back'; note: string | null }

/** Someone told on a transaction how what they asked for ended, for the e-mail after it. */
export interface AskerTold {
  to: string
  workspace: { key: string; name: string }
  by: string
  end: AskEnd
}

export interface PublishRequestOptions {
  db: Db
  email: () => TellOptions | undefined
  /** All it holds, read once and asked of each group. */
  seen(workspace: Workspace): Promise<unknown>
  /** What of it this person may not do. */
  refusals(workspace: Workspace, principal: Principal, seen: unknown): Promise<string[]>
  /** Whether the person may publish it at all, each change of it aside. */
  mayMerge(workspace: Workspace, principal: Principal): boolean
  mayApply(principal: Principal): boolean
  covered(workspace: Workspace): Promise<boolean>
  changedInMain(workspace: Workspace): Promise<string[]>
}

/** What whoever asked is told, as an e-mail's subject. Pure. */
export const askEndedWords = (name: string, end: AskEnd): string =>
  end.state === 'merged'
    ? `${name} was published`
    : end.state === 'scheduled'
      ? `${name} is scheduled for ${describeTime(end.at)}`
      : `${name} was sent back`

/** A note as it is kept: none for one left empty. */
export const noteAsked = (note: unknown): string | null =>
  typeof note === 'string' ? note.trim() || null : null

const NOTICE = { merged: 'published', scheduled: 'scheduled', 'sent-back': 'sent-back' } as const

/** A person who has this group and no other. */
async function onlyIn(db: Db, group: UserGroupRecord): Promise<Principal> {
  const has = await new AuthStore(db).loadGroupAuthorization([group.key])
  return {
    id: '00000000-0000-0000-0000-000000000000',
    userName: group.name,
    name: group.name,
    email: '',
    isAdmin: has.isAdmin,
    languageIsoCode: undefined,
    avatarUrls: [],
    allowedSections: toSectionAliases(has.appAliases),
    permissions: has.permissions,
    groupKeys: has.groupKeys,
    hasAccessToAllLanguages: has.hasAccessToAllLanguages,
    ...(await loadAccess(db, 0, [group.key])),
  }
}

const inOneOf = (principal: Principal, groups: readonly string[]): boolean =>
  !principal.ci &&
  hasSection(principal, 'site') &&
  (principal.groupKeys ?? []).some((key) => groups.includes(normaliseUuid(key)))

export function createPublishRequests(options: PublishRequestOptions) {
  const { db } = options
  const asks = (handle: Db = db) => new PublishRequestRepository(handle)

  const audit = (by: Principal, action: string, one: Workspace, detail: string) =>
    recordAudit(db, {
      category: 'content',
      action,
      source: 'request',
      userKey: by.id,
      userName: by.name,
      entityType: 'Workspace',
      entityKey: one.key,
      entityName: one.name,
      detail,
    })

  const nameOf = async (key: string) =>
    (await new UserRepository(db).byKeys([key]))[0]?.name ?? 'Someone'

  /** The groups whose rights publish all a workspace holds, by name. */
  const whoMay = async (one: Workspace, seen: unknown): Promise<UserGroupRecord[]> => {
    const out: UserGroupRecord[] = []
    for (const group of await new UserGroupRepository(db).all()) {
      const person = await onlyIn(db, group)
      if (!hasSection(person, 'site') || (one.stagedChanges && !options.mayApply(person))) continue
      if ((await options.refusals(one, person, seen)).length === 0) out.push(group)
    }
    return out.sort((a, b) => a.name.localeCompare(b.name))
  }

  const mayPublishAll = async (one: Workspace, principal: Principal, seen: unknown) =>
    options.mayMerge(one, principal) && (await options.refusals(one, principal, seen)).length === 0

  const fromElsewhere = async (one: Workspace): Promise<boolean> => {
    if (!one.stagedAsCame) return false
    const source = (await new ChangeSourceRepository(db).stagedIn(one.id))?.source
    return !source?.startsWith(IMPORT_SOURCE) && !source?.startsWith(UNDO_SOURCE)
  }

  /** Why this person can't ask for it now, what it holds aside; undefined where they can. */
  const whyNot = async (
    principal: Principal,
    one: Workspace,
  ): Promise<ApprovalRefused | undefined> => {
    if (principal.ci) return new ApprovalRefused(ASKED_SAID.ci, 403)
    if (!mayUse(one, principal)) return new ApprovalRefused(ASKED_SAID.members, 403)
    if (one.state !== 'open') return new ApprovalRefused(GO_LIVE_SAID.published, 409)
    if (one.asks) return new ApprovalRefused(ASKED_SAID.already, 409)
    if (one.sent) return new ApprovalRefused(sentReadOnly(one), 409)
    if (one.release) return new ApprovalRefused(inReleaseWords(one.release), 409)
    if (await fromElsewhere(one)) return new ApprovalRefused(ASKED_SAID.elsewhere, 409)
    if (await options.covered(one)) return new ApprovalRefused(COVERED, 409)
    return undefined
  }

  const leftOutBy = async (principal: Principal) => {
    const user = await new UserRepository(db).byKey(principal.id)
    return { user, leftOut: user ? await asks().leftOut(user.id) : [] }
  }

  /** The groups that may publish it, as this person has them ticked; refused where they can't ask. */
  const groupsFor = async (principal: Principal, one: Workspace): Promise<GroupAsked[]> => {
    const no = await whyNot(principal, one)
    if (no) throw no
    const seen = await options.seen(one)
    if (await mayPublishAll(one, principal, seen))
      throw new ApprovalRefused(ASKED_SAID.yourself, 409)
    const { leftOut } = await leftOutBy(principal)
    return (await whoMay(one, seen)).map(({ key, name }) => ({
      key,
      name,
      chosen: !leftOut.includes(key),
    }))
  }

  const chosenOf = async (listed: readonly GroupAsked[], named: readonly string[]) => {
    const all = await new UserGroupRepository(db).all()
    const chosen = new Set<string>()
    for (const each of named) {
      const wanted = each.trim().toLowerCase()
      const group = all.find((g) =>
        [g.key, g.alias.toLowerCase(), g.name.toLowerCase()].includes(wanted),
      )
      if (!group) throw new ApprovalRefused(ASKED_SAID.noGroup(each), 404)
      if (!listed.some((g) => g.key === group.key))
        throw new ApprovalRefused(ASKED_SAID.mayNot(group.name), 409)
      chosen.add(group.key)
    }
    return listed.map((g) => ({ ...g, chosen: chosen.has(g.key) }))
  }

  /** Ends the request a workspace waits on, on the transaction that ends it, and tells whoever asked. */
  const end = async (
    tx: Db,
    one: Workspace,
    by: { id: string; name: string },
    how: AskEnd,
  ): Promise<AskerTold | undefined> => {
    const waiting = await asks(tx).waitingOn(one.id)
    if (!waiting) return undefined
    await new WorkspaceRequestRepository(tx).finish(
      waiting.id,
      how.state,
      how.note ?? null,
      how.state === 'merged' ? how.changeKey : null,
    )
    if (normaliseUuid(by.id) === waiting.sentBy) return undefined
    const [to] = await new ApprovalNoticeRepository(tx).tell([waiting.sentBy], {
      kind: NOTICE[how.state],
      subject: { kind: 'workspace', key: one.key, name: one.name },
      workflows: [],
      reason: how.note ?? '',
      by: { key: by.id, name: by.name },
      ...(how.state === 'scheduled' ? { goLiveAt: how.at } : {}),
    })
    return to
      ? { to, workspace: { key: one.key, name: one.name }, by: by.name, end: how }
      : undefined
  }

  const mail = async (told: AskerTold | undefined): Promise<void> => {
    const { email, backOfficeUrl } = options.email() ?? {}
    if (!told || !emailReady(email)) return
    const person = await new UserRepository(db).byKey(told.to)
    if (!person?.email || person.kind === 'Api' || !person.isApproved || person.isLockedOut) return
    const words = askEndedWords(told.workspace.name, told.end)
    const note = told.end.note ? `\n\n${told.end.note}` : ''
    const link = backOfficeUrl
      ? `\n\n${backOfficeUrl}/section/content/workspaces?workspace=${told.workspace.key}`
      : ''
    await email.send({
      to: [{ email: person.email }],
      subject: words,
      text: `${words} by ${told.by}.${note}${link}`,
    })
  }

  /** Why a request is no longer the one waiting, under its row's lock; undefined where it is. */
  const still = async (tx: Db, request: Pick<WorkspaceRequest, 'id'>) =>
    (await new WorkspaceRequestRepository(tx).locked(request.id))?.state === 'waiting'
      ? undefined
      : ASKED_SAID.ended

  const waitingOf = (one: Workspace): WorkspaceRequest => {
    if (!one.asks) throw new ApprovalRefused(ASKED_SAID.none, 409)
    return one.asks
  }

  /** Told, and in it: a group its owner stopped sharing it with is asked no longer. */
  const isTold = (principal: Principal, one: Workspace): boolean =>
    one.state === 'open' &&
    one.asks !== undefined &&
    inOneOf(principal, one.asks.told) &&
    (one.changeOnly || mayUse(one, principal))

  return {
    isTold,
    end,
    mail,
    still,
    groupsFor,

    async mayAsk(principal: Principal, one: Workspace): Promise<boolean> {
      if (await whyNot(principal, one)) return false
      return !(await mayPublishAll(one, principal, await options.seen(one)))
    },

    async view(principal: Principal, one: Workspace): Promise<AskedView | undefined> {
      const { asks: request } = one
      if (!request) return undefined
      const mine = normaliseUuid(principal.id) === request.sentBy
      const may = !mine && options.mayMerge(one, principal)
      const refusals = may ? await options.refusals(one, principal, await options.seen(one)) : []
      const covered = may && (await options.covered(one))
      return {
        by: { key: request.sentBy, name: await nameOf(request.sentBy) },
        at: request.sentAt.toISOString(),
        note: request.note,
        groups: (await new UserGroupRepository(db).byKeys(request.told)).map((g) => g.name),
        publishAt: request.publishAt?.toISOString() ?? null,
        told: isTold(principal, one),
        mayWithdraw: mine && !principal.ci,
        mayPublish: may && !covered && refusals.length === 0,
        mayDecline: may && refusals.length === 0,
        refusals: covered ? [COVERED, ...refusals] : refusals,
      }
    },

    async ask(principal: Principal, one: Workspace, asked: PublishAsk): Promise<GroupAsked[]> {
      const listed = await groupsFor(principal, one)
      const groups = asked.groups ? await chosenOf(listed, asked.groups) : listed
      if (listed.length === 0) throw new ApprovalRefused(ASKED_SAID.nobody, 409)
      const chosen = groups.filter((g) => g.chosen)
      if (chosen.length === 0) throw new ApprovalRefused(ASKED_SAID.choose, 400)
      if (asked.at && asked.at.getTime() <= Date.now())
        throw new ApprovalRefused(GO_LIVE_SAID.past, 400)
      const changed = await options.changedInMain(one)
      if (changed.length > 0)
        throw new RequestRefused(GO_LIVE_SAID.cannot, 409, [`${GO_LIVE_REASONS.main(changed)}.`])
      if (asked.check) return groups
      const { user, leftOut } = await leftOutBy(principal)
      const joined = await db.transaction(async (tx) => {
        const now = await new WorkspaceGoLiveRepository(tx).locked(one.id)
        if (await asks(tx).waitingOn(one.id)) throw new ApprovalRefused(ASKED_SAID.already, 409)
        if (
          !now.open ||
          now.goLive ||
          (await new WorkspaceRequestRepository(tx).openFor(one.id)) ||
          (await new WorkspaceReleaseRepository(tx).openFor([one.id])).size > 0
        )
          throw new ApprovalRefused(GO_LIVE_SAID.meanwhile, 409)
        await asks(tx).create({
          workspaceId: one.id,
          askedBy: principal.id,
          groups: chosen.map((g) => g.key),
          note: noteAsked(asked.note),
          publishAt: asked.at ?? null,
          until: asked.until ?? null,
        })
        await new ApprovalNoticeRepository(tx).askedAgain(one.key)
        if (user && asked.groups)
          await asks(tx).leaveOut(user.id, [
            ...leftOut.filter((key) => !listed.some((g) => g.key === key)),
            ...groups.flatMap((g) => (g.chosen ? [] : [g.key])),
          ])
        // Shared with each from here on, however this ends; a change with no workspace is nobody's.
        const shared: GroupAsked[] = []
        if (!one.changeOnly)
          for (const group of chosen)
            if (await new WorkspaceRepository(tx).addGroup(one.id, group.key)) shared.push(group)
        return shared
      })
      for (const { key, name } of joined)
        await audit(principal, 'Share', one, `Shared with the group "${name}" (${key})`)
      await audit(
        principal,
        'Requested publish',
        one,
        `Requested that "${one.name}" is published, of ${chosen.map((g) => g.name).join(', ')}`,
      )
      return groups
    },

    /** Taken back; said as a request withdrawn is, with no workflow in it. */
    async withdraw(principal: Principal, one: Workspace) {
      const request = waitingOf(one)
      if (principal.ci || normaliseUuid(principal.id) !== request.sentBy)
        throw new ApprovalRefused(ASKED_SAID.notTheirs, 403)
      await db.transaction(async (tx) => {
        const ended = await still(tx, request)
        if (ended) throw new ApprovalRefused(ended, 409)
        await new WorkspaceRequestRepository(tx).finish(request.id, 'withdrawn', null)
      })
      await audit(principal, 'Withdrew publish request', one, `Withdrew "${one.name}"`)
      return {
        key: request.key,
        workspace: { key: one.key, name: one.name },
        state: 'withdrawn' as const,
        sentBy: { key: request.sentBy, name: await nameOf(request.sentBy) },
        sentAt: request.sentAt.toISOString(),
        note: request.note,
        publishAt: request.publishAt?.toISOString() ?? null,
        outcome: null,
        changeKey: null,
        workflows: [],
      }
    },

    /** Sent back by someone who may publish it, for whoever asked to go on with. */
    async sendBack(principal: Principal, one: Workspace, note: string | undefined): Promise<void> {
      const request = waitingOf(one)
      if (
        principal.ci ||
        normaliseUuid(principal.id) === request.sentBy ||
        !(await mayPublishAll(one, principal, await options.seen(one)))
      )
        throw new ApprovalRefused(ASKED_SAID.mayNotSendBack, 403)
      const said = noteAsked(note)
      const told = await db.transaction(async (tx) => {
        const ended = await still(tx, request)
        if (ended) throw new ApprovalRefused(ended, 409)
        return end(tx, one, principal, { state: 'sent-back', note: said })
      })
      await audit(principal, 'Sent back', one, `Sent back "${one.name}"${said ? `: ${said}` : ''}`)
      await mail(told)
    },

    /** The requests waiting on this person, newest first. */
    async waitingOn(principal: Principal) {
      const out = []
      for (const request of await asks().waiting()) {
        if (!inOneOf(principal, request.told) || request.sentBy === normaliseUuid(principal.id))
          continue
        const one = await new WorkspaceRepository(db).byId(request.workspaceId)
        if (!one || !isTold(principal, one)) continue
        out.push({
          request,
          workspace: one,
          item: async () => ({
            by: { key: request.sentBy, name: await nameOf(request.sentBy) },
            does: (await readHeld(db, principal, one, principal.isAdmin)).does,
          }),
        })
      }
      return out
    },
  }
}

export type PublishRequests = ReturnType<typeof createPublishRequests>
