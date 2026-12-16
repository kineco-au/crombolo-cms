import { html, page } from '@crombolo/crombolo/content'
import { blogPost } from '../../../../components/content-types/blogPost.type.ts'

export default page(blogPost, {
  name: { 'en-US': 'Translating without a second site', 'es-ES': 'Traducir sin un segundo sitio' },
  order: 3,
  values: {
    publishDate: '2026-06-23',
    author: ['tomas-vidal'],
    image: '/translation-dictionary.jpg',
    'en-US': {
      related: [{ path: '/home/features/languages', name: 'Languages' }],
      title: 'Translating without a second site',
      excerpt: 'One page, two languages, and an address for each.',
      body: html`<p>A translated site does not need a second copy of the tree. Mark what varies, translate it, and give the language an address.</p><p>Everything else, such as images, dates and categories, stays in one place.</p><p>Translators have a place of their own under Content, with the languages and the dictionary beside the pages they translate.</p>`,
      tags: ['languages'],
    },
    'es-ES': {
      related: [{ path: '/home/features/languages', name: 'Idiomas' }],
      title: 'Traducir sin un segundo sitio',
      excerpt: 'Una página, dos idiomas y una dirección para cada uno.',
      body: html`<p>Un sitio traducido no necesita una segunda copia del árbol. Marca lo que varía, tradúcelo y dale una dirección al idioma.</p><p>Todo lo demás, como imágenes, fechas y categorías, se queda en un solo lugar.</p><p>Los traductores tienen su propio lugar dentro de Contenido, con los idiomas y el diccionario junto a las páginas que traducen.</p>`,
      tags: ['idiomas'],
    },
  },
})
