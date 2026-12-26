/**
 * Which square of a picture a person keeps (story 868): the picture under a circle, dragged and
 * zoomed. The middle of the square is held in the picture's own pixels. Pure.
 *
 * @typedef {{ width: number, height: number, zoom: number, x: number, y: number }} Fit
 */

/** The side of the square the picture is fitted in, on the screen. */
export const FRAME = 300
export const MOST_ZOOM = 5

const between = (n, least, most) => Math.min(most, Math.max(least, n))

/** The side of the square kept, in the picture's pixels. */
const sideOf = ({ width, height, zoom }) => Math.min(width, height) / zoom

/** The same with its square inside the picture. */
const inside = (fit) => {
  const half = sideOf(fit) / 2
  return {
    ...fit,
    x: between(fit.x, half, fit.width - half),
    y: between(fit.y, half, fit.height - half),
  }
}

/** The middle of the picture, as much of it as fits. */
export const startFit = (width, height) => ({
  width,
  height,
  zoom: 1,
  x: width / 2,
  y: height / 2,
})

/**
 * The picture dragged under the circle by so much on the screen.
 *
 * @param {Fit} fit
 */
export const dragged = (fit, across, down) => {
  const scale = sideOf(fit) / FRAME
  return inside({ ...fit, x: fit.x - across * scale, y: fit.y - down * scale })
}

/** @param {Fit} fit */
export const zoomed = (fit, zoom) => inside({ ...fit, zoom: between(zoom, 1, MOST_ZOOM) })

const STEP = 10
const MOVES = {
  ArrowLeft: [-STEP, 0],
  ArrowRight: [STEP, 0],
  ArrowUp: [0, -STEP],
  ArrowDown: [0, STEP],
}

/**
 * What a key does to it; undefined for a key that does nothing.
 *
 * @param {Fit} fit
 * @param {string} key
 */
export const keyed = (fit, key) => {
  if (MOVES[key]) return dragged(fit, MOVES[key][0], MOVES[key][1])
  if (key === '+' || key === '=') return zoomed(fit, fit.zoom + 0.1)
  if (key === '-') return zoomed(fit, fit.zoom - 0.1)
  return undefined
}

/** Where the whole picture is drawn in the frame. */
export const drawnAt = (fit) => {
  const scale = FRAME / sideOf(fit)
  return {
    left: FRAME / 2 - fit.x * scale,
    top: FRAME / 2 - fit.y * scale,
    width: fit.width * scale,
    height: fit.height * scale,
  }
}

/** The square kept, in the picture's pixels. */
export const squareOf = (fit) => {
  const side = sideOf(fit)
  return { x: fit.x - side / 2, y: fit.y - side / 2, side }
}
