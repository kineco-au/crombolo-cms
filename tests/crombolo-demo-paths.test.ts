/** Story 611: every feature of the Crombolo demo has one place in one role's path. */
import { describe, expect, test } from 'bun:test'
import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { PublishedContent } from '@crombolo/crombolo'
import { featureRole } from '../sites/crombolo-demo/components/data-types/featureRole.type.ts'
import { featureStage } from '../sites/crombolo-demo/components/data-types/featureStage.type.ts'
import {
  neighbours,
  PATHS,
  pathOf,
  ROLES,
  type Role,
} from '../sites/crombolo-demo/components/shared/paths.ts'

const FEATURES = join(import.meta.dir, '../sites/crombolo-demo/content/pages/home/features')

interface Source {
  order: number
  values: Record<string, unknown>
}

const features = (
  await Promise.all(
    readdirSync(FEATURES).map(async (file) => {
      const source = (await import(join(FEATURES, file))).default as Source
      return { key: file, order: source.order, value: (alias: string) => source.values[alias] }
    }),
  )
).sort((a, b) => a.order - b.order) as unknown as PublishedContent[]

describe("the Crombolo demo's paths", () => {
  test("every feature has a role, and one of that role's stages", () => {
    expect(features).toHaveLength(23)
    for (const feature of features) {
      const role = String(feature.value('role')) as Role
      expect(ROLES, feature.key).toContain(role)
      expect([...PATHS[role]] as string[], feature.key).toContain(String(feature.value('stage')))
    }
  })

  test('the fields offer the roles and stages the paths have', () => {
    const items = (type: unknown) => (type as { config: { items: string[] } }).config.items
    expect(items(featureRole)).toEqual(ROLES)
    expect(items(featureStage)).toEqual(ROLES.flatMap((role) => [...PATHS[role]]))
  })

  test('no two features share a place in the tree', () => {
    const places = features.map((f) => (f as unknown as Source).order)
    expect(new Set(places).size).toBe(places.length)
  })

  test("Next from each role's first feature reaches all of them, and Back returns", () => {
    const seen: string[] = []
    for (const role of ROLES) {
      const path = pathOf(role, features)
      expect(path.map((stage) => stage.name)).toEqual([...PATHS[role]])
      let at = path[0]?.features[0]
      expect(neighbours(path, at as PublishedContent).previous).toBeUndefined()
      while (at) {
        seen.push(at.key)
        const next: PublishedContent | undefined = neighbours(path, at).next
        if (next) expect(neighbours(path, next).previous?.key).toBe(at.key)
        at = next
      }
    }
    expect(seen.sort()).toEqual(features.map((f) => f.key).sort())
  })
})
