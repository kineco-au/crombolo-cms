---
title: Enviar un espacio de trabajo a aprobación
summary: Haz un cambio, envíalo a quienes aprueban y actúa según lo que digan.
---

Cambiarás una página en un espacio de trabajo, la enviarás a aprobación, la retirarás y la volverás a enviar.

## Pide la aprobación

### Cambia una página

Abre un espacio de trabajo y cambia en él el título de la página de inicio.

```sh
bunx crombolo workspace open "Spring update"
bunx crombolo content update /Home --workspace "Spring update" --set title="Spring at the bakery" --publish
```

> Verás `opened "Spring update"`, y después `saved /Home` y `published`. El sitio sigue como estaba hasta que se apruebe el cambio.

### Envíalo

Envía el espacio de trabajo a quienes aprueban, con una nota para ellos.

```sh
bunx crombolo workspace send "Spring update" --note "Ready for spring"
```

> Verás `Spring update waiting for approval` y después la etapa en la que espera, `Sign off › Approval (0/1) waiting`. Sus páginas son de solo lectura hasta que se apruebe o se devuelva.

> **¿No debería publicarse de inmediato?** Permite que las solicitudes digan cuándo con `bunx crombolo workflows update signOff --scheduling`. Después, `--at 2027-03-01T09:00:00Z` lo publica a esa hora una vez aprobado.

### Retíralo

¿Has cambiado de idea? Retíralo y podrás volver a cambiar el espacio de trabajo.

```sh
bunx crombolo workspace withdraw "Spring update"
```

> Verás `Spring update withdrawn` y después `Sign off withdrawn`.

### Vuelve a enviarlo

Envíalo una vez más, para que quienes aprueban lo tengan por revisar.

```sh
bunx crombolo workspace send "Spring update" --note "Ready for spring"
```

> Verás el espacio de trabajo enviado de nuevo a *Sign off*.

### Cuando lo devuelven

Quienes aprueban marcan cada cambio como aceptado o rechazado, con una nota. Inicia sesión con `bunx crombolo login` y `bunx crombolo approvals show "Spring update"` los muestra. Corrige lo rechazado, o devuelve una página a como está en Main con `bunx crombolo workspace undo "Spring update" /Home`, y vuelve a enviarlo.

### Y ahora qué

[Revisar y aprobar](/docs/walkthroughs/review-and-approve/) es la otra parte.
