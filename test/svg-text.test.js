import assert from 'node:assert/strict'
import test from 'node:test'
import { svgText } from '../src/svg-text.js'

test('angka dan judul berupa bentuk SVG, bukan teks yang memerlukan font sistem', () => {
  for (const weight of [400, 700]) {
    const digits = [...'0123456789'].map(digit => svgText(20, 24, digit, { weight }))
    assert.equal(new Set(digits).size, 10)
    assert.match(svgText(20, 24, 'Makassar · 96,6% —', { weight }), /^<path d="M/)
  }
})
