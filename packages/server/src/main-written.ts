/**
 * Test only, until story 1123: the servers Main is written directly on, as before story 1119, by the
 * config each is made with. The package exports none of this, so no site, host or extension gives it.
 */
const written = new WeakMap<object, () => boolean>()

export const writeMainDirectly = (config: object, when: () => boolean): void => {
  written.set(config, when)
}

export const mainWrittenOn = (config: object): (() => boolean) => {
  const when = written.get(config)
  return () => when?.() === true
}
