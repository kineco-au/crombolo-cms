/** What an extension may carry and a site never takes of it (story 1372). Pure. */
import type { BundleManifest } from './model.ts'

/** Whether a file is a user group, the languages or an approval workflow, whatever the casing of its path.
 * A type may be kept in any folder, so one among the workflows is still a type. */
export const extensionLeavesOut = (path: string): boolean =>
  /^(schema\/(user-groups\/|languages\.ts$)|components\/workflows\/(?!.*\.type\.ts$))/i.test(path)

/** What a manifest says it carries, without those. */
export function withoutLeftOut(
  carries: NonNullable<BundleManifest['carries']>,
): NonNullable<BundleManifest['carries']> {
  const kept = Object.entries(carries).map(
    ([section, paths]) => [section, paths.filter((path) => !extensionLeavesOut(path))] as const,
  )
  return Object.fromEntries(kept.filter(([, paths]) => paths.length > 0))
}
