import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import opentype from 'opentype.js'

const require = createRequire(import.meta.url)

function loadFont(path) {
  const data = readFileSync(path)
  return opentype.parse(data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength))
}

const regular = loadFont(require.resolve('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff'))
const bold = loadFont(require.resolve('@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff'))

// Convert labels to SVG outlines before rasterizing: Vercel need not have system fonts.
export function svgText(x, y, value, { size = 16, color = '#1e293b', weight = 400, anchor = 'start' } = {}) {
  const label = String(value).replace(/\u00a0/g, ' ')
  const font = weight >= 700 ? bold : regular
  if (anchor !== 'start') {
    const width = font.getAdvanceWidth(label, size)
    x -= anchor === 'middle' ? width / 2 : width
  }
  const path = font.getPath(label, x, y, size).toPathData(2)
  return `<path d="${path}" fill="${color}"/>`
}
