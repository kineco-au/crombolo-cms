import { pageType, textstring } from '@crombolo/crombolo/schema'

export const contact = pageType({
  key: '41c3fbec-bb14-4046-a9e4-549bed2ae75b',
  name: 'Contact Page',
  properties: {
    email: {
      key: '3bb38659-77e8-40e2-8151-3a14d621a72e',
      type: textstring,
      name: 'email',
      description: 'test 123',
      regex: '[a-zA-Z0-9_.+-]+@[a-zA-Z0-9-]+\\.[a-zA-Z0-9-.]+',
    },
  },
})
