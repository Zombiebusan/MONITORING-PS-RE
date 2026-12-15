import { canReport, getReport, sendReport } from './bot.js'
import { scheduleSlot } from './schedule.js'

export function createDatabaseScheduler(config, {
  store, api, now = () => new Date(), warn = message => console.warn(message),
} = {}) {
  let running = false
  return async function tick() {
    if (running) return
    const slot = scheduleSlot(now())
    if (!slot) return
    running = true
    try {
      const { failed } = await sendScheduled(config, { slot, store, api })
      if (failed) warn(`Jadwal ${slot.key}: ${failed} pengiriman gagal.`)
    } catch {
      warn(`Jadwal ${slot.key} gagal. Periksa API MONICA dan konfigurasi Neon.`)
    } finally {
      running = false
    }
  }
}

export async function sendScheduled(config, { slot, store, api, load = options => getReport(config, undefined, options) }) {
  const pending = (await store.pending(slot.key)).filter(({ chat, threadId }) =>
    Number.isSafeInteger(chat) && (threadId === undefined || Number.isSafeInteger(threadId)) && canReport(config, chat))
  const counts = { sent: 0, failed: 0, skipped: 0 }
  if (!pending.length) return counts
  const report = await load({ reportDay: slot.reportDay })

  async function deliver(target) {
    const { chat, threadId } = target
    const claim = await store.claim(slot.key, target)
    if (!claim) return 'skipped'
    try {
      await sendReport(api, chat, report, threadId)
    } catch (error) {
      // A network failure may mean Telegram accepted the photo but the reply was lost.
      // Keep that lease rather than allowing an immediate duplicate.
      if (error.status >= 400 && error.status < 500) await store.release(slot.key, chat, claim)
      return 'failed'
    }
    await store.markSent(slot.key, chat, claim)
    return 'sent'
  }
  for (let i = 0; i < pending.length; i += 8) {
    const batch = await Promise.allSettled(pending.slice(i, i + 8).map(deliver))
    for (const result of batch) counts[result.status === 'fulfilled' ? result.value : 'failed']++
  }
  return counts
}
