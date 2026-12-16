import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Next.js front ends', 'es-ES': 'Sitios con Next.js' },
  order: 14,
  values: {
    role: ['developers'],
    stage: ['build'],
    image: '/next-preview.jpg',
    'en-US': {
      title: 'Next.js front ends',
      summary: 'Build the site in Next.js, and edit it in Crombolo.',
      body: html`<p>Start with a template that is already connected. Editors preview drafts on the real site, a published page shows up without a rebuild, and members sign in as usual.</p>`,
    },
    'es-ES': {
      title: 'Sitios con Next.js',
      summary: 'Crea el sitio con Next.js y edítalo en Crombolo.',
      body: html`<p>Empieza con una plantilla ya conectada. Los editores ven los borradores en el sitio real, una página publicada aparece sin volver a compilar y los miembros inician sesión como siempre.</p>`,
    },
  },
})
