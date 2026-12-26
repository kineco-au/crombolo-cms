/**
 * Story 697: where a workspace's approvals stand, as its people read it: each covering
 * workflow's stages as its graph, with who approved each, and its items by stage with each
 * mark. docs/workspaces.md, "Where its approvals stand". Pure.
 */
import type { SchemaWorkflow } from '@crombolo/core'
import type { WorkspaceMark } from '@crombolo/data'
import type { RequestView } from './approvals.ts'
import type { LossShown } from './workspace-acceptance.ts'
import type { CoveredItem, WorkspaceCoverage } from './workspace-requests.ts'

export interface Person {
  key: string
  name: string
}

/** A stage approved, waiting now, still to come, or the one that sent it back. */
export type StageStanding = 'approved' | 'waiting' | 'to-come' | 'sent-back'

export interface StandingStage {
  alias: string
  name: string
  state: StageStanding
  /** Its place left to right in the graph: the longest run of stages before it. */
  column: number
  /** The stages its arrows run to, and those whose arrows run to it. */
  next: string[]
  after: string[]
  approvals: number
  needed: number
  approvedBy: Array<Person & { at: string }>
  /** Who sent it back from here, when and why, where it did. */
  sentBack: (Person & { at: string; note: string | null }) | null
}

/** What an item's column at a stage says: its mark, else what the stage did. */
export type CellStanding = 'accepted' | 'rejected' | 'passed' | 'not-yet' | 'to-come'

export interface StandingCell {
  stage: string
  says: CellStanding
  by: Person | null
  at: string | null
  note: string | null
}

export interface StandingItem {
  kind: CoveredItem['kind']
  key: string
  name: string
  /** The places above it, by name. */
  where: string[]
  /** One a stage, in the graph's order; none for an item under no workflow. */
  cells: StandingCell[]
}

export interface WorkflowStanding {
  key: string
  workflow: { alias: string; name: string }
  state: RequestView['state']
  /** In the graph's order: by column, then as the workflow declares them. */
  stages: StandingStage[]
  items: StandingItem[]
}

export interface WorkspaceStanding {
  workflows: WorkflowStanding[]
  uncovered: StandingItem[]
  /** Story 842: what publishing it loses, with who accepted or rejected each. */
  toAccept: LossShown[]
}

/** Each stage's column: the longest run of arrows reaching it from a first stage. Pure. */
export function stageColumns(workflow: Pick<SchemaWorkflow, 'stages'>): Map<string, number> {
  const declared = new Set(workflow.stages.map((s) => s.alias))
  const column = new Map<string, number>()
  const into = new Map<string, number>(workflow.stages.map((s) => [s.alias, 0]))
  for (const stage of workflow.stages)
    for (const next of stage.next ?? [])
      if (declared.has(next)) into.set(next, (into.get(next) ?? 0) + 1)
  const ready = workflow.stages.filter((s) => into.get(s.alias) === 0).map((s) => s.alias)
  for (const alias of ready) column.set(alias, 0)
  while (ready.length > 0) {
    const alias = ready.shift() as string
    const stage = workflow.stages.find((s) => s.alias === alias)
    for (const next of stage?.next ?? []) {
      if (!declared.has(next)) continue
      column.set(next, Math.max(column.get(next) ?? 0, (column.get(alias) ?? 0) + 1))
      const left = (into.get(next) ?? 0) - 1
      into.set(next, left)
      if (left === 0) ready.push(next)
    }
  }
  // A loop is refused on load; were one here, its stages go last rather than vanish.
  let last = Math.max(0, ...column.values())
  for (const stage of workflow.stages) if (!column.has(stage.alias)) column.set(stage.alias, ++last)
  return column
}

const stateOf = (part: RequestView, stage: RequestView['stages'][number]): StageStanding => {
  if (part.state === 'waiting')
    return stage.state === 'approved'
      ? 'approved'
      : stage.state === 'waiting'
        ? 'waiting'
        : 'to-come'
  if (stage.sentBack) return 'sent-back'
  return stage.approvedBy.length > 0 && stage.approvedBy.length >= stage.needed
    ? 'approved'
    : 'to-come'
}

/**
 * Where each part stands, its items by stage as the workspace's merge has them now, and what
 * no workflow asked covers.
 */
export function standingOf(input: {
  parts: readonly RequestView[]
  marks: readonly WorkspaceMark[]
  coverage: WorkspaceCoverage | undefined
  places: ReadonlyMap<string, string[]>
  person: (key: string) => Person
  toAccept?: LossShown[]
}): WorkspaceStanding {
  const { parts, marks, coverage, places, person } = input
  const item = (i: CoveredItem, cells: StandingCell[] = []): StandingItem => ({
    kind: i.kind,
    key: i.key,
    name: i.name,
    where: places.get(i.key) ?? [],
    cells,
  })
  const workflows = parts.map((part): WorkflowStanding => {
    const columns = stageColumns(part.workflow)
    const declared = part.workflow.stages
    const order = new Map(declared.map((s, at) => [s.alias, at]))
    const stages = part.stages
      .map((stage): StandingStage => {
        const own = declared.find((s) => s.alias === stage.alias)
        const back = stage.sentBack
          ? [...part.history]
              .reverse()
              .find((h) => h.kind === 'sent-back' && h.stage === stage.alias)
          : undefined
        return {
          alias: stage.alias,
          name: own?.name ?? stage.alias,
          state: stateOf(part, stage),
          column: columns.get(stage.alias) ?? 0,
          next: own?.next ?? [],
          after: declared.filter((s) => (s.next ?? []).includes(stage.alias)).map((s) => s.alias),
          approvals: stage.approvals,
          needed: stage.needed,
          approvedBy: stage.approvedBy.map((a) => ({ ...person(a.userKey), at: a.at })),
          sentBack: back?.userKey
            ? { ...person(back.userKey), at: back.at, note: back.comment }
            : null,
        }
      })
      .sort((a, b) => a.column - b.column || (order.get(a.alias) ?? 0) - (order.get(b.alias) ?? 0))
    const covered =
      coverage?.workflows.find((w) => w.workflow.alias === part.workflow.alias)?.items ?? []
    const items = covered.map((i) =>
      item(
        i,
        stages.map((stage): StandingCell => {
          const mark = marks
            .filter(
              (m) =>
                m.workflow === part.workflow.alias &&
                m.stage === stage.alias &&
                m.itemKind === i.kind &&
                m.itemKey === i.key,
            )
            .at(-1)
          if (mark)
            return {
              stage: stage.alias,
              says: mark.mark,
              by: person(mark.markedBy),
              at: mark.markedAt.toISOString(),
              note: mark.note,
            }
          const says: CellStanding =
            stage.state === 'approved'
              ? 'passed'
              : stage.state === 'waiting'
                ? 'not-yet'
                : 'to-come'
          return { stage: stage.alias, says, by: null, at: null, note: null }
        }),
      ),
    )
    return {
      key: part.key,
      workflow: { alias: part.workflow.alias, name: part.workflow.name },
      state: part.state,
      stages,
      items,
    }
  })
  const asked = new Set(parts.map((p) => p.workflow.alias))
  const coveredHere = new Set(
    (coverage?.workflows ?? [])
      .filter((w) => asked.has(w.workflow.alias))
      .flatMap((w) => w.items.map((i) => `${i.kind}:${i.key}`)),
  )
  const seen = new Set<string>()
  const uncovered = [
    ...(coverage?.uncovered ?? []),
    ...(coverage?.workflows ?? [])
      .filter((w) => !asked.has(w.workflow.alias))
      .flatMap((w) => w.items),
  ]
    .filter((i) => {
      const id = `${i.kind}:${i.key}`
      if (coveredHere.has(id) || seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map((i) => item(i))
  return { workflows, uncovered, toAccept: input.toAccept ?? [] }
}

/** The people a standing names, by key, to look up once. Pure. */
export const peopleOf = (parts: readonly RequestView[], marks: readonly WorkspaceMark[]) => [
  ...parts.flatMap((p) => [
    ...p.stages.flatMap((s) => s.approvedBy.map((a) => a.userKey)),
    ...p.history.flatMap((h) => (h.userKey ? [h.userKey] : [])),
  ]),
  ...marks.map((m) => m.markedBy),
]
