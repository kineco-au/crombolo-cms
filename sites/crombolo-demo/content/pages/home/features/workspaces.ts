import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Workspaces', 'es-ES': 'Espacios de trabajo' },
  order: 4,
  values: {
    role: ['editors'],
    stage: ['together'],
    image: '/workspace-menu.jpg',
    'en-US': {
      related: [
        { path: '/home/getting-started/building-your-changes', name: 'Building your changes' },
        {
          path: '/home/blog/a-workspace-for-every-piece-of-work',
          name: 'A workspace for every piece of work',
        },
      ],
      title: 'Workspaces',
      summary: 'Work on the next version of the site without touching this one.',
      body: html`<p>A workspace is your own space to safely edit in. Open one from the switch at the top of Content, and change pages, media, the Library and translations there. While it is open, the menu takes the workspace's colour, so you always know where you are editing.</p><p>Visitors keep seeing the live site until you publish. Share the workspace with colleagues, and they can click through the site as it will look.</p>`,
    },
    'es-ES': {
      related: [
        { path: '/home/getting-started/building-your-changes', name: 'Crear tus cambios' },
        {
          path: '/home/blog/a-workspace-for-every-piece-of-work',
          name: 'Un espacio de trabajo para cada trabajo',
        },
      ],
      title: 'Espacios de trabajo',
      summary: 'Trabaja en la próxima versión del sitio sin tocar esta.',
      body: html`<p>Un espacio de trabajo es tu propio lugar para editar con tranquilidad. Ábrelo desde el selector de la parte superior de Contenido y cambia allí páginas, medios, la Biblioteca y las traducciones. Mientras está abierto, el menú toma el color del espacio de trabajo, para que siempre sepas dónde estás editando.</p><p>Los visitantes siguen viendo el sitio publicado hasta que publiques. Comparte el espacio de trabajo con tus compañeros y podrán recorrer el sitio tal como quedará.</p>`,
    },
  },
})
