---
title: Preparar las aprobaciones
summary: Haz que los editores del sitio aprueben los cambios antes de publicarlos.
---

Crearás un grupo de editores y después un flujo de trabajo con el que aprueban cada cambio en las páginas del sitio.

## Prepáralo

### Añade un grupo de editores

Crea un grupo para las personas que aprueban el contenido del sitio y únete a él.

```sh
bunx crombolo users groups new editors --name Editors --section site --section pages \
  --section approvals --start-at root --permission pages:read --permission pages:publish --language all
bunx crombolo users update <your username> --group editors
```

> Verás el grupo añadido y después a ti en él.

### Crea un flujo de trabajo

Escribe con un solo comando un flujo de trabajo en el que los editores aprueban todas las páginas.

```sh
bunx crombolo workflows new signOff --name "Sign off" --content-type contentPage --approver editors
```

> Verás el flujo de trabajo añadido.

### Añade una segunda etapa

Añade una revisión legal después de los editores, en la que deben aprobar todos los miembros del grupo.

```sh
bunx crombolo users groups new legal --name Legal --section site --section pages \
  --section approvals --start-at root --permission pages:read --language all
bunx crombolo workflows stage add signOff legal --approver legal --required all
bunx crombolo workflows check
```

> Verás la etapa añadida. `workflows check` nombra cualquier etapa en cuyo grupo no haya nadie que pueda aprobar.

### Invita a quien apruebe

Nadie aprueba un cambio que ha enviado, así que invita a alguien para que apruebe contigo.

```sh
bunx crombolo users invite maya@example.com --name "Maya Ortiz" --group editors --group legal
```

> Verás el enlace con el que Maya define su contraseña. Ábrelo en una ventana privada y define una: `bunx crombolo workflows check` encuentra entonces a alguien para cada etapa.

### Qué cambia

A partir de ahora, un cambio en una página se hace en un espacio de trabajo y se envía a aprobación. Un cambio hecho en Main se rechaza, con `Nothing was changed: Sign off covers "Home": make the change in a workspace.`

### Y ahora qué

[Enviar un espacio de trabajo a aprobación](/docs/walkthroughs/send-for-approval/) hace el primer cambio.
