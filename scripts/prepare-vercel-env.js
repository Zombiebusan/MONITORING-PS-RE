import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { parseEnv } from 'node:util'
import { configFrom } from '../src/bot.js'

const target = '.env.vercel'

function main() {
  const username = process.argv[2]?.replace(/^@/, '')
  const replace = process.argv.includes('--replace')
  if (!/^[A-Za-z0-9_]+$/.test(username ?? '')) {
    throw new Error('Jalankan npm run prepare:vercel -- nama_bot')
  }
  const local = parseEnv(readFileSync('.env', 'utf8'))
  configFrom(local)
  if (!/^postgres(?:ql)?:\/\//.test(local.DATABASE_URL ?? '')) {
    throw new Error('Isi DATABASE_URL Neon di .env terlebih dahulu')
  }

  let existing = {}
  if (replace) {
    try { existing = parseEnv(readFileSync(target, 'utf8')) } catch (error) {
      if (error.code !== 'ENOENT') throw error
    }
  }
  const secret = () => randomBytes(32).toString('hex')
  const production = {
    TELEGRAM_BOT_TOKEN: local.TELEGRAM_BOT_TOKEN,
    TELEGRAM_BOT_USERNAME: username,
    TELEGRAM_WEBHOOK_SECRET: existing.TELEGRAM_WEBHOOK_SECRET || secret(),
    CRON_SECRET: existing.CRON_SECRET || secret(),
    REPORT_API_URL: local.REPORT_API_URL,
    REPORT_API_TOKEN: local.REPORT_API_TOKEN,
    TELEGRAM_PUBLIC_REPORTS: local.TELEGRAM_PUBLIC_REPORTS,
    TELEGRAM_ALLOWED_CHAT_IDS: local.TELEGRAM_ALLOWED_CHAT_IDS,
    DATABASE_URL: local.DATABASE_URL,
  }
  const lines = Object.entries(production).filter(([, value]) => value).map(([key, value]) => {
    if (/[\r\n"]/.test(value)) throw new Error(`Nilai ${key} perlu dimasukkan manual di Vercel`)
    return `${key}="${value}"`
  })
  writeFileSync(target, `${lines.join('\n')}\n`, { flag: replace ? 'w' : 'wx', mode: 0o600 })
  console.log(`${target} siap diimpor ke Environment Variables Vercel (Production).`)
}

try {
  main()
} catch (error) {
  console.error(error.code === 'EEXIST' ? `${target} sudah ada; gunakan --replace untuk memperbarui.` : error.message)
  process.exitCode = 1
}
