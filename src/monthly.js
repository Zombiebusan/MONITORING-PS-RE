import sharp from 'sharp'

const count = new Intl.NumberFormat('id-ID')
const month = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const monthName = period => month.format(new Date(`${period}-01T00:00:00Z`))
const format = n => count.format(n)
const percent = n => `${n.toFixed(1)}%`
const ratio = ({ ps, re }) => re ? ps / re * 100 : 0
const xml = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

function text(x, y, value, { size = 16, color = '#1e293b', weight = 400, anchor = 'start' } = {}) {
  return `<text x="${x}" y="${y}" fill="${color}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}">${xml(value)}</text>`
}

function growth(current, previous, period) {
  const diff = current - previous
  if (!previous) return { label: current ? `↑ ${format(current)} vs ${period}` : '—', color: current ? '#16805a' : '#64748b' }
  return {
    label: diff ? `${diff > 0 ? '↑' : '↓'} ${percent(Math.abs(diff / previous * 100))} vs ${period}` : `0% vs ${period}`,
    color: diff ? (diff > 0 ? '#16805a' : '#c42849') : '#64748b',
  }
}

export function renderMonthly({ current, previous }, stamp) {
  const t = current.totals
  const p = previous.totals
  const compare = monthName(previous.period)
  const cards = [
    ['TOTAL ORDER (UNIQUE)', format(t.re), '#397be8', growth(t.re, p.re, compare)],
    ['TOTAL PI (STARTWORK)', format(t.pi), '#eaa610', growth(t.pi, p.pi, compare)],
    ['TOTAL PS (COMPLETE)', format(t.ps), '#10a875', growth(t.ps, p.ps, compare)],
    ['PS / RE', percent(ratio(t)), '#991919', growth(ratio(t), ratio(p), compare)],
  ]
  const cardWidth = 336
  const cardSvg = cards.map(([label, value, color, change], i) => {
    const x = 22 + i * 349
    const isRatio = i === 3
    const donut = Math.min(100, Math.max(0, ratio(t)))
    return `<g transform="translate(${x} 64)">
      <rect width="${cardWidth}" height="144" rx="12" fill="#fff" stroke="#dbe2ea"/>
      <rect width="5" height="112" y="16" rx="2.5" fill="${color}"/>
      ${text(19, 30, label, { size: 15, color: '#475569', weight: 700 })}
      ${isRatio ? `
        <circle cx="61" cy="83" r="34" fill="none" stroke="#f1f5f9" stroke-width="10"/>
        <circle cx="61" cy="83" r="34" fill="none" stroke="${color}" stroke-width="10" pathLength="100"
          stroke-dasharray="${donut} 100" transform="rotate(-90 61 83)"/>
        ${text(61, 89, value, { size: 17, weight: 700, anchor: 'middle' })}
        ${text(113, 72, `PS ${format(t.ps)}`, { size: 16, weight: 700 })}
        ${text(113, 96, `Balance ${format(Math.max(0, t.re - t.ps))}`, { size: 15, color: '#475569' })}
        ${text(113, 122, change.label, { size: 13, color: change.color })}
      ` : `
        ${text(19, 85, value, { size: 43, weight: 700 })}
        ${text(19, 122, change.label, { size: 14, color: change.color })}
      `}
    </g>`
  }).join('')
  const charts = [
    ['Total RE per Branch', 're', '#397be8'],
    ['Total PI per Branch', 'pi', '#eaa610'],
    ['Total PS per Branch', 'ps', '#10a875'],
    ['PS/RE per Branch', 'ratio', '#991919'],
  ]
  const chartSvg = charts.map(([label, metric, color], i) => {
    const isRatio = metric === 'ratio'
    const x = i % 2 ? 720 : 22
    const y = i < 2 ? 225 : 446
    const measure = row => isRatio ? ratio(row) : row[metric]
    const change = growth(measure(t), measure(p), compare)
    const rows = Object.entries(current.branches).sort((a, b) => measure(b[1]) - measure(a[1]))
    const scale = isRatio ? 100 : Math.max(1, ...rows.map(([, row]) => measure(row)))
    return `<g transform="translate(${x} ${y})">
      <rect width="685" height="204" rx="12" fill="#fff" stroke="#dbe2ea"/>
      <path d="M0 45H685" stroke="#dbe2ea"/>
      ${text(17, 29, label, { size: 19, weight: 700 })}
      ${text(666, 28, change.label, { size: 13, color: change.color, anchor: 'end' })}
      ${rows.map(([name, row], index) => {
        const y = 56 + index * 34
        const val = measure(row)
        return `<g transform="translate(0 ${y})">
          ${index % 2 ? '<rect x="10" width="665" height="30" rx="5" fill="#f5f7fa"/>' : ''}
          ${text(18, 20, name.toUpperCase(), { size: 14, weight: 700 })}
          <rect x="148" y="10" width="361" height="9" rx="4.5" fill="#e8edf3"/>
          <rect x="148" y="10" width="${Math.min(361, 361 * val / scale).toFixed(1)}" height="9" rx="4.5" fill="${color}"/>
          ${text(527, 20, isRatio ? percent(val) : format(val), { size: 15, weight: 700 })}
          ${isRatio ? text(609, 20, `${format(row.ps)}/${format(row.re)}`, { size: 12, color: '#64748b' }) : ''}
        </g>`
      }).join('')}
    </g>`
  }).join('')

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1427" height="672" font-family="Arial, sans-serif">
    <rect width="1427" height="672" fill="#f3f6fa"/>
    ${text(22, 40, `Monitoring PS/RE Bulanan · ${monthName(current.period)}`, { size: 24, weight: 700 })}
    ${text(1405, 39, `SULBAGSEL · INDIHOME · ${stamp}`, { size: 15, color: '#475569', anchor: 'end' })}
    ${cardSvg}${chartSvg}
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}
