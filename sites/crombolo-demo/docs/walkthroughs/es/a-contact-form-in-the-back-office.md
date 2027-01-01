---
title: Un formulario de contacto en el panel
summary: Crea un formulario, ponlo en una página y lee lo que envía la gente.
---

Indicarás qué pregunta un formulario, lo crearás, lo pondrás en la página de inicio y leerás lo que envía la gente, todo en el panel.

## Prepara la página

### Deja que la página muestre un formulario

Una página muestra un formulario a través de su vista, que es código. Detén el sitio con Ctrl+C, dale a la página un campo para elegir un formulario y vuelve a arrancarlo.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

```tsx components/content-types/contentPage.tsx
import { Form, type PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

export default function Page({ model }: PageProps<typeof contentPage>) {
  return (
    <html lang="en">
      <body>
        <h1>{model.text('title')}</h1>
        <Form form={model.value('contactForm')} />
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

### Indica qué pregunta

Abre **Site**. Al final del menú que hay debajo, elige el signo más, **New workspace**. Llámalo *Contact form* y elige **Create**. Después abre **Components**. En las acciones junto a **Content types**, elige **New content type…**, luego **Form**, y llámalo *Contact message*.

Elige **Add a field** para cada pregunta: *Name*, con el tipo de datos **Textstring**; *Email*, con **Email address**; y *Message*, con **Textarea**. Marca **Mandatory** en cada una y elige **Submit**. Después elige **Save**.

> Verás los tres campos en el orden en que los encuentra un visitante, cada uno con la marca *Required*.

### Crea el formulario a partir de él

En las acciones junto a **Forms**, elige **New form**. Llámalo *Contact us*, elige el tipo **Contact message**, deja **Action** en **Keep the entries** y elige **Create**.

> Verás el código del formulario y, al lado, una ficha con su tipo, *Keep the entries*, *0 entries* y sus tres campos.

### Dale tus propias palabras

En el código, cambia *Thank you.* por *Thank you. We'll write back once the bread is out.* y elige **Save**.

> Verás *Saved to Contact form*. Un campo que quites del código aparece en la ficha con la marca *Not placed*.

## Muéstralo

### Ponlo en la página

Abre **Content** y después **Home**. En **Contact form**, elige *Contact us* y elige **Save**. Elige **Publish** junto al nombre del espacio de trabajo y después **Publish** en la página que se abre: el formulario y la página se publican a la vez.

> Verás el formulario en <http://localhost:8080/>. Rellénalo y envíalo, y la página muestra tu agradecimiento.

## Lee lo que llega

### Encuentra la respuesta

Abre el **Inbox**, elige **Form entries** y después **Everything**. En lugar de **All forms**, elige *Contact us*.

> Verás la respuesta que enviaste, en una tabla. Elígela para leer el mensaje entero. El enlace *1 entry* de la ficha del formulario abre la misma tabla.

### Y ahora qué

[Formularios](/docs/guides/forms/) explica todos los tipos de pregunta, los pasos, las condiciones y cómo enviar un correo cuando llega un formulario.
