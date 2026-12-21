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
            text: "Make changes in your own personal space, preview them as visitors will see them, share them with your colleagues, and send them for sign-off when they're ready.",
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
          alias: 'sign-off',
          values: {
            heading: 'Sign-off that works the way your team does',
            text: html`<p>Set up the steps your team already follows: editors first, then legal, then marketing, or legal and marketing at the same time. Choose who decides at each step, and how many of them need to agree.</p>`,
            image: '/workflow-stages.jpg',
            link: [{ path: '/home/features/approval-workflows', name: 'See approval workflows' }],
          },
        },
        {
          type: featureRowBlock,
          alias: 'review',
          values: {
            heading: 'Review a whole piece of work at once',
            text: html`<p>Everything for a launch arrives in your Inbox as one request. Compare each change with what's live, accept or reject it, and send the work back with a note if something needs fixing.</p>`,
            image: '/approvals-inbox.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'standing',
          values: {
            heading: 'Always know where things stand',
            text: html`<p>Writers can see whose decision their work is waiting for. Managers see everything in progress on one screen, so nothing gets stuck without anyone noticing.</p>`,
            image: '/workflow-in-progress.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'publish',
          values: {
            heading: 'Publish',
            text: html`<p>Once the last person approves, the whole piece of work goes live together, straight away or at the time you choose.</p>`,
            image: '/publish-options.jpg',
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
            text: 'Haz cambios en tu propio espacio personal, revísalos tal como los verán los visitantes, compártelos con tus compañeros y envíalos para su aprobación cuando estén listos.',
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
          alias: 'sign-off',
          values: {
            heading: 'Aprobaciones que siguen la forma de trabajar de tu equipo',
            text: html`<p>Define los pasos que tu equipo ya sigue: primero los editores, luego el departamento legal y después marketing, o legal y marketing al mismo tiempo. Elige quién decide en cada paso y cuántas personas deben estar de acuerdo.</p>`,
            image: '/workflow-stages.jpg',
            link: [
              { path: '/home/features/approval-workflows', name: 'Ver los flujos de aprobación' },
            ],
          },
        },
        {
          type: featureRowBlock,
          alias: 'review',
          values: {
            heading: 'Revisa un trabajo completo de una vez',
            text: html`<p>Todo lo de un lanzamiento llega a tu bandeja de entrada como una sola solicitud. Compara cada cambio con lo que está publicado, acéptalo o recházalo, y devuelve el trabajo con una nota si hay algo que corregir.</p>`,
            image: '/approvals-inbox.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'standing',
          values: {
            heading: 'Ten siempre claro en qué punto está todo',
            text: html`<p>Los redactores ven de quién es la decisión que espera su trabajo. Los responsables ven todo lo que está en curso en una sola pantalla, así que nada se queda parado sin que nadie se dé cuenta.</p>`,
            image: '/workflow-in-progress.jpg',
          },
        },
        {
          type: featureRowBlock,
          alias: 'publish',
          values: {
            heading: 'Publicar',
            text: html`<p>Cuando la última persona da su aprobación, todo el trabajo se publica a la vez, al momento o a la hora que elijas.</p>`,
            image: '/publish-options.jpg',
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
