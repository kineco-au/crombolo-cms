/** How a file's path is written in anything that travels: a bundle, a change, a media key. */

/**
 * Whether a path names one place and no other (stories 481, 483): parts joined by `/`,
 * none empty, `.` or `..`, with no backslash or NUL. A path written any other way can be
 * read as one thing and written as another, so it is refused, never tidied.
 */
export function isPlainFilePath(path: unknown): path is string {
  if (typeof path !== 'string' || path.length === 0 || /[\\\0]/.test(path)) return false
  return path.split('/').every((part) => part !== '' && part !== '.' && part !== '..')
}
