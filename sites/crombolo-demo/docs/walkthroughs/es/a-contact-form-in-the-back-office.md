---
title: Un formulario de contacto en el panel
summary: Crea un formulario, ponlo en una página y lee lo que envía la gente.
---

Crearás un formulario en el panel, lo pondrás en la página de inicio y leerás lo que envía la gente.

## Prepara la página

### Deja que la página muestre un formulario

Una página muestra un formulario a través de su vista, que es código. Detén el sitio con Ctrl+C, dale a la página un campo para elegir un formulario y vuelve a arrancarlo.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form"
```

```tsx components/content-types/contentPage.tsx
import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model, submission }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('contactForm')} submission={submission} />
      </body>
    </html>
  )
}
```

```sh
bun start
```

> Verás que el sitio arranca, con una contraseña nueva que anotar. Inicia sesión en el panel con ella.

## Crea el formulario

### Haz el formulario

Abre **Site**, luego **Components**, luego **Forms**, y elige **Create**. Llámalo *Contact us*. Elige **Add a field**, ponle el texto *Message*, elige el tipo **Long answer** y activa **Required**. Elige **Save**.

> Verás *Contact us* en la lista de formularios, con un campo.

### Dale sus palabras

Abre **Library**, elige el signo más junto a **Elements** y después **Contact us...**. Llámalo *Contact us*, escribe su **Heading** y el **Thank-you message** que se ve al enviarlo, y elige **Save and publish**.

> Lo verás en la Biblioteca, publicado.

## Muéstralo

### Ponlo en la página

Abre **Content** y después **Home**. En **Contact form**, elige el formulario que creaste en la Biblioteca y elige **Save and publish**.

> Verás el formulario en <http://localhost:8080/>. Rellénalo y envíalo.

## Lee lo que llega

### Encuentra la respuesta

Abre el **Inbox**, elige **Everything** y después **Form entries**.

> Verás la respuesta que enviaste, con su mensaje. La pestaña **Entries** del propio formulario, en **Forms**, abre la misma lista.

### Y ahora qué

[Formularios](/docs/guides/forms/) explica todos los tipos de campo, las páginas, las condiciones y cómo enviar un correo cuando llega un formulario.
