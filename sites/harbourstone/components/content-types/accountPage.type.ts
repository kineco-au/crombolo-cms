import { pageType } from '@crombolo/crombolo/schema'

export const accountPage = pageType({
  name: 'Account Page',
  description: 'A signed-in customer’s orders and addresses',
  icon: 'icon-user',
  siteSearch: false,
})
