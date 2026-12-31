---
title: Desplegar desde CI
summary: Haz que GitHub Actions lleve los cambios del sitio a su copia alojada cada vez que subas código.
---

Dejarás que un trabajo de GitHub Actions despliegue el sitio cada vez que subas código a `main`. Necesitas el sitio en un repositorio de GitHub y una copia en marcha en un servidor con `CROMBOLO_REMOTE_ACCESS=all`, como explica [Despliegue](/docs/guides/deploying/). Más abajo, `https://riverside.example.com` representa su dirección y `you/riverside-bakery` tu repositorio.

## Prepárate

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Guarda las páginas como archivos

Un despliegue envía lo que contiene el repositorio, así que escribe las páginas en él.

```sh
bunx crombolo content export --root /Home
```

> Verás `wrote    content/pages/home.ts`. Confirma la carpeta en git y súbela a GitHub.

## Confía en el trabajo

### Da nombre al sitio alojado

Da un nombre a la copia alojada, para que los siguientes comandos puedan llegar a ella.

```sh
bunx crombolo profile add production https://riverside.example.com
```

> Verás `added    production  Riverside Bakery`, ya que comprueba que la dirección es de verdad la de tu sitio.

### Inicia sesión en él

Inicia sesión en la copia alojada como su administrador.

```sh
bunx crombolo login --profile production
```

> Verás un código, y el sitio alojado abierto en tu navegador para aprobarlo. Comprueba que los códigos coinciden y apruébalo; después verás `signed in to production`.

### Confía en el trabajo

Deja que despliegue un trabajo de la rama `main` de tu repositorio. Demuestra quién es con el inicio de sesión de GitHub, así que no se guarda ninguna contraseña en GitHub.

```sh
bunx crombolo remote trust add --profile production --name Deploys --provider github \
  --repository you/riverside-bakery --branch main \
  --may push --may push-protected --may apply-types --may install-code
```

> Verás `added  Deploys: GitHub you/riverside-bakery branch main`, después lo que puede hacer, y `never used`.

## Despliega cada vez que subas código

### Añade el workflow

Escribe el trabajo que GitHub ejecuta cada vez que subes código a `main`.

```yaml .github/workflows/deploy.yml
name: Deploy
on:
  push:
    branches: [main]
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    env:
      CROMBOLO_PROFILE_URL: https://riverside.example.com
      CROMBOLO_PROFILE_ENVIRONMENT: production
    steps:
      - uses: actions/checkout@v5
      - uses: oven-sh/setup-bun@v2
      - run: bun install --frozen-lockfile
      - run: bunx crombolo site deploy --yes
```

> Todavía no verás nada. Confírmalo en git y súbelo: el trabajo Deploy se ejecuta en la pestaña Actions de tu repositorio y termina con "Deployed: the change … is live on riverside.example.com".

### Cambia algo

Cambia el título de la página de inicio y escríbelo en el repositorio.

```sh
bunx crombolo content update /Home --set title="Fresh every morning" --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
bunx crombolo content export --root /Home
```

> Verás `saved  /Home` y después `wrote    content/pages/home.ts`. Confírmalo en git y súbelo; cuando termine el trabajo, <https://riverside.example.com/> mostrará el título nuevo.

### Mira lo que hizo

Muestra los cambios hechos en la copia alojada.

```sh
bunx crombolo changes --profile production
```

> Verás cada despliegue, los más recientes primero, con el nombre `deploy`. El registro del trabajo indica el comando que deshace uno.

### Y ahora qué

[Despliegue](/docs/guides/deploying/) explica lo que necesita un sitio en producción, y [Sitios remotos](/docs/guides/remotes/#in-a-pipeline) cómo hacerlo con GitLab y qué más se le puede permitir a un trabajo.
