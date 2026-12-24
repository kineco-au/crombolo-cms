---
title: Revisar y aprobar
summary: Mira un espacio de trabajo enviado a aprobación, y apruébalo o devuélvelo.
---

Revisarás un espacio de trabajo que te espera, marcarás sus cambios y lo aprobarás.

## Revísalo

### Inicia sesión como Maya

Nadie aprueba un cambio que ha enviado, y las aprobaciones se hacen en tu nombre, así que inicia sesión como Maya.

```sh
bunx crombolo login
```

> Verás `Approve this sign-in at`, una dirección y un código que comprobar. Apruébalo en el panel, con la sesión de maya@example.com, y el comando dirá `signed in to` y el sitio, como Maya.

### Encuéntralo

Muestra lo que te espera y mira después *Spring update*.

```sh
bunx crombolo approvals list --waiting-for-me
bunx crombolo approvals show "Spring update"
```

> Verás *Spring update* a la espera de *Sign off*, quién lo envió, su nota y cada cambio que hace.

### Marca cada cambio

Acepta la página de inicio. Un rechazo lleva `--reject --note` con el motivo.

```sh
bunx crombolo approvals mark "Spring update" Home --accept
```

> Verás el cambio marcado como aceptado.

### Apruébalo

Maya decide en las dos etapas, así que aprueba una vez en cada una. Cuando aprueba la última etapa, el espacio de trabajo se publica y sus páginas quedan publicadas, o esperan a su hora de publicación.

```sh
bunx crombolo approvals approve "Spring update"
bunx crombolo approvals approve "Spring update"
```

> Verás cada aprobación. La página de inicio en <http://localhost:8080/> dice *Spring at the bakery*.

### O devuélvelo

`bunx crombolo approvals send-back "Spring update" --note "…"` lo devuelve a quien lo envió, con tus marcas y notas.
