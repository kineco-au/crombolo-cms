import { html, page } from '@crombolo/crombolo/content'
import { callToActionBlock } from '../../../components/content-types/callToActionBlock.type.ts'
import { featureRowBlock } from '../../../components/content-types/featureRowBlock.type.ts'
import { heroBlock } from '../../../components/content-types/heroBlock.type.ts'
import { landingPage } from '../../../components/content-types/landingPage.type.ts'

export default page(landingPage, {
  name: { 'en-US': 'For editors', 'es-ES': 'Para editores' },
  order: 2,
  values: {
    'en-US': {
      title: 'For editors',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'For editors',
            heading: 'Crombolo: a CMS for editorial teams',
            text: 'Make changes in your own personal space, preview them as visitors will see them, and share them with your colleagues.',
            image: '/crombolo-logo.png',
            imageAsItIs: true,
            primaryLink: [{ path: '/home/features/blocks', name: 'Start with Write' }],
            secondaryLink: [{ path: '/home/contact', name: 'Ask for a tour' }],
          },
        },
        {
          type: featureRowBlock,
          alias: 'write',
          values: {
            heading: 'Write',
            text: html`<p>Arrange banners, text, images, quotes and buttons in whatever order the page needs, then preview it exactly as visitors will see it.</p>`,
            image: '/preview-mode.jpg',
            stage: ['write'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'together',
          values: {
            heading: 'Work together',
            text: html`<p>Make changes in your own workspace, share it with colleagues, and talk about a page beside the page itself.</p>`,
            image: '/workspace-menu.jpg',
            stage: ['together'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'publish',
          values: {
            heading: 'Publish',
            text: html`<p>Changes that need sign-off are reviewed together in a single place, and approved changes can be published immediately or scheduled to publish later.</p>`,
            image: '/approvals-sent-back.jpg',
            stage: ['publish'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'reach',
          values: {
            heading: 'Reach more people',
            text: html`<p>Translate a page or send it to a translator, and keep it looking right in search results and when shared.</p>`,
            image: '/translation-dictionary.jpg',
            stage: ['reach'],
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'See it for yourself',
            text: 'Ask us for a tour of the back office.',
            link: [{ path: '/home/contact', name: 'Ask for a tour' }],
          },
        },
      ],
      intro: `Crombolo gives editors a back office that feels familiar, and a space of their own for every piece of work.`,
    },
    'es-ES': {
      title: 'Para editores',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'Para editores',
            heading: 'Crombolo: un CMS para equipos editoriales',
            text: 'Haz cambios en tu propio espacio personal, revísalos tal como los verán los visitantes y compártelos con tus compañeros.',
            image: '/crombolo-logo.png',
            imageAsItIs: true,
            primaryLink: [{ path: '/home/features/blocks', name: 'Empieza por Escribir' }],
            secondaryLink: [{ path: '/home/contact', name: 'Pide una visita guiada' }],
          },
        },
        {
          type: featureRowBlock,
          alias: 'write',
          values: {
            heading: 'Escribir',
            text: html`<p>Ordena portadas, textos, imágenes, citas y botones como necesite la página, y mírala exactamente como la verán los visitantes.</p>`,
            image: '/preview-mode.jpg',
            stage: ['write'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'together',
          values: {
            heading: 'Trabajar en equipo',
            text: html`<p>Haz cambios en tu propio espacio de trabajo, compártelo con tus compañeros y habla de una página junto a la propia página.</p>`,
            image: '/workspace-menu.jpg',
            stage: ['together'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'publish',
          values: {
            heading: 'Publicar',
            text: html`<p>Los cambios que necesitan aprobación se revisan juntos en un solo lugar, y los cambios aprobados pueden publicarse al momento o programarse para más tarde.</p>`,
            image: '/approvals-sent-back.jpg',
            stage: ['publish'],
          },
        },
        {
          type: featureRowBlock,
          alias: 'reach',
          values: {
            heading: 'Llegar a más gente',
            text: html`<p>Traduce una página o envíala a un traductor, y haz que se vea bien en los buscadores y al compartirla.</p>`,
            image: '/translation-dictionary.jpg',
            stage: ['reach'],
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Compruébalo tú mismo',
            text: 'Pídenos una visita guiada por el panel.',
            link: [{ path: '/home/contact', name: 'Pide una visita guiada' }],
          },
        },
      ],
      intro: `Crombolo da a los editores un panel que les resultará familiar y un espacio propio para cada trabajo.`,
    },
  },
})
