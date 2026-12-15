import { timingSafeEqual } from 'node:crypto'
import { configFrom, createBot } from '../src/bot.js'
import { createNeonStore } from '../src/neon.js'

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST')
    return res.status(405).end()
  }
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET
  const username = process.env.TELEGRAM_BOT_USERNAME
  if (!/^[A-Za-z0-9_-]{1,256}$/.test(secret ?? '') || !/^[a-z0-9_]+$/i.test(username ?? '')) {
    return res.status(503).end()
  }
  const sent = Buffer.from(String(req.headers['x-telegram-bot-api-secret-token'] ?? ''))
  const expected = Buffer.from(secret)
  if (sent.length !== expected.length || !timingSafeEqual(sent, expected)) return res.status(403).end()

  let update
  try {
    update = typeof req.body === 'string' ? JSON.parse(req.body) : req.body
    if (!Number.isSafeInteger(update?.update_id)) return res.status(400).end()
  } catch {
    return res.status(400).end()
  }

  try {
    const config = configFrom(process.env)
    const databaseUrl = process.env.DATABASE_URL
    const subscriptions = databaseUrl ? createNeonStore(databaseUrl, config.token) : undefined
    await createBot(config, { username, subscriptions })(update)
    return res.status(200).end()
  } catch {
    console.error('Webhook Telegram gagal memproses update.')
    return res.status(500).end()
  }
}
