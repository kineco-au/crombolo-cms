---
title: Un sitio en varios idiomas
summary: Añade francés y alemán, escribe uno por tu cuenta, envía el otro a traducir y deja que los visitantes cambien de idioma.
---

Añadirás francés y alemán al sitio, cada uno en su propia dirección. El francés lo escribes tú; el alemán va a un traductor en un archivo y vuelve para que lo revises antes de publicarlo. Un selector en cada página enlaza con las demás versiones.

## Añade los idiomas

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Añade francés y alemán

Añade los dos idiomas; cada uno muestra el inglés donde una página aún no tiene nada en él.

```sh
bunx crombolo languages add fr-FR --fallback en-US
bunx crombolo languages add de-DE --fallback en-US
```

> Verás `French (France) (fr-FR)` y después `German (Germany) (de-DE)`, cada uno añadido a los idiomas del sitio.

### Deja que las páginas varíen según el idioma

Deja que una página, y su título, se escriban una vez en cada idioma.

```sh
bunx crombolo types update contentPage --vary-by-culture --workspace "My changes" --new
bunx crombolo types property update contentPage title --vary-by-culture \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `varies by language`, primero para la página y después para su título.

### Da a cada idioma su dirección

Sirve el francés en `/fr/` y el alemán en `/de/`, y deja el inglés en `/`.

```sh
bunx crombolo domains set /Home --host /fr=fr-FR --host /de=de-DE
```

> Verás `wrote    domains.ts`, el archivo que guarda las direcciones del sitio, y la página de inicio asociada a `/fr` y `/de`.

## Escribe tú el francés

### Escribe la página de inicio en francés

Da a la página de inicio un nombre y un título en francés, y publícalos.

```sh
bunx crombolo content update /Home --culture fr-FR --name Accueil --set title=Accueil \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás `saved  /Home`, `named "Accueil"` y después `published`. La página en inglés queda como estaba.

## Traduce las palabras que rodean a las páginas

### Añade una palabra

Los textos que usan las plantillas, como el de un botón, se guardan en el diccionario.

```sh
bunx crombolo dictionary set Nav.Visit --culture en-US "Visit us"
```

> Verás `created  Nav.Visit`.

### Encuentra lo que falta por traducir

```sh
bunx crombolo dictionary list --missing fr-FR
```

> Verás `Nav.Visit`, que aún no tiene francés.

### Tradúcela

```sh
bunx crombolo dictionary set Nav.Visit --culture fr-FR "Nous trouver"
```

> Verás `updated  Nav.Visit`. Vuelve a mostrar la lista y ya no estará.

### Cámbiale el nombre

Al cambiar el nombre se conservan las traducciones. Cámbialo también en las plantillas que lo usen.

```sh
bunx crombolo dictionary rename Nav.Visit Nav.FindUs
```

> Verás `renamed Nav.Visit to Nav.FindUs`.

## Envía el alemán a traducir

### Mira qué falta por traducir

Pregunta qué idiomas de la página de inicio faltan todavía por traducir.

```sh
bunx crombolo translation status /Home
```

> Verás `de-DE  not translated`.

### Envía la página de inicio

Envía la página a traducir al alemán, como un trabajo.

```sh
bunx crombolo translation send /Home --to de-DE
```

> Verás el identificador del trabajo, y después `Home, German (Germany)` y `waiting for its translation`.

### Escríbelo en un archivo para el traductor

Escribe el trabajo en un archivo XLIFF, el formato que leen las herramientas de traducción, indicando su página y su idioma.

```sh
bunx crombolo translation export /Home --to de-DE --out home-de.xlf
```

> Verás `wrote    home-de.xlf`. Envía ese archivo a tu traductor.

### Añade la traducción

El traductor añade el alemán después de cada texto en inglés, en un `<target>`. Haz lo mismo: añade los dos `<target>` a `home-de.xlf`. Tu archivo tiene el identificador del trabajo donde este muestra `JOB-ID`.

```xml home-de.xlf
<?xml version="1.0" encoding="UTF-8"?>
<xliff xmlns="urn:oasis:names:tc:xliff:document:2.0" version="2.0" srcLang="en-US" trgLang="de-DE">
  <file id="f1" original="crombolo:JOB-ID/11cf175e-b870-5d86-ba03-2a5cc57a3c52">
    <notes><note>Home</note></notes>
    <unit id="u1" name="Name">
      <segment id="s1"><source xml:space="preserve">Home</source><target xml:space="preserve">Startseite</target></segment>
    </unit>
    <unit id="u2" name="Title">
      <segment id="s1"><source xml:space="preserve">Home</source><target xml:space="preserve">Willkommen</target></segment>
    </unit>
  </file>
</xliff>
```

> Todavía no verás nada: el archivo se comprueba al recuperarlo.

### Recupéralo

Recupera la traducción en un espacio de trabajo propio, donde espera a que la revises. El archivo dice a qué trabajo pertenece.

```sh
bunx crombolo translation import home-de.xlf
```

> Verás `Home: 2 text(s), 2 taken`, y el trabajo `in review in the workspace "Translation: Home, German (Germany)"`. En el sitio no ha cambiado nada todavía.

### Repásala

Mira qué cambia la traducción.

```sh
bunx crombolo workspace diff "Translation: Home, German (Germany)"
```

> Verás el `title` de la página de inicio y su nombre en alemán, `@name:de-DE`.

### Fusiónala

Lleva la traducción al sitio.

```sh
bunx crombolo translation merge /Home --to de-DE --yes
```

> Verás `published`.

### Comprueba que está al día

Vuelve a preguntar qué idiomas se han quedado atrás.

```sh
bunx crombolo translation status /Home
```

> Verás `de-DE  up to date`. Si después cambias el inglés, el alemán aparecerá como atrasado, listo para enviarlo de nuevo.

## Deja que los visitantes cambien de idioma

### Añade un selector de idioma

Cambia la vista de la página para que cada página enlace consigo misma en los demás idiomas.

```tsx components/content-types/contentPage.tsx
import type { PageProps } from '@crombolo/crombolo'
import type { contentPage } from './contentPage.type.ts'

const NAMES: Record<string, string> = { 'en-US': 'English', 'fr-FR': 'Français', 'de-DE': 'Deutsch' }

export default function ContentPage({ model, culture, urls }: PageProps<typeof contentPage>) {
  const languages = urls.alternates(model).filter((version) => version.culture)
  return (
    <html lang={culture ?? 'en'}>
      <body>
        <nav aria-label="Languages">
          {languages.map((version) => (
            <a href={version.url} hreflang={version.culture} lang={version.culture}>
              {NAMES[version.culture as string] ?? version.culture}
            </a>
          ))}
        </nav>
        <h1>{model.text('title')}</h1>
      </body>
    </html>
  )
}
```

> Todavía no verás nada: la vista se comprueba al arrancar el sitio.

> **¿Tu página ya muestra bloques o un formulario?** Conserva esas líneas y añade la línea `languages` y el `<nav>`.

### Míralo en el sitio

Arranca el sitio de nuevo, con una contraseña nueva que anotar.

```sh
bun start
```

> Verás la página de inicio en inglés en <http://localhost:8080/>, en francés en <http://localhost:8080/fr/> y en alemán en <http://localhost:8080/de/>, cada una con enlaces a las otras dos.

### Y ahora qué

[Tipos de contenido](/docs/guides/schema-as-code/#languages-and-addresses) explica cómo cambiar, ordenar y quitar idiomas, y cómo elegir el predeterminado.
