import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Sending for translation', 'es-ES': 'Envío a traducción' },
  order: 11,
  values: {
    role: ['editors'],
    stage: ['reach'],
    image: '/sending-for-translation.jpg',
    'en-US': {
      title: 'Sending for translation',
      summary: 'Send a page to a translator and review what comes back.',
      body: html`<p>Crombolo shows which languages are behind, and sends only the text that changed. The translated file opens in a workspace, so nothing goes live until you've read it.</p>`,
    },
    'es-ES': {
      title: 'Envío a traducción',
      summary: 'Envía una página a traducir y revisa lo que vuelve.',
      body: html`<p>Crombolo muestra qué idiomas se han quedado atrás y envía solo el texto que cambió. El archivo traducido se abre en un espacio de trabajo, así que nada se publica hasta que lo hayas leído.</p>`,
    },
  },
})
