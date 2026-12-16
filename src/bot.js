import { loadReport } from './report.js'
import { loadMonicaReport, monicaUrl } from './monica.js'

export const allowedUpdates = ['message', 'callback_query']
const reportButtons = {
  inline_keyboard: [[
    { text: 'INDIHOME', callback_data: 'report:INDIHOME' },
    { text: 'INDIBIZ', callback_data: 'report:INDIBIZ' },
  ]],
}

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
      { type: 'photo', media: 'attach://monthly', caption: report.caption, parse_mode: 'HTML' },
      { type: 'photo', media: 'attach://daily' },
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
  function target(message) {
    const chat = message?.chat?.id
    if (!Number.isSafeInteger(chat)) return null
    const threadId = Number.isSafeInteger(message.message_thread_id) && message.is_topic_message
      ? message.message_thread_id : undefined
    const reply = (text, markup) => api('sendMessage', {
      chat_id: chat, message_thread_id: threadId, text, reply_markup: markup,
    })
    return { chat, threadId, reply }
  }

  async function requestReport({ chat, threadId, reply }, product) {
    let report
    try {
      report = await getReport(config, fetcher, { product })
    } catch (error) {
      const message = error?.message ?? ''
      const safeDetail = /^(?:MONICA (?:data order|pemetaan workzone): (?:batas waktu habis|HTTP \d{3}|koneksi terputus|JSON tidak valid|format atau ukuran respons tidak valid)|Kolom API MONICA berubah atau sumber kosong|Pemetaan cabang SULBAGSEL tidak lengkap|Tidak ada baris (?:INDIHOME|INDIBIZ) SULBAGSEL yang cocok)$/
      console.warn('Gagal menyiapkan laporan.', safeDetail.test(message) ? message : 'Periksa konfigurasi dan respons API.')
      return reply(`Laporan ${product} belum tersedia. Coba lagi sebentar.`)
    }
    await sendReport(api, chat, report, threadId)
  }

  return async function handleUpdate(update) {
    const callback = update?.callback_query
    if (callback) {
      const product = /^report:(INDIHOME|INDIBIZ)$/.exec(callback.data ?? '')?.[1]
      const destination = target(callback.message)
      if (!product || typeof callback.id !== 'string') return
      const answer = (text, show_alert = false) => api('answerCallbackQuery', {
        callback_query_id: callback.id, text, show_alert,
      })
      if (!destination || !canReport(config, destination.chat)) {
        return answer('Chat ini belum diizinkan mengakses laporan.', true)
      }
      if (!config.monica) return answer('Menu produk hanya tersedia dengan API MONICA.', true)
      await answer(`Mengambil laporan ${product}…`)
      return requestReport(destination, product)
    }

    const message = update?.message
    const destination = target(message)
    const command = typeof message?.text === 'string'
      ? /^\/(start|stop|id|report)(?:@([a-z0-9_]+))?(?=\s|$)/i.exec(message.text)
      : null
    if (!command || !destination) return
    const [, name, mention] = command
    if (mention && (!username || mention.toLowerCase() !== username.toLowerCase())) return

    const { chat, threadId, reply } = destination
    const commandName = name.toLowerCase()
    if (commandName === 'id') return reply(`Chat ID: ${chat}`)
    if (commandName === 'stop') {
      if (!subscriptions) return reply('Jadwal otomatis tidak aktif pada server ini.')
      await subscriptions.unsubscribe(chat)
      return reply('Laporan otomatis untuk chat ini sudah dihentikan. /report tetap bisa dipakai.')
    }
    if (!canReport(config, chat)) {
      return reply('Chat ini belum diizinkan mengakses laporan.')
    }
    if (commandName === 'start') {
      if (subscriptions) await subscriptions.subscribe(chat, threadId)
      const menu = config.monica ? 'Pilih jenis laporan:' : 'Kirim /report untuk laporan monitoring.'
      const schedule = subscriptions
        ? '\n\nJadwal INDIHOME: 10.00, 14.00, 16.00, 18.00, 20.00, 22.00, dan 24.00 WITA. Kirim /stop untuk berhenti.'
        : ''
      return reply(menu + schedule, config.monica ? reportButtons : undefined)
    }

    const product = message.text.slice(command[0].length).trim().toUpperCase() || 'INDIHOME'
    if (!['INDIHOME', 'INDIBIZ'].includes(product)) return reply('Gunakan /report indihome atau /report indibiz.')
    if (product === 'INDIBIZ' && !config.monica) return reply('Laporan INDIBIZ hanya tersedia dengan API MONICA.')
    return requestReport(destination, product)
  }
}
