/**
 * Story 788: what the screens that show a workspace's time share: its tag, its time taken off, and
 * what a refusal says. Where it is published or given one is `workspace-scheduling.js`.
 */
import { html, nothing } from '@umbraco-cms/backoffice/external/lit'
import { workspacesApi } from './workspace-client.js'
import { goLiveTag } from './workspace-go-live-model.js'
import { readMarks } from './workspace-marks.js'
import { refusalOf } from './workspace-request-model.js'
import { workspacesChanged } from './workspaces-state.js'

/** What went wrong, in words, with each thing in the way. */
export const inWords = (error) => {
  const { says, items } = refusalOf(error)
  return new Error(
    [...new Set([says, ...items, ...(error.body?.refusals ?? [])])].filter(Boolean).join(' '),
  )
}

export async function unschedule(workspace) {
  await workspacesApi.unschedule(workspace.key).catch((error) => {
    throw inWords(error)
  })
  workspacesChanged()
  readMarks()
}

/** Its tag, on its screen and in the lists. */
export const goLiveTagged = (goLive) => stateTagged(goLiveTag(goLive))

export const stateTagged = (tag) =>
  tag
    ? html`<span
        style=${`padding:3px 12px;border-radius:999px;font-size:13px;font-weight:700;white-space:nowrap;background:${tag.background};color:${tag.color}`}
        >${tag.says}</span
      >`
    : nothing
