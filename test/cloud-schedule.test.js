import assert from 'node:assert/strict'
import test from 'node:test'
import handler from '../api/cron/report.js'
import { sendScheduled } from '../src/cloud-schedule.js'

const slot = { key: '2026-12-16T00', reportDay: '2026-12-15' }

test('cron memakai satu rekap, menghormati akses dan tidak mengirim tanpa klaim Neon', async () => {
  const calls = []
  const config = { publicReports: false, allowedChats: new Set(['42', '43']) }
  const store = {
    pending: async () => [{ chat: 42, threadId: 99 }, { chat: 43 }, { chat: 44 }],
    claim: async (key, { chat }) => {
      calls.push(['claim', key, chat])
      return chat === 42 ? 'lease' : null
    },
    markSent: async (...args) => calls.push(['mark', ...args]),
  }
  const result = await sendScheduled(config, {
    slot, store,
    load: async (options) => {
      calls.push(options)
      return { photo: Buffer.from('png'), monthlyPhoto: Buffer.from('png'), caption: 'Rekap', type: 'image/png' }
    },
    api: async (method, form) => calls.push([method, form.get('chat_id'), form.get('message_thread_id')]),
  })
  assert.deepEqual(result, { sent: 1, failed: 0, skipped: 1 })
  assert.deepEqual(calls, [
    { reportDay: '2026-12-15' }, ['claim', slot.key, 42], ['claim', slot.key, 43],
    ['sendMediaGroup', '42', '99'], ['mark', slot.key, 42, 'lease'],
  ])
})

test('endpoint cron menolak permintaan tanpa Bearer yang benar', async t => {
  const keys = { DATABASE_URL: 'postgres://test.invalid/db', CRON_SECRET: 'secret-for-this-test' }
  for (const [key, value] of Object.entries(keys)) {
    const previous = process.env[key]
    t.after(() => { if (previous === undefined) delete process.env[key]; else process.env[key] = previous })
    process.env[key] = value
  }
  const res = {
    setHeader() {},
    status(code) { this.code = code; return this },
    end() {},
  }
  await handler({ method: 'GET', headers: { authorization: 'Bearer wrong' } }, res)
  assert.equal(res.code, 401)
  await handler({ method: 'POST', headers: {} }, res)
  assert.equal(res.code, 405)
})
