import assert from 'node:assert/strict'
import { mkdtempSync, rmdirSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { createBot } from '../src/bot.js'
import { createScheduler, createSubscriptionStore, scheduleSlot } from '../src/schedule.js'

test('jadwal mengenali semua jam WITA, tengah malam merekap tanggal sebelumnya', () => {
  for (const hour of ['10', '14', '16', '18', '20', '22']) {
    assert.deepEqual(scheduleSlot(new Date(`2026-12-15T${hour}:00:00+08:00`)),
      { key: `2026-12-15T${hour}`, reportDay: '2026-12-15' })
  }
  assert.deepEqual(scheduleSlot(new Date('2027-01-01T00:00:00+08:00')),
    { key: '2027-01-01T00', reportDay: '2026-12-31' })
  assert.equal(scheduleSlot(new Date('2026-12-15T11:00:00+08:00')), null)
  assert.equal(scheduleSlot(new Date('2026-12-15T10:10:00+08:00')), null)
})

test('/start dan /stop menyimpan langganan; satu foto per slot per chat', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'monica-subscriptions-'))
  const file = join(dir, 'schedule.json')
  t.after(() => {
    try { unlinkSync(file) } catch (error) { if (error.code !== 'ENOENT') throw error }
    rmdirSync(dir)
  })
  const config = { allowedChats: new Set(), publicReports: true }
  let subscriptions = createSubscriptionStore(file)
  const replies = []
  const startStop = () => createBot(config, { subscriptions, api: (method, payload) => replies.push([method, payload]) })
  const update = (id, text, topic = {}) => ({ message: { chat: { id }, text, ...topic } })
  const group = { is_topic_message: true, message_thread_id: 22 }
  await startStop()(update(123, '/start'))
  await startStop()(update(-456, '/start', group))
  await startStop()(update(-456, '/start', group))
  await startStop()(update(789, '/start'))
  await startStop()(update(789, '/stop'))
  assert.match(replies.at(-1)[1].text, /sudah dihentikan/)

  subscriptions = createSubscriptionStore(file)
  const uploads = []
  const reportDays = []
  const tick = store => createScheduler(config, {
    subscriptions: store,
    now: () => new Date('2026-12-16T00:00:00+08:00'),
    load: async ({ reportDay }) => {
      reportDays.push(reportDay)
      return { caption: 'Rekap', photo: Buffer.from('png'), type: 'image/png' }
    },
    api: (method, form) => uploads.push([method, form.get('chat_id'), form.get('message_thread_id')]),
  })
  const run = tick(subscriptions)
  await run()
  await run()
  await tick(createSubscriptionStore(file))()
  assert.deepEqual(reportDays, ['2026-12-15'])
  assert.deepEqual(uploads, [['sendPhoto', '123', null], ['sendPhoto', '-456', '22']])
})
