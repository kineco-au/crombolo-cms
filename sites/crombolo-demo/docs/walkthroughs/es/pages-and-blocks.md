---
title: Páginas y bloques
summary: Da a una página una lista de bloques que los editores pueden ampliar y pon una segunda página debajo de la primera.
---

Los bloques son las piezas con las que se construye una página. Crearás uno, dejarás que una página tenga una lista de ellos y escribirás las vistas que lo muestran.

## Prepáralo

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Crea un bloque

Añade un bloque destacado con un encabezado, una pieza que puede ir en cualquier página.

```sh
bunx crombolo types new data-type shortText --editor textstring --max-chars 80 \
  --workspace "My changes" --new
bunx crombolo types new content-type highlight --element --name Highlight --no-view \
  --workspace "My changes" --new
bunx crombolo types property add highlight heading --type shortText --name Heading \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás que cada comando dice lo que ha añadido: un tipo de datos y después el tipo de elemento "Highlight", que gana "heading".

### Pon bloques en la página

Da a la página una lista de bloques y permite que haya páginas debajo de ella.

```sh
bunx crombolo types new data-type pageBlocks --editor block-list --block highlight \
  --workspace "My changes" --new
bunx crombolo types property add contentPage blocks --type pageBlocks --name Blocks \
  --workspace "My changes" --new
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `The content type "Page" gains "blocks"` y después que permite páginas debajo de ella.

## Muéstralo

### Crea las vistas

Escribe una vista para el bloque.

```sh
bunx crombolo components new --block highlight --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `created components/content-types/highlight.tsx`.

### Muestra los bloques

Cambia las dos vistas para que la página muestre sus bloques, y el bloque su encabezado.

```tsx components/content-types/contentPage.tsx
import { Blocks, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Blocks items={model.value('blocks')} />
      </body>
    </html>
  )
}
```

```tsx components/content-types/highlight.tsx
import type { BlockProps } from '@crombolo/crombolo'
import type { highlight } from './highlight.type.ts'

export default function HighlightBlock({ content }: BlockProps<typeof highlight>) {
  return <h2 class="highlight">{content.text('heading')}</h2>
}
```

> Todavía no verás nada: las vistas se comprueban al arrancar el sitio.

### Arranca el sitio

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

> Verás `Crombolo is running`. La página de inicio en <http://localhost:8080/> todavía no tiene bloques.

## Rellénalo

### Añade un bloque y una página

En el panel, abre **Home** y elige **Edit in workspace**. En **Blocks**, elige **Add Highlight**, luego **Highlight**, escribe el encabezado *Sourdough, baked daily* y elige **Create**. Elige **Save**. Después abre las acciones junto a **Home** en el árbol, elige **Create** y luego **Page**. Llámala *Visit us*, dale el título *Visit us* y elige **Save**. Elige **Publish** junto al nombre del espacio de trabajo y después **Publish** en la página que se abre: las dos se publican a la vez.

> Verás la página de inicio en <http://localhost:8080/> con su bloque destacado, y la página nueva en <http://localhost:8080/visit-us>. `bunx crombolo site show` muestra todo lo que contiene el sitio.

### Y ahora qué

[Tipos de contenido](/docs/guides/schema-as-code/) explica todos los tipos de campo, y [Archivos de contenido](/docs/guides/content-files/) guarda las páginas como archivos en tu repositorio.
