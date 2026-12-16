import { allowedUpdates, configFrom, telegram } from '../src/bot.js'

async function main() {
  let site
  try { site = new URL(process.argv[2]) } catch {
    throw new Error('Jalankan npm run webhook:vercel -- https://domain-kamu.vercel.app')
  }
  if (site.protocol !== 'https:' || site.username || site.password || site.search || site.hash || site.pathname !== '/') {
    throw new Error('Gunakan domain Production HTTPS tanpa path atau parameter.')
  }
  if (site.hostname.endsWith('.')) throw new Error('Hapus titik di akhir nama domain Vercel.')

  const config = configFrom(process.env)
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET
  if (!/^[A-Za-z0-9_-]{16,256}$/.test(secret ?? '')) throw new Error('TELEGRAM_WEBHOOK_SECRET tidak valid.')
  const api = telegram(config.token)
  const me = await api('getMe')
  if (me.username?.toLowerCase() !== process.env.TELEGRAM_BOT_USERNAME?.toLowerCase()) {
    throw new Error('Token dan TELEGRAM_BOT_USERNAME di .env.vercel tidak cocok.')
  }
  const url = new URL('/api/telegram', site).href
  await api('setWebhook', { url, secret_token: secret, allowed_updates: allowedUpdates })
  const info = await api('getWebhookInfo')
  if (info.url !== url) throw new Error('URL webhook tidak cocok setelah pendaftaran.')
  console.log(`Webhook @${me.username} menunjuk ke ${url}. Coba /start lalu /report.`)
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
