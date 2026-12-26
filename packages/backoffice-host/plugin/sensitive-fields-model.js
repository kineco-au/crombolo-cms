/**
 * The fields of a member type this user may not change, by their ids: those saved as sensitive,
 * to anyone outside the Sensitive data group, whom the server refuses. None until both are
 * known, and none for a field only being marked. Pure.
 *
 * @param {{ properties?: Array<{ unique: string, isSensitive?: boolean }> } | undefined} saved
 * @param {{ hasAccessToSensitiveData?: boolean } | undefined} user
 * @returns {Set<string>}
 */
export const keptFields = (saved, user) =>
  new Set(
    user && user.hasAccessToSensitiveData !== true
      ? (saved?.properties ?? []).filter((field) => field.isSensitive).map((field) => field.unique)
      : [],
  )
