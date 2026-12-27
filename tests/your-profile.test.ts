/**
 * Story 870: *Your profile* is a page everyone signed in may open, with no tab, holding what the
 * panel at the side held, and the picture at the top right opens a menu.
 */
import { describe, expect, test } from 'bun:test'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { PROFILE_SECTION as ALIAS, SECTION_ALIASES } from '@crombolo/core'
import {
  dragged,
  drawnAt,
  FRAME,
  keyed,
  MOST_ZOOM,
  squareOf,
  startFit,
  zoomed,
} from '../packages/backoffice-host/plugin/picture-fit.js'
import { PROFILE_SECTION } from '../packages/backoffice-host/plugin/profile.js'
import {
  ACTIONS,
  isExtensionAction,
  isOnPage,
  leavesProfile,
  menuItems,
  movedTo,
  newLanguage,
  placeOfMenu,
  services,
} from '../packages/backoffice-host/plugin/profile-model.js'
import {
  forwardedPath,
  ONE_SIDE,
  openable,
  sidesOf,
} from '../packages/backoffice-host/plugin/sides.js'
import { type Harness, signedInServer, signInAsGroup, V1 } from './support/harness.ts'

type Fit = Parameters<typeof squareOf>[0]

describe('who may open it', () => {
  test('someone whose group opens nothing else, and an administrator', async () => {
    const admin = await signedInServer()
    const made = await admin.post(`${V1}/user-group`, {
      name: 'Nothing',
      alias: 'nothing',
      icon: 'icon-users',
      sections: [],
      languages: [],
      hasAccessToAllLanguages: true,
      documentRootAccess: false,
      documentStartNode: null,
      mediaRootAccess: false,
      mediaStartNode: null,
      elementRootAccess: false,
      elementStartNode: null,
      fallbackPermissions: [],
      permissions: [],
    })
    expect(made.status).toBe(201)
    const sections = async (who: Harness) =>
      (await who.json<{ allowedSections: string[] }>(`${V1}/user/current`)).allowedSections
    expect(await sections(await signInAsGroup(admin, 'nothing'))).toEqual([ALIAS])
    expect(await sections(admin)).toContain(ALIAS)
  })

  test('it is no area a group is given', () => {
    expect(Object.values(SECTION_ALIASES) as string[]).not.toContain(ALIAS)
    expect(PROFILE_SECTION.alias).toBe(ALIAS)
  })
})

describe('its address', () => {
  const CONTENT = { alias: 'Umb.Section.Content', meta: { pathname: 'content' } }
  const LIVE = { alias: 'Acme.Section.Live', meta: { pathname: 'live', cromboloSide: 'live' } }

  test('opens here with no tab on either side, with a live site named or not', () => {
    for (const side of [sidesOf(PROFILE_SECTION), ONE_SIDE.sidesOf(PROFILE_SECTION)])
      expect(side).toEqual(['none'])
    expect(ONE_SIDE.pathOf(PROFILE_SECTION)).toBe('section/profile')
    for (const side of ['here', 'live'] as const)
      expect(openable([PROFILE_SECTION], [ALIAS], side)).toEqual([])
  })

  test('is not sent to the live side', () => {
    expect(forwardedPath('section/profile', [CONTENT, LIVE, PROFILE_SECTION])).toBeUndefined()
    expect(forwardedPath('section/live', [CONTENT, LIVE, PROFILE_SECTION])).toBe(
      'live/section/live',
    )
  })

  test('leaves every other section where it was on a site with no live site', () => {
    expect(ONE_SIDE.sidesOf(CONTENT)).toEqual(['here'])
    expect(ONE_SIDE.sidesOf(LIVE)).toEqual(['here'])
    expect(ONE_SIDE.pathOf(LIVE)).toBe('section/live')
  })
})

describe('what it holds', () => {
  const { extensions } = JSON.parse(
    readFileSync(
      join(import.meta.dir, '../packages/backoffice-host/plugin/umbraco-package.json'),
      'utf8',
    ),
  ) as { extensions: Array<{ type: string; alias: string; overwrites?: string[] }> }

  test("the client's boxes and its picture's panel are replaced, not repeated", () => {
    expect(
      extensions.filter((e) => e.type === 'userProfileApp').flatMap((e) => e.overwrites ?? []),
    ).toEqual(['Umb.UserProfileApp.CurrentUser.Theme', 'Umb.UserProfileApp.CurrentUser.Profile'])
    // Left out by name too, for the moment they are registered and ours are not.
    for (const alias of extensions
      .filter((e) => e.type === 'userProfileApp')
      .flatMap((e) => e.overwrites ?? []))
      expect(isOnPage({ alias })).toBe(false)
    expect(isOnPage({ alias: 'Acme.UserProfileApp.Badges' })).toBe(true)
    expect(extensions.find((e) => e.alias === 'Crombolo.HeaderApp.Profile')?.overwrites).toEqual([
      'Umb.HeaderApp.CurrentUser',
    ])
  })

  test("an extension's action is drawn as it is; the client's own have their places", () => {
    expect(isExtensionAction({ alias: 'Acme.CurrentUser.Badge' })).toBe(true)
    for (const alias of Object.values(ACTIONS)) expect(isExtensionAction({ alias })).toBe(false)
  })

  test('a service is listed where it may be linked by hand, with whether it is', () => {
    const provider = (forProviderName: string, allowManualLinking: boolean, label?: string) => ({
      forProviderName,
      meta: { label, linking: { allowManualLinking } },
    })
    const known = [
      { providerSchemeName: 'acme', providerKey: 'k', isLinkedOnUser: true },
      { providerSchemeName: 'other', providerKey: null, hasManualLinkingEnabled: true },
    ]
    expect(
      services(known, [
        provider('acme', true, 'Acme ID'),
        provider('other', true),
        provider('Umbraco', false, 'Sign in'),
      ]),
    ).toEqual([
      { scheme: 'acme', label: 'Acme ID', key: 'k', linked: true, mayLink: false },
      { scheme: 'other', label: 'other', key: undefined, linked: false, mayLink: true },
    ])
  })
})

describe('the menu', () => {
  test('is under the picture, and whole in a window as narrow as a phone', () => {
    expect(placeOfMenu(1280, 1135)).toBe(145)
    expect(placeOfMenu(390, 240)).toBe(100)
    expect(placeOfMenu(390, 389)).toBe(8)
    expect(placeOfMenu(280, 200)).toBe(8)
  })

  const labels = (person?: { isAdmin?: boolean }) => menuItems(person).map((item) => item.label)

  test('View as is for an administrator', () => {
    expect(labels({ isAdmin: true })).toEqual(['Your profile', 'View as', 'Sign out'])
    expect(labels({ isAdmin: false })).toEqual(['Your profile', 'Sign out'])
    expect(labels()).toEqual(['Your profile', 'Sign out'])
  })

  test('the arrows go round it, Home and End to its ends', () => {
    expect(movedTo('ArrowDown', 0, 3)).toBe(1)
    expect(movedTo('ArrowDown', 2, 3)).toBe(0)
    expect(movedTo('ArrowUp', 0, 3)).toBe(2)
    expect(movedTo('Home', 2, 3)).toBe(0)
    expect(movedTo('End', 0, 3)).toBe(2)
    expect(movedTo('a', 0, 3)).toBeUndefined()
  })
})

describe('saving, and leaving before it', () => {
  test('only a language that differs is saved', () => {
    const person = { languageIsoCode: 'en-US' }
    expect(newLanguage(undefined, person)).toBeUndefined()
    // The language field gives a code in small letters.
    expect(newLanguage('en-us', person)).toBeUndefined()
    expect(newLanguage('da-dk', person)).toBe('da-dk')
  })

  test('leaving is going to another address', () => {
    const base = 'https://site.example/crombolo/'
    expect(leavesProfile('/crombolo/home', base)).toBe(true)
    expect(leavesProfile('section/profiles', base)).toBe(true)
    expect(leavesProfile('/crombolo/section/profile', base)).toBe(false)
    expect(leavesProfile('/crombolo/section/profile/modal/x', base)).toBe(false)
    expect(leavesProfile(null, base)).toBe(false)
  })
})

describe('fitting a picture (story 868)', () => {
  const wide = startFit(1000, 500)

  test('starts in the middle, with as much of it as fits', () => {
    expect(squareOf(wide)).toEqual({ x: 250, y: 0, side: 500 })
    expect(drawnAt(wide)).toEqual({ left: -FRAME / 2, top: 0, width: FRAME * 2, height: FRAME })
  })

  test('is dragged as far as its edge, and no further', () => {
    expect(squareOf(dragged(wide, 60, 40))).toEqual({ x: 150, y: 0, side: 500 })
    expect(squareOf(dragged(wide, 9999, 0)).x).toBe(0)
    expect(squareOf(dragged(wide, -9999, 0)).x).toBe(500)
  })

  test('zooms about its middle, and stays inside when zoomed out at an edge', () => {
    expect(squareOf(zoomed(wide, 2))).toEqual({ x: 375, y: 125, side: 250 })
    const corner = dragged(zoomed(wide, 2), 9999, 9999)
    expect(squareOf(corner)).toEqual({ x: 0, y: 0, side: 250 })
    expect(squareOf(zoomed(corner, 0))).toEqual({ x: 0, y: 0, side: 500 })
    expect(zoomed(wide, 99).zoom).toBe(MOST_ZOOM)
  })

  test('is moved and zoomed with the keyboard', () => {
    expect(squareOf(keyed(wide, 'ArrowRight') as Fit).x).toBeLessThan(250)
    expect(squareOf(keyed(wide, 'ArrowLeft') as Fit).x).toBeGreaterThan(250)
    expect(squareOf(keyed(zoomed(wide, 2), 'ArrowUp') as Fit).y).toBeGreaterThan(125)
    expect(keyed(wide, '+')?.zoom).toBeCloseTo(1.1)
    expect(keyed(wide, '-')?.zoom).toBe(1)
    expect(keyed(wide, 'Tab')).toBeUndefined()
  })
})
