/** What an extension may carry and a site never takes of it (story 1372). Pure. */
import type { BundleManifest } from './model.ts'

/** Whether a file is a user group or the languages, whatever the casing of its path. */
export const extensionLeavesOut = (path: string): boolean =>
  /^schema\/(user-groups\/|languages\.ts$)/i.test(path)

/** What a manifest says it carries, without those. */
export function withoutLeftOut(
  carries: NonNullable<BundleManifest['carries']>,
): NonNullable<BundleManifest['carries']> {
  const schema = (carries.schema ?? []).filter((path) => !extensionLeavesOut(path))
  const { schema: _, ...rest } = carries
  return schema.length > 0 ? { ...rest, schema } : rest
}
