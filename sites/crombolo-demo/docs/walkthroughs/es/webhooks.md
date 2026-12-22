---
title: Webhooks
summary: Avisa a otro servicio cada vez que se publica una página.
---

Un webhook llama a una dirección tuya cuando algo cambia en el sitio.

## Prepáralo

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Envía un webhook

Avisa a otro servicio cada vez que se publica una página.

```sh
bunx crombolo webhooks new published --url https://example.test/hook --event content-published
```

> Verás `added the webhook "published"`. `bunx crombolo webhooks events` muestra los demás eventos.

### Y ahora qué

Arranca el sitio de nuevo con `bun start`. [Usuarios y grupos](/docs/guides/users-and-groups/#webhooks) explica cómo enviar un secreto con cada llamada y elegir qué páginas cuentan.
