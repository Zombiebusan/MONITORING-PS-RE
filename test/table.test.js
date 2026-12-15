import assert from 'node:assert/strict'
import test from 'node:test'
import sharp from 'sharp'
import { renderTable } from '../src/table.js'

test('warna dua kolom persentase mengikuti ambang yang terlihat di tabel', async () => {
  const row = (name, psRe, estimate) => [name, 0, 0, 0, '—', 0, 0, 0, 0, 0, 0, psRe, estimate]
  const png = await renderTable([row('Makassar', 49.9, 50), row('TOTAL', 80, 80.1)], 'Tes warna')
  const { data, info } = await sharp(png).removeAlpha().raw().toBuffer({ resolveWithObject: true })
  const colorAt = (x, y) => {
    const offset = (y * info.width + x) * info.channels
    return data.subarray(offset, offset + 3).toString('hex')
  }
  assert.equal(colorAt(1392, 161), 'fee2e2')
  assert.equal(colorAt(1510, 161), 'ffedd5')
  assert.equal(colorAt(1392, 216), 'ffedd5')
  assert.equal(colorAt(1510, 216), 'dcfce7')
})
