/**
 * A section a site or an extension declares (story 431), as the back office loads it: the
 * section, a grant of its own, laid out by the plugin's `site-section.js`, which draws its
 * places in the row under the header and each place's menu beside the screen.
 */
import { PLUGIN_PATH_PLACEHOLDER } from './paths.ts'

/** One screen in a place's menu: an element to load, or an extension's described screen. */
export interface DeclaredScreen {
  alias: string
  label: string
  icon?: string
  element?: string
  screen?: { bundle: string; screen: string }
}

export interface DeclaredPlace {
  alias: string
  label: string
  menu: readonly DeclaredScreen[]
}

/** Which side of the back office a section is on (story 545): this site's, the live site's, or each. */
export type SectionSide = 'here' | 'live' | 'both'

export const SECTION_SIDES: readonly SectionSide[] = ['here', 'live', 'both']

/**
 * Where a live site is named, the sections that move: Members to the live side alone (story
 * 545), and Approvals (story 547) and Custom tables (story 549) to both, each side holding its own.
 */
export const LIVE_SITE_SECTIONS: Readonly<Record<string, SectionSide>> = {
  'Umb.Section.Members': 'live',
  'Crombolo.Section.Approvals': 'both',
  'Crombolo.Section.Tables': 'both',
}

export interface DeclaredSection {
  /** Its manifest alias, which is what a group is given. */
  alias: string
  /** Its address under `section/`. */
  pathname: string
  label: string
  places: readonly DeclaredPlace[]
  /** `here` when left out. */
  side?: SectionSide
  /** Story 553: left open as the workspace is switched, following it itself. */
  followsWorkspace?: boolean
}

/** The element that lays out every declared section. */
export const SECTION_LAYOUT_ELEMENT = `${PLUGIN_PATH_PLACEHOLDER}/site-section.js`

/** Where the site's built back-office code is served, below the plugin's path. */
export const SITE_CODE_SEGMENT = 'site'

/** A declared section's manifests: the section, and its layout. */
export function sectionManifests(section: DeclaredSection, weight = 30): unknown[] {
  return [
    {
      type: 'section',
      alias: section.alias,
      name: section.label,
      weight,
      meta: {
        label: section.label,
        pathname: section.pathname,
        ...(section.side && section.side !== 'here' ? { cromboloSide: section.side } : {}),
        ...(section.followsWorkspace ? { cromboloFollowsWorkspace: true } : {}),
        cromboloPlaces: section.places.map((place) => ({
          alias: place.alias,
          label: place.label,
          menu: place.menu.map((screen) => ({
            alias: screen.alias,
            label: screen.label,
            ...(screen.icon ? { icon: screen.icon } : {}),
            ...(screen.element ? { element: screen.element } : {}),
            ...(screen.screen ? { screen: screen.screen } : {}),
          })),
        })),
      },
    },
    {
      type: 'sectionLayout',
      alias: `${section.alias}.Layout`,
      name: `${section.label} layout`,
      forSection: section.alias,
      element: SECTION_LAYOUT_ELEMENT,
    },
  ]
}
