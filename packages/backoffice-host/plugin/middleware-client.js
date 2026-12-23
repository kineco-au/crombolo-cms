/** Story 770: the site's middleware modules, listed and read, and saved as any component is. */
import { moduleFiles } from './module-client.js'

export const middlewareFiles = moduleFiles('middleware')

/** Moves one up or down in its stage: the numbers in the files are rewritten. */
export const moveMiddleware = (name, direction) =>
  middlewareFiles.act('move', 'POST', { name, direction })

/** Turns one off or on, which changes no file. */
export const turnMiddleware = (name, on) => middlewareFiles.act('switch', 'PUT', { name, on })
