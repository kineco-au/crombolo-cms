import { html, page } from '@crombolo/crombolo/content'
import { contactPage } from '../../../components/content-types/contactPage.type.ts'
import { formBlock } from '../../../components/content-types/formBlock.type.ts'

export default page(contactPage, {
  name: { 'en-US': 'Contact', 'es-ES': 'Contacto' },
  order: 8,
  values: {
    'en-US': {
      title: 'Get in touch',
      intro: 'Ask for a tour of the back office, or anything else.',
      form: {
        type: formBlock,
        values: {
          heading: 'How can we help?',
          form: 'contact',
          button: 'Send message',
          recipients: 'enquiries@example.com',
        },
      },
      aside: html`<h2>Rather look around first?</h2><ul><li><a href="/getting-started/use-a-template">Start this site on your own machine</a></li><li><a href="/features">See every feature</a></li><li><a href="https://github.com/kineco-au/crombolo-cms">Ask about the code</a></li></ul>`,
    },
    'es-ES': {
      title: 'Escríbenos',
      intro: 'Pide una visita guiada por el panel, o pregunta lo que quieras.',
      form: {
        type: formBlock,
        values: {
          heading: '¿En qué podemos ayudarte?',
          form: 'contact',
          recipients: 'enquiries@example.com',
        },
      },
      aside: html`<h2>¿Prefieres echar un vistazo primero?</h2><ul><li><a href="/es/primeros-pasos/usar-una-plantilla">Pon en marcha este sitio en tu ordenador</a></li><li><a href="/es/funciones">Ver todas las funciones</a></li><li><a href="https://github.com/kineco-au/crombolo-cms">Pregunta por el código</a></li></ul>`,
    },
  },
})
