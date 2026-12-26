---
title: Añadir una extensión
summary: Instala una extensión, elige qué puede hacer y vuelve a quitarla.
---

Añadirás *Redirects*, que da al panel una pantalla para enviar direcciones antiguas a otras nuevas.

## Instálala

### Mira qué pide

Pídela sin aceptar nada.

```sh
bunx crombolo extension install @crombolo/simple-redirects
```

> Verás lo que pide, cada cosa como `not granted`, y `Nothing was installed.`

### Acepta e instala

Nombra cada cosa que aceptas.

```sh
bunx crombolo extension install @crombolo/simple-redirects \
  --grant content.read --grant redirects.read --grant redirects.write
bunx crombolo restart
```

> Verás qué puede ver y cambiar, dónde se compiló y `is installed`. Tras el reinicio, **Settings** tiene **Redirects** en el panel.

### Mira lo que tienes

```sh
bunx crombolo extension list
```

> Verás la extensión, su versión y qué se le concedió, quién lo hizo y cuándo.

## Quítala

### Desactívala por ahora

```sh
bunx crombolo extension disable redirects
bunx crombolo extension enable redirects
```

> Verás que se desactiva y después se activa otra vez.

### Elimínala

```sh
bunx crombolo extension uninstall @crombolo/simple-redirects --yes
bunx crombolo restart
```

> Verás qué elimina en `removes` y qué conserva en `keeps`. Sus datos se quedan, por si vuelves a instalarla; `--drop-data` los elimina también.

### Y ahora qué

[Escribir una extensión](/docs/guides/extensions/) crea una propia.
