import { memberType } from '@crombolo/crombolo/schema'
import { startDateDateOnly } from '../../components/data-types/startDateDateOnly.type.ts'

export const standardMember = memberType({
  key: '3ab44dca-5610-451c-ae0f-574453679bfd',
  name: 'StandardMember',
  icon: 'icon-user',
  properties: {
    startDate: {
      key: 'bb5d7a06-53ee-44be-88ba-021eba70f07f',
      type: startDateDateOnly,
      name: 'startDate',
    },
  },
})
