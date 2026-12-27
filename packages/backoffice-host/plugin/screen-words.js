/**
 * Story 920: what the server says, without what it tells the command line. Pure, and a copy goes
 * with `publishing-contract.js`: it imports nothing.
 */
const HOW_TO_ACCEPT =
  /\s*Accept "[^"]*"(?: or "[^"]*")* to (?:go ahead|set it as the workspace has it)\.?/g

/**
 * What the server says, for a screen: without the names the command line accepts things by
 * (story 920). What is asked about is ticked where it is shown. Pure.
 */
export const forScreen = (said) =>
  typeof said === 'string' ? said.replace(HOW_TO_ACCEPT, '') : said

/** A publishing action's answer, its reasons said for a screen. Pure. */
export const publishingForScreen = (answer) =>
  Array.isArray(answer.reasons) ? { ...answer, reasons: answer.reasons.map(forScreen) } : answer
