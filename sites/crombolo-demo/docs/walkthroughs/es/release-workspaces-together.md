---
title: Publicar varios espacios de trabajo juntos
summary: Reúne varios espacios de trabajo en una versión y publícalos todos a la vez.
---

## Prepara dos espacios de trabajo

### Permite páginas debajo de Home

Permite que haya una página debajo de otra.

```sh
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás que permite páginas debajo de ella.

### Crea el primero

Abre un espacio de trabajo y cambia en él el título de la página de inicio.

```sh
bunx crombolo workspace open "Spring menu"
bunx crombolo content update /Home --workspace "Spring menu" --set title="Our spring menu is here"
```

> Verás `saved /Home`. El sitio sigue como estaba.

### Crea el segundo

Abre otro, cambia el mismo título y añade una página.

```sh
bunx crombolo workspace open "Opening hours"
bunx crombolo content update /Home --workspace "Opening hours" --set title="Open until six"
bunx crombolo content new "/Home/Opening hours" --workspace "Opening hours" --type contentPage --set title="Opening hours"
```

> Verás los dos cambios guardados en *Opening hours*.

## Reúnelos

### Crea la versión

Una versión (*release*) es un conjunto de espacios de trabajo que se publican juntos.

```sh
bunx crombolo release new "Spring opening" --add "Spring menu,Opening hours"
```

> Verás la versión, con los dos espacios de trabajo.

> **¿Un espacio de trabajo necesita aprobación?** La versión la espera e indica qué espacio de trabajo falta.

## Resuelve un conflicto

### Elige un título

Hay un conflicto cuando dos espacios de trabajo cambian lo mismo de forma distinta, como el título de una página. Puede surgir al reunirlos en una versión, o más tarde si alguien cambia uno de ellos. Los cambios en partes distintas de una página no entran en conflicto.

Los dos cambian el título de la página de inicio, así que la versión indica **1 conflict**.

```sh
bunx crombolo release show "Spring opening"
bunx crombolo release settle "Spring opening" --take "Spring menu"
```

> Verás el conflicto y después que la versión está lista.

## Publícalos

### Prográmala

Indica una fecha y una hora futuras.

```sh
bunx crombolo release publish "Spring opening" --at 2027-03-01T09:00:00Z --yes
```

> Verás cuándo se publicará. Mientras espera, ninguno de los dos se puede cambiar.

### Publícala ahora

Quita la programación y publícala.

```sh
bunx crombolo release unschedule "Spring opening"
bunx crombolo release publish "Spring opening" --yes
```

> Verás el título nuevo y la página *Opening hours* en el sitio, publicados a la vez.

> **¿Un espacio de trabajo va con retraso?** `bunx crombolo release remove "Spring opening" "Opening hours"` lo quita, y el resto se puede publicar sin él.
