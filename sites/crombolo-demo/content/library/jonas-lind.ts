import { element } from '@crombolo/crombolo/content'
import { person } from '../../components/content-types/person.type.ts'

export default element(person, {
  name: { 'en-US': 'Jonas Lind', 'es-ES': 'Jonas Lind' },
  order: 3,
  values: {
    fullName: 'Jonas Lind',
    'en-US': {
      role: 'Developer advocate',
      bio: 'Writes the guides, and tries every step in them on a clean machine.',
    },
    'es-ES': {
      role: 'Divulgador técnico',
      bio: 'Escribe las guías y prueba cada paso en un ordenador limpio.',
    },
  },
})
