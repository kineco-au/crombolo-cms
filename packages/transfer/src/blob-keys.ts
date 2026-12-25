/** The media files a node's values name, and whether a bundle's list of files is its nodes' own. */
import { FILE_BODY_EDITOR_ALIAS, fileUploadOf } from '@crombolo/core'
import type { BundleProblem, ContentSet } from './model.ts'
import { MEDIA_MANIFEST } from './write.ts'

const FILE_EDITORS = new Set(['Umbraco.ImageCropper', 'Umbraco.UploadField'])

/** `/media/ab12cd34/photo.jpg` to `ab12cd34/photo.jpg`, the store's own key. */
function storeKey(src: unknown): string | undefined {
  const text = typeof src === 'string' ? src : undefined
  if (!text) return undefined
  const match = /^\/?media\/(.+)$/.exec(text)
  return match?.[1]
}

interface NamingValue {
  editor: string | null | undefined
  culture?: string | null
  value: unknown
}

/** The store keys these values name: an upload's, a cropper's, or a File's body. */
export const blobKeysNamed = (values: readonly NamingValue[]): string[] =>
  blobsNamed(values).map(({ key }) => key)

/** The store keys these values name, each with the language its value is for. */
export function blobsNamed(
  values: readonly NamingValue[],
): Array<{ key: string; culture: string | null }> {
  const found: Array<{ key: string; culture: string | null }> = []
  for (const { editor, culture = null, value } of values) {
    // Story 450: a File's upload, under `files/`, travels as a media file does.
    if (editor === FILE_BODY_EDITOR_ALIAS) {
      const upload = fileUploadOf(value)
      if (upload) found.push({ key: upload.src, culture })
      continue
    }
    if (!editor || !FILE_EDITORS.has(editor)) continue
    const src =
      typeof value === 'string'
        ? value
        : typeof value === 'object' && value !== null
          ? (value as Record<string, unknown>).src
          : undefined
    const key = storeKey(src)
    if (key) found.push({ key, culture })
  }
  return found
}

/**
 * Story 490: each media file a bundle lists belongs to a node it carries, whose values name
 * it. While the values are sealed or left out, only the node is checked.
 */
export function mediaOwnershipProblems(set: ContentSet): BundleProblem[] {
  const problems: BundleProblem[] = []
  const nodes = new Map(set.nodes.map((node) => [node.key.toLowerCase(), node]))
  const readable = !set.sealed && set.manifest.content === undefined
  for (const blob of set.manifest.blobs) {
    const node = nodes.get(blob.node.toLowerCase())
    if (!node) {
      problems.push({
        file: MEDIA_MANIFEST,
        message: `${blob.key} belongs to no item this bundle carries`,
      })
      continue
    }
    if (!readable) continue
    const named = blobKeysNamed(
      [...node.values, ...(node.live?.values ?? [])].map((v) => ({
        editor: v.editor,
        value: v.value,
      })),
    )
    if (!named.includes(blob.key))
      problems.push({
        file: MEDIA_MANIFEST,
        message: `${blob.key} is listed for "${node.key}", which does not name it`,
      })
  }
  return problems
}
