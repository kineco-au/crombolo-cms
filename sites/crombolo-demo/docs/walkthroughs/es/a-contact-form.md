---
title: Un formulario de contacto
summary: Crea un formulario, ponlo en una página y lee lo que envía la gente.
---

Un formulario se crea con comandos y se elige en una página, y lo que envía la gente se guarda para que lo leas.

## Crea el formulario

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Añade un formulario de contacto

Crea un formulario y elígelo en la página de inicio.

```sh
bunx crombolo forms new contact --name "Contact us"
bunx crombolo forms field add contact message --type long-answer --caption Message --mandatory
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form"
bunx crombolo content update /Home --set contactForm=contact --publish
```

> Verás `added the form "Contact us"`, el campo que gana, y después `saved /Home` y `published`.

## Muéstralo

### Muestra el formulario

Cambia la vista de la página para que dibuje el formulario.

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

> Todavía no verás nada: la vista se comprueba al arrancar el sitio.

> **¿Tu página ya muestra bloques?** Conserva su línea `<Blocks>` y añade debajo la línea `<Form>`.

### Arranca el sitio

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

> Verás el formulario en <http://localhost:8080/>. Rellénalo y envíalo.

## Lee lo que llega

### Muestra las respuestas

En otra terminal, inicia sesión, ya que las respuestas se leen en tu nombre, y muestra después lo que ha enviado la gente con el formulario.

```sh
bunx crombolo login
bunx crombolo forms entries contact
```

> Verás dónde aprobar el inicio de sesión: apruébalo en el panel. Después verás la respuesta que enviaste, con su `message=`. `--csv entries.csv` las escribe todas en un archivo.

### Y ahora qué

[Formularios](/docs/guides/forms/) explica todos los tipos de campo, las páginas, las condiciones y cómo enviar un correo cuando llega un formulario.
