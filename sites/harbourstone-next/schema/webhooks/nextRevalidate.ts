import { webhook } from '@crombolo/crombolo/schema'

export const nextRevalidate = webhook({
  name: 'Next.js front end',
  description: "Clears the Next.js app's cache for a changed page and its ancestors.",
  url: 'http://localhost:3000/api/crombolo/revalidate',
  events: [
    'Crombolo.ContentPublish',
    'Crombolo.ContentUnpublish',
    'Crombolo.ContentDelete',
    'Crombolo.ContentMovedToRecycleBin',
    'Crombolo.ContentMoved',
    'Crombolo.ContentSorted',
  ],
  payload: 'crombolo',
  headers: { 'X-Crombolo-Secret': 'env:CROMBOLO_REVALIDATE_SECRET' },
})
