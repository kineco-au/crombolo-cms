/**
 * Story 703: what *Publish to Main* decides (`publish-to-main.js`), with nothing of the page
 * itself. Where Main takes changes only from a workspace, a page no workflow covers, which the person
 * could publish directly, goes to Main in one step; the tab stays in Main. A failed merge leaves
 * the change in its workspace and switches there, saying why. Story 778: its menu holds
 * *Schedule publish*, *Publish with descendants* and *Unpublish*, each going to Main the same
 * way. Story 785: each is one publishing request (`publishing.ts`), which opens, writes, merges
 * and undoes what it opened.
 */

import { COVERED_SAVE_WORDS } from './covered-save-model.js'

export const PUBLISH_TO_MAIN_CONDITION = 'Crombolo.Condition.Document.PublishToMain'
export const PUBLISH_TO_MAIN_ACTION = 'Crombolo.WorkspaceAction.Document.PublishToMain'
/** Umbraco's own, which the button takes the place of wherever it shows. */
export const UMBRACO_SAVE_AND_PUBLISH = 'Umb.WorkspaceAction.Document.SaveAndPublish'

export const PUBLISH_TO_MAIN_WORDS = {
  plain: 'Publish to Main',
  notPublished: (reason) => `Not published to Main: ${reason} Your change is kept here.`,
  /** As the merge refuses a workspace a workflow covers (`COVERED`, `workspaces.ts`). */
  covered: 'A workflow covers this workspace: send it for approval.',
}

/** Why it was not published, as one sentence or several. Pure. */
export function reasonOf(reasons) {
  const said = (reasons ?? []).filter(Boolean).join(' ').trim()
  return said === '' || /[.!?]$/.test(said) ? said : `${said}.`
}

/**
 * The one request each does, from what is typed (`values`, the Management API's model of the
 * page) and what its dialog asked. What a workflow covers is kept in its workspace, never sent
 * for approval. Pure.
 *
 * @param {string | undefined} does
 * @param {{ page: string, values?: object, cultures?: string[], schedules?: object[], includeUnpublished?: boolean }} asked
 */
export function publishRequest(
  does,
  { page, values, cultures = [], schedules, includeUnpublished },
) {
  const body = {
    page: String(page),
    send: false,
    ...(cultures.length > 0 ? { cultures } : {}),
  }
  if (does === 'unpublish') return { action: 'unpublish', body }
  if (does === 'schedule') return { action: 'schedule', body: { ...body, values, schedules } }
  if (does === 'descendants')
    return {
      action: 'publish',
      body: { ...body, values, below: true, includeUnpublished: includeUnpublished === true },
    }
  return { action: 'publish', body: { ...body, values } }
}

/** The languages a set of Umbraco's variant ids names, the invariant one none. Pure. */
export const culturesOf = (variantIds) => [
  ...new Set((variantIds ?? []).map((v) => v?.culture).filter((c) => typeof c === 'string' && c)),
]

const isoOf = (at) => {
  if (!at) return null
  const date = new Date(at)
  return Number.isNaN(date.getTime()) ? null : date.toISOString()
}

/** Each language's times as the schedule dialog gives them, `{ culture, schedule }`. Pure. */
export const schedulesOf = (chosen) =>
  (chosen ?? []).map(({ culture, schedule }) => ({
    culture: culture ?? null,
    publishAt: isoOf(schedule?.publishTime),
    unpublishAt: isoOf(schedule?.unpublishTime),
  }))

/** What the Management API's answers said as they wrote, which the request's do not carry. */
export const SERVER_SAID = {
  headline: 'Content',
  saved: 'Document saved',
  scheduled: (schedules) =>
    schedules.some((s) => s.publishAt)
      ? 'Publishing scheduled'
      : schedules.some((s) => s.unpublishAt)
        ? 'Unpublishing scheduled'
        : 'Schedule cleared',
  branch: (n) => `${n} published`,
}

/** A publish its checks stopped, saved as typed in a workspace named after the page. Pure. */
export const keptRequest = ({ page, values, name }) => ({
  action: 'save-draft',
  body: { page: String(page), values, into: { name } },
})

/**
 * What follows the request's answer: `stay` in Main, `move` to the workspace that keeps the
 * change, saying why where the merge refused it or a workflow covers it, or `nothing`, saying
 * why. Pure.
 */
export function afterAnswer(answer) {
  if (answer?.outcome === 'done') return { next: 'stay' }
  if (answer?.outcome === 'needs-approval' && answer.workspace)
    return {
      next: 'move',
      to: answer.workspace.key,
      said: PUBLISH_TO_MAIN_WORDS.notPublished(PUBLISH_TO_MAIN_WORDS.covered),
    }
  const kept = answer?.keptIn?.key
  const said = reasonOf(answer?.reasons)
  if (kept)
    return {
      next: 'move',
      to: kept,
      ...(answer.stage === 'publish' ? { said: PUBLISH_TO_MAIN_WORDS.notPublished(said) } : {}),
      ...(answer.stage === 'work' && said ? { told: said } : {}),
    }
  return { next: 'nothing', ...(said ? { told: said } : {}) }
}

/** The button's manifests, given its condition's and actions' classes. Pure. */
export function publishToMainManifests(apis) {
  const inDocument = { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }
  const W = COVERED_SAVE_WORDS
  const item = (name, label, weight, does, more = {}) => ({
    type: 'workspaceActionMenuItem',
    kind: 'default',
    alias: `${PUBLISH_TO_MAIN_ACTION}:${name}`,
    name: `Crombolo Publish To Main: ${label}`,
    weight,
    api: apis.item,
    forWorkspaceActions: PUBLISH_TO_MAIN_ACTION,
    meta: { label, does },
    ...more,
  })
  return [
    {
      type: 'condition',
      alias: PUBLISH_TO_MAIN_CONDITION,
      name: 'Crombolo Publish To Main Condition',
      api: apis.condition,
    },
    {
      type: 'workspaceAction',
      kind: 'default',
      alias: PUBLISH_TO_MAIN_ACTION,
      name: 'Crombolo Publish To Main',
      overwrites: [UMBRACO_SAVE_AND_PUBLISH],
      weight: 70,
      api: apis.action,
      // Holds only its own menu: Umbraco's items, which write to Main, would show in it too.
      element: apis.element,
      meta: { label: PUBLISH_TO_MAIN_WORDS.plain, look: 'primary', color: 'positive' },
      conditions: [inDocument, { alias: PUBLISH_TO_MAIN_CONDITION }],
    },
    // The button shows only to those who may update and publish the page, which these two need.
    item('Schedule', W.schedule, 3, 'schedule'),
    item('Descendants', W.descendants, 2, 'descendants'),
    item('Unpublish', W.unpublish, 1, 'unpublish', {
      conditions: [{ alias: PUBLISH_TO_MAIN_CONDITION, match: 'unpublish' }],
    }),
  ]
}
