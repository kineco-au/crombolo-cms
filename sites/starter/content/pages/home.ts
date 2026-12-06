import { html, page } from '@crombolo/crombolo/content'
import { contentPage } from '../../components/content-types/contentPage.type.ts'

export default page(contentPage, {
  key: '64d95359-d91a-4050-b440-3e5124a74999',
  name: 'Home',
  order: 0,
  values: {
    title: 'Welcome to your new site',
    intro: `This is placeholder text. Replace it in the back office, then make the layout your own.`,
    bodyText: html`<h2>A place to start</h2><p>Every page here is a Content Page: a title, an introduction, a main column and a sidebar. Add pages under this one and they appear in the header.</p><p>Lorem ipsum dolor sit amet, consectetur adipiscing elit. Sed do eiusmod tempor incididunt ut labore et dolore magna aliqua. Ut enim ad minim veniam, quis nostrud exercitation ullamco laboris nisi ut aliquip ex ea commodo consequat.</p><p>Duis aute irure dolor in reprehenderit in voluptate velit esse cillum dolore eu fugiat nulla pariatur. Excepteur sint occaecat cupidatat non proident, sunt in culpa qui officia deserunt mollit anim id est laborum.</p>`,
    sidebarHeading: 'In the sidebar',
    sidebarText: html`<p>Use the sidebar for a short note, contact details or links. Leave it empty and the main column takes the full width.</p>`,
  },
})
