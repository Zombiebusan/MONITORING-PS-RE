import { createServer } from 'node:http'
import { pathToFileURL } from 'node:url'
import { renderTable } from '../src/table.js'

const rows = [
  ['Makassar', 58, 149, 167, '2.9', 147, 13, 10, 144, 153, 314, 96.6, 103.4],
  ['Kendari', 0, 82, 85, '—', 67, 10, 5, 70, 75, 152, 85.4, 91.5],
  ['ParePare', 0, 62, 74, '—', 62, 5, 0, 69, 76, 136, 111.3, 111.3],
  ['Bone', 0, 43, 44, '—', 34, 1, 5, 38, 44, 78, 88.4, 100.0],
  ['TOTAL', 58, 336, 370, '6.4', 310, 29, 20, 321, 348, 680, 95.5, 101.5],
]

function stats(row) {
  return { re: row[2], remainingOrders: row[5], doneInstall: row[7], ps: row[8], psRe: row[11], estimatedPsRe: row[12] }
}

export const exampleReport = {
  cutoff: '2026-12-08T21:57:00+08:00',
  totals: stats(rows.at(-1)),
  branches: Object.fromEntries(rows.slice(0, -1).map(row => [row[0], stats(row)])),
  imageUrl: '/monitoring.png',
}

export async function createMockServer() {
  const image = await renderTable(rows, 'DATA MOCK · 08 DES 2026 · 21.57 WITA')
  return createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/report') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(exampleReport))
    } else if (req.method === 'GET' && req.url === '/monitoring.png') {
      res.writeHead(200, { 'content-type': 'image/png' }).end(image)
    } else {
      res.writeHead(404).end()
    }
  })
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = await createMockServer()
  server.listen(3001, '127.0.0.1', () => console.log('API mock: http://127.0.0.1:3001/report'))
}
