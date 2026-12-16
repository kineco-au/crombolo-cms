import type { PublishedContent } from '@crombolo/crombolo'

/** Each role's stages, in the order a reader takes them, as stored in every language. */
export const PATHS = {
  editors: ['write', 'together', 'publish', 'reach'],
  developers: ['build', 'run'],
} as const

export type Role = keyof typeof PATHS
export const ROLES = Object.keys(PATHS) as Role[]

export interface Stage {
  name: string
  features: PublishedContent[]
}

/** A role's stages with their features, each stage's in the page tree's order. */
export function pathOf(role: Role, features: PublishedContent[]): Stage[] {
  const own = features.filter((feature) => String(feature.value('role')) === role)
  return PATHS[role].map((name) => ({
    name,
    features: own.filter((feature) => String(feature.value('stage')) === name),
  }))
}

/** The features before and after one in its path, across stages. */
export function neighbours(path: Stage[], feature: PublishedContent) {
  const all = path.flatMap((stage) => stage.features)
  const at = all.findIndex((other) => other.key === feature.key)
  return at < 0 ? {} : { previous: all[at - 1], next: all[at + 1] }
}
