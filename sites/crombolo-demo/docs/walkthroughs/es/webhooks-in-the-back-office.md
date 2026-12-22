---
title: Webhooks en el panel
summary: Avisa a otro servicio cada vez que se publica una página.
---

Un webhook llama a una dirección tuya cuando algo cambia en el sitio.

## Prepáralo

### Envía un webhook

En el panel, abre **Settings**, luego **Webhooks**, y elige **Create**. Llámalo *Published*. En **URL** escribe `https://example.test/hook`, en **Events** elige **Content Published**, y elige **Save**.

> Verás el webhook en la lista, **Enabled**. Sus **Deliveries** muestran cada llamada que hace.

### Y ahora qué

[Usuarios y grupos](/docs/guides/users-and-groups/#webhooks) explica cómo enviar un secreto con cada llamada y elegir qué páginas cuentan.
