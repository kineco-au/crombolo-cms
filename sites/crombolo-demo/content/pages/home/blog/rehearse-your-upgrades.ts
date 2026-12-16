import { html, page } from '@crombolo/crombolo/content'
import { blogPost } from '../../../../components/content-types/blogPost.type.ts'

export default page(blogPost, {
  name: { 'en-US': 'Rehearse your upgrades', 'es-ES': 'Ensaya tus actualizaciones' },
  order: 4,
  values: {
    publishDate: '2026-08-05',
    author: ['tomas-vidal'],
    image: '/cli-upgrade.jpg',
    'en-US': {
      related: [
        { path: '/home/documentation/command-line/operations', name: 'Operations commands' },
      ],
      title: 'Rehearse your upgrades',
      excerpt: 'An upgrade should be boring. A rehearsal makes it so.',
      body: html`<p>Run the upgrade on a copy first and read what it plans to do. Most surprises show up there, with nobody watching.</p><p>When the real one comes, you already know how long it takes.</p>`,
      tags: ['operations'],
    },
    'es-ES': {
      related: [
        { path: '/home/documentation/command-line/operations', name: 'Comandos de operaciones' },
      ],
      title: 'Ensaya tus actualizaciones',
      excerpt: 'Una actualización debería ser aburrida. Un ensayo lo consigue.',
      body: html`<p>Ejecuta primero la actualización en una copia y lee lo que piensa hacer. La mayoría de las sorpresas aparecen ahí, sin público.</p><p>Cuando llegue la de verdad, ya sabrás cuánto tarda.</p>`,
      tags: ['operaciones'],
    },
  },
})
