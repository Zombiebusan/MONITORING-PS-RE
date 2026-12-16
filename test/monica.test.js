import assert from 'node:assert/strict'
import test from 'node:test'
import { allowedUpdates, configFrom, createBot } from '../src/bot.js'
import { monicaUrl, summarizeMonica } from '../src/monica.js'

const header = Array(26).fill('')
for (const [col, name] of [[0, 'Date Created'], [1, 'Date Modified'], [3, 'SC Order No/Track ID/CSRM No'],
  [6, 'Description'], [9, 'Status'], [14, 'Workzone']]) header[col] = name

const today = '2026-12-08'
const previous = '2026-12-07'
const cutoff = new Date(`${today}T00:15:00+08:00`)
const row = (id, status, zone, { created = today, modified = today, hour = '00:10:00', desc = 'Pasang baru' } = {}) => {
  const cells = Array(26).fill('')
  cells[0] = `${created} 00:00:01`
  cells[1] = `${modified} ${hour}`
  cells[3] = id
  cells[6] = desc
  cells[9] = status
  cells[14] = zone
  return cells
}

const workzones = [
  { WORKZONE: 'MKS', REGIONAL: 'SULBAGSEL', BRANCH: 'MAKASSAR' },
  { WORKZONE: 'BNE', REGIONAL: 'SULBAGSEL', BRANCH: 'BONE' },
  { WORKZONE: 'PRE', REGIONAL: 'SULBAGSEL', BRANCH: 'PAREPARE' },
  { WORKZONE: 'KDI', REGIONAL: 'SULBAGSEL', BRANCH: 'KENDARI' },
  { WORKZONE: 'PAL', REGIONAL: 'SULBAGUT', BRANCH: 'PALU' },
]
const matrix = [
  header,
  row('AOI001_first', 'COMPWORK', 'MKS'),
  row('AOI001_later', 'COMPWORK', 'BNE', { hour: '00:14:00' }),
  row('AOK002', 'VALCOMP', 'BNE'),
  row('AOB003', 'STARTWORK', 'MKS', { created: previous }),
  row('AOS004', 'WORKFAIL', 'KDI', { created: previous }),
  row('AOI005', 'COMPWORK', 'PRE', { created: previous, modified: previous }),
  row('AOI006', 'COMPWORK', 'PAL'),
  row('AOI007', 'COMPWORK', 'KDI', { desc: 'ORBIT' }),
  row('SC10008', 'COMPWORK', 'KDI'),
  row('AOI009', 'WORKFAIL', 'MKS', { created: previous, modified: previous }),
]

test('rekap MONICA mengikuti tanggal WITA, status dashboard, filter, dan deduplikasi', () => {
  const report = summarizeMonica(matrix, workzones, { by_branch: { BONE: 4 } }, cutoff)
  const { totals, branches } = report
  assert.deepEqual(totals, {
    re: 2, ps: 1, psH1: 1, remainingOrders: 1, doneInstall: 1, workfail: 1,
    technicians: 4, follow: 3, totalOrder: 4, psRe: 50, estimatedPsRe: 100,
  })
  assert.equal(branches.Makassar.re, 0)
  assert.equal(branches.Bone.ps, 1)
  assert.equal(branches.ParePare.psH1, 1)
  assert.equal(branches.Kendari.workfail, 1)
})

test('MONICA menolak header yang berubah dan pemetaan regional tidak lengkap', () => {
  assert.throws(() => summarizeMonica([[], ...matrix.slice(1)], workzones, {}, cutoff), /Kolom/)
  assert.throws(() => summarizeMonica(matrix, [], {}, cutoff), /Pemetaan/)
})

test('rekap bulanan memakai bulan laporan dan membandingkan bulan sebelumnya', () => {
  const report = summarizeMonica([
    ...matrix,
    row('AOI010', 'COMPWORK', 'MKS', { created: '2026-11-30' }),
    row('AOI011', 'STARTWORK', 'MKS', { created: '2026-11-30', modified: '2026-11-30' }),
    row('AOI012', 'XSTARTWORK', 'MKS', { created: '2026-11-29' }),
  ], workzones, null, cutoff)
  assert.equal(report.monthly.current.period, '2026-12')
  assert.deepEqual(report.monthly.current.totals, { re: 6, ps: 3, pi: 1 })
  assert.equal(report.monthly.previous.period, '2026-11')
  assert.deepEqual(report.monthly.previous.totals, { re: 3, ps: 0, pi: 1 })
})

test('INDIBIZ hanya menghitung order SC10, dengan rekap harian dan bulanan terpisah', () => {
  const report = summarizeMonica([
    ...matrix,
    row('SC10008_duplikat', 'COMPWORK', 'BNE', { hour: '00:14:00' }),
    row('SC10009', 'STARTWORK', 'PRE', { created: previous }),
    row('SC10010', 'COMPWORK', 'KDI', { desc: 'ORBIT' }),
  ], workzones, null, cutoff, today, 'INDIBIZ')
  assert.equal(report.product, 'INDIBIZ')
  assert.equal(report.totals.re, 2)
  assert.equal(report.totals.ps, 1)
  assert.equal(report.totals.remainingOrders, 1)
  assert.equal(report.totals.psRe, 50)
  assert.equal(report.branches.Bone.ps, 1)
  assert.equal(report.branches.Kendari.ps, 0)
  assert.deepEqual(report.monthly.current.totals, { re: 3, ps: 1, pi: 1 })
})

test('/start menawarkan dua produk; tombol INDIBIZ membalas album PS/PI di topik yang sama', async () => {
  assert.ok(allowedUpdates.includes('callback_query'))
  const config = { reportUrl: new URL(monicaUrl), monica: true, publicReports: true }
  const calls = []
  const subscriptions = { subscribe: (chat, threadId) => calls.push(['subscribe', chat, threadId]) }
  const handle = createBot(config, {
    subscriptions,
    api: (method, body) => calls.push([method, body]),
    fetcher(input) {
      const url = new URL(input)
      if (url.href === monicaUrl) return Response.json([
        ...matrix,
        row('SC10009', 'STARTWORK', 'PRE', { created: previous }),
        row('SC10010', 'VALCOMP', 'BNE'),
      ])
      if (url.pathname.endsWith('/get_workzone_filter.php')) return Response.json(workzones)
      if (url.pathname.endsWith('/api_absen_teknisi.php')) return Response.json({})
      assert.fail('Unexpected URL')
    },
  })
  const message = { chat: { id: -123 }, is_topic_message: true, message_thread_id: 42 }
  await handle({ message: { ...message, text: '/start' } })
  assert.deepEqual(calls[0], ['subscribe', -123, 42])
  assert.equal(calls[1][0], 'sendMessage')
  assert.deepEqual(calls[1][1].reply_markup.inline_keyboard[0].map(({ text }) => text), ['INDIHOME', 'INDIBIZ'])
  await handle({ callback_query: { id: 'callback1', data: 'report:INDIBIZ', message } })
  assert.equal(calls[2][0], 'answerCallbackQuery')
  assert.equal(calls[3][0], 'sendMediaGroup')
  const form = calls[3][1]
  assert.equal(form.get('message_thread_id'), '42')
  const [first] = JSON.parse(form.get('media'))
  assert.match(first.caption, /PS\/PI INDIBIZ/)
  assert.match(first.caption, /TOTAL PI HI SULBAGSEL/)
  assert.match(first.caption, /ESTIMASI PS\/PI SULBAGSEL/)
  assert.match(first.caption, /Done Instal \(Belum PS\) : 1/)
  assert.doesNotMatch(first.caption, /PS\/RE|TOTAL RE HI/)
})

test('/report publik mencoba ulang gangguan MONICA dan mengirim album walau absensi gagal', async () => {
  const env = { TELEGRAM_BOT_TOKEN: '123:test', REPORT_API_URL: monicaUrl }
  assert.throws(() => configFrom(env), /TELEGRAM_ALLOWED_CHAT_IDS/)
  const localSetup = configFrom(env, { local: true })
  const setupReplies = []
  const setup = createBot(localSetup, {
    fetcher: () => assert.fail('API tidak boleh dipanggil tanpa allowlist'),
    api: (_method, body) => setupReplies.push(body.text),
  })
  for (const text of ['/id', '/report']) await setup({ message: { chat: { id: 123 }, text } })
  assert.deepEqual(setupReplies, ['Chat ID: 123', 'Chat ini belum diizinkan mengakses laporan.'])
  const config = configFrom({ ...env, TELEGRAM_PUBLIC_REPORTS: 'true' })
  assert.ok(config.monica)
  assert.equal(config.allowedChats.size, 0)
  const paths = []
  let orderAttempts = 0
  let form
  const handle = createBot(config, {
    api(method, payload) {
      assert.equal(method, 'sendMediaGroup')
      form = payload
    },
    fetcher(input) {
      const url = new URL(input)
      paths.push(url.pathname)
      if (url.href === monicaUrl) {
        return ++orderAttempts === 1 ? new Response('Unavailable', { status: 503 }) : Response.json(matrix)
      }
      if (url.pathname.endsWith('/get_workzone_filter.php')) return Response.json({ data: workzones })
      if (url.pathname.endsWith('/api_absen_teknisi.php')) return new Response('Unavailable', { status: 503 })
      assert.fail('Unexpected URL')
    },
  })
  await handle({ message: { chat: { id: 123 }, text: '/report' } })
  assert.equal(orderAttempts, 2)
  assert.equal(new Set(paths).size, 3)
  const media = JSON.parse(form.get('media'))
  assert.equal(media.length, 2)
  assert.equal(media[0].media, 'attach://monthly')
  assert.match(media[0].caption, /Waktu Tarik Data/)
  assert.match(media[0].caption, /SISA ORDER \(PI\) : 1/)
  assert.equal(media[1].media, 'attach://daily')
  assert.equal(media[1].caption, undefined)
  for (const file of ['daily', 'monthly']) {
    assert.equal(form.get(file).type, 'image/png')
    const image = Buffer.from(await form.get(file).arrayBuffer())
    assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  }
})
