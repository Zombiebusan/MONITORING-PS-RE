import sharp from 'sharp'

const headers = [
  'BRANCH', 'JUMLAH|TEKNISI', 'RE HI', 'DONE|FOLLOW UP', 'FU ORDER|/ TEAM', 'SISA|ORDER',
  'WORKFAIL', 'DONE|INSTAL', 'PS|COMPLETED', 'PS H-1', 'TOTAL|ORDER', 'PS/RE HI', 'ESTIMASI|PS/RE',
]
const cellX = i => i === 0 ? 48 : 246 + (i - 1) * 118
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

export async function renderTable(rows, label) {
  const table = rows.map((row, i) => {
    const y = 133 + i * 55
    const total = i === rows.length - 1
    return `<rect x="24" y="${y}" width="1600" height="55" fill="${total ? '#fbedeb' : i % 2 ? '#f1f5f9' : '#fff'}"/>
      ${row.map((value, j) => {
        const x = cellX(j)
        const ratio = j > 10
        return `${ratio ? `<rect x="${x - 42}" y="${y + 12}" width="84" height="31" rx="15" fill="#dcfce7"/>` : ''}
          <text x="${x}" y="${y + 34}" text-anchor="${j ? 'middle' : 'start'}" fill="${ratio ? '#166534' : total ? '#781b17' : '#1e293b'}">${xml(ratio ? `${value.toFixed(1)}%` : j === 0 ? value.toUpperCase() : value)}</text>`
      }).join('')}`
  }).join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1648" height="430" font-family="Arial, sans-serif" font-size="20">
    <rect width="1648" height="430" fill="#e9edf2"/>
    <rect x="24" y="18" width="1600" height="60" rx="10" fill="#f8fafc"/>
    <text x="48" y="57" fill="#0f172a" font-size="27" font-weight="bold">Monitoring Branch</text>
    <text x="1598" y="56" text-anchor="end" fill="#475569" font-size="16">${xml(label)}</text>
    <rect x="24" y="78" width="1600" height="55" fill="#870000"/>
    ${headers.map((header, i) => {
      const lines = header.split('|')
      return `<text x="${cellX(i)}" y="${lines.length === 1 ? 111 : 101}" text-anchor="${i ? 'middle' : 'start'}" fill="white" font-size="15" font-weight="bold">
      ${lines.map((line, j) => `<tspan x="${cellX(i)}" dy="${j * 18}">${line}</tspan>`).join('')}</text>`
    }).join('')}
    ${table}
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}
