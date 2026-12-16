const source = 'https://monica.pamasuka.id/android/prov/index.php'
const wita = { timeZone: 'Asia/Makassar' }
const dateFormat = new Intl.DateTimeFormat('id-ID', { ...wita, dateStyle: 'long' })
const timeFormat = new Intl.DateTimeFormat('id-ID', {
  ...wita, hour: '2-digit', minute: '2-digit', hour12: false,
})
export const branchNames = ['Makassar', 'Bone', 'ParePare', 'Kendari']

function value(stats, key) {
  const n = stats?.[key]
  const isPercent = key === 'psRe' || key === 'estimatedPsRe'
  if (!Number.isFinite(n) || n < 0 || n > 1e9 || (!isPercent && !Number.isInteger(n))) {
    throw new Error(`Angka laporan tidak valid: ${key}`)
  }
  return isPercent ? `${n.toFixed(1)}%` : String(n)
}

export function buildCaption(report) {
  const rawCutoff = report?.cutoff
  const cutoff = new Date(rawCutoff)
  if (typeof rawCutoff !== 'string' || !/T.*(?:Z|[+-]\d{2}:\d{2})$/.test(rawCutoff)
    || !Number.isFinite(cutoff.getTime())) throw new Error('Waktu cutoff tidak valid')

  const { totals, branches } = report
  const product = report.product === 'INDIBIZ' ? 'INDIBIZ' : 'INDIHOME'
  const order = product === 'INDIBIZ' ? 'PI' : 'RE'
  function section(title, key) {
    return [
      `» ${title} : ${value(totals, key)}`,
      ...branchNames.map(name => `Branch ${name} : ${value(branches?.[name], key)}`),
    ].join('\n')
  }

  return [
    '▀▄▀▄▀▄ <b>CHECKPOINT UPDATE</b> ▄▀▄▀▄▀',
    '====================================',
    `MONITORING PS &amp; PS/${order} ${product}`,
    `${report.cutoffIsFetchTime ? 'Waktu Tarik Data' : 'Cutoff Data'} : ${dateFormat.format(cutoff)}`,
    `${timeFormat.format(cutoff).replace(':', '.')} WITA`,
    ...(report.reportDay && dateFormat.format(new Date(`${report.reportDay}T00:00:00+08:00`)) !== dateFormat.format(cutoff)
      ? [`Tanggal Rekap : ${dateFormat.format(new Date(`${report.reportDay}T00:00:00+08:00`))}`] : []),
    '',
    `» SISA ORDER (PI) : ${value(totals, 'remainingOrders')}`,
    `» Done Instal (Belum PS) : ${value(totals, 'doneInstall')}`,
    '',
    section(`TOTAL ${order} HI SULBAGSEL`, 're'),
    '',
    section('TOTAL PS HI SULBAGSEL', 'ps'),
    '',
    section(`PS/${order} HI SULBAGSEL`, 'psRe'),
    '',
    section(`ESTIMASI PS/${order} SULBAGSEL`, 'estimatedPsRe'),
    '',
    `Source : <a href="${source}">MONICA</a> | <a href="${source}?page_hk=1">MONICA HK</a>`,
  ].join('\n')
}

async function readBounded(response, maxBytes) {
  if (!response.body || Number(response.headers.get('content-length')) > maxBytes) {
    await response.body?.cancel()
    throw new Error('Ukuran respons API tidak valid')
  }
  const chunks = []
  let bytes = 0
  for await (const chunk of response.body) {
    bytes += chunk.byteLength
    if (bytes > maxBytes) throw new Error('Respons API terlalu besar')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, bytes)
}

export async function readJson(response, limit) {
  if (!response.ok || !/^application\/json(?:;|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel()
    throw new Error('API laporan tidak mengembalikan JSON')
  }
  return JSON.parse(await readBounded(response, limit))
}

export async function loadReport(config, fetcher = fetch) {
  const api = config.reportUrl
  const headers = config.reportToken ? { Authorization: `Bearer ${config.reportToken}` } : {}
  const request = (url, accept) => fetcher(url, {
    headers: { ...headers, Accept: accept },
    redirect: 'error',
    signal: AbortSignal.timeout(6500),
  })
  const report = await readJson(await request(api, 'application/json'), 128 * 1024)
  const caption = buildCaption(report)
  if (typeof report.imageUrl !== 'string' || !report.imageUrl) throw new Error('URL gambar tidak ada')
  const imageUrl = new URL(report.imageUrl, api)
  if (imageUrl.origin !== api.origin || imageUrl.username || imageUrl.password) {
    throw new Error('Gambar harus berasal dari origin API laporan')
  }

  const image = await request(imageUrl, 'image/png, image/jpeg')
  const type = image.headers.get('content-type')?.split(';')[0].trim().toLowerCase()
  if (!image.ok || !['image/png', 'image/jpeg'].includes(type)) {
    await image.body?.cancel()
    throw new Error('API gambar tidak mengembalikan PNG/JPEG')
  }
  const photo = await readBounded(image, 10_000_000)
  if (!photo.length) throw new Error('Gambar API kosong')
  return { caption, photo, type }
}
