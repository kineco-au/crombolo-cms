---
title: Crear una página con Claude
summary: Conecta Claude Code a tu sitio, haz que escriba una página y publícala.
---

Claude puede trabajar en tu sitio en tu nombre: lee y cambia páginas con los mismos comandos que ejecutas tú, con tus permisos, y pregunta antes de hacer algo que no puede deshacer.

## Conecta Claude

### Inicia sesión con tu usuario

Con el sitio en marcha, inicia sesión en la línea de comandos, para que lo que cambie Claude quede registrado como tuyo.

```sh
bunx crombolo login
```

> Verás un código, y el panel abierto para aprobarlo. Cuando lo permitas, verás `signed in to` y tu nombre.

### Añade tu sitio a Claude Code

En la carpeta del sitio, indica a Claude Code cómo llegar a él.

```sh
claude mcp add crombolo -- bunx crombolo mcp
```

> Verás que Claude Code dice que ha añadido el servidor crombolo.

### Comprueba que está conectado

Muestra los servidores a los que llega Claude Code.

```sh
claude mcp list
```

> Verás crombolo, marcado como conectado.

## Crea una página

### Permite páginas debajo de Home

Permite que haya una página debajo de otra. Claude cambia páginas, no sus tipos, a menos que le permitas más.

```sh
bunx crombolo types update contentPage --allow-child contentPage --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --yes
```

> Verás que permite páginas debajo de ella.

### Pídela

Arranca Claude en la carpeta del sitio y pide una página.

```sh
claude
```

Después escribe:

```text
Make a page called "Opening hours" under Home, in a new workspace called "Opening hours".
```

> Verás que Claude pide usar las herramientas de Crombolo para crear la página. Permite cada una, y dirá cuándo está lista en el espacio de trabajo.

### Publícala

Nada está publicado hasta que lo publiques.

```sh
bunx crombolo workspace publish "Opening hours" --yes
```

> Verás `published`.

### Mírala

Abre la página y compruébala en la línea de comandos.

> Verás la página en <http://localhost:8080/opening-hours>. `bunx crombolo content show "/Home/Opening hours"` la muestra publicada, y `bunx crombolo audit list` muestra el cambio como tuyo, hecho a través de Claude.

### Y ahora qué

[Agentes](/docs/guides/agents/) explica qué puede hacer Claude y cómo permitirle menos o más, y cómo conectar desde claude.ai un sitio que está en línea.
