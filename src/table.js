import sharp from 'sharp'
import { svgText as text } from './svg-text.js'

const headers = [
  'BRANCH', 'JUMLAH|TEKNISI', 'RE HI', 'DONE|FOLLOW UP', 'FU ORDER|/ TEAM', 'SISA|ORDER',
  'WORKFAIL', 'DONE|INSTAL', 'PS|COMPLETED', 'PS H-1', 'TOTAL|ORDER', 'PS/RE HI', 'ESTIMASI|PS/RE',
]
const cellX = i => i === 0 ? 48 : 246 + (i - 1) * 118

export async function renderTable(rows, label) {
  const table = rows.map((row, i) => {
    const y = 133 + i * 55
    const total = i === rows.length - 1
    return `<rect x="24" y="${y}" width="1600" height="55" fill="${total ? '#fbedeb' : i % 2 ? '#f1f5f9' : '#fff'}"/>
      ${row.map((value, j) => {
        const x = cellX(j)
        const ratio = j > 10
        return `${ratio ? `<rect x="${x - 42}" y="${y + 12}" width="84" height="31" rx="15" fill="#dcfce7"/>` : ''}
          ${text(x, y + 34, ratio ? `${value.toFixed(1)}%` : j === 0 ? value.toUpperCase() : value, {
            size: 20, anchor: j ? 'middle' : 'start', color: ratio ? '#166534' : total ? '#781b17' : '#1e293b',
            weight: total ? 700 : 400,
          })}`
      }).join('')}`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1648" height="430">
    <rect width="1648" height="430" fill="#e9edf2"/>
    <rect x="24" y="18" width="1600" height="60" rx="10" fill="#f8fafc"/>
    ${text(48, 57, 'Monitoring Branch', { color: '#0f172a', size: 27, weight: 700 })}
    ${text(1598, 56, label, { anchor: 'end', color: '#475569' })}
    <rect x="24" y="78" width="1600" height="55" fill="#870000"/>
    ${headers.map((header, i) => {
      const lines = header.split('|')
      const y = lines.length === 1 ? 111 : 101
      return lines.map((line, j) => text(cellX(i), y + j * 18, line, {
        anchor: i ? 'middle' : 'start', color: '#fff', size: 15, weight: 700,
      })).join('')
    }).join('')}
    ${table}
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}
