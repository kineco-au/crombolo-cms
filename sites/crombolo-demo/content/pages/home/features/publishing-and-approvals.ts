import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Publishing and approvals', 'es-ES': 'Publicación y aprobaciones' },
  order: 7,
  values: {
    role: ['editors'],
    stage: ['publish'],
    image: '/workspace-merge.jpg',
    'en-US': {
      title: 'Publishing and approvals',
      summary: "Bring a workspace's changes to the live site, with sign-off where it's needed.",
      body: html`<p>When a workspace is published, pages that need sign-off are sent for approval, and pages set to go live on a date keep that date. The Inbox lists every request still waiting, with those waiting on you first.</p><p>If someone else changed the same page while you worked, you see what each of you changed and choose which version of each part to keep.</p><p>If someone saved a page after you opened it, you're told before your save replaces their work, and your changes stay on screen.</p>`,
    },
    'es-ES': {
      title: 'Publicación y aprobaciones',
      summary: `Lleva los cambios de un espacio de trabajo al sitio publicado, con aprobación donde haga falta.`,
      body: html`<p>Al publicar un espacio de trabajo, las páginas que necesitan aprobación se envían para aprobarlas, y las que tienen fecha de publicación la conservan. La bandeja de entrada muestra todas las solicitudes pendientes, primero las que te esperan a ti.</p><p>Si otra persona cambió la misma página mientras trabajabas, ves lo que cambió cada uno y eliges qué versión de cada parte quieres conservar.</p><p>Si alguien guardó una página después de que la abrieras, te avisamos antes de que tu cambio sustituya su trabajo, y lo que has escrito sigue en pantalla.</p>`,
    },
  },
})
