import { pageType, textarea, textstring } from '@crombolo/crombolo/schema'

export const loginPage = pageType({
  name: 'Login Page',
  description: 'Where a member signs in before the app shows a members-only page',
  icon: 'icon-lock',
  siteSearch: false,
  properties: {
    // The one page the CMS still draws itself: member sign-in sends a member here,
    // and back to the app once they are in.
    title: { type: textstring, name: 'Title', mandatory: true },
    standfirst: { type: textarea, name: 'Standfirst', description: 'A paragraph under the title' },
  },
})
