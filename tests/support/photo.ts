import { SYSTEM_MEDIA_TYPE_KEYS } from '@crombolo/core'
import { encodePng } from '@crombolo/server'
import { type Harness, V1 } from './harness.ts'

/** Makes an image in Main; answers its file's key. */
export async function photo(h: Harness): Promise<string> {
  const id = crypto.randomUUID()
  const form = new FormData()
  form.set('Id', id)
  const data = new Uint8Array(16).fill(200)
  const png = encodePng({ width: 2, height: 2, data }) as Uint8Array<ArrayBuffer>
  form.set('File', new File([png], 'photo.png'))
  await h.call(`${V1}/temporary-file`, { method: 'POST', body: form })
  const value = { src: '', temporaryFileId: id, crops: [], focalPoint: null }
  const made = await h.post(`${V1}/media`, {
    mediaType: { id: SYSTEM_MEDIA_TYPE_KEYS.Image },
    parent: null,
    values: [{ alias: 'umbracoFile', culture: null, segment: null, value }],
    variants: [{ culture: null, segment: null, name: 'Photo' }],
  })
  const media = await h.json<{ values: Array<{ value: { src?: string } }> }>(
    `${V1}/media/${made.headers.get('umb-generated-resource')}`,
  )
  return media.values.find((v) => v.value?.src)?.value.src?.replace('/media/', '') as string
}
