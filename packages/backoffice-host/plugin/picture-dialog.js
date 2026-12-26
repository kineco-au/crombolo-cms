/**
 * *Your picture* (story 868): the picture chosen, dragged and zoomed under a circle, and its
 * square kept. Only the square leaves the browser.
 */
import { actionElement } from './dialog-actions.js'
import { pageDialog } from './dialog-styles.js'
import {
  dragged,
  drawnAt,
  FRAME,
  keyed,
  MOST_ZOOM,
  squareOf,
  startFit,
  zoomed,
} from './picture-fit.js'

/** The side of the square kept, in pixels. */
const KEPT = 512
const UNREADABLE = 'The picture could not be read.'

async function readPicture(file) {
  const src = URL.createObjectURL(file)
  const image = new Image()
  image.src = src
  try {
    await image.decode()
    if (image.naturalWidth > 0 && image.naturalHeight > 0) return image
  } catch {}
  URL.revokeObjectURL(src)
  throw new Error(UNREADABLE)
}

async function squareFile(image, fit) {
  const canvas = document.createElement('canvas')
  canvas.width = KEPT
  canvas.height = KEPT
  const { x, y, side } = squareOf(fit)
  const paint = canvas.getContext('2d')
  paint.imageSmoothingQuality = 'high'
  paint.drawImage(image, x, y, side, side, 0, 0, KEPT, KEPT)
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.92))
  if (!blob) throw new Error(UNREADABLE)
  return new File([blob], `picture.${blob.type.split('/')[1]}`, { type: blob.type })
}

/**
 * Asks for a picture to be fitted, and gives its square to `save`, which throws where it was not
 * kept.
 *
 * @param {{ file: File, accept: string, save: (square: File) => Promise<void> }} asked
 */
export function fitPicture({ file, accept, save }) {
  let image
  let fit

  const frame = document.createElement('div')
  frame.className = 'frame'
  frame.tabIndex = 0
  frame.setAttribute('role', 'application')
  frame.setAttribute('aria-label', 'Move the picture with the arrow keys')
  const circle = document.createElement('span')
  circle.className = 'circle'

  const label = document.createElement('label')
  label.className = 'zoom'
  const zoom = Object.assign(document.createElement('input'), {
    type: 'range',
    min: '1',
    max: String(MOST_ZOOM),
    step: '0.01',
  })
  label.append('Zoom', zoom)

  const chooser = Object.assign(document.createElement('input'), {
    type: 'file',
    accept,
    hidden: true,
  })
  const another = Object.assign(document.createElement('button'), {
    type: 'button',
    className: 'another',
    textContent: 'Choose another',
  })
  another.addEventListener('click', () => chooser.click())

  const problem = document.createElement('p')
  problem.setAttribute('role', 'alert')
  const says = (words) => {
    problem.textContent = words
    problem.hidden = !words
  }

  const draw = (next) => {
    if (!next) return
    fit = next
    zoom.value = String(fit.zoom)
    for (const [name, value] of Object.entries(drawnAt(fit))) {
      image.style[name] = `${(value / FRAME) * 100}%`
    }
  }

  const show = async (chosen) => {
    says('')
    try {
      const read = await readPicture(chosen)
      if (image) URL.revokeObjectURL(image.src)
      image?.remove()
      image = read
      image.alt = ''
      image.draggable = false
      frame.prepend(image)
      draw(startFit(image.naturalWidth, image.naturalHeight))
    } catch (error) {
      says(error.message)
    }
    if (image) keep.removeAttribute('disabled')
    else keep.setAttribute('disabled', '')
    zoom.disabled = !image
  }

  chooser.addEventListener('change', () => {
    const [chosen] = chooser.files
    chooser.value = ''
    if (chosen) void show(chosen)
  })
  zoom.addEventListener('input', () => draw(image && zoomed(fit, Number(zoom.value))))
  frame.addEventListener('keydown', (event) => {
    if (!image || event.ctrlKey || event.metaKey || event.altKey) return
    const next = keyed(fit, event.key)
    if (!next) return
    event.preventDefault()
    draw(next)
  })
  frame.addEventListener('pointerdown', (event) => {
    if (image && event.isPrimary && event.button === 0) frame.setPointerCapture(event.pointerId)
  })
  frame.addEventListener('pointermove', (event) => {
    if (!frame.hasPointerCapture(event.pointerId)) return
    const shown = FRAME / frame.clientWidth
    draw(dragged(fit, event.movementX * shown, event.movementY * shown))
  })

  const keep = actionElement({
    kind: 'primary',
    label: 'Save',
    onClick: async () => {
      keep.setAttribute('disabled', '')
      says('')
      try {
        await save(await squareFile(image, fit))
        box.close()
      } catch (error) {
        says(error.message)
        keep.removeAttribute('disabled')
      }
    },
  })
  const box = pageDialog(
    'Your picture',
    [frame, label, another, chooser, problem, keep],
    'crombolo-picture-dialog',
    'Cancel',
  )
  frame.append(circle)
  box.addEventListener('close', () => image && URL.revokeObjectURL(image.src))
  void show(file).then(() => frame.focus())
}
