/**
 * The handle a person is mentioned by (story 869): how one is made from their name, how one is
 * read in what someone wrote, and giving one to everyone without. docs/comments.md.
 */
import { normaliseUuid } from '@crombolo/core'
import type { Db } from './database.ts'

const SHORTEST = 2
const LONGEST = 30

/** Letters that don't come apart into one of a to z and an accent. */
const SPELT: Readonly<Record<string, string>> = {
  æ: 'ae',
  œ: 'oe',
  ø: 'o',
  ß: 'ss',
  đ: 'd',
  ð: 'd',
  þ: 'th',
  ł: 'l',
  ħ: 'h',
  ı: 'i',
}

const lettersOf = (text: string) =>
  text
    .toLowerCase()
    .replace(/[æœøßđðþłħı]/g, (letter) => SPELT[letter] ?? '')
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z]/g, '')

/** A handle as someone typed it, without its @ and in small letters. */
export const handleTyped = (text: string) => text.trim().replace(/^@/, '').toLowerCase()

export const isHandle = (text: string) =>
  text.length >= SHORTEST && text.length <= LONGEST && /^[a-z]+$/.test(text)

/** The handle a person's name gives, or their sign-in name where it has too few letters. */
function handleBase(name: string, login: string): string {
  for (const from of [name, login]) {
    // An e-mail address, which stands for a name nobody gave too, without its domain.
    const letters = lettersOf(from.trim().replace(/^(\S+)@\S+$/, '$1')).slice(0, LONGEST)
    if (letters.length >= SHORTEST) return letters
  }
  return 'someone'
}

/** What follows the first of a handle: b to z, then aa, ab and so on. */
function suffix(at: number): string {
  let out = ''
  for (let n = at; n >= 0; n = Math.floor(n / 26) - 1)
    out = String.fromCharCode(97 + (n % 26)) + out
  return out
}

/** Gives handles nobody in `taken` has, adding each to it. */
export function handleGiver(taken: Set<string>): (name: string, login: string) => string {
  const next = new Map<string, number>()
  return (name, login) => {
    const base = handleBase(name, login)
    let at = next.get(base) ?? 0
    let handle: string
    do {
      const after = at === 0 ? '' : suffix(at)
      handle = base.slice(0, LONGEST - after.length) + after
      at++
    } while (taken.has(handle))
    next.set(base, at)
    taken.add(handle)
    return handle
  }
}

/** A free handle for one new account. */
export async function freeHandle(db: Db, name: string, login: string): Promise<string> {
  const rows = await db.q
    .selectFrom('user_account')
    .select('handle')
    .where('handle', 'like', `${handleBase(name, login).slice(0, LONGEST - 5)}%`)
    .execute()
  return handleGiver(new Set(rows.map((row) => String(row.handle))))(name, login)
}

/**
 * Gives a handle to everyone who signs in and has none: those there at the upgrade, and those a
 * server of a release before this one makes beside it. Answers how many.
 */
export async function giveHandles(db: Db): Promise<number> {
  const without = await db.q
    .selectFrom('user_account')
    .select(['id', 'user_name', 'login'])
    .where('handle', 'is', null)
    .where('kind', '=', 0)
    .orderBy('id')
    .execute()
  if (without.length === 0) return 0
  const held = await db.q
    .selectFrom('user_account')
    .select('handle')
    .where('handle', 'is not', null)
    .execute()
  const give = handleGiver(new Set(held.map((row) => String(row.handle))))
  const set = async (row: (typeof without)[number]): Promise<number> => {
    const handle = give(String(row.user_name), String(row.login))
    try {
      const result = await db.q
        .updateTable('user_account')
        .set({ handle })
        .where('id', '=', Number(row.id))
        .where('handle', 'is', null)
        .executeTakeFirst()
      return Number(result.numUpdatedRows)
    } catch (error) {
      // Taken since `held` was read: they have the next.
      if (await isHeld(db, handle)) return set(row)
      throw error
    }
  }
  let given = 0
  for (const row of without) given += await set(row)
  return given
}

const isHeld = async (db: Db, handle: string) =>
  (await db.q
    .selectFrom('user_account')
    .select('id')
    .where('handle', '=', handle)
    .executeTakeFirst()) !== undefined

// An @ in an e-mail address or a web address follows, or leads to, more of it.
const WRITTEN =
  /[a-z][a-z0-9+.-]*:\/\/\S+|(?<![\p{L}\p{N}_.+/%&=#@-])@([a-z]+)(?![\p{L}\p{N}_@]|[./-][\p{L}\p{N}_])/giu

/** `text` with each handle written in it replaced by what `to` answers, or left as it is. */
export function eachHandle(text: string, to: (handle: string) => string | undefined): string {
  return text.replace(WRITTEN, (written, typed: string | undefined) => {
    const handle = typed?.toLowerCase()
    if (!handle || !isHandle(handle)) return written
    const now = to(handle)
    return now === undefined ? written : `@${now}`
  })
}

/** The handles written in `text`, in small letters, each once. */
export function handlesIn(text: string): string[] {
  const found = new Set<string>()
  eachHandle(text, (handle) => {
    found.add(handle)
    return undefined
  })
  return [...found]
}

/** The words of comments, by comment, with the handles that the people mentioned have now. */
export async function wordsNow(
  db: Db,
  comments: ReadonlyArray<{ id: string; text: string }>,
): Promise<Map<string, string>> {
  const words = new Map(comments.map((comment) => [comment.id, comment.text]))
  const named = comments.filter((comment) => comment.text.includes('@')).map((c) => c.id)
  if (named.length === 0) return words
  const rows = await db.q
    .selectFrom('page_comment_told')
    .select(['comment_id', 'user_key', 'handle'])
    .where('reason', '=', 'mention')
    .where('comment_id', 'in', named)
    .where('handle', 'is not', null)
    .execute()
  if (rows.length === 0) return words
  const people = await db.q
    .selectFrom('user_account')
    .select(['key', 'handle'])
    .where('key', 'in', [...new Set(rows.map((row) => normaliseUuid(String(row.user_key))))])
    .where('handle', 'is not', null)
    .execute()
  const handles = new Map(people.map((p) => [normaliseUuid(String(p.key)), String(p.handle)]))
  const changed = new Map<string, Map<string, string>>()
  for (const row of rows) {
    const now = handles.get(normaliseUuid(String(row.user_key)))
    if (now === undefined || now === row.handle) continue
    const id = String(row.comment_id)
    const written = changed.get(id) ?? new Map<string, string>()
    written.set(String(row.handle), now)
    changed.set(id, written)
  }
  for (const [id, written] of changed)
    words.set(
      id,
      eachHandle(words.get(id) ?? '', (handle) => written.get(handle)),
    )
  return words
}

/** Writes a person's handle into what mentions them, as they leave: it is only words from then. */
export async function leaveHandle(tx: Db, userKey: string): Promise<void> {
  const person = await tx.q
    .selectFrom('user_account')
    .select('handle')
    .where('key', '=', normaliseUuid(userKey))
    .executeTakeFirst()
  const theirs = person?.handle
  if (!theirs) return
  const rows = await tx.q
    .selectFrom('page_comment as c')
    .innerJoin('page_comment_told as t', 't.comment_id', 'c.id')
    .select(['c.id', 'c.text', 't.handle as written'])
    .where('t.user_key', '=', normaliseUuid(userKey))
    .where('t.reason', '=', 'mention')
    .where('t.handle', '!=', theirs)
    .execute()
  for (const row of rows) {
    const now = (text: string) =>
      eachHandle(text, (handle) => (handle === row.written ? theirs : undefined))
    const id = String(row.id)
    const text = now(String(row.text))
    await tx.q.updateTable('page_comment').set({ text }).where('id', '=', id).execute()
    await tx.q
      .updateTable('workspace_mark')
      .set({ note: text })
      .where('comment_id', '=', id)
      .execute()
  }
}
