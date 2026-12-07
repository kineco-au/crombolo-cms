#!/usr/bin/env bun
/**
 * The crombolo CLI. Runs from a site directory and reads `crombolo.config.ts`
 * there when present. Each command is a class under `src/commands/`; `crombolo
 * --help` lists them, and `crombolo schema` describes them for a machine.
 * Inside a site with crombolo installed, a global one runs the site's own (story 533).
 */
import { handOff } from '../src/handoff.ts'

await handOff(import.meta.path)
const { main } = await import('../src/main.ts')
await main()
