/**
 * Which rules for where to intercept would intercept on the live site (story 727), asked as each
 * generation's actions load. docs/actions.md, "Performed only on the live site".
 */
import {
  askInterceptRule,
  type DecisionFunction,
  interceptRuleOf,
  isInterceptableAction,
  LIVE_RULE_PLACE,
} from '@crombolo/render'

/** The words naming the config's rule in the log and the checks. */
export const SITE_RULE_WORDS = 'in crombolo.config.ts'

/** Story 727: what the checks find would intercept on the live site. */
export interface LiveInterceptions {
  /** The config's rule would. */
  config: boolean
  /** The actions, by id, whose rule (their own, else the config's) would. */
  actions: string[]
  /** One line for each, naming it. */
  warnings: string[]
}

/**
 * Asks the config's rule and each wrapped action's what they would answer on the live site,
 * as it would: no preview, workspace, key or workflows. A rule asked once, so one that
 * changes its answer is caught only for the answer it gave.
 */
export function liveInterceptions(
  siteRule: unknown,
  actions?: {
    ids: readonly string[]
    byId(id: string): unknown
    decisions: readonly DecisionFunction[]
  },
): LiveInterceptions {
  const found: LiveInterceptions = { config: false, actions: [], warnings: [] }
  const failure = (failed: string | undefined) => (failed ? ` (it ${failed})` : '')
  const site = siteRule === undefined ? undefined : askInterceptRule(siteRule, LIVE_RULE_PLACE)
  if (site?.intercepts) {
    found.config = true
    found.warnings.push(
      `interceptIn ${SITE_RULE_WORDS} would intercept on the live site${failure(site.failed)}: what it covers would not be performed there.`,
    )
  }
  const all = [
    ...(actions?.ids ?? []).map((id) => [id, actions?.byId(id)] as const),
    ...(actions?.decisions ?? []).map(({ id, run }) => [id, run] as const),
  ]
  for (const [id, action] of all) {
    if (!isInterceptableAction(action)) continue
    const own = interceptRuleOf(action)
    const asked = own !== undefined ? askInterceptRule(own, LIVE_RULE_PLACE) : site
    if (!asked?.intercepts) continue
    found.actions.push(id)
    found.warnings.push(
      own !== undefined
        ? `The action ${id} would be intercepted on the live site by its interceptIn${failure(asked.failed)}.`
        : `The action ${id} would be intercepted on the live site by interceptIn ${SITE_RULE_WORDS}.`,
    )
  }
  return found
}
