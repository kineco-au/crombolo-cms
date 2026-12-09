/** Types for workspace-contract.js, so a site's own tsconfig, without allowJs, checks its code against them. */
export interface ChosenWorkspace {
  key: string
  name: string
}

export const CHOSEN_KEY: string
export const OWN_KEY: string
export const WORKSPACE_CHOSEN: 'crombolo:workspace-chosen'
export const CHOOSE_WORKSPACE: 'crombolo:choose-workspace'
export const SHARED: Readonly<ChosenWorkspace>
export const CHOICE_WORDS: Readonly<
  Record<'off' | 'live' | 'unknown' | 'lookOnly' | 'stayed', string>
>

export function readStored(key: string, storage?: Storage): ChosenWorkspace | undefined
export function writeStored(
  key: string,
  workspace: ChosenWorkspace | null | undefined,
  storage?: Storage,
): void
export function shownWorkspace(
  chosen: ChosenWorkspace | null | undefined,
  own: ChosenWorkspace | null | undefined,
): ChosenWorkspace
export function currentWorkspace(options?: {
  storage?: Storage
  side?: 'here' | 'live'
}): ChosenWorkspace | undefined
export function chooseWorkspace(key: string, target?: EventTarget): Promise<ChosenWorkspace>
