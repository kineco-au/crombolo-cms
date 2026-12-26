import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Insights', 'es-ES': 'Insights' },
  order: 23,
  values: {
    role: ['editors'],
    stage: ['reach'],
    image: '/insights.jpg',
    'en-US': {
      title: 'Insights',
      summary: 'See which pages people read, and what they search for.',
      body: html`<p>See your most viewed pages, and each page's visitors beside the page itself. The figures come from Google Analytics or Plausible, so you don't have to leave the back office to look.</p><p>Insights also shows what visitors search your site for, and what they looked for and didn't find.</p><p>Nothing is counted by Google Analytics or Plausible until a visitor agrees.</p>`,
    },
    'es-ES': {
      title: 'Insights',
      summary: 'Mira qué páginas lee la gente y qué busca.',
      body: html`<p>Mira tus páginas más vistas y, junto a cada página, sus visitantes. Las cifras vienen de Google Analytics o Plausible, así que no tienes que salir del panel para verlas.</p><p>Insights también muestra qué buscan los visitantes en tu sitio y qué buscaron sin encontrarlo.</p><p>Ni Google Analytics ni Plausible cuentan nada hasta que el visitante acepta.</p>`,
    },
  },
})
