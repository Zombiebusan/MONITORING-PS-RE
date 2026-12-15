import { timingSafeEqual } from 'node:crypto'
import { configFrom, telegram } from '../../src/bot.js'
import { sendScheduled } from '../../src/cloud-schedule.js'
import { createNeonStore } from '../../src/neon.js'
import { scheduleSlot } from '../../src/schedule.js'

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).end()
  }
  const secret = process.env.CRON_SECRET
  if (!secret || secret.length < 16 || !process.env.DATABASE_URL) return res.status(503).end()
  const expected = Buffer.from(`Bearer ${secret}`)
  const supplied = Buffer.from(String(req.headers.authorization ?? ''))
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return res.status(401).end()
  }
  const slot = scheduleSlot(new Date())
  if (!slot) return res.status(200).json({ skipped: 'outside_schedule' })

  try {
    const config = configFrom(process.env)
    const store = createNeonStore(process.env.DATABASE_URL, config.token)
    const callTelegram = telegram(config.token)
    const api = (method, data) => callTelegram(method, data, { signal: AbortSignal.timeout(12_000) })
    const counts = await sendScheduled(config, { slot, store, api })
    return res.status(counts.failed ? 502 : 200).json({ slot: slot.key, ...counts })
  } catch {
    console.error(`Laporan terjadwal ${slot.key} gagal. Periksa API MONICA dan konfigurasi Neon.`)
    return res.status(500).end()
  }
}
