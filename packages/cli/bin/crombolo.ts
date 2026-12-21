#!/usr/bin/env bun
/**
 * The crombolo CLI. Runs from a site directory and reads `crombolo.config.ts`
 * there when present. Each command is a class under `src/commands/`; `crombolo
 * --help` lists them, and `crombolo schema` describes them for a machine.
 * Inside a site with crombolo installed, a global one runs the site's own (story 533).
 * `start` supervises from here, its commands never loaded: the supervisor stays as long as
 * the site does, and they cost it some 80 MB (story 698).
 */
import { handOff } from '../src/handoff.ts'
import { supervise, supervisesAlone } from '../src/support/supervise.ts'

await handOff(import.meta.path)
if (supervisesAlone(process.argv.slice(2)))
  await supervise(process.argv.slice(1), process.cwd(), false)
const { main } = await import('../src/main.ts')
await main()
