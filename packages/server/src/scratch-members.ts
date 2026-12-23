/**
 * A member only the visit's scratch store has, signed in for that visit alone (story 733). The
 * session is a row of the store, so nothing in the browser names it: it is found by the visit's
 * own signed cookie, off the live site, and ends with the store. Their reset links are the
 * store's too, and the e-mail carrying one is kept to be seen, never sent.
 * docs/actions.md, "Following a journey".
 */
import {
  antiforgeryToken,
  generateToken,
  hashPassword,
  hashToken,
  passwordConfigJson,
  verifyAntiforgery,
  verifyPassword,
} from '@crombolo/auth'
import {
  type Db,
  dropScratchRecord,
  keepScratchRecord,
  type ScratchPlace,
  scratchMemberBy,
  scratchRecord,
  scratchRecords,
} from '@crombolo/data'
import { type RequestMember, recordIntercepted } from '@crombolo/render'
import type { MemberEmail } from './config.ts'
import type { EmailAddress } from './email.ts'
import type { MemberSession } from './member-auth.ts'
import { hmac } from './preview-tokens.ts'
import type { Scratch } from './scratch.ts'
import { SCRATCH_MEMBER_WORDS, type ScratchMember } from './site-members.ts'

/** What an intercepted e-mail is listed as. */
export const SCRATCH_EMAIL_WORDS = 'Send an email'

/** Who an intercepted e-mail is from: the site's sender, else the site by its name. Pure. */
export const senderWords = (sender: EmailAddress | undefined, siteName: string): string =>
  sender ? (sender.name ? `${sender.name} <${sender.email}>` : sender.email) : siteName

/** An e-mail as the store holds it. */
export interface HeldEmail {
  from: string
  to: string
  subject: string
  html?: string
  text?: string
  /** Those it was sent for, which it goes with where they are real (story 764). */
  entries?: string[]
}

/** The one session a visit has in a workspace, or in Main's preview. */
const SESSION = 'member'

interface HeldSession {
  id: string
  member: string
  stamp: string
}

interface HeldToken {
  member: string
  expires: number
}

export interface ScratchMembersDeps {
  db: Db
  visits: Pick<Scratch, 'visiting'>
  secret: string
  siteName: string
  /** Which properties a member type lets its members see of themselves. */
  viewable(typeKey: string): Promise<ReadonlySet<string>>
  /** Whether the live site has a member with this e-mail address, who is then the one meant. */
  liveEmail(email: string): Promise<boolean>
  /** The site's sender, where its e-mail says who that is. */
  from(): EmailAddress | undefined
  resetMail(
    member: { key: string; name: string; email: string; username: string },
    token: string,
    origin: string,
  ): Promise<MemberEmail>
  resetHours: number
}

export type ScratchMembers = ReturnType<typeof createScratchMembers>

export function createScratchMembers(deps: ScratchMembersDeps) {
  const { db } = deps
  const secret = hmac(deps.secret, 'crombolo/scratch-antiforgery')

  /** Someone only the store has; a live member the visit changed signs in as they always do. */
  const usable = (held: ScratchMember | undefined): held is ScratchMember =>
    held?.made === true && !held.deleted && held.approved
  const memberOf = async (place: ScratchPlace, key: string) => {
    const held = (await scratchRecord<ScratchMember>(db, place, 'member', key))?.data
    return usable(held) ? held : undefined
  }
  const memberBy = async (place: ScratchPlace, field: 'email' | 'username', value: string) => {
    const found = value ? await scratchMemberBy<ScratchMember>(db, place, field, value) : undefined
    return found && usable(found.data) ? { key: found.key, held: found.data } : undefined
  }
  const asMember = async (key: string, held: ScratchMember): Promise<RequestMember> => {
    const seen = await deps.viewable(held.typeKey)
    return {
      key,
      name: held.name,
      username: held.username,
      email: held.email,
      roles: held.groups,
      properties: Object.fromEntries(
        held.values
          .filter((v) => seen.has(v.alias) && !v.culture && !v.segment && !v.environment)
          .map((v) => [v.alias, v.value]),
      ),
    }
  }

  const keepEmail = async (place: ScratchPlace, to: string, mail: MemberEmail) => {
    const from = senderWords(deps.from(), deps.siteName)
    const id = crypto.randomUUID()
    const held: HeldEmail = { from, to, ...mail }
    await keepScratchRecord(db, place, { kind: 'email', key: id, data: held })
    recordIntercepted({
      does: SCRATCH_EMAIL_WORDS,
      shows: `To ${to}, ${mail.subject}`,
      email: { id, from, to, subject: mail.subject },
    })
  }

  return {
    /** The store's member signed in for the visit being answered; undefined on the live site. */
    async session(): Promise<MemberSession | undefined> {
      const place = deps.visits.visiting()
      if (!place) return undefined
      const session = (await scratchRecord<HeldSession>(db, place, 'session', SESSION))?.data
      const held = session && (await memberOf(place, session.member))
      // As a live session: a password set since it began ends it.
      if (!session || !held || (held.stamp ?? '') !== session.stamp) return undefined
      const ticket = { id: session.member, stamp: session.id, expires: 0 }
      return {
        member: await asMember(session.member, held),
        antiforgery: await antiforgeryToken(secret, ticket),
        verify: (token) => verifyAntiforgery(secret, ticket, token),
      }
    },

    /** Signs in the store's member with this name and password; undefined when it has none. */
    async signIn(username: string, password: string): Promise<RequestMember | undefined> {
      const place = deps.visits.visiting()
      const found = place && (await memberBy(place, 'username', username))
      if (!place || !found?.held.password) return undefined
      const { hash, config } = found.held.password
      if (!(await verifyPassword(password, hash, { passwordConfig: config, forMember: true })))
        return undefined
      const session: HeldSession = {
        id: crypto.randomUUID(),
        member: found.key,
        stamp: found.held.stamp ?? '',
      }
      await keepScratchRecord(db, place, { kind: 'session', key: SESSION, data: session })
      return asMember(found.key, found.held)
    },

    async signOut(): Promise<void> {
      const place = deps.visits.visiting()
      if (place) await dropScratchRecord(db, place, 'session', SESSION)
    },

    /** Keeps the reset e-mail of the store's member with this address; false when it has none. */
    async forgot(email: string, origin: string): Promise<boolean> {
      const place = deps.visits.visiting()
      const found = place && (await memberBy(place, 'email', email))
      if (!place || !found || (await deps.liveEmail(email))) return false
      const { name, username, email: address } = found.held
      const token = generateToken(32)
      const held: HeldToken = {
        member: found.key,
        expires: Date.now() + deps.resetHours * 60 * 60 * 1000,
      }
      await keepScratchRecord(db, place, { kind: 'token', key: hashToken(token), data: held })
      await keepEmail(
        place,
        address,
        await deps.resetMail({ key: found.key, name, username, email: address }, token, origin),
      )
      return true
    },

    /** Sets the password a link of the store's was sent for, once; false for any other token. */
    async reset(token: string, password: string): Promise<boolean> {
      const place = deps.visits.visiting()
      if (!place) return false
      const key = hashToken(token)
      const sent = (await scratchRecord<HeldToken>(db, place, 'token', key))?.data
      if (!sent || !(await dropScratchRecord(db, place, 'token', key))) return false
      const held = sent.expires > Date.now() ? await memberOf(place, sent.member) : undefined
      if (!held) return false
      const next: ScratchMember = {
        ...held,
        password: { hash: await hashPassword(password), config: passwordConfigJson() },
        stamp: crypto.randomUUID(),
      }
      await keepScratchRecord(db, place, {
        kind: 'member',
        key: sent.member,
        email: next.email,
        username: next.username,
        data: next,
      })
      // As a live member's is: every other link sent to them goes too.
      for (const other of await scratchRecords<HeldToken>(db, place, 'token'))
        if (other.data.member === sent.member)
          await dropScratchRecord(db, place, 'token', other.key)
      recordIntercepted({ does: SCRATCH_MEMBER_WORDS.update, shows: next.email })
      return true
    },
  }
}
