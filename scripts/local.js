import { allowedUpdates, configFrom, createBot, telegram } from '../src/bot.js'
import { createDatabaseScheduler } from '../src/cloud-schedule.js'
import { createNeonStore } from '../src/neon.js'
import { createScheduler, createSubscriptionStore } from '../src/schedule.js'

async function main() {
  const config = configFrom(process.env, { local: true })
  const api = telegram(config.token)
  const me = await api('getMe')
  const webhook = await api('getWebhookInfo')
  if (webhook.url) {
    throw new Error('Webhook masih aktif. Nonaktifkan webhook sebelum tes polling lokal.')
  }
  if (!Number.isSafeInteger(me.id)) throw new Error('ID bot dari Telegram tidak valid')
  const databaseUrl = process.env.DATABASE_URL?.trim()
  const subscriptions = databaseUrl
    ? createNeonStore(databaseUrl, config.token)
    : createSubscriptionStore(`.telegram-schedule-${me.id}.json`)
  if (databaseUrl) {
    const ready = await subscriptions.checkSchema().catch(() => {
      throw new Error('Koneksi Neon gagal. Periksa DATABASE_URL tanpa menyalin kredensial ke chat.')
    })
    if (!ready) throw new Error('Tabel belum tersedia di Neon. Jalankan db/neon.sql di SQL Editor, lalu restart.')
  }
  const handle = createBot(config, { api, username: me.username, subscriptions })
  const tick = databaseUrl
    ? createDatabaseScheduler(config, { api, store: subscriptions })
    : createScheduler(config, { api, subscriptions })
  console.log(`@${me.username} aktif via polling. Kirim /report di Telegram.`)
  console.log(`Penyimpanan langganan: ${databaseUrl ? 'Neon PostgreSQL' : 'file JSON lokal'}.`)
  console.log('Jadwal WITA: 10.00, 14.00, 16.00, 18.00, 20.00, 22.00, 24.00. /start untuk mendaftar, /stop untuk berhenti.')
  if (config.publicReports) {
    console.log('Akses publik: siapa pun dapat meminta rekap lewat /report.')
  } else if (!config.mock && !config.allowedChats.size) {
    console.log('Kirim /id, isi TELEGRAM_ALLOWED_CHAT_IDS di .env, lalu restart bot untuk mengaktifkan /report.')
  }
  let offset
  let timer
  while (true) {
    try {
      const updates = await api('getUpdates', { offset, timeout: 25, allowed_updates: allowedUpdates })
      for (const update of updates) {
        try {
          await handle(update)
        } catch (error) {
          console.error(error.message)
        }
        offset = update.update_id + 1
      }
      if (!timer) {
        timer = setInterval(tick, 30_000)
        timer.unref()
        void tick()
      }
    } catch (error) {
      if (error.status === 409) {
        clearInterval(timer)
        throw new Error('Polling bentrok (HTTP 409). Pastikan hanya satu proses memakai token bot ini dan webhook tidak aktif.')
      }
      if (error.status === 401) {
        clearInterval(timer)
        throw error
      }
      console.error(error.message)
      await new Promise(resolve => setTimeout(resolve, 2000))
    }
  }
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
