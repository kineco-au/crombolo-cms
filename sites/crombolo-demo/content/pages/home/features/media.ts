import { html, page } from '@crombolo/crombolo/content'
import { feature } from '../../../../components/content-types/feature.type.ts'

export default page(feature, {
  name: { 'en-US': 'Media with crops', 'es-ES': 'Medios con recortes' },
  order: 2,
  values: {
    category: ['editing'],
    role: ['editors'],
    stage: ['write'],
    image: '/media-library.jpg',
    'en-US': {
      title: 'Media with crops',
      summary: 'One upload, cropped to whatever each page needs.',
      body: html`<p>Set a focal point once and every crop keeps the important part of the picture.</p><p>Alt text travels with the image, wherever it is used.</p>`,
    },
    'es-ES': {
      title: 'Medios con recortes',
      summary: 'Una sola subida, recortada para lo que necesite cada página.',
      body: html`<p>Marca un punto focal una vez y cada recorte conservará lo importante de la imagen.</p><p>El texto alternativo viaja con la imagen, allí donde se use.</p>`,
    },
  },
})
