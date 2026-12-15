import { loadReport } from './report.js'
import { loadMonicaReport, monicaUrl } from './monica.js'

export function configFrom(env, { local = false } = {}) {
  const token = env.TELEGRAM_BOT_TOKEN?.trim()
  if (!/^\d+:[\w-]+$/.test(token ?? '')) throw new Error('Isi TELEGRAM_BOT_TOKEN dengan token baru')
  if (!env.REPORT_API_URL) throw new Error('Isi REPORT_API_URL')
  const reportUrl = new URL(env.REPORT_API_URL)
  const mock = local && reportUrl.origin === 'http://127.0.0.1:3001'
  if ((!mock && reportUrl.protocol !== 'https:') || reportUrl.username || reportUrl.password) {
    throw new Error('REPORT_API_URL harus HTTPS tanpa kredensial di URL')
  }
  const allowedChats = new Set((env.TELEGRAM_ALLOWED_CHAT_IDS ?? '').split(',').map(id => id.trim()).filter(Boolean))
  const publicReports = env.TELEGRAM_PUBLIC_REPORTS?.trim().toLowerCase() === 'true'
  if ([...allowedChats].some(id => !/^-?\d+$/.test(id)) || (!local && !publicReports && !allowedChats.size)) {
    throw new Error('Isi TELEGRAM_ALLOWED_CHAT_IDS atau aktifkan TELEGRAM_PUBLIC_REPORTS')
  }
  const monica = reportUrl.href === monicaUrl
  return { token, reportUrl, reportToken: env.REPORT_API_TOKEN?.trim(), allowedChats, mock, monica, publicReports }
}

export function telegram(token, fetcher = fetch) {
  return async function api(method, payload = {}, { signal = AbortSignal.timeout(35_000) } = {}) {
    const multipart = payload instanceof FormData
    let response
    let data
    try {
      response = await fetcher(`https://api.telegram.org/bot${token}/${method}`, {
        method: 'POST',
        headers: multipart ? undefined : { 'Content-Type': 'application/json' },
        body: multipart ? payload : JSON.stringify(payload),
        signal,
      })
      data = await response.json()
    } catch {
      // Jangan teruskan URL error jaringan: URL Telegram memuat token.
      throw new Error(`Koneksi Telegram gagal (${method})`)
    }
    if (!response.ok || !data?.ok) {
      const error = new Error(`Telegram ${method} gagal (HTTP ${response.status})`)
      error.status = response.status
      throw error
    }
    return data.result
  }
}

export function canReport(config, chat) {
  return config.publicReports || config.allowedChats.has(String(chat)) || (config.mock && config.allowedChats.size === 0)
}

export function getReport(config, fetcher, options) {
  return config.monica ? loadMonicaReport(config, fetcher, options) : loadReport(config, fetcher)
}

export async function sendReport(api, chat, report, threadId) {
  const form = new FormData()
  form.set('chat_id', String(chat))
  if (threadId !== undefined) form.set('message_thread_id', String(threadId))
  if (report.monthlyPhoto) {
    form.set('media', JSON.stringify([
      { type: 'photo', media: 'attach://daily', caption: report.caption, parse_mode: 'HTML' },
      { type: 'photo', media: 'attach://monthly' },
    ]))
    form.set('daily', new Blob([report.photo], { type: 'image/png' }), 'monitoring-harian.png')
    form.set('monthly', new Blob([report.monthlyPhoto], { type: 'image/png' }), 'monitoring-bulanan.png')
    return api('sendMediaGroup', form)
  }
  form.set('parse_mode', 'HTML')
  form.set('caption', report.caption)
  form.set('photo', new Blob([report.photo], { type: report.type }),
    report.type === 'image/png' ? 'monitoring.png' : 'monitoring.jpg')
  await api('sendPhoto', form)
}

export function createBot(config, { api = telegram(config.token), fetcher = fetch, username, subscriptions } = {}) {
  return async function handleUpdate(update) {
    const message = update?.message
    const chat = message?.chat?.id
    const command = typeof message?.text === 'string'
      ? /^\/(start|stop|id|report)(?:@([a-z0-9_]+))?(?=\s|$)/i.exec(message.text)
      : null
    if (!command || !Number.isSafeInteger(chat)) return
    const [, name, mention] = command
    if (mention && (!username || mention.toLowerCase() !== username.toLowerCase())) return

    const thread = Number.isSafeInteger(message.message_thread_id) && message.is_topic_message
      ? { message_thread_id: message.message_thread_id }
      : {}
    const reply = text => api('sendMessage', { chat_id: chat, ...thread, text })
    const commandName = name.toLowerCase()
    if (commandName === 'id') return reply(`Chat ID: ${chat}`)
    if (commandName === 'stop') {
      if (!subscriptions) return reply('Jadwal otomatis tidak aktif pada server ini.')
      await subscriptions.unsubscribe(chat)
      return reply('Laporan otomatis untuk chat ini sudah dihentikan. /report tetap bisa dipakai.')
    }
    if (commandName === 'start') {
      if (!subscriptions) return reply('Kirim /report untuk laporan monitoring.')
      if (!canReport(config, chat)) return reply('Chat ini belum diizinkan mengakses laporan.')
      await subscriptions.subscribe(chat, thread.message_thread_id)
      return reply('Laporan otomatis aktif untuk chat ini pukul 10.00, 14.00, 16.00, 18.00, 20.00, 22.00, dan 24.00 WITA. Kirim /report untuk laporan sekarang atau /stop untuk berhenti.')
    }

    if (!canReport(config, chat)) {
      return reply('Chat ini belum diizinkan mengakses laporan.')
    }

    let report
    try {
      report = await getReport(config, fetcher)
    } catch (error) {
      const message = error?.message ?? ''
      const safeDetail = /^(?:MONICA (?:data order|pemetaan workzone): (?:batas waktu habis|HTTP \d{3}|koneksi terputus|JSON tidak valid|format atau ukuran respons tidak valid)|Kolom API MONICA berubah atau sumber kosong|Pemetaan cabang SULBAGSEL tidak lengkap|Tidak ada baris INDIHOME SULBAGSEL yang cocok)$/
      console.warn('Gagal menyiapkan laporan.', safeDetail.test(message) ? message : 'Periksa konfigurasi dan respons API.')
      return reply('Laporan belum tersedia. Coba /report lagi sebentar. Jika masih gagal, hubungi admin.')
    }

    await sendReport(api, chat, report, thread.message_thread_id)
  }
}
