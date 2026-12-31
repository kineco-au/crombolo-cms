/**
 * Story 679: one item a workspace changed brought up to Main's. What differs between
 * Main's and the workspace's copy (the Changes view's cards), and what both changed (the
 * clashes the update view asks about): a page by field, a file by block of lines. Pure.
 * docs/workspaces.md.
 */
import { heldAsBytes, isPublicFileKey, readPublicLine, sameValue, threeWay } from '@crombolo/core'
import { type MergeField, shownAs } from '@crombolo/data'
import { diff3Merge, diffIndices } from 'node-diff3'
import { inWords } from './upload-limit.ts'

/** One field or block of lines, as Main has it and as the workspace does. */
export interface UpdateCard {
  /** The field (`alias|culture|segment`, `@name`) or `lines:<n>` for a file's nth clash. */
  id: string
  /** As a person reads it: "Title", "Lines 3 to 4". */
  field: string
  theirs: string
  mine: string
  /** Names what both sides are, for an answer to carry (story 971). */
  against?: string
}

/** How a clash is answered: one side, or a text written for it (a file's only). */
export type UpdateAnswer = 'mine' | 'theirs' | { text: string }

/** "Line 9", or "Lines 3 to 4", counted from 1. */
export const linesLabel = (from: number, count: number): string =>
  count <= 1 ? `Line ${from}` : `Lines ${from} to ${from + count - 1}`

const lines = (text: string | null): string[] => (text === null ? [] : text.split('\n'))

/** A value as text, to show: strings as they are, rich text by its markup, the rest as JSON. */
export function shownValue(value: unknown): string {
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  if (typeof value === 'number' || typeof value === 'boolean') return String(value)
  if (typeof value === 'object' && typeof (value as { markup?: unknown }).markup === 'string')
    return (value as { markup: string }).markup
  return JSON.stringify(value, null, 2)
}

/**
 * A page's field as a person reads it: "Name", "Template", "Who may see it", or the
 * property's name, with its language and segment where it has them.
 */
export function fieldLabel(field: string, names: ReadonlyMap<string, string> = new Map()): string {
  if (field === '@name') return 'Name'
  if (field === '@template') return 'Template'
  if (field === '@access') return 'Who may see it'
  if (field.startsWith('@name:')) return `Name (${field.slice(6)})`
  const [alias = field, culture, segment] = field.split('|')
  const where = [culture, segment].filter(Boolean).join(', ')
  const name = names.get(alias) ?? alias
  return where ? `${name} (${where})` : name
}

/** Main's and the workspace's value of each field that differs, for the Changes view. */
export function pageCards(
  fields: readonly MergeField[],
  names?: ReadonlyMap<string, string>,
): UpdateCard[] {
  return fields
    .filter((f) => !sameValue(f.mine, f.theirs ?? null))
    .map((f) => ({
      id: f.field,
      field: fieldLabel(f.field, names),
      theirs: shownValue(f.theirs),
      mine: shownValue(f.mine),
    }))
}

/** The fields both Main and the workspace changed, apart, since its copy began. */
export function pageClashes(
  fields: readonly MergeField[],
  names?: ReadonlyMap<string, string>,
): UpdateCard[] {
  return fields
    .filter((f) => f.base !== undefined && threeWay(f.mine, f.theirs, { value: f.base }) === 'ask')
    .map((f) => ({
      id: f.field,
      field: fieldLabel(f.field, names),
      theirs: shownValue(f.theirs),
      mine: shownValue(f.mine),
      against: shownAs(f.mine, f.theirs),
    }))
}

/** Each block of lines where Main's text and the workspace's differ, numbered as the workspace's. */
export function fileCards(theirs: string | null, mine: string | null): UpdateCard[] {
  if (theirs === mine) return []
  const a = lines(theirs)
  const b = lines(mine)
  return diffIndices(a, b).map((hunk, at) => {
    const [, theirCount] = hunk.buffer1
    const [mineFrom, mineCount] = hunk.buffer2
    const [theirFrom] = hunk.buffer1
    return {
      id: `lines:${at}`,
      field:
        mineCount > 0 ? linesLabel(mineFrom + 1, mineCount) : linesLabel(theirFrom + 1, theirCount),
      theirs: a.slice(theirFrom, theirFrom + theirCount).join('\n'),
      mine: b.slice(mineFrom, mineFrom + mineCount).join('\n'),
    }
  })
}

const publicWords = (text: string): string => {
  const bytes = readPublicLine(`${text.trimEnd()}\n`)
  if (bytes) return `${inWords(bytes.size)} (${bytes.sha256.slice(0, 8)})`
  return text.trim() === '' ? 'No file' : 'A text file'
}

/** A file's cards as they are shown: a public file by its size, with enough to tell two apart. */
export const shownCards = (path: string, cards: readonly UpdateCard[]): UpdateCard[] =>
  isPublicFileKey(path) ||
  cards.some(({ theirs, mine }) =>
    [theirs, mine].some((text) => heldAsBytes(path, `${text.trimEnd()}\n`)),
  )
    ? cards.map((card) => ({
        ...card,
        field: 'File',
        theirs: publicWords(card.theirs),
        mine: publicWords(card.mine),
      }))
    : [...cards]

type Region = ReturnType<typeof diff3Merge<string>>[number]

/** Whether a file is answered whole: a side is not there or is held as bytes, or `whole` asks for it. */
const isWhole = (base: string | null, mine: string | null, theirs: string | null, whole: boolean) =>
  whole || [base, mine, theirs].some((text) => text === null || readPublicLine(text) !== undefined)

/**
 * Three ways by line. `whole` makes the file one clash: a side not there, or a file whose
 * lines merge but which *Update from Main* would not take as merged (a type, a definition).
 */
function regionsOf(
  base: string | null,
  mine: string | null,
  theirs: string | null,
  whole: boolean,
): Region[] {
  if (isWhole(base, mine, theirs, whole))
    return [
      {
        conflict: {
          a: lines(mine),
          aIndex: 0,
          o: lines(base),
          oIndex: 0,
          b: lines(theirs),
          bIndex: 0,
        },
      },
    ]
  return diff3Merge(lines(mine), lines(base ?? ''), lines(theirs), { excludeFalseConflicts: true })
}

/** The blocks of lines both changed apart, headed by where they are in the workspace's text. */
export function fileClashes(
  base: string | null,
  mine: string | null,
  theirs: string | null,
  whole = false,
): UpdateCard[] {
  const out: UpdateCard[] = []
  for (const region of regionsOf(base, mine, theirs, whole)) {
    const clash = region.conflict
    if (!clash) continue
    out.push({
      id: `lines:${out.length}`,
      field:
        clash.a.length > 0
          ? linesLabel(clash.aIndex + 1, clash.a.length)
          : linesLabel(clash.bIndex + 1, clash.b.length),
      theirs: clash.b.join('\n'),
      mine: clash.a.join('\n'),
      against: shownAs(clash.a, clash.b),
    })
  }
  return out
}

/**
 * The file with Main's changes in and each clash answered: the workspace's lines, Main's,
 * or a text written for them. A whole-file clash kept as a side not there is null.
 */
export function fileAnswered(
  base: string | null,
  mine: string | null,
  theirs: string | null,
  answers: Readonly<Record<string, UpdateAnswer>>,
  whole = false,
): string | null {
  const out: string[] = []
  let at = 0
  const one = isWhole(base, mine, theirs, whole)
  for (const region of regionsOf(base, mine, theirs, whole)) {
    if (region.ok) {
      out.push(...region.ok)
      continue
    }
    const clash = region.conflict
    if (!clash) continue
    const answer = answers[`lines:${at++}`] ?? 'mine'
    if (one && typeof answer === 'string') return answer === 'mine' ? mine : theirs
    out.push(
      ...(typeof answer === 'object'
        ? answer.text.split('\n')
        : answer === 'mine'
          ? clash.a
          : clash.b),
    )
  }
  return out.join('\n')
}

/** The answers a request carries, by clash: `mine`, `theirs`, or `{ text }` where text is let. */
export function answersOf(asked: unknown, texts: boolean): Record<string, UpdateAnswer> {
  const out: Record<string, UpdateAnswer> = {}
  if (!asked || typeof asked !== 'object') return out
  for (const [id, answer] of Object.entries(asked as Record<string, unknown>))
    if (answer === 'mine' || answer === 'theirs') out[id] = answer
    else if (
      texts &&
      answer &&
      typeof answer === 'object' &&
      typeof (answer as { text?: unknown }).text === 'string'
    )
      out[id] = { text: (answer as { text: string }).text }
  return out
}
