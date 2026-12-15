import assert from 'node:assert/strict'
import test from 'node:test'
import { createBot } from '../src/bot.js'
import { buildCaption, loadReport } from '../src/report.js'
import { createMockServer, exampleReport } from '../scripts/mock-api.js'

test('caption memakai WITA dan angka dari snapshot', () => {
  const caption = buildCaption({ ...exampleReport, cutoff: '2026-12-08T13:57:00Z' })
  assert.match(caption, /8 Desember 2026\n21\.57 WITA/)
  assert.match(caption, /TOTAL RE HI SULBAGSEL : 336/)
  assert.match(caption, /Done Instal \(Belum PS\) : 20/)
  assert.match(caption, /Branch Bone : 100\.0%/)
  assert.ok(caption.length <= 1024)
})

test('/report mengambil PNG dari API mock dan mengunggah foto dengan caption', async t => {
  const server = await createMockServer()
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  t.after(() => new Promise(resolve => server.close(resolve)))
  const config = {
    reportUrl: new URL(`http://127.0.0.1:${server.address().port}/report`),
    allowedChats: new Set(['-123']),
  }
  const calls = []
  const handle = createBot(config, { username: 'MonitoringBot', api: (...args) => calls.push(args) })
  await handle({ message: { chat: { id: -123 }, text: '/report@OtherBot' } })
  assert.equal(calls.length, 0)
  await handle({ message: { chat: { id: -123 }, text: '/report@MonitoringBot', is_topic_message: true, message_thread_id: 42 } })
  assert.equal(calls.length, 1)
  const [method, form] = calls[0]
  assert.equal(method, 'sendPhoto')
  assert.equal(form.get('chat_id'), '-123')
  assert.equal(form.get('message_thread_id'), '42')
  assert.equal(form.get('parse_mode'), 'HTML')
  assert.match(form.get('caption'), /<b>CHECKPOINT UPDATE<\/b>/)
  assert.equal(form.get('photo').type, 'image/png')
  const image = Buffer.from(await form.get('photo').arrayBuffer())
  assert.equal(image.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
})

test('chat yang tidak terdaftar tidak memicu permintaan API', async () => {
  const calls = []
  const handle = createBot({ allowedChats: new Set(['123']) }, {
    fetcher: () => assert.fail('API tidak boleh dipanggil'),
    api: (...args) => calls.push(args),
  })
  await handle({ message: { chat: { id: 456 }, text: '/report' } })
  assert.equal(calls[0][0], 'sendMessage')
  assert.match(calls[0][1].text, /belum diizinkan/)
})

test('halaman login dan URL gambar beda origin ditolak', async () => {
  const config = { reportUrl: new URL('https://example.com/report'), reportToken: 'secret' }
  await assert.rejects(loadReport(config, async () => new Response('<html>Login SSO</html>')), /JSON/)
  let requests = 0
  await assert.rejects(loadReport(config, async () => {
    requests++
    return Response.json({ ...exampleReport, imageUrl: 'https://other.example/image.png' })
  }), /origin/)
  assert.equal(requests, 1)
})
