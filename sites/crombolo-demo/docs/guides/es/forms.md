---
title: Formularios
summary: Describe los datos de un formulario, su diseño y qué pasa al enviarlo, muéstralo en una página y lee lo que envía la gente.
---

Un formulario se compone de tres cosas, cada una en un archivo que guardas en Git:

- **un tipo** dice qué pregunta, igual que un tipo de página dice qué contiene una página;
- **un componente** lo dibuja, con tu propio marcado;
- **una acción** dice qué pasa al enviarlo. Sin ella, se guarda lo que envía la gente.

Lo que envía la gente es contenido: la base de datos de cada entorno guarda lo suyo, y se lee en el **Inbox** del panel.

## Un primer formulario

```sh
bunx crombolo types new tableBooking --kind form --name "Table booking" \
  --workspace "My changes" --new
bunx crombolo types property add tableBooking guests --type numeric --name Guests --mandatory --min 1 --max 20 \
  --workspace "My changes" --new
bunx crombolo forms new tableBookings --type tableBooking --name "Table bookings" \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

El tipo de un formulario nuevo empieza con un nombre y un correo. `forms new` escribe `components/forms/tableBookings.tsx`, que dibuja cada pregunta en orden y, al final, un botón. `forms list` muestra todos los formularios, con su tipo, su acción y cuántas respuestas guardan, y `forms show tableBookings` muestra uno.

El panel crea los mismos archivos: **New content type…** y después **Form** para el tipo, y **New form** para el formulario, ambos en **Components**.

## Qué pregunta

Cada pregunta es una propiedad del tipo, y su tipo de datos decide qué rellena el visitante:

| Tipo de datos | El visitante ve | Admite |
| --- | --- | --- |
| `textstring`, `textarea`, `email` | un cuadro de texto, uno más grande, un correo | `--maxlength` |
| `numeric` | un número | `--min`, `--max`, `--step` |
| `datePicker` | una fecha | `--min`, `--max` |
| `trueFalse` | una casilla | |
| `dropdown`, `radiobox`, `checkboxList` | una lista en la que elegir | `--choice` para cada opción |
| `upload` | un archivo que enviar | `--accept`, `--max-size-kb`, `--multiple` |

```sh
bunx crombolo types property add tableBooking occasion --type dropdown --name Occasion \
  --choice Birthday --choice Business --workspace "My changes" --new
bunx crombolo types property add tableBooking allergies --type textarea --name Allergies --sensitive \
  --workspace "My changes" --new
bunx crombolo types property update tableBooking guests --name "How many of you?" \
  --workspace "My changes" --new
bunx crombolo types property move tableBooking allergies --after guests \
  --workspace "My changes" --new
bunx crombolo types property rename tableBooking allergies diet --workspace "My changes" --new
bunx crombolo types property remove tableBooking diet --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Cualquier pregunta admite `--mandatory`, `--autocomplete` para lo que rellena el navegador y `--sensitive` para una respuesta que solo leen las personas autorizadas a ver respuestas sensibles. Una respuesta sensible no aparece en ninguna lista y no va en los correos, salvo que el código lo pida. `types property update` también admite `--regex` para lo que debe cumplir una respuesta, y `--mandatory-message` y `--regex-message` para decirlo con tus palabras. Las opciones de una lista pueden ser las páginas que hay debajo de otra, con `--choices-from-page`, o los elementos que hay debajo de uno del diccionario, con `--choices-from-dictionary`.

Una extensión instalada puede añadir sus propias clases de pregunta, que se usan como cualquier tipo de datos.

`types update` ajusta lo que vale para todo el formulario:

```sh
bunx crombolo types update tableBooking --minimum-submit-seconds 3 --max-entries 500 \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Un formulario enviado antes del primer valor se guarda como spam y, cuando tiene tantas respuestas como indica el segundo, no admite más.

## Condiciones

```sh
bunx crombolo types property add tableBooking company --type textstring --name Company --mandatory \
  --show-when occasion=Business --workspace "My changes" --new
bunx crombolo types property update tableBooking company --show-always \
  --workspace "My changes" --new
bunx crombolo types property update tableBooking company --show-when occasion=Business \
  --show-when "guests>6" --when-any --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

`--show-when` hace una pregunta solo cuando otra anterior tiene esa respuesta: `field=value`, o con `!=`, `>` o `<`. Da varias para que se cumplan todas, y añade `--when-any` para que baste con una. `--hide-when` hace lo contrario, y `--show-always` quita la condición. Una pregunta que no se hace nunca se guarda, se envíe lo que se envíe.

La vista de la página necesita una línea para que las preguntas aparezcan y desaparezcan según responde el visitante, y para los pasos:

```tsx
<script src="/crombolo/forms.js" defer></script>
```

## Qué aspecto tiene

El archivo del formulario es un componente. `{fields.name}` dibuja una pregunta entera: su etiqueta, su ayuda, su cuadro y lo que falla en la respuesta. Pon tu propio marcado alrededor:

```tsx
import { defineForm, FormStep } from '@crombolo/crombolo'
import { book } from '../actions/bookings.ts'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const TableBookings = defineForm(
  { name: 'Table bookings', type: tableBooking, action: book },
  ({ fields, submit, sent }) =>
    sent ? (
      <p>Thank you. We'll write to you about your table.</p>
    ) : (
      <>
        <FormStep title="You">
          <div class="row">
            {fields.name}
            {fields.email}
          </div>
        </FormStep>
        <FormStep title="Your visit">
          {fields.guests}
          {fields.occasion}
          {fields.company}
        </FormStep>
        {submit('Book')}
      </>
    ),
)
```

- **Pasos.** Cada `<FormStep>` se muestra por separado, y el servidor lo comprueba antes del siguiente. Un paso con todas sus preguntas ocultas se salta. Sin el script, o sin JavaScript, el formulario se muestra entero.
- **Tu propio cuadro.** `fields.email.label`, `.input` y `.error` son las partes de una pregunta, para colocarlas una a una.
- **No se pierde nada.** Una pregunta obligatoria que el marcado no incluye se dibuja al final, y `components check` la nombra.
- **Un mismo aspecto para todos.** Un formulario sin marcado lo dibuja `components/forms/default.tsx`, si el sitio lo tiene.

## Qué hace

`formAction` crea la acción a la que se envía un formulario. Se ejecuta cuando las respuestas ya se han comprobado, y las recibe con su tipo:

```ts
// components/actions/bookings.ts
import { formAction } from '@crombolo/crombolo/server'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const book = formAction(tableBooking, async (entry, { site }) => {
  const { email, guests } = entry.values
  if (guests > 12) return entry.refuse({ guests: 'Ring us for a table for more than twelve.' })
  await site().email.send({
    to: 'bookings@example.com',
    replyTo: email,
    subject: `A table for ${guests}`,
    entry,
  })
  await site().http.post('https://crm.example/bookings', entry)
  return entry.accept()
})
```

- `entry.accept()` guarda la respuesta y muestra el agradecimiento. `entry.accept({ redirectTo: '/thanks' })` lleva al visitante a una página.
- `entry.refuse()` no guarda nada, y muestra lo que falla junto a la pregunta, con todo lo que escribió el visitante.
- **Los correos y los envíos esperan** a que la acción termine, y un formulario rechazado no envía ninguno. Salen en segundo plano y se reintentan si el otro lado no responde. El que nunca llega aparece en **Settings**, en **Background jobs**.
- **Una prueba** no envía ni guarda nada:

```sh
bunx crombolo components intercept bookings.book name=Ada email=ada@example.com guests=4
```

`forms new` recibe la acción con `--action bookings.book`.

## Esperar una aprobación

```sh
bunx crombolo types update tableBooking --requires-approval --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Ahora cada respuesta espera en el Inbox hasta que alguien la aprueba o la rechaza. Lo que hace cada decisión es una función junto a la acción:

```ts
// components/actions/bookingDecisions.ts
import { onApproved, onRejected } from '@crombolo/crombolo/server'
import { tableBooking } from '../content-types/tableBooking.type.ts'

export const booked = onApproved(tableBooking, (entry, { site }) =>
  site().email.send({
    to: entry.values.email,
    subject: 'Your table is booked',
    body: `We look forward to seeing you, ${entry.values.name}.`,
  }),
)

export const turnedDown = onRejected(tableBooking, (entry, { site }) =>
  site().email.send({
    to: entry.values.email,
    subject: 'About your table',
    body: `Sorry, ${entry.values.name}: we have no table for you this time.`,
  }),
)
```

Se ejecutan en segundo plano. Si una sigue fallando, la respuesta lo dice, con **Try again** al lado. Ninguna se ejecuta con una respuesta marcada como spam. [Un formulario de solicitud](/docs/walkthroughs/an-application-form/) crea uno de principio a fin.

## En una página

Un componente dibuja un formulario por su nombre, `<TableBookings />`. Para que los editores elijan qué formulario muestra una página, dale una propiedad con la que elegirlo:

```sh
bunx crombolo types property add contentPage bookingForm --type formPicker --name "Booking form" \
  --workspace "My changes" --new
bunx crombolo content update "/Home/Visit us" --set bookingForm=tableBookings \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

La vista dibuja el que se haya elegido:

```tsx
<Form form={model.value('bookingForm')} />
```

Los editores también pueden escribir las palabras que rodean un formulario. Pon un `formPicker` en un tipo de bloque propio, con una propiedad para cada texto, y pásaselos al formulario:

```tsx
<Form form={content.value('form')} values={{ button: content.text('button') }} />
```

El formulario indica los valores que admite, `values: ['button']`, y qué usar cuando un editor deja uno vacío: `submit(values.button || 'Book')`. La acción los recibe en `entry.given`. Un visitante no puede cambiar ninguno, ni leer uno que el formulario no dibuje.

## Formularios para miembros

Un formulario puede usar un tipo de miembro, para que la gente se registre o cambie lo que el sitio sabe de ella. Nombra cada cosa que pide y no acepta nada más, se envíe lo que se envíe:

```sh
bunx crombolo forms new signUp --type member --field name --field email --field password --action account.signUp \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Una contraseña se comprueba con las reglas del sitio, se entrega a la acción y no se guarda en ningún otro lugar. [Un formulario de registro](/docs/walkthroughs/a-sign-up-form/) crea este.

## Lo que ha enviado la gente

```sh
bunx crombolo login
bunx crombolo entries list tableBookings --state submitted
bunx crombolo entries show <id>
bunx crombolo entries approve --id <id>
bunx crombolo entries export tableBookings --out bookings.csv
bunx crombolo entries delete --all-forms --where email=ada@example.com --dry-run
```

Las respuestas se leen en tu nombre, así que inicia sesión primero. `entries list` sin formulario muestra las de todos, y `--page "/Home/Visit us"` solo las enviadas desde esa página. `entries delete` sin `--dry-run` las borra, con todas las copias de lo que contienen: es la forma de atender a quien pide que se borren sus datos.

## Quitar un formulario

```sh
bunx crombolo forms remove tableBookings --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

Un formulario que elige una página o que dibuja un componente no se quita hasta que nada lo use. Sus respuestas se conservan.

Todos los comandos de esta guía que cambian un tipo o quitan un formulario admiten `--dry-run`, para decir qué cambiaría sin cambiar nada.

## Formularios anteriores a la 0.109

Antes, los formularios se guardaban en `components/forms/<name>.form.ts`, con controladores para lo que hacía el envío. Ahora no se leen. Actualiza los paquetes y convierte después el sitio con un comando, antes de arrancarlo:

```sh
bunx crombolo upgrade check          # each form, and what it becomes
bunx crombolo upgrade check --fix
```

Las respuestas se quedan donde están. Un formulario que no se puede convertir entero se deja como estaba, con el motivo y lo que hay que escribir.

## Y ahora qué

- [Un formulario de contacto](/docs/walkthroughs/a-contact-form/), paso a paso.
- [Usuarios y grupos](/docs/guides/users-and-groups/): quién lee las respuestas.
- Los comandos [`types` y `forms`](/docs/reference/command-line/types/) y los comandos [`entries`](/docs/reference/command-line/content/), con todas sus opciones.
