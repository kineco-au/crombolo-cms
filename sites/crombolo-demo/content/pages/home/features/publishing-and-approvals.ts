import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Publishing and approvals', 'es-ES': 'Publicación y aprobaciones' },
  order: 7,
  values: {
    role: ['editors'],
    stage: ['publish'],
    image: '/approvals-inbox.jpg',
    'en-US': {
      title: 'Publishing and approvals',
      summary: "Customizable workflows to support your team's processes.",
      body: html`<p>Set up approvals to match how your team already works: editors check the words, legal checks the small print, marketing signs off the launch. Each person sees only what's theirs to decide.</p><p>Writers make their changes together in a workspace and send them for approval as one piece of work, with a note for the reviewers. Reviewers see each change beside the live site, accept or reject it with a note, and talk it through with the writer, right next to the work.</p><p>Nothing is lost along the way. A change sent back arrives with every note in place, ready to fix and send again, and when the last reviewer approves, it all goes live together, on the day you chose.</p>`,
    },
    'es-ES': {
      title: 'Publicación y aprobaciones',
      summary: 'Flujos de trabajo a tu medida, para acompañar los procesos de tu equipo.',
      body: html`<p>Configura las aprobaciones según la forma en que ya trabaja tu equipo: los editores revisan los textos, el departamento legal revisa la letra pequeña y marketing da el visto bueno al lanzamiento. Cada persona ve solo lo que le toca decidir.</p><p>Los redactores hacen sus cambios juntos en un espacio de trabajo y los envían para su aprobación como un solo trabajo, con una nota para los revisores. Los revisores ven cada cambio junto al sitio publicado, lo aceptan o lo rechazan con una nota y lo comentan con el redactor, justo al lado del trabajo.</p><p>Nada se pierde por el camino. Un cambio devuelto llega con todas las notas en su sitio, listo para corregirlo y enviarlo de nuevo, y cuando el último revisor lo aprueba, todo se publica a la vez, el día que elegiste.</p>`,
    },
  },
})
