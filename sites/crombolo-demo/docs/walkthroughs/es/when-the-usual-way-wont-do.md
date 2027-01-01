---
title: Cuando lo habitual no sirve
summary: Publica sin aprobación, importa un sitio, pasa el trabajo a otra persona o desactiva las aprobaciones.
---

Las aprobaciones valen para todos. Estas son las formas de saltárselas, y cada una queda en el registro de auditoría.

## Las formas de saltárselas

### Publica sin aprobación

Un administrador siempre puede publicar un espacio de trabajo que espera aprobación, dando un motivo. Se avisa a quienes aprueban.

```sh
bunx crombolo workspace publish "Spring update" --without-approval --reason "The spring menu starts today" --yes
```

> Verás `published without the approval of "Sign off"`. La página de inicio dice *Spring at the bakery*.

### Sáltate un flujo de trabajo

Permite que quienes publican se salten el flujo de trabajo y envía después un cambio sin pasar por él.

```sh
bunx crombolo workflows update signOff --publishers-may-skip
bunx crombolo workspace open "Opening hours"
bunx crombolo content update /Home --workspace "Opening hours" --set title="Open from seven"
bunx crombolo workspace send "Opening hours" --without-approval signOff
```

> Verás el flujo de trabajo modificado y después `Opening hours published` y `Sign off skipped`.

### Importa un sitio

Una importación va a un espacio de trabajo, que hay que enviar a aprobación si un flujo de trabajo cubre sus páginas. Un administrador puede publicarla sin esperar:

```sh
bunx crombolo site apply site.tgz --workspace "My changes" --new
bunx crombolo workspace publish "My changes" --without-approval --reason "The spring menu starts today" --yes
```

> Verás las páginas que cubre un flujo de trabajo y después `published without the approval of "Sign off"`.

### Pasa el trabajo a otra persona

Al quitarle permisos a alguien, se pregunta quién se queda con sus espacios de trabajo. Nombra a la nueva persona al quitárselos.

```sh
bunx crombolo users update ada@example.com --remove-group editors --new-owner jonas@example.com
```

> Verás el cambio guardado, y los espacios de trabajo de Ada son ahora de Jonas.

### Desactiva un flujo de trabajo

Desactiva el flujo de trabajo. Un espacio de trabajo que aún espere en él se nombra antes con `--accept` o `--reject`.

```sh
bunx crombolo workflows off signOff
```

> Verás `turned off signOff`. El sitio funciona como si nunca se hubieran preparado las aprobaciones.
