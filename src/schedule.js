import { readFileSync, renameSync, writeFileSync } from 'node:fs'
import { canReport, getReport, sendReport } from './bot.js'

const wita = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit',
  hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
})
const hours = new Set(['00', '10', '14', '16', '18', '20', '22'])

export function scheduleSlot(now) {
  const { year, month, day, hour, minute } = Object.fromEntries(wita.formatToParts(now)
    .map(({ type, value }) => [type, value]))
  if (!hours.has(hour) || Number(minute) >= 10) return null
  const date = `${year}-${month}-${day}`
  const reportDay = hour === '00'
    ? new Date(Date.parse(`${date}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
    : date
  return { key: `${date}T${hour}`, reportDay }
}

export function createSubscriptionStore(path) {
  let state = { subscriptions: [], slot: null, sent: [] }
  try {
    state = JSON.parse(readFileSync(path, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('File langganan Telegram tidak bisa dibaca', { cause: error })
  }
  if (!Array.isArray(state?.subscriptions) || !state.subscriptions.every(entry => Number.isSafeInteger(entry?.chat)
    && (entry.threadId === undefined || Number.isSafeInteger(entry.threadId)))
    || !Array.isArray(state.sent) || !state.sent.every(Number.isSafeInteger)
    || !(state.slot === null || typeof state.slot === 'string')) {
    throw new Error('Format file langganan Telegram tidak valid')
  }

  function save(next) {
    const tmp = `${path}.tmp`
    writeFileSync(tmp, JSON.stringify(next) + '\n', { mode: 0o600 })
    renameSync(tmp, path)
    state = next
  }

  return {
    subscribe(chat, threadId) {
      const existing = state.subscriptions.find(entry => entry.chat === chat)
      if (existing && existing.threadId === threadId) return
      save({ ...state, subscriptions: [...state.subscriptions.filter(entry => entry.chat !== chat), { chat, threadId }] })
    },
    unsubscribe(chat) {
      const subscriptions = state.subscriptions.filter(entry => entry.chat !== chat)
      if (subscriptions.length !== state.subscriptions.length) save({ ...state, subscriptions })
    },
    pending(slot) {
      return state.subscriptions.filter(entry => state.slot !== slot || !state.sent.includes(entry.chat))
    },
    isSubscribed(chat, threadId) {
      return state.subscriptions.some(entry => entry.chat === chat && entry.threadId === threadId)
    },
    markSent(slot, chat) {
      const sent = state.slot === slot ? state.sent : []
      if (!sent.includes(chat)) save({ ...state, slot, sent: [...sent, chat] })
    },
  }
}

export function createScheduler(config, {
  api, subscriptions, now = () => new Date(),
  load = options => getReport(config, undefined, options),
  warn = message => console.warn(message),
} = {}) {
  let running = false
  let cached
  return async function tick() {
    if (running) return
    const slot = scheduleSlot(now())
    if (!slot) return
    if (cached?.key !== slot.key) cached = undefined
    const pending = subscriptions.pending(slot.key).filter(({ chat }) => canReport(config, chat))
    if (!pending.length) return

    running = true
    try {
      if (!cached) cached = { key: slot.key, report: await load({ reportDay: slot.reportDay }) }
      for (const { chat, threadId } of pending) {
        if (!subscriptions.isSubscribed(chat, threadId)) continue
        try {
          await sendReport(api, chat, cached.report, threadId)
        } catch (error) {
          warn(`Pengiriman jadwal ${slot.key} gagal${error.status ? ` (HTTP ${error.status})` : ''}.`)
          continue
        }
        subscriptions.markSent(slot.key, chat)
      }
    } catch {
      warn(`Jadwal ${slot.key} gagal mengambil laporan atau menyimpan status pengiriman.`)
    } finally {
      running = false
    }
  }
}
