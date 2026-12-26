/** What is wrong with a handle before the server is asked if it is taken (story 869). Pure. */

/** A handle as it is kept: without its @, in small letters. */
export const handleTyped = (text) => text.trim().replace(/^@/, '').toLowerCase()

export function handleProblem(text) {
  const handle = handleTyped(text)
  if (!/^[a-z]*$/.test(handle)) return 'Use letters only'
  return handle.length < 2 ? 'Use at least 2 letters' : ''
}
