---
title: Llevar el sitio a otro servidor
summary: Empaqueta todo el sitio en un paquete y arranca un segundo sitio a partir de él.
---

Exportarás las páginas del sitio como archivos, reunirás todo en un paquete y lo ejecutarás en otro lugar.

## Empaquétalo

### Detén el sitio

Pulsa Ctrl+C en la terminal donde se ejecuta el sitio, para que los siguientes comandos puedan cambiarlo.

> Verás que el sitio se detiene y vuelve el símbolo del sistema.

### Empaqueta el sitio

Exporta las páginas como archivos y reúne todo el sitio en un paquete.

```sh
bunx crombolo content export --root /Home
bunx crombolo site build . --out ../bakery-bundle
```

> Verás las páginas escritas en `content/` y después `wrote ../bakery-bundle`, firmado con la clave del propio sitio.

## Ejecútalo

### Llévalo

Crea un segundo sitio, haz que confíe en el sitio que firmó el paquete (un sitio nuevo solo confía en sí mismo) y arráncalo a partir del paquete.

```sh
mkdir ../bakery-copy && cd ../bakery-copy
bunx @crombolo/cli@latest init --name "Riverside Bakery" --empty
bun install
bunx crombolo keys trust "Riverside Bakery" --bundle ../bakery-bundle --site
bunx crombolo start --bundle ../bakery-bundle --publish --replace-files
```

> Verás las mismas páginas servidas desde el sitio nuevo. Para reemplazar todo un entorno, consulta [Sitios remotos](/docs/guides/remotes/) y [Despliegue](/docs/guides/deploying/).

### Lo que has creado

Todo lo que has preparado está en tres carpetas, listo para confirmarlo en git.

```text
schema/        the site's settings: languages, member types and user groups
components/    its types, forms and workflows, and their views
content/       its pages, exported as files
```

> Verás cada cambio en una revisión como cualquier otro código. También puedes editar un archivo a mano: se comprueba y se aplica igual que el cambio de un comando.

### Y ahora qué

[Despliegue](/docs/guides/deploying/) explica cómo funcionar en producción, y [Sitios remotos](/docs/guides/remotes/) cómo enviar cambios directamente a un sitio en marcha.
