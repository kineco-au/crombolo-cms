/**
 * The save-time step for uploaded files: a value naming a temporary upload has
 * the file placed under the media root and stores its path instead. When the
 * file is `umbracoFile`, the width, height, size and extension properties are
 * filled in, as Umbraco's `AutoFillImageProperties` does for media types.
 */
import {
  type DocumentValue,
  FILE_BODY_EDITOR_ALIAS,
  FILE_UPLOAD_MAX_BYTES,
  FILE_VALUE_EDITORS,
  type FileUpload,
  fileObjectKey,
  IMAGE_CROPPER_EDITOR_ALIAS,
  toStoredUpload,
} from '@crombolo/core'
import {
  afterCommit,
  beforehand,
  type Db,
  filesNotNeeded,
  MediaAccessRepository,
  type ValueIntake,
} from '@crombolo/data'
import type { MediaFileStore, PlacedFile } from './media-files.ts'

const AUTO_FILL = {
  file: 'umbracoFile',
  width: 'umbracoWidth',
  height: 'umbracoHeight',
  bytes: 'umbracoBytes',
  extension: 'umbracoExtension',
} as const

export class TemporaryFileMissingError extends Error {}

/** A File's upload over the limit (story 450): the sender's to fix. */
export class FileUploadTooLargeError extends TemporaryFileMissingError {}

const temporaryIdOf = (value: unknown): string | undefined => {
  const id = (value as { temporaryFileId?: unknown } | null)?.temporaryFileId
  return typeof id === 'string' && id ? id : undefined
}

/** An upload that a save's values name: a File's is kept apart from media (story 450). */
export interface UploadNamed {
  id: string
  as: 'file' | 'media'
}

/** The uploads these values name, each once however many languages it is given to. Pure. */
export function uploadsNamed(
  values: readonly DocumentValue[],
  editorOf: ReadonlyMap<string, string>,
): UploadNamed[] {
  const named = new Map<string, UploadNamed>()
  for (const { alias, value } of values) {
    const editor = editorOf.get(alias)
    const id = temporaryIdOf(value)
    if (!id || !editor) continue
    const as = editor === FILE_BODY_EDITOR_ALIAS ? 'file' : 'media'
    if (as === 'media' && !FILE_VALUE_EDITORS.has(editor)) continue
    named.set(`${as}:${id}`, { id, as })
  }
  return [...named.values()]
}

interface Placed {
  files: Map<string, FileUpload | 'missing' | { tooLarge: number }>
  media: Map<string, PlacedFile | 'missing'>
}

export function createFileIntake(db: Db, store: MediaFileStore): ValueIntake {
  /** Used up once the save it is in has committed: one refused is sent again with it (story 963). */
  const usedUp = (id: string) =>
    afterCommit(db, async () => void (await store.deleteTemporary(id).catch(() => {})))

  const placeFile = async (id: string, itemKey: string | undefined) => {
    const temporary = await store.temporary(id)
    if (!temporary || !itemKey) return 'missing' as const
    if (temporary.size > FILE_UPLOAD_MAX_BYTES) return { tooLarge: temporary.size }
    // An address of its own, as the version it is for isn't made yet: a number, by which a change
    // finds the file in what it carries, on a site of an earlier release too.
    const [high = 0, low = 0] = crypto.getRandomValues(new Uint32Array(2))
    const key = fileObjectKey(itemKey, (high % 2 ** 20) * 2 ** 32 + low, temporary.fileName)
    const placed = await store.placeAt(id, key, { keep: true })
    if (!placed) return 'missing' as const
    return {
      src: key,
      name: temporary.fileName,
      size: placed.bytes,
      contentType: placed.contentType,
    }
  }

  const placeAll = async (named: readonly UploadNamed[], itemKey?: string): Promise<Placed> => {
    const placed: Placed = { files: new Map(), media: new Map() }
    for (const { id, as } of named)
      if (as === 'file') placed.files.set(id, await placeFile(id, itemKey))
      else placed.media.set(id, (await store.place(id, { keep: true })) ?? 'missing')
    return placed
  }

  /** Those of these that nothing saved names: a save may be in though its answer was lost. */
  const unsaved = async (placed: readonly string[]): Promise<string[]> => {
    const access = new MediaAccessRepository(db)
    const out: string[] = []
    for (const src of await filesNotNeeded(db, placed))
      if (!(await access.inAnyValue(src))) out.push(src)
    return out
  }

  return async (values, propertyTypes, item) => {
    const editorOf = new Map(propertyTypes.map((p) => [p.alias, p.editorAlias]))
    const result: DocumentValue[] = [...values]
    const fills: DocumentValue[] = []
    const named = uploadsNamed(values, editorOf)
    // Story 1314: copied in the store with no transaction open, as the others wait for that.
    const all =
      named.length > 0
        ? (
            await beforehand(
              `uploads:${item?.key}:${named.map(({ id, as }) => `${as}:${id}`).join()}`,
              () => store.placed(() => placeAll(named, item?.key), unsaved),
              ({ placed }) => store.takeBack(placed, unsaved),
            )
          ).done
        : undefined
    for (const { id } of named) await usedUp(id)

    for (const [index, value] of result.entries()) {
      const editor = editorOf.get(value.alias)
      if (editor === FILE_BODY_EDITOR_ALIAS) {
        const temporaryId = temporaryIdOf(value.value)
        if (!temporaryId) continue
        const placed = all?.files.get(temporaryId)
        if (!placed || placed === 'missing')
          throw new TemporaryFileMissingError(
            'The upload has expired or does not exist; upload it again.',
          )
        if ('tooLarge' in placed)
          throw new FileUploadTooLargeError(
            `The upload is ${megabytes(placed.tooLarge)}; a File takes at most ${megabytes(FILE_UPLOAD_MAX_BYTES)}.`,
          )
        result[index] = { ...value, value: placed }
        continue
      }
      if (!editor || !FILE_VALUE_EDITORS.has(editor)) continue
      const temporaryId = temporaryIdOf(value.value)
      const placed = temporaryId ? all?.media.get(temporaryId) : undefined
      if (placed === 'missing')
        throw new TemporaryFileMissingError(
          `The upload for '${value.alias}' has expired or does not exist; upload it again.`,
        )
      let stored: unknown
      if (editor === IMAGE_CROPPER_EDITOR_ALIAS) {
        const incoming = (value.value ?? {}) as Record<string, unknown>
        const src = placed?.src ?? (typeof incoming.src === 'string' ? incoming.src : '')
        stored = src
          ? {
              src,
              crops: Array.isArray(incoming.crops) ? incoming.crops : [],
              focalPoint: incoming.focalPoint ?? null,
            }
          : null
      } else {
        stored = placed?.src ?? toStoredUpload(value.value)
      }
      result[index] = { ...value, value: stored }

      if (placed && value.alias === AUTO_FILL.file) {
        const fill = (alias: string, fact: unknown) => {
          if (editorOf.has(alias) && fact !== undefined)
            fills.push({ alias, culture: value.culture, segment: value.segment, value: fact })
        }
        fill(AUTO_FILL.width, placed.width)
        fill(AUTO_FILL.height, placed.height)
        fill(AUTO_FILL.bytes, placed.bytes)
        fill(AUTO_FILL.extension, placed.extension)
      }
    }

    // A filled-in fact replaces whatever the editor sent for it.
    const filled = new Set(fills.map((f) => `${f.alias}|${f.culture ?? ''}|${f.segment ?? ''}`))
    return [
      ...result.filter((v) => !filled.has(`${v.alias}|${v.culture ?? ''}|${v.segment ?? ''}`)),
      ...fills,
    ]
  }
}

const megabytes = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`
