/**
 * Story 1295: which imports left to finish have nothing to put in any more, as a later one has put
 * in all they would. docs/content-transfer.md, "Cut short".
 */

/** What of a bundle an import was let bring. */
export interface Brings {
  schema: boolean
  files: boolean
  code: boolean
}

export interface NotedImport {
  run: string
  at: string
  /** The bundle's id; missing in a note of a release before 0.118.0, as the next two are. */
  bundle?: string
  /** It replaced the whole site. */
  replace?: boolean
  brings?: Brings
}

const EVERYTHING: Brings = { schema: true, files: true, code: true }

const covers = (later: Brings, earlier: Brings): boolean =>
  (Object.keys(earlier) as Array<keyof Brings>).every((part) => later[part] || !earlier[part])

/**
 * Whether what `earlier` would still put in is in already, or has no place here, once `later` has
 * gone in: `later` replaced the whole site, or is of the same bundle and was let bring as much. Pure.
 */
export function overtakes(later: NotedImport, earlier: NotedImport): boolean {
  if (later.run === earlier.run || later.at <= earlier.at) return false
  const brought = later.brings ?? EVERYTHING
  if (later.replace) return brought.schema && brought.files
  return (
    later.bundle !== undefined &&
    later.bundle === earlier.bundle &&
    covers(brought, earlier.brings ?? EVERYTHING)
  )
}

/** Whether another noted overtakes it, so that it waits for that one rather than go over it. Pure. */
export function overtakenBy(noted: readonly NotedImport[], run: string): boolean {
  const own = noted.find((one) => one.run === run)
  return own !== undefined && noted.some((one) => overtakes(one, own))
}

/** What an import's options let it bring. Pure. */
export const bringsOf = (options: {
  withoutSchema?: boolean
  withoutFiles?: boolean
  installCode?: boolean
}): Brings => ({
  schema: !options.withoutSchema,
  files: !options.withoutFiles,
  code: Boolean(options.installCode),
})
