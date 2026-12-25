/** What a workspace open at the upgrade keeps to say. */
export function nowLiveOf(stored: string | null | undefined): { pages: string[]; said: boolean } {
  if (!stored) return { pages: [], said: true }
  const held = JSON.parse(stored) as { pages?: string[]; said?: boolean }
  return { pages: held.pages ?? [], said: held.said === true }
}
