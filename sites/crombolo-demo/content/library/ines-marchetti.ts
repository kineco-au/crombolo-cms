import { element } from '@crombolo/crombolo/content'
import { person } from '../../components/content-types/person.type.ts'

export default element(person, {
  name: { 'en-US': 'Inès Marchetti', 'es-ES': 'Inès Marchetti' },
  order: 0,
  values: {
    fullName: 'Inès Marchetti',
    'en-US': {
      role: 'Product lead',
      bio: 'Decides what gets built, and what does not. Writes the release notes.',
    },
    'es-ES': {
      role: 'Directora de producto',
      bio: 'Decide qué se construye y qué no. Escribe las notas de cada versión.',
    },
  },
})
