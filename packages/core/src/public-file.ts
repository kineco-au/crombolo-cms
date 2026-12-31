/**
 * A public file as a workspace, a change or an undo holds it (story 1221): one line naming its
 * bytes, which are kept apart. docs/workspaces.md, "Public files".
 */
export const PUBLIC_FILES = 'public/'

export interface PublicBytes {
  sha256: string
  size: number
}

export const isPublicFileKey = (key: string): boolean => key.startsWith(PUBLIC_FILES)

export const publicLine = ({ sha256, size }: PublicBytes): string =>
  `public file sha256:${sha256} ${size} bytes\n`

const LINE = /^public file sha256:([0-9a-f]{64}) (0|[1-9]\d{0,15}) bytes\n$/

/** The bytes a line names, or undefined where the text is no such line. */
export function readPublicLine(text: string): PublicBytes | undefined {
  const [, sha256, size] = LINE.exec(text) ?? []
  return sha256 && size ? { sha256, size: Number(size) } : undefined
}

/** Whether this text of a file stands for bytes: a public file's, or one of the site's code that isn't text (story 1259). */
export const heldAsBytes = (key: string, text: string | null | undefined): boolean =>
  isPublicFileKey(key) ||
  (key.startsWith('site/') && typeof text === 'string' && readPublicLine(text) !== undefined)
