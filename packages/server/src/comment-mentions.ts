/**
 * Whom a comment mentions (story 869): those picked or named beside it, and those its text names
 * by an @handle. The one place that works it out, for the back office, the command line and the
 * remote protocol. docs/comments.md, "Mentions and replies".
 */
import { normaliseUuid } from '@crombolo/core'
import {
  type Db,
  eachHandle,
  giveHandles,
  handlesIn,
  handleTyped,
  isHandle,
  type Mention,
  type PageComment,
  type UserRecord,
  UserRepository,
} from '@crombolo/data'

/** Why someone can't be mentioned, said to whoever wrote the comment. */
export class MentionRefused extends Error {}

export interface MentionsAsked {
  text: string
  /** People beside the text, by key, handle, sign-in name or e-mail; undefined says nothing of them. */
  beside: readonly string[] | undefined
  /** Whoever writes it. */
  author: string
  /** What it is on, as the refusal names it. */
  on: 'this page' | 'this'
  /** The comment being changed. */
  before?: PageComment
  mayOpen(user: UserRecord): Promise<boolean>
}

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Runs `to` on the parts of `text` outside the names comments had before there were handles. */
function outsideNames(text: string, names: readonly string[], to: (part: string) => string) {
  const written = names
    .filter((name) => !isHandle(name.toLowerCase()) && text.includes(`@${name}`))
    .sort((a, b) => b.length - a.length)
    .map((name) => escaped(`@${name}`))
  if (written.length === 0) return to(text)
  return text
    .split(new RegExp(`(${written.join('|')})`))
    .map((part, at) => (at % 2 === 1 ? part : to(part)))
    .join('')
}

async function personNamed(users: UserRepository, ref: string): Promise<UserRecord | undefined> {
  if (/^[0-9a-f-]{36}$/i.test(ref)) return users.byKey(ref)
  if (ref.startsWith('@')) return users.byHandle(handleTyped(ref))
  return (
    (await users.byUserName(ref)) ??
    (await users.byEmail(ref)) ??
    (await users.byHandle(handleTyped(ref)))
  )
}

/**
 * The words to keep and whom they mention, each handle in them the person's own now; throws
 * `MentionRefused` for somebody who can't open what it is on. An @ before nobody's handle is text.
 */
export async function mentionsIn(
  db: Db,
  asked: MentionsAsked,
): Promise<{ text: string; mentions: Mention[] }> {
  const { before, on } = asked
  const me = normaliseUuid(asked.author)
  const users = new UserRepository(db)
  if (asked.text.includes('@') || asked.beside?.length) await giveHandles(db)

  const already = new Set(before?.mentions.map((m) => m.key))
  const allowed = async (user: UserRecord) =>
    already.has(user.key) || user.key === me || (await asked.mayOpen(user))

  const beside = new Map<string, UserRecord>()
  const refs =
    asked.beside ?? before?.mentions.filter((m) => m.written === null).map((m) => m.key) ?? []
  const refused: string[] = []
  for (const ref of refs) {
    const user = await personNamed(users, ref)
    if (user && user.kind !== 'Api' && (await allowed(user))) beside.set(user.key, user)
    // Said alike of nobody and of someone who can't open it, so neither is revealed.
    else if (!user?.handle || !handlesIn(asked.text).includes(user.handle))
      throw new MentionRefused(`"${ref}" can't open ${on} here, so can't be mentioned.`)
  }

  const names = [...new Set([...beside.values(), ...(before?.mentions ?? [])].map((p) => p.name))]
  const written: string[] = []
  outsideNames(asked.text, names, (part) => {
    written.push(...handlesIn(part))
    return part
  })
  const mentioned = new Set(before?.mentions.map((m) => m.handle))
  const words = new Set(
    before ? handlesIn(before.text).filter((handle) => !mentioned.has(handle)) : [],
  )
  /** Someone picked whose handle changed while the comment was being written. */
  const renamed = (handle: string) =>
    before?.mentions.find(
      (m) => m.written === handle && beside.has(m.key) && !(m.handle && written.includes(m.handle)),
    )

  const named = new Map<string, UserRecord>()
  for (const handle of new Set(written)) {
    const was = renamed(handle)
    const user = was ? beside.get(was.key) : await users.byHandle(handle)
    // What was only words in the comment before stays so, whoever has the handle since.
    if (!user || user.key === me || (words.has(handle) && !beside.has(user.key))) continue
    if (await allowed(user)) named.set(handle, user)
    else refused.push(`@${handle}`)
  }
  if (refused.length > 0)
    throw new MentionRefused(
      `${new Intl.ListFormat('en').format(refused)} can't open ${on}. Take ${refused.length > 1 ? 'them' : 'it'} out to post.`,
    )

  const byText = new Map([...named.values()].map((user) => [user.key, user.handle]))
  const text = outsideNames(asked.text, names, (part) =>
    eachHandle(part, (handle) => named.get(handle)?.handle ?? undefined),
  )
  return {
    text,
    mentions: [...new Set([...beside.keys(), ...byText.keys()])]
      .filter((key) => key !== me)
      .map((userKey) => ({ userKey, handle: byText.get(userKey) ?? null })),
  }
}
