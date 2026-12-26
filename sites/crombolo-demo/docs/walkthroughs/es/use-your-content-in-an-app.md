---
title: Usar tu contenido en una aplicación
summary: Lee páginas publicadas como datos desde una aplicación y elige quién puede hacerlo.
---

Todo lo que publicas se puede leer también como datos: desde una aplicación móvil, una pantalla de la tienda u otro sitio.

## Léelo

### Pide la página de inicio

```sh
curl "http://localhost:8080/crombolo/delivery/api/v2/content/item/"
```

> Verás la página de inicio como datos: su `name`, su dirección y su `title` dentro de `properties`.

### Pide las páginas que tiene debajo

```sh
curl "http://localhost:8080/crombolo/delivery/api/v2/content?fetch=children:/"
```

> Verás un `total` y después cada página. Los borradores nunca se incluyen.

## Elige quién puede leerlo

### Pide una clave

Cualquiera puede leer lo que ya es público en tu sitio. Para dejar pasar solo a tus aplicaciones, añade dos líneas a `.env`, con una clave larga tuya.

```sh .env
CROMBOLO_DELIVERY_API_PRIVATE=true
CROMBOLO_DELIVERY_API_KEY=<a long key of your own>
```

```sh
bunx crombolo restart
```

> Verás `the new server is serving`. El sitio sigue abierto para todo el mundo.

### Léelo con la clave

```sh
curl -i "http://localhost:8080/crombolo/delivery/api/v2/content/item/"
curl -H "Api-Key: <your key>" "http://localhost:8080/crombolo/delivery/api/v2/content/item/"
```

> Verás `401` sin la clave, y la página con ella. Guarda la clave en un servidor: cualquiera puede leer lo que hay en una aplicación móvil o en una página web.

### Retira la clave

Cambia la clave en `.env` y reinicia: la anterior deja de funcionar. Quita las dos líneas para volver a abrir el contenido a todo el mundo.

### Y ahora qué

[Harbourstone con Next.js](/docs/walkthroughs/harbourstone-with-nextjs/) construye así un sitio entero.
