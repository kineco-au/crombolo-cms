/**
 * Story 703: what *Publish to Main* decides (`publish-to-main.js`), with nothing of the page
 * itself. Where Main takes changes only by a merge, a page no workflow covers, which the person
 * could publish directly, is saved and published in a workspace named after it and merged into
 * Main at once; the tab stays in Main. One merge choice makes the button split: its menu is the
 * choice's options and its main click the person's default. A failed merge leaves the change in
 * its workspace and switches there, saying why.
 */

export const PUBLISH_TO_MAIN_CONDITION = 'Crombolo.Condition.Document.PublishToMain'
export const PUBLISH_TO_MAIN_ACTION = 'Crombolo.WorkspaceAction.Document.PublishToMain'
/** Umbraco's own, which the button takes the place of wherever it shows. */
export const UMBRACO_SAVE_AND_PUBLISH = 'Umb.WorkspaceAction.Document.SaveAndPublish'

export const PUBLISH_TO_MAIN_WORDS = {
  plain: 'Publish to Main',
  notPublished: (reason) => `Not published to Main: ${reason} Your change is kept here.`,
}

/**
 * The button the declared choices give: plain with none, split with one (labelled by its
 * default, its options in the menu), none with more, where the prompt asks instead. Pure.
 */
export function buttonOf(choices) {
  const declared = choices ?? []
  if (declared.length === 0)
    return { label: PUBLISH_TO_MAIN_WORDS.plain, choice: null, options: [] }
  if (declared.length > 1) return null
  const [choice] = declared
  const options = (choice.options ?? []).map((o) => ({ key: o.key, label: o.label }))
  const picked = options.find((o) => o.key === choice.default)
  return { label: picked?.label ?? PUBLISH_TO_MAIN_WORDS.plain, choice: choice.key, options }
}

/** What the merge is sent with: the option picked from the menu; the main click sends none. Pure. */
export const mergeBody = (button, option) =>
  option && button?.choice ? { choices: { [button.choice]: option } } : {}

/** Why a merge was refused, as one sentence or several. Pure. */
export function reasonOf(error) {
  const body = error?.body ?? {}
  const items = [...(body.refusals ?? []), ...(body.blockers ?? [])].filter(Boolean)
  const said = String(
    items.length > 0 ? items.join(' ') : (body.message ?? error?.message ?? ''),
  ).trim()
  return said === '' || /[.!?]$/.test(said) ? said : `${said}.`
}

/**
 * The one step: a workspace named after the page, the save and publish made there, then merged.
 * Answers `merged`, `kept` (the change waits in its workspace, switched to) or `nothing` (no
 * write was made, and the workspace is discarded).
 */
export async function publishToMain({
  page,
  option,
  button,
  open,
  inWorkspace,
  merge,
  discard,
  stay,
  moveTo,
}) {
  const opened = await open(page)
  const done = await inWorkspace(opened.key)
  if (!done.wrote) {
    await discard(opened.key).catch(() => {})
    return 'nothing'
  }
  // The save or publish was refused there, and the back office said why.
  if (done.failed) {
    await moveTo(opened.key)
    return 'kept'
  }
  try {
    await merge(opened.key, mergeBody(button, option))
  } catch (error) {
    await moveTo(opened.key, PUBLISH_TO_MAIN_WORDS.notPublished(reasonOf(error)))
    return 'kept'
  }
  await stay()
  return 'merged'
}

/**
 * The manifests for this person's button, given its condition's and actions' classes: none
 * where more than one choice is asked. Pure.
 */
export function publishToMainManifests(choices, apis) {
  const made = buttonOf(choices)
  if (!made) return []
  const inDocument = { alias: 'Umb.Condition.WorkspaceAlias', match: 'Umb.Workspace.Document' }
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
      meta: { label: made.label, look: 'primary', color: 'positive' },
      conditions: [inDocument, { alias: PUBLISH_TO_MAIN_CONDITION }],
    },
    ...made.options.map((option, at) => ({
      type: 'workspaceActionMenuItem',
      kind: 'default',
      alias: `${PUBLISH_TO_MAIN_ACTION}.${option.key}`,
      name: `Crombolo Publish To Main: ${option.label}`,
      weight: 100 - at,
      api: apis.option,
      forWorkspaceActions: PUBLISH_TO_MAIN_ACTION,
      meta: { label: option.label, option: option.key },
    })),
  ]
}
