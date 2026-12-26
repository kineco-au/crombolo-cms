import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Extensions', 'es-ES': 'Extensiones' },
  order: 18,
  values: {
    role: ['developers'],
    stage: ['build'],
    image: '/extension-access.jpg',
    'en-US': {
      title: 'Extensions',
      summary: 'Add what your site needs, from the Marketplace.',
      body: html`<p>Install an extension from the back office. It says what it may do before you agree. You can also <a href="/documentation/guides/extensions">write one of your own</a>.</p>`,
    },
    'es-ES': {
      title: 'Extensiones',
      summary: 'Añade lo que tu sitio necesite desde el Marketplace.',
      body: html`<p>Instala una extensión desde el panel de administración. Te dice lo que podrá hacer antes de que aceptes. También puedes <a href="/es/documentacion/guias/extensions">escribir la tuya</a>.</p>`,
    },
  },
})
