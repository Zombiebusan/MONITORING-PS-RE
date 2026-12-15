import { randomUUID } from 'node:crypto'
import { neon } from '@neondatabase/serverless'

export function createNeonStore(databaseUrl, botToken) {
  const sql = neon(databaseUrl)
  const bot = botToken.split(':', 1)[0]
  return {
    async checkSchema() {
      const [row] = await sql`
        SELECT to_regclass('telegram_subscriptions') IS NOT NULL
           AND to_regclass('telegram_report_deliveries') IS NOT NULL AS ready
      `
      return row?.ready === true
    },
    async subscribe(chat, threadId) {
      await sql`
        INSERT INTO telegram_subscriptions (bot_id, chat_id, thread_id)
        VALUES (${bot}, ${chat}, ${threadId ?? null})
        ON CONFLICT (bot_id, chat_id) DO UPDATE SET thread_id = EXCLUDED.thread_id
      `
    },
    async unsubscribe(chat) {
      await sql`DELETE FROM telegram_subscriptions WHERE bot_id = ${bot} AND chat_id = ${chat}`
    },
    async pending(slot) {
      const rows = await sql`
        SELECT s.chat_id, s.thread_id
        FROM telegram_subscriptions AS s
        WHERE s.bot_id = ${bot} AND NOT EXISTS (
          SELECT 1 FROM telegram_report_deliveries AS d
          WHERE d.bot_id = s.bot_id AND d.chat_id = s.chat_id AND d.slot = ${slot}
            AND (d.sent_at IS NOT NULL OR d.lease_until > now())
        )
        ORDER BY s.chat_id
      `
      return rows.map(row => ({
        chat: Number(row.chat_id), threadId: row.thread_id === null ? undefined : Number(row.thread_id),
      }))
    },
    async claim(slot, { chat, threadId }) {
      const token = randomUUID()
      const rows = await sql`
        INSERT INTO telegram_report_deliveries AS d (bot_id, slot, chat_id, claim_token, lease_until)
        SELECT s.bot_id, CAST(${slot} AS text), s.chat_id, CAST(${token} AS uuid), now() + interval '3 minutes'
        FROM telegram_subscriptions AS s
        WHERE s.bot_id = ${bot} AND s.chat_id = ${chat}
          AND s.thread_id IS NOT DISTINCT FROM CAST(${threadId ?? null} AS bigint)
        ON CONFLICT (bot_id, slot, chat_id) DO UPDATE
        SET claim_token = EXCLUDED.claim_token, lease_until = EXCLUDED.lease_until
        WHERE d.sent_at IS NULL AND d.lease_until <= now()
        RETURNING chat_id
      `
      return rows.length ? token : null
    },
    async markSent(slot, chat, token) {
      await sql`
        UPDATE telegram_report_deliveries SET sent_at = now()
        WHERE bot_id = ${bot} AND slot = ${slot} AND chat_id = ${chat} AND claim_token = ${token}
      `
    },
    async release(slot, chat, token) {
      await sql`
        DELETE FROM telegram_report_deliveries
        WHERE bot_id = ${bot} AND slot = ${slot} AND chat_id = ${chat}
          AND claim_token = ${token} AND sent_at IS NULL
      `
    },
  }
}
