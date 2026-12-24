import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Server code', 'es-ES': 'Código de servidor' },
  order: 17,
  values: {
    role: ['developers'],
    stage: ['build'],
    'en-US': {
      title: 'Server code',
      summary: 'Answer an app, or run a check on every page, with code of your own.',
      body: html`<p>A route gives an app or another service an address to call. Middleware runs around your pages: it can send an old address on, or turn a visit away. The back office lists every one, with who may call each route and the order middleware runs in.</p><p>Change one there or in your editor, and try it in a workspace before visitors get it. If a middleware misbehaves, turn it off with a switch.</p>`,
    },
    'es-ES': {
      title: 'Código de servidor',
      summary: 'Responde a una aplicación, o comprueba algo en cada página, con código propio.',
      body: html`<p>Una ruta da a una aplicación o a otro servicio una dirección a la que llamar. El middleware se ejecuta alrededor de tus páginas: puede redirigir una dirección antigua o rechazar una visita. El panel los enumera todos, con quién puede llamar a cada ruta y en qué orden se ejecuta el middleware.</p><p>Cambia uno en el panel o en tu editor, y pruébalo en un espacio de trabajo antes de que llegue a los visitantes. Si un middleware da problemas, desactívalo con un interruptor.</p>`,
    },
  },
})
