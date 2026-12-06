import { html, page } from '@crombolo/crombolo/content'
import { contactPage } from '../../../components/content-types/contactPage.type.ts'

export default page(contactPage, {
  name: { 'en-US': 'Contact', 'es-ES': 'Contacto' },
  order: 7,
  values: {
    enquiryForm: '5e2c7a10-3f4b-4c6d-9a18-6b7d0e1f2a31',
    'en-US': {
      title: 'Get in touch',
      intro: 'A working form: answers land under Forms in the back office.',
      aside: html`<p>Questions about Crombolo itself are welcome on its source code repository.</p><p>This is one form in two languages: its words come from the dictionary.</p>`,
    },
    'es-ES': {
      title: 'Escríbenos',
      intro: 'Un formulario real: las respuestas llegan a Formularios en el panel.',
      aside: html`<p>Las preguntas sobre Crombolo son bienvenidas en su repositorio de código.</p><p>Es un solo formulario en dos idiomas: sus palabras vienen del diccionario.</p>`,
    },
  },
})
