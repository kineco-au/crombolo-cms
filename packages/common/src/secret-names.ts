/** Which names a value is withheld under, wherever a developer is shown what a page was given. */

const SECRET_NAME =
  /pass(?:word|phrase|code|wd)|pwd|secret|token|credential|(?:api|access|private|signing)[-_ ]?key/i

/** Whether a name reads as a password's, a token's, a secret's or a credential's; a bare `key` does not. */
export const namesASecret = (name: string): boolean => SECRET_NAME.test(name)
