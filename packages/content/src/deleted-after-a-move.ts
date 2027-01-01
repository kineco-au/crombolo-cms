/**
 * Story 1302: what is asked where a workspace deletes an item that Main has moved since. docs/places.md, row M8.
 */
import type { WorkspacePending } from '@crombolo/data'
import type { InMain, MergeFinding, MergeNote } from './workspace-merge.ts'

/** Where Main has an item now: what it is in, or null at the top level. */
export type MovedTo = { key: string; name: string } | null

/** Whether Main has moved an item since a workspace deleted it there. One in the bin then or now was not. Pure. */
export const movedSinceDeleted = (
  { kind, baseParentId, folder }: Pick<WorkspacePending, 'kind' | 'baseParentId' | 'folder'>,
  now: Pick<InMain, 'parentId'> & { trashed: boolean },
  bins: readonly number[],
): boolean =>
  (kind === 'trash' || kind === 'delete') &&
  !folder &&
  !now.trashed &&
  baseParentId !== null &&
  !bins.includes(baseParentId) &&
  now.parentId !== baseParentId

const whereTo = (to: MovedTo | undefined): string =>
  to === undefined ? 'elsewhere' : to === null ? 'to the top level' : `to "${to.name}"`

/** The question, as a heading; `to` is absent for whoever may not open what it is in now. Pure. */
export const movedTitle = (name: string, to?: MovedTo): string =>
  `${name} was moved ${whereTo(to).replaceAll('"', '')}. Delete it anyway?`

/** How to answer no: what was done to the item in the workspace is undone. */
export const KEEP_IT_THERE = 'To keep it there, undo its deletion in the workspace.'

/** The question in a sentence, with what goes along and how to answer no. Pure. */
export const movedWords = (
  { name, kind }: Pick<WorkspacePending, 'name' | 'kind'>,
  along: string,
  to?: MovedTo,
): string =>
  `"${name}" was moved ${whereTo(to)} in Main since. Delete it anyway? It ${kind === 'trash' ? 'goes to the recycle bin' : 'is deleted'} from there${along}. ${KEEP_IT_THERE}`

/** The same of one renamed, to whoever may not open it. Pure. */
export const folderRenamedWords = (was: string): string =>
  `The folder "${was}" has another name now.`

/** What is said of a Library folder that goes under another name, or from another place, than it was to. Pure. */
export function folderGoesWords(
  was: string,
  now: { name?: string; movedTo?: MovedTo | undefined; moved: boolean },
): string | undefined {
  const said = [
    ...(now.name === undefined || now.name === was ? [] : [`is now called "${now.name}"`]),
    ...(now.moved ? [`was moved ${whereTo(now.movedTo).replaceAll('"', '')}`] : []),
  ]
  return said.length > 0 ? `The folder "${was}" ${said.join(', and ')}.` : undefined
}

/** A note of a folder as one person reads it: its name now and its place, where they may open them, and that it goes. */
export async function folderNoteTold(
  note: MergeNote,
  { in: parent, named, unnamed, goes }: NonNullable<MergeNote['folder']>,
  mayOpen: (key: string) => Promise<boolean>,
  done = false,
): Promise<MergeNote> {
  const whole = (says: string) =>
    goes ? `${says} ${done ? 'It was deleted.' : 'It will still be deleted.'}` : says
  if (note.key === null || !(await mayOpen(note.key)))
    return { key: null, name: note.name, says: whole(unnamed) }
  return {
    ...note,
    says: whole(parent === null || (await mayOpen(parent)) ? named : note.says),
  }
}

/** Findings as one person reads them: where an item went, named where they may open that. */
export async function movesTold(
  findings: readonly MergeFinding[],
  mayOpen: (key: string) => Promise<boolean>,
): Promise<MergeFinding[]> {
  const out: MergeFinding[] = []
  for (const { movedTo, ...finding } of findings)
    out.push(
      movedTo && (await mayOpen(movedTo.key))
        ? { ...finding, says: movedTo.says, title: movedTo.title }
        : finding,
    )
  return out
}
