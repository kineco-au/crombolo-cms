import { element } from '@crombolo/crombolo/content'
import { person } from '../../components/content-types/person.type.ts'

export default element(person, {
  name: { 'en-US': 'Nia Bello', 'es-ES': 'Nia Bello' },
  order: 4,
  values: {
    fullName: 'Nia Bello',
    'en-US': { role: 'Support', bio: 'Reads every question that comes through the contact form.' },
    'es-ES': { role: 'Soporte', bio: 'Lee cada pregunta que llega por el formulario de contacto.' },
  },
})
