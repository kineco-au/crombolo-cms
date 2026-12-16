import { html, page } from '@crombolo/crombolo/content'
import { blogPost } from '../../../../components/content-types/blogPost.type.ts'

export default page(blogPost, {
  name: {
    'en-US': 'From staging to live, one change at a time',
    'es-ES': 'De pruebas a producción, cambio a cambio',
  },
  order: 6,
  values: {
    publishDate: '2026-10-20',
    author: ['jonas-lind'],
    image: '/cli-changes.jpg',
    'en-US': {
      related: [{ path: '/home/features/from-staging-to-live', name: 'From staging to live' }],
      title: 'From staging to live, one change at a time',
      excerpt: 'Work finished on staging reaches the live site as it was made.',
      body: html`<p>A change carries its pages, media and files together, so nothing arrives half done.</p><p>If the live site changed the same page in the meantime, it stops and says so. Nobody's work is overwritten without them knowing.</p>`,
      tags: ['operations', 'workspaces'],
    },
    'es-ES': {
      related: [{ path: '/home/features/from-staging-to-live', name: 'De pruebas a producción' }],
      title: 'De pruebas a producción, cambio a cambio',
      excerpt: 'El trabajo terminado en pruebas llega al sitio publicado tal como se hizo.',
      body: html`<p>Un cambio lleva juntas sus páginas, medios y archivos, así que nada llega a medias.</p><p>Si el sitio publicado cambió la misma página mientras tanto, se detiene y lo dice. El trabajo de nadie se sobrescribe sin que lo sepa.</p>`,
      tags: ['operaciones', 'espacios de trabajo'],
    },
  },
})
