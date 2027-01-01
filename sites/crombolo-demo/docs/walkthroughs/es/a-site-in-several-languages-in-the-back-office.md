---
title: Un sitio en varios idiomas en el panel
summary: Añade francés y alemán, escribe uno por tu cuenta, envía el otro a traducir y deja que los visitantes cambien de idioma.
---

Añadirás francés y alemán al sitio, cada uno en su propia dirección. El francés lo escribes tú; el alemán va a un traductor en un archivo y vuelve para que lo revises antes de publicarlo. Un selector en cada página enlaza con las demás versiones.

## Añade los idiomas

### Añade francés y alemán

En el panel, abre **Site**, luego **Translation**, y elige el signo más junto a **Languages**. Elige *French (France)* y, en **Fallback language**, elige *English (United States)*. Elige **Save**. Haz lo mismo con *German (Germany)*.

> Verás el francés y el alemán junto al inglés en la lista de **Languages**.

## Prepara el sitio

### Deja que las páginas varíen según el idioma

Qué campos varían según el idioma, la dirección de cada idioma y el selector de cada página son código. Detén el sitio con Ctrl+C y prepáralos para los nuevos idiomas.

```sh
bunx crombolo types update contentPage --vary-by-culture --workspace "My changes" --new
bunx crombolo types property update contentPage title --vary-by-culture \
  --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo domains set /Home --host /fr=fr-FR --host /de=de-DE
```

> Verás `varies by language`, primero para la página y después para su título, y luego `wrote    domains.ts`.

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

```sh
bun start
```

> Verás que el sitio arranca, con una contraseña nueva que anotar. Inicia sesión en el panel con ella.

## Escribe tú el francés

### Escribe la página de inicio en francés

Abre **Site**, luego **Content**, luego **Home**. Elige **Edit in workspace**. Cambia la página al francés en el menú que hay al final de su nombre, llámala *Accueil*, dale el título *Accueil* y elige **Save** y después **Save** con el francés elegido. Elige **Publish** junto al nombre del espacio de trabajo y después **Publish** en la página que se abre.

> Verás publicada la página en francés. La página en inglés queda como estaba.

## Envía el alemán a traducir

### Envía la página de inicio

En las acciones junto a la página de inicio, elige **New translation job**. En **Languages**, marca el alemán y elige **Send**.

> Verás el trabajo en **Translations**, a la espera de su traducción.

### Descárgalo para el traductor

Abre el trabajo y elige **Download file**.

> Verás descargado `Home-German-Germany.xlf`. Envía ese archivo a tu traductor.

### Añade la traducción

El traductor añade el alemán después de cada texto en inglés, en un `<target>`. Haz lo mismo: en el archivo, añade `<target xml:space="preserve">Startseite</target>` después del `<source>` del nombre, y `<target xml:space="preserve">Willkommen</target>` después del del título.

> Todavía no verás nada: el archivo se comprueba al recuperarlo.

### Recupéralo

Abre de nuevo el trabajo, elige **Upload translation** y selecciona el archivo.

> Verás el trabajo *In review*, en un espacio de trabajo propio. En el sitio no ha cambiado nada todavía.

### Repásala y publícala

Elige **In review** para abrir el espacio de trabajo del encargo. Elige **View all changes** para ver qué cambia la traducción, después **Back**, y **Publish** en **Scheduling**.

> Verás el nombre y el título en alemán de la página de inicio publicados.

## Deja que los visitantes cambien de idioma

### Míralo en el sitio

Abre el sitio en cada idioma.

> Verás la página de inicio en inglés en <http://localhost:8080/>, en francés en <http://localhost:8080/fr/> y en alemán en <http://localhost:8080/de/>, cada una con enlaces a las otras dos.

### Y ahora qué

[Tipos de contenido](/docs/guides/schema-as-code/#languages-and-addresses) explica cómo cambiar, ordenar y quitar idiomas, y cómo elegir el predeterminado.
