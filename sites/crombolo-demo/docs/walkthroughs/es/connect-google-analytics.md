---
title: Conectar Google Analytics
summary: Cuenta las visitas con Google Analytics y consulta las cifras de tus páginas.
---

Conectarás un sitio a Google Analytics. Necesitas una propiedad de Google Analytics tuya; los identificadores de aquí son ejemplos.

## Cuenta las visitas

### Añádelo al sitio

```sh
bun add @crombolo/google-analytics
```

Nómbralo en la configuración del sitio.

```ts crombolo.config.ts
import { defineConfig } from '@crombolo/crombolo'
import { googleAnalytics } from '@crombolo/google-analytics'

export default defineConfig({
  siteName: 'Riverside Bakery',
  analytics: { tools: [googleAnalytics({ key: process.env.GOOGLE_ANALYTICS_KEY })] },
})
```

Conserva lo demás que ya tenga tu configuración.

> Verás `installed @crombolo/google-analytics`, con su versión.

### Conecta tu propiedad

En Google Analytics, busca el *Measurement ID* de tu flujo web y el *Property ID*. Indica los dos.

```sh
bunx crombolo analytics set --tool google-analytics \
  --value measurement=G-ABC123DEF4 --value property=123456789
```

> Verás `Google Analytics: connected` y `counts with  Google Analytics`.

> **¿No se cuenta a nadie?** Las visitas solo se cuentan cuando el visitante acepta en el aviso de cookies del sitio.

## Consulta las cifras

### Dale una clave al sitio

Las cifras necesitan una clave que permita al sitio leer tu propiedad.

- En la [consola de Google Cloud](https://console.cloud.google.com), crea un proyecto y activa la **Google Analytics Data API**.
- En ese proyecto, crea una **cuenta de servicio** y una clave JSON para ella. Se descarga un archivo.
- En Google Analytics, en **Property access management**, añade el correo de la cuenta de servicio como **Viewer**.
- Pon todo el contenido del archivo en `.env` como `GOOGLE_ANALYTICS_KEY`, en una sola línea, y después elimina el archivo. No lo pongas nunca en tu repositorio.

```sh
bunx crombolo restart
bunx crombolo analytics check
```

> Verás `Connected`. Sin una clave añade `Figures need a service account key.`

### Léelas

```sh
bunx crombolo analytics top --days 7
bunx crombolo analytics page /
```

> Verás las páginas más vistas y después las visualizaciones y los visitantes de la página de inicio, comparados con el periodo anterior. Google tarda uno o dos días en calcular las cifras nuevas.

### Y ahora qué

[Los comandos de analítica](/docs/reference/command-line/content/#analytics-leave-out) también dejan un sitio web fuera del recuento.
