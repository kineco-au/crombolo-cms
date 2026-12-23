/**
 * The command line's public surface: the starter-template catalogue, and the
 * commands themselves as functions — the same ones the `crombolo` binary runs —
 * for tooling that drives an environment without a terminal.
 */
export * from './operations/commands.ts'
export * from './operations/import-stager.ts'
export { type FormsPlan, formsReport } from './support/upgrade-forms/plan.ts'
export * from './templates.ts'
