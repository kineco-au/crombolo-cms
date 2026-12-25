import type { ServerAction } from '@crombolo/common'
import { type DecisionFunction, type GenerationActions, loadActions } from '@crombolo/render'
import { liveInterceptions } from './live-interceptions.ts'

/** The site's actions, by id and by function: the current generation's (story 644). */
export interface ActionRegistry {
  ids: readonly string[]
  /** The id a function answers at, or undefined for one that is no action of this generation. */
  idOf(action: unknown): string | undefined
  byId(id: string): ServerAction | undefined
  /** What runs on a decision, which is no action (story 745). */
  decisions: readonly DecisionFunction[]
}

/**
 * Each generation's actions (story 644), loaded as its views are taken: a
 * generation whose actions cannot serve is refused, and a retired one's modules
 * are given the chance to stop what they started.
 */
export function actionGenerations(options: {
  warn: (message: string) => void
  error: (message: string) => void
  /** Story 727: the config's rule for where to intercept, asked with each action's. */
  siteRule?: unknown
}) {
  const byDir = new Map<string, GenerationActions>()
  const warned = new Set<string>()
  return {
    /** The views snapshot's check: what stops this generation's actions serving. */
    async check(generation: { dir: string }): Promise<string[]> {
      // One returned to was checked as it was first taken.
      if (byDir.has(generation.dir)) return []
      const loaded = await loadActions(generation.dir)
      for (const warning of loaded.warnings)
        if (!warned.has(warning)) {
          warned.add(warning)
          options.warn(warning)
        }
      if (loaded.problems.length > 0) return loaded.problems
      // Story 727: asked again with each generation, as what an action is told may have changed.
      for (const warning of liveInterceptions(options.siteRule, loaded).warnings)
        options.warn(warning)
      byDir.set(generation.dir, loaded)
      return []
    },
    /** The actions of the generation in this directory. */
    of(dir: string | undefined): ActionRegistry | undefined {
      return dir === undefined ? undefined : byDir.get(dir)
    },
    /** Calls `dispose()` of each module of a generation no longer served. */
    async retire(dir: string): Promise<void> {
      await byDir.get(dir)?.dispose(options.error)
    },
  }
}

export type ActionGenerations = ReturnType<typeof actionGenerations>
