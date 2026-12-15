import { branchNames, buildCaption, readJson } from './report.js'
import { renderTable } from './table.js'
import { renderMonthly } from './monthly.js'
import { setTimeout as delay } from 'node:timers/promises'

const host = 'https://monica.pamasuka.id'
export const monicaUrl = `${host}/android/prov/api_data.php`
const workzoneUrl = `${host}/android/android/get_workzone_filter.php`
const attendanceUrl = `${host}/android/prov/api_absen_teknisi.php`
const formatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Asia/Makassar', year: 'numeric', month: '2-digit', day: '2-digit',
})
const col = { created: 0, modified: 1, order: 3, description: 6, status: 9, workzone: 14 }
const headerNames = {
  created: 'Date Created', modified: 'Date Modified', order: 'SC Order No/Track ID/CSRM No',
  description: 'Description', status: 'Status', workzone: 'Workzone',
}
const scope = new Map(branchNames.map(name => [name.toUpperCase(), name]))
const str = v => String(v ?? '').trim()
const upper = v => str(v).toUpperCase()
const ratio = (n, d) => d ? n / d * 100 : n ? 100 : 0
const newStats = () => ({ re: 0, ps: 0, psH1: 0, remainingOrders: 0, doneInstall: 0, workfail: 0 })
const installStatuses = new Set(['VALSTART', 'VALCOMP', 'COMP', 'INSTCOMP', 'ACTCOMP'])

// MONICA emits local SQL timestamps. Compare wall-clock dates in WITA, regardless of host TZ.
function sqlTime(value) {
  const s = str(value)
  return /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}$/.test(s) && !s.startsWith('0000-')
    ? s.replace('T', ' ') : ''
}

function orderKey(value) {
  const order = str(value)
  const match = order.match(/(?:^|-)(AO[a-zA-Z0-9]+|SC10[a-zA-Z0-9]+|PDAK[a-zA-Z0-9]+|MOK[a-zA-Z0-9]+)/i)
  return (match?.[1] ?? order.split(/[_~]/)[0]).toUpperCase()
}

function dayBefore(day) {
  return new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10)
}

function technicianCount(attendance, branch) {
  if (!attendance) return null
  const g = upper(branch)
  const bySa = attendance.by_sa ?? {}
  const byBranch = attendance.by_branch ?? {}
  const matching = (entries, prefix) => Object.entries(entries)
    .find(([key]) => upper(key).replace(prefix, '') === g)?.[1]
  const value = bySa[g] ?? byBranch[g]
    ?? matching(bySa, /^SERVICE AREA\s+/) ?? matching(byBranch, /^WITEL\s+/) ?? 0
  const count = Number(value)
  return Number.isSafeInteger(count) && count >= 0 ? count : null
}

function complete(stats, technicians) {
  const follow = stats.workfail + stats.doneInstall + stats.ps
  return {
    ...stats, technicians, follow, totalOrder: stats.remainingOrders + follow,
    psRe: ratio(stats.ps, stats.re), estimatedPsRe: ratio(stats.ps + stats.doneInstall, stats.re),
  }
}

export function summarizeMonica(matrix, workzones, attendance, cutoff, day = formatter.format(cutoff)) {
  if (!Array.isArray(matrix?.[0]) || !Array.isArray(matrix) || matrix.length < 2
    || Object.keys(col).some(key => upper(matrix[0][col[key]]) !== upper(headerNames[key]))) {
    throw new Error('Kolom API MONICA berubah atau sumber kosong')
  }
  const mapping = new Map()
  for (const item of workzones) {
    const code = upper(item?.WORKZONE ?? item?.workzone ?? item?.kode_sto)
    const branch = scope.get(upper(item?.BRANCH))
    if (code && upper(item?.REGIONAL) === 'SULBAGSEL' && branch) mapping.set(code, branch)
  }
  if (new Set(mapping.values()).size !== scope.size) throw new Error('Pemetaan cabang SULBAGSEL tidak lengkap')

  const h1 = dayBefore(day)
  const branches = Object.fromEntries(branchNames.map(name => [name, newStats()]))
  const unique = { re: new Map(), ps: new Map(), psH1: new Map() }
  const month = day.slice(0, 7)
  const previousMonth = dayBefore(`${month}-01`).slice(0, 7)
  const months = new Map([month, previousMonth].map(period => [period, {
    unique: { re: new Map(), ps: new Map() },
    branches: Object.fromEntries(branchNames.map(name => [name, { re: 0, ps: 0, pi: 0 }])),
  }]))
  function add(aggregate, metric, key, branch, modified) {
    if (!key) {
      aggregate.branches[branch][metric]++
    } else if (!aggregate.unique[metric].has(key) || modified > aggregate.unique[metric].get(key).modified) {
      aggregate.unique[metric].set(key, { branch, modified })
    }
  }
  const daily = { unique, branches }
  function countUnique(aggregate) {
    for (const [metric, orders] of Object.entries(aggregate.unique)) {
      for (const { branch } of orders.values()) aggregate.branches[branch][metric]++
    }
  }

  let matched = 0
  for (let i = 1; i < matrix.length; i++) {
    const row = matrix[i]
    if (!Array.isArray(row)) throw new Error('Baris API MONICA tidak valid')
    const branch = mapping.get(upper(row[col.workzone]))
    if (!branch) continue
    const desc = upper(row[col.description])
    if (!desc || desc.includes('ORBIT') || !/AO[KIBS]/.test(upper(row[col.order]))) continue
    matched++

    const stats = branches[branch]
    const status = upper(row[col.status])
    const modified = sqlTime(row[col.modified])
    const modifiedDay = modified.slice(0, 10)
    const createdDay = sqlTime(row[col.created]).slice(0, 10)
    if (status.includes('STARTWORK')) stats.remainingOrders++
    if (installStatuses.has(status)) stats.doneInstall++
    if (status.includes('WORKFAIL') && modifiedDay === day) stats.workfail++

    const key = orderKey(row[col.order])
    if (createdDay === day) add(daily, 're', key, branch, modified)
    if (status === 'COMPWORK' && modifiedDay === day) add(daily, 'ps', key, branch, modified)
    if (status === 'COMPWORK' && modifiedDay === h1) add(daily, 'psH1', key, branch, modified)

    const createdMonth = months.get(createdDay.slice(0, 7))
    const modifiedMonth = months.get(modifiedDay.slice(0, 7))
    if (createdMonth) {
      add(createdMonth, 're', key, branch, modified)
      if (status === 'STARTWORK') createdMonth.branches[branch].pi++
    }
    if (modifiedMonth && status === 'COMPWORK') add(modifiedMonth, 'ps', key, branch, modified)
  }
  if (!matched) throw new Error('Tidak ada baris INDIHOME SULBAGSEL yang cocok')
  countUnique(daily)
  function monthlyTotals(period) {
    const aggregate = months.get(period)
    countUnique(aggregate)
    const stats = { re: 0, ps: 0, pi: 0 }
    for (const row of Object.values(aggregate.branches)) {
      for (const metric of Object.keys(stats)) stats[metric] += row[metric]
    }
    return { period, branches: aggregate.branches, totals: stats }
  }
  const totals = newStats()
  let totalTech = 0
  for (const name of branchNames) {
    const stats = branches[name]
    for (const metric of Object.keys(totals)) totals[metric] += stats[metric]
    const technicians = technicianCount(attendance, name)
    totalTech = totalTech === null || technicians === null ? null : totalTech + technicians
    branches[name] = complete(stats, technicians)
  }
  return {
    cutoff: cutoff.toISOString(), cutoffIsFetchTime: true, reportDay: day,
    totals: complete(totals, totalTech), branches,
    monthly: { current: monthlyTotals(month), previous: monthlyTotals(previousMonth) },
  }
}

export async function loadMonicaSnapshot(config, fetcher = fetch, { now = () => new Date(), reportDay } = {}) {
  async function get(label, url, limit, timeout, token) {
    const deadline = Date.now() + timeout
    for (let attempt = 0; ; attempt++) {
      let status
      try {
        const response = await fetcher(url, {
          headers: token ? { Accept: 'application/json', Authorization: `Bearer ${token}` } : { Accept: 'application/json' },
          redirect: 'error',
          cache: 'no-store',
          signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
        })
        status = response.status
        return await readJson(response, limit)
      } catch (error) {
        const networkError = ['TypeError', 'TimeoutError', 'AbortError'].includes(error.name)
        const temporary = networkError || status === 408 || status === 429 || status >= 500
        if (attempt === 0 && temporary && deadline - Date.now() >= 8000) {
          await delay(1000)
          continue
        }
        const detail = error.name === 'TimeoutError' || error.name === 'AbortError'
          ? 'batas waktu habis'
          : status && status !== 200 ? `HTTP ${status}`
            : networkError ? 'koneksi terputus'
              : error instanceof SyntaxError ? 'JSON tidak valid'
                : 'format atau ukuran respons tidak valid'
        throw new Error(`MONICA ${label}: ${detail}`)
      }
    }
  }

  const [matrix, zones] = await Promise.all([
    get('data order', config.reportUrl, 120 * 1024 * 1024, 75_000, config.reportToken),
    get('pemetaan workzone', workzoneUrl, 1024 * 1024, 12_000),
  ])
  const cutoff = now()
  const workzones = zones?.data ?? zones
  if (!Array.isArray(workzones)) throw new Error('Format workzone MONICA tidak valid')

  const attendance = new URL(attendanceUrl)
  const day = reportDay ?? formatter.format(cutoff)
  attendance.searchParams.set('tanggal', day)
  const result = await get('absensi', attendance, 4 * 1024 * 1024, 8000).catch(() => null)
  const summary = result?.tanggal === day && (result.by_branch || result.by_sa) ? result : null
  return summarizeMonica(matrix, workzones, summary, cutoff, day)
}

export async function loadMonicaReport(config, fetcher = fetch, options) {
  const report = await loadMonicaSnapshot(config, fetcher, options)
  const rows = [...Object.entries(report.branches).sort((a, b) => b[1].re - a[1].re), ['TOTAL', report.totals]]
    .map(([name, row]) => [
      name, row.technicians ?? '—', row.re, row.follow,
      row.technicians ? (row.follow / row.technicians).toFixed(1) : '—',
      row.remainingOrders, row.workfail, row.doneInstall, row.ps, row.psH1, row.totalOrder,
      row.psRe, row.estimatedPsRe,
    ])
  const stamp = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Makassar', dateStyle: 'medium', timeStyle: 'short',
  }).format(new Date(report.cutoff))
  const reportDayLabel = report.reportDay === formatter.format(new Date(report.cutoff)) ? '' : ` · REKAP ${report.reportDay}`
  const [photo, monthlyPhoto] = await Promise.all([
    renderTable(rows, `SULBAGSEL · INDIHOME${reportDayLabel} · ${stamp} WITA`),
    renderMonthly(report.monthly, `${stamp} WITA`),
  ])
  return { photo, monthlyPhoto, caption: buildCaption(report), type: 'image/png' }
}
