import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Content for apps', 'es-ES': 'Contenido para aplicaciones' },
  order: 15,
  values: {
    role: ['developers'],
    stage: ['build'],
    image: '/content-for-apps.jpg',
    'en-US': {
      title: 'Content for apps',
      summary: 'Use the same pages in an app or another website.',
      body: html`<p>Published pages are also available as data, so a mobile app or a separate front end can show them.</p>`,
    },
    'es-ES': {
      title: 'Contenido para aplicaciones',
      summary: 'Usa las mismas páginas en una aplicación o en otro sitio web.',
      body: html`<p>Las páginas publicadas también están disponibles como datos, para que una aplicación móvil u otro sitio las muestre.</p>`,
    },
  },
})
