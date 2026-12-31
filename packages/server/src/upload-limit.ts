/** The largest that is taken from another site or a client, and how it is said (story 1221). Pure. */

export const LIMIT_SETTING = 'CROMBOLO_REMOTE_MAX_UPLOAD_GB'

/** A size as a person reads it. */
export const inWords = (bytes: number) =>
  bytes >= 1024 ** 3
    ? `${Number((bytes / 1024 ** 3).toFixed(2))} GB`
    : bytes >= 1024 ** 2
      ? `${Number((bytes / 1024 ** 2).toFixed(1))} MB`
      : bytes >= 1024
        ? `${Number((bytes / 1024).toFixed(1))} KB`
        : `${bytes} bytes`

export const takesUpTo = (limit: number): string =>
  `This site takes up to ${inWords(limit)} (${LIMIT_SETTING}).`

/** Why public files are more than this site takes, one or all of them together, or undefined. */
export function publicTooLarge(
  files: ReadonlyArray<{ path: string; size: number }>,
  limit: number,
): string | undefined {
  const one = files.find(({ size }) => size > limit)
  if (one) return `${one.path} is ${inWords(one.size)}. ${takesUpTo(limit)}`
  const all = files.reduce((sum, { size }) => sum + size, 0)
  return all > limit
    ? `Its ${files.length} public files are ${inWords(all)} together. ${takesUpTo(limit)}`
    : undefined
}
