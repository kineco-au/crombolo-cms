---
title: Ayudar a los visitantes a encontrar lo que buscan
summary: Mira qué buscaron los visitantes sin encontrarlo y enseña a la búsqueda otras palabras para lo mismo.
---

Los visitantes no siempre usan tus palabras. Verás qué buscan y harás que *rolls* encuentre algo que tú llamas de otra forma.

## Mira qué buscan

### Busca como un visitante

Tu sitio aún no tiene un cuadro de búsqueda, así que pregunta como lo haría una aplicación, dos veces.

```sh
curl "http://localhost:8080/crombolo/delivery/api/v2/search?term=rolls"
curl "http://localhost:8080/crombolo/delivery/api/v2/search?term=rolls"
```

> Verás `"total":0`: nada en el sitio dice *rolls*.

### Lee la lista

Las búsquedas se cuentan en unos 15 segundos.

```sh
bunx crombolo site-searches list
bunx crombolo site-searches list --nothing-found
```

> Verás `rolls`, cuántas veces y `nothing found`. Solo se guardan las palabras, nunca quién buscó.

## Enséñale otras palabras

### Inicia Typesense

La búsqueda incluida en Crombolo no tiene sinónimos. [Typesense](https://typesense.org) sí, y además perdona las faltas de ortografía. Inicia uno en Docker.

```sh
docker run -d --name riverside-search -p 8108:8108 \
  typesense/typesense:30.2 --data-dir /tmp --api-key riverside
bun add @crombolo/typesense
```

Indícaselo al sitio en `.env`:

```sh .env
TYPESENSE_URL=http://localhost:8108
TYPESENSE_KEY=riverside
```

y en su configuración, conservando lo que ya haya en ella.

```ts crombolo.config.ts
import { defineConfig } from '@crombolo/crombolo'
import { typesenseSiteSearch } from '@crombolo/typesense'

export default defineConfig({
  siteName: 'Riverside Bakery',
  search: {
    site: () =>
      typesenseSiteSearch({ url: process.env.TYPESENSE_URL, key: process.env.TYPESENSE_KEY }),
  },
})
```

```sh
bunx crombolo restart
```

> Verás `the new server is serving`. La nueva búsqueda se llena sola con tus páginas en unos segundos.

### Añade las palabras

```sh
bunx crombolo synonyms add rolls home --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo synonyms check
```

> Verás `added    rolls, home` y después `Typesense holds the same synonyms.` Si dice `missing`, vuelve a comprobarlo en unos segundos.

### Busca otra vez

```sh
bunx crombolo search rolls
```

> Verás la página de inicio, aunque no dice *rolls*.

### Cambia de idea

```sh
bunx crombolo synonyms update rolls --add buns --workspace "My changes" --new
bunx crombolo synonyms remove rolls --yes --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes --accept-lossy file-removed
```

> Verás las palabras como `saved` y después como `removed`.

### Y ahora qué

[Los comandos de sinónimos](/docs/reference/command-line/content/#synonyms-add) guardan palabras para un solo idioma.
