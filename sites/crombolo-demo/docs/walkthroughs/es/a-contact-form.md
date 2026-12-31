---
title: Un formulario de contacto
summary: Crea un formulario, ponlo en una página y lee lo que envía la gente.
---

Un formulario son dos archivos: uno describe los datos y el otro describe el diseño. Crearás los dos con comandos, elegirás el formulario en una página y leerás lo que envía la gente.

## Crea el formulario

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Indica qué pregunta

Crea un tipo para el formulario. Empieza con un nombre y un correo, así que añade el mensaje.

```sh
bunx crombolo types new contactMessage --kind form --name "Contact message" \
  --workspace "My changes" --new
bunx crombolo types property add contactMessage message --type textarea --name Message --mandatory \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `added the form's type "Contact message"` y después el mensaje que gana.

### Crea el formulario a partir de él

Escribe el formulario. Muestra cada pregunta en orden y, al final, un botón.

```sh
bunx crombolo forms new contact --type contactMessage --name "Contact us" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `created components/forms/contact.tsx`.

## Muéstralo

### Deja que la página elija un formulario

Dale a la página un campo para elegir un formulario y elige el tuyo en la página de inicio.

```sh
bunx crombolo types property add contentPage contactForm --type formPicker --name "Contact form" \
  --workspace "My changes" --new
bunx crombolo content update /Home --set contactForm=contact --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `saved /Home` y después `published`.

### Dibújalo

Cambia la vista de la página para que dibuje el formulario elegido.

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

> Todavía no verás nada: la vista se comprueba al arrancar el sitio.

> **¿Tu página ya muestra bloques?** Conserva su línea `<Blocks>` y añade debajo la línea `<Form>`.

### Arranca el sitio

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

> Verás el formulario en <http://localhost:8080/>. Rellénalo y envíalo, y la página dice "Thank you."

### Hazlo tuyo

El formulario es un componente, así que puedes cambiar sus palabras y su marcado. Dale un agradecimiento y un botón propios.

```tsx components/forms/contact.tsx
import { defineForm } from '@crombolo/crombolo'
import { contactMessage } from '../content-types/contactMessage.type.ts'

export const Contact = defineForm(
  { name: 'Contact us', type: contactMessage },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. We'll write back once the bread is out.</p>
    ) : (
      <>
        {fields.name}
        {fields.email}
        {fields.message}
        {submit('Send to the bakery')}
      </>
    ),
)
```

> Verás el botón nuevo en la página, sin arrancar el sitio de nuevo.

## Lee lo que llega

### Muestra las respuestas

En otra terminal, inicia sesión, ya que las respuestas se leen en tu nombre, y muestra después lo que ha enviado la gente con el formulario.

```sh
bunx crombolo login
bunx crombolo entries list contact
```

> Verás dónde aprobar el inicio de sesión: apruébalo en el panel. Después verás la respuesta que enviaste, con su `message=`. También están en el **Inbox** del panel.

### Y ahora qué

[Formularios](/docs/guides/forms/) explica todos los tipos de pregunta, los pasos, las condiciones y cómo enviar un correo cuando llega un formulario. [Un formulario de registro](/docs/walkthroughs/a-sign-up-form/) convierte en miembro a quien lo envía.
