import { html, page } from '@crombolo/crombolo/content'
import { callToActionBlock } from '../../components/content-types/callToActionBlock.type.ts'
import { columnsBlock } from '../../components/content-types/columnsBlock.type.ts'
import { heroBlock } from '../../components/content-types/heroBlock.type.ts'
import { homePage } from '../../components/content-types/homePage.type.ts'
import { pointBlock } from '../../components/content-types/pointBlock.type.ts'
import { rolePanelBlock } from '../../components/content-types/rolePanelBlock.type.ts'

export default page(homePage, {
  name: { 'en-US': 'Home', 'es-ES': 'Inicio' },
  values: {
    'en-US': {
      title: 'Crombolo',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'Open source under Apache 2.0',
            heading: 'Crombolo: the open source CMS for the agentic era',
            text: `A back office your editors already know, a command line your developers and their coding agents can drive, and a workspace for every piece of work, so nothing goes live until a person says so.`,
            image: '/crombolo-logo.png',
            imageAsItIs: true,
            primaryLink: [{ path: '/home/editors', name: 'For editors' }],
            secondaryLink: [{ path: '/home/developers', name: 'For developers' }],
          },
        },
        {
          type: columnsBlock,
          alias: 'roles',
          values: {
            columns: [
              {
                type: rolePanelBlock,
                alias: 'editors',
                values: {
                  role: ['editors'],
                  heading: 'Editors keep the tools they know',
                  text: html`<p>An Umbraco-inspired back office: the page tree, drafts, previews and page history, with nothing to retrain.</p>`,
                  image: '/page-editor.jpg',
                },
              },
              {
                type: rolePanelBlock,
                alias: 'developers',
                values: {
                  role: ['developers'],
                  heading: 'Developers and their agents work from the terminal',
                  text: html`<p>Every part of a site is a <code>crombolo</code> command, and every site comes with a guide written for coding agents.</p>`,
                  image: '/cli-agents.jpg',
                },
              },
            ],
          },
        },
        {
          type: columnsBlock,
          alias: 'points',
          values: {
            columns: [
              {
                type: pointBlock,
                alias: 'safe',
                values: {
                  heading: 'Nothing goes live by accident',
                  text: 'Your team works in workspaces, and the right people approve each change before it goes live.',
                  link: [
                    {
                      path: '/home/features/publishing-and-approvals',
                      name: 'Publishing and approvals',
                    },
                  ],
                },
              },
              {
                type: pointBlock,
                alias: 'yours',
                values: {
                  heading: 'Yours to run',
                  text: 'Open source under Apache 2.0, with no licence fees. Start on SQLite and move to Postgres as you grow.',
                  link: [{ path: '/home/documentation/configuration', name: 'Configuration' }],
                },
              },
              {
                type: pointBlock,
                alias: 'upgrades',
                values: {
                  heading: 'Upgrades without the drama',
                  text: 'Crombolo says what an upgrade will need from you, and backs up your data first.',
                  link: [
                    {
                      path: '/home/documentation/command-line/operations',
                      name: 'Upgrade commands',
                    },
                  ],
                },
              },
            ],
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Start a site in a minute',
            text: 'One command sets up a site like this one, content and all.',
            link: [{ path: '/home/getting-started', name: 'Get started' }],
          },
        },
      ],
      intro: `Crombolo is the open source CMS for the agentic era: a familiar back office for editors, a command line for developers and their coding agents, and a workspace for every piece of work.`,
    },
    'es-ES': {
      title: 'Crombolo',
      blocks: [
        {
          type: heroBlock,
          alias: 'hero',
          values: {
            eyebrow: 'Código abierto, con licencia Apache 2.0',
            heading: 'Crombolo: el CMS de código abierto para la era de los agentes',
            text: `Un panel que tus editores ya conocen, una línea de comandos que tus desarrolladores y sus agentes de programación pueden manejar, y un espacio de trabajo para cada trabajo, para que nada se publique hasta que una persona lo diga.`,
            image: '/crombolo-logo.png',
            imageAsItIs: true,
            primaryLink: [{ path: '/home/editors', name: 'Para editores' }],
            secondaryLink: [{ path: '/home/developers', name: 'Para desarrolladores' }],
          },
        },
        {
          type: columnsBlock,
          alias: 'roles',
          values: {
            columns: [
              {
                type: rolePanelBlock,
                alias: 'editors',
                values: {
                  role: ['editors'],
                  heading: 'Los editores conservan las herramientas que conocen',
                  text: html`<p>Un panel inspirado en Umbraco: el árbol de páginas, los borradores, las vistas previas y el historial de cada página, sin nada que volver a aprender.</p>`,
                  image: '/page-editor.jpg',
                },
              },
              {
                type: rolePanelBlock,
                alias: 'developers',
                values: {
                  role: ['developers'],
                  heading: 'Los desarrolladores y sus agentes trabajan desde la terminal',
                  text: html`<p>Cada parte de un sitio es un comando <code>crombolo</code>, y cada sitio trae una guía escrita para los agentes de programación.</p>`,
                  image: '/cli-agents.jpg',
                },
              },
            ],
          },
        },
        {
          type: columnsBlock,
          alias: 'points',
          values: {
            columns: [
              {
                type: pointBlock,
                alias: 'safe',
                values: {
                  heading: 'Nada se publica por accidente',
                  text: 'Tu equipo trabaja en espacios de trabajo, y las personas adecuadas aprueban cada cambio antes de que se publique.',
                  link: [
                    {
                      path: '/home/features/publishing-and-approvals',
                      name: 'Publicación y aprobaciones',
                    },
                  ],
                },
              },
              {
                type: pointBlock,
                alias: 'yours',
                values: {
                  heading: 'Tuyo para ejecutarlo',
                  text: 'Código abierto con licencia Apache 2.0, sin pagar licencias. Empieza con SQLite y pasa a Postgres a medida que creces.',
                  link: [{ path: '/home/documentation/configuration', name: 'Configuración' }],
                },
              },
              {
                type: pointBlock,
                alias: 'upgrades',
                values: {
                  heading: 'Actualizaciones sin dramas',
                  text: 'Crombolo dice qué necesitará de ti una actualización y antes hace una copia de seguridad de tus datos.',
                  link: [
                    {
                      path: '/home/documentation/command-line/operations',
                      name: 'Comandos de actualización',
                    },
                  ],
                },
              },
            ],
          },
        },
        {
          type: callToActionBlock,
          alias: 'call-to-action',
          values: {
            heading: 'Crea un sitio en un minuto',
            text: 'Un solo comando prepara un sitio como este, con su contenido.',
            link: [{ path: '/home/getting-started', name: 'Empezar' }],
          },
        },
      ],
      intro: `Crombolo es el CMS de código abierto para la era de los agentes: un panel familiar para los editores, una línea de comandos para los desarrolladores y sus agentes, y un espacio de trabajo para cada trabajo.`,
    },
  },
})
