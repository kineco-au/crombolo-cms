import { html, page } from '@crombolo/crombolo/content'
import { contentPage } from '../../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  key: '634dd948-cf83-4cad-9b7b-7c938b33da76',
  name: 'About',
  order: 0,
  values: {
    title: 'About us',
    intro: 'A sentence or two about who you are and what you do.',
    bodyText: html`<p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.</p><p>Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.</p><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.</p><p>Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.</p>`,
    sidebarHeading: 'At a glance',
    sidebarText: html`<ul><li>Founded: placeholder</li><li>Based in: placeholder</li><li>Team: placeholder</li></ul>`,
  },
})
