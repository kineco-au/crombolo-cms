import { element } from '@crombolo/crombolo/content'
import { person } from '../../components/content-types/person.type.ts'

export default element(person, {
  name: { 'en-US': 'Asha Rao', 'es-ES': 'Asha Rao' },
  order: 2,
  values: {
    fullName: 'Asha Rao',
    'en-US': {
      role: 'Designer',
      bio: 'Works on the back office, and on keeping technical words out of it.',
    },
    'es-ES': {
      role: 'Diseñadora',
      bio: 'Trabaja en el panel y en mantenerlo libre de palabras técnicas.',
    },
  },
})
