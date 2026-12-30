import { appendFileSync } from 'node:fs'

/**
 * A run whose log anyone can read says a seed and not its steps: the fault may lose content and not
 * be fixed yet (story 1033). The seed does the same steps on a developer's own machine.
 */
export const SEEDS_ONLY = Bun.env.CROMBOLO_SEQUENCES === 'seeds'

/** Adds the seed to the file the nightly run makes its issue from, where there is one. */
export function foundAt(kind: 'sequences' | 'stops', seed: number): void {
  const file = Bun.env.CROMBOLO_SEQUENCES_FOUND
  if (file) appendFileSync(file, `${kind} ${seed}\n`)
}
