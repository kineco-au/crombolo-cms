/**
 * The pictures of the people who use the back office (story 868): kept as a square image made
 * here from whatever was given, so with no location or camera details, and read only by someone
 * signed in. docs/backoffice-hosting.md, "People's pictures".
 */
import { type Db, MediaAccessRepository, type PersonPicture, UserRepository } from '@crombolo/data'
import { stripWebp } from './image-metadata.ts'
import { cropPixels, decodePng, encodePng } from './imaging.ts'
import { logger } from './logging.ts'
import type { MediaFileStore } from './media-files.ts'

const FOLDER = 'people'
/** The side of the square kept, in pixels. */
const SIDE = 512
/** The side of the one sent with a list of people. */
const SMALL_SIDE = 96
/** Larger is refused before it is decoded: twice what the largest phone cameras take. */
const MAX_PIXELS = 400_000_000
const SMALL_KEPT = 1000

/** Whether a store key or a `/media/…` address is where people's pictures are kept. */
export const isPersonPicture = (path: string): boolean =>
  path
    .replace(/^\/media\//, '')
    .toLowerCase()
    .startsWith(`${FOLDER}/`)

/** The addresses the back office reads a picture at, by size. */
export function avatarUrls(avatar: string | null): string[] {
  return avatar
    ? [30, 60, 90, 150, 300].map((s) => `${avatar}?rmode=crop&width=${s}&height=${s}`)
    : []
}

/** What was given is no picture this server can read. */
export class PictureRefused extends Error {}

/** The middle square of a picture, turned upright, as WebP carrying nothing else. */
export async function squarePicture(bytes: Uint8Array, side = SIDE): Promise<Uint8Array> {
  try {
    const { width, height } = await new Bun.Image(bytes).metadata()
    const short = Math.min(width, height)
    if (short < 1 || width * height > MAX_PIXELS) throw new PictureRefused()
    // Resized while still a photo, so only a small one is held as pixels. Orientation may swap
    // the sides, so the box is one either way round fills.
    const scale = Math.min(1, side / short)
    const long = Math.max(1, Math.round(Math.max(width, height) * scale))
    const small = decodePng(
      await new Bun.Image(bytes).resize(long, long, { fit: 'inside' }).png().bytes(),
    )
    const edge = Math.min(small.width, small.height)
    const square = cropPixels(
      small,
      Math.floor((small.width - edge) / 2),
      Math.floor((small.height - edge) / 2),
      edge,
      edge,
    )
    return stripWebp(await new Bun.Image(encodePng(square)).webp({ quality: 85 }).bytes())
  } catch (error) {
    if (error instanceof PictureRefused) throw error
    throw new PictureRefused('The picture could not be read.', { cause: error })
  }
}

export interface PictureSweep {
  /** Pictures kept before this release, now without their details. */
  prepared: number
  /** Pictures that can't be read here: kept, and shown to nobody. */
  unreadable: number
}

export function createPersonPictures(db: Db, files: MediaFileStore) {
  const users = new UserRepository(db)
  const log = logger('people')
  /** Small pictures by address, which never shows another picture. */
  const small = new Map<string, string | null>()
  const reported = new Set<string>()

  async function keep(square: Uint8Array): Promise<string> {
    const key = `${FOLDER}/${crypto.randomUUID().replaceAll('-', '')}.webp`
    await files.store.put(key, square, { contentType: 'image/webp' })
    return `/media/${key}`
  }

  /** Deletes what a change left behind; what fails stays listed, for the sweep to try again. */
  async function clear(key: string, left: readonly string[]): Promise<void> {
    if (left.length === 0) return
    const owners = new MediaAccessRepository(db)
    try {
      for (const src of left) {
        small.delete(src)
        if ((await owners.byUrl([src])) || (await owners.ownedElsewhere([src]))) continue
        await files.remove(src)
      }
      await users.pictureFilesDeleted(key, left)
    } catch (error) {
      log.warning('A replaced picture could not be deleted yet: {error}', {
        error: error instanceof Error ? error.message : String(error),
      })
    }
  }

  /** Makes a change to someone's picture as it is now, and deletes the files it replaces. */
  async function change(
    key: string,
    to: (was: PersonPicture) => Partial<PersonPicture> | undefined,
  ): Promise<boolean> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const was = await users.picture(key)
      const wanted = was && to(was)
      if (!was || !wanted) return false
      const next = { ...was, ...wanted }
      const replaced = [was.avatar, was.service].filter(
        (src): src is string => src !== null && src !== next.avatar && src !== next.service,
      )
      next.left = [...new Set([...was.left, ...replaced])]
      if (!(await users.changePicture(was, next))) continue
      await clear(was.key, next.left)
      return true
    }
    return false
  }

  /** Keeps a square image for a change, taking it back where the change isn't made. */
  async function changeWith(
    key: string,
    square: Uint8Array,
    to: (src: string) => (was: PersonPicture) => Partial<PersonPicture> | undefined,
  ): Promise<boolean> {
    const src = await keep(square)
    let changed = false
    try {
      changed = await change(key, to(src))
    } finally {
      if (!changed) await files.remove(src).catch(() => {})
    }
    return changed
  }

  async function smallOf(src: string): Promise<string | null | undefined> {
    const held = small.get(src)
    if (held !== undefined) return held
    const stored = await files.open(src)
    if (!stored) return undefined
    const picture = await squarePicture(await stored.bytes(), SMALL_SIDE).then(
      (bytes) => `data:image/webp;base64,${Buffer.from(bytes).toString('base64')}`,
      () => null,
    )
    if (small.size >= SMALL_KEPT)
      for (const oldest of small.keys()) {
        small.delete(oldest)
        break
      }
    small.set(src, picture)
    return picture
  }

  return {
    /** Sets a person's own picture; throws `PictureRefused` for something that is not one. */
    async set(key: string, bytes: Uint8Array): Promise<boolean> {
      return changeWith(key, await squarePicture(bytes), (src) => () => ({
        avatar: src,
        own: true,
      }))
    },

    /** Removes the picture shown; their sign-in service's is not used again unless they ask. */
    remove: (key: string) => change(key, () => ({ avatar: null, own: true })),

    /** Goes back to their sign-in service's picture, and follows it from now on. */
    async useService(key: string): Promise<boolean> {
      const held = (await users.picture(key))?.service
      if (!held || !(await files.holds(held))) return false
      return change(key, (was) => (was.service === held ? { avatar: held, own: false } : undefined))
    },

    /** What a sign-in service gave as someone signed in: a picture, or null where it has none. */
    async fromService(key: string, provider: string, bytes: Uint8Array | null): Promise<void> {
      const was = await users.picture(key)
      if (!was) return
      if (!bytes) {
        if (was.serviceFrom !== provider) return
        await change(key, (now) => ({
          ...(now.own ? {} : { avatar: null }),
          service: null,
          serviceFrom: null,
          serviceHash: null,
        }))
        return
      }
      const serviceHash = new Bun.CryptoHasher('sha256').update(bytes).digest('hex')
      if (
        was.serviceFrom === provider &&
        was.serviceHash === serviceHash &&
        was.service &&
        (await files.holds(was.service))
      )
        return
      await changeWith(key, await squarePicture(bytes), (src) => (now) => ({
        ...(now.own ? {} : { avatar: src }),
        service: src,
        serviceFrom: provider,
        serviceHash,
      }))
    },

    /** Deletes the files of someone being deleted. */
    async forget(key: string): Promise<void> {
      const was = await users.picture(key)
      if (!was) return
      const held = [was.avatar, was.service, ...was.left].filter((src) => src !== null)
      await clear(was.key, held)
    },

    of: (key: string) => users.picture(key),

    /** Small pictures of these people, each as a `data:` address; those with none are left out. */
    async small(keys: readonly string[]): Promise<Array<{ id: string; picture: string }>> {
      const pictures = await Promise.all(
        (await users.picturesOf(keys)).map(async ({ key, avatar }) => ({
          id: key,
          picture: await smallOf(avatar).catch(() => undefined),
        })),
      )
      return pictures.flatMap(({ id, picture }) => (picture ? [{ id, picture }] : []))
    },

    /**
     * Prepares pictures kept before this release or by a server still on the one before, and
     * deletes files left behind. Each is one step of its own, so it may stop anywhere and be
     * run again, and one that fails is passed over.
     */
    async sweep(stopped: () => boolean = () => false): Promise<PictureSweep> {
      const swept: PictureSweep = { prepared: 0, unreadable: 0 }
      for (const person of await users.withPictures()) {
        if (stopped()) break
        await clear(person.key, person.left)
        const src = person.avatar
        if (!src || isPersonPicture(src)) continue
        try {
          const stored = await files.open(src)
          if (!stored) continue
          const square = await squarePicture(await stored.bytes())
          const done = await changeWith(
            person.key,
            square,
            (made) => (now) => (now.avatar === src ? { avatar: made, own: true } : undefined),
          )
          if (done) swept.prepared++
        } catch (error) {
          if (error instanceof PictureRefused) swept.unreadable++
          if (reported.has(src)) continue
          reported.add(src)
          log.warning(
            "{name}'s picture could not be prepared, so it is not shown until they choose another: {error}",
            { name: person.name, error: error instanceof Error ? error.message : String(error) },
          )
        }
      }
      return swept
    },
  }
}

export type PersonPictures = ReturnType<typeof createPersonPictures>
