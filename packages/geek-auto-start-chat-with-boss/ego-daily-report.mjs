import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const Database = require(process.env.GGR_SQLITE_MODULE || 'better-sqlite3')

function localStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

function localDisplay(value) {
  if (!value) return ''
  const iso = value.includes('T') ? value : value.replace(' ', 'T') + 'Z'
  const date = new Date(iso)
  return Number.isNaN(date.getTime()) ? value : localStamp(date)
}

const runtime = path.join(os.homedir(), '.geekgeekrun')
const storageDir = path.join(runtime, 'storage')
const logDir = path.join(runtime, 'logs')
fs.mkdirSync(logDir, { recursive: true })
const baselineFile = path.join(storageDir, 'ego-run-baseline.json')
const baseline = fs.existsSync(baselineFile)
  ? JSON.parse(fs.readFileSync(baselineFile, 'utf8'))
  : { startedAt: new Date(Date.now() - 24 * 3600 * 1000).toISOString(), counts: {} }
if (baseline.startedAt && !baseline.startedAt.includes('T') && !baseline.startedAt.endsWith('Z')) {
  baseline.startedAt = new Date(baseline.startedAt).toISOString()
}

const dbFile = path.join(storageDir, 'public.db')
const tables = ['job_info', 'chat_startup_log', 'mark_as_not_suit_log', 'chat_message_record', 'llm_model_usage_record']
const labels = {
  job_info: '看过职位',
  chat_startup_log: '开聊',
  mark_as_not_suit_log: '标记不合适',
  chat_message_record: '复聊消息',
  llm_model_usage_record: 'LLM 调用'
}
const current = {}
for (const t of tables) current[t] = 0
let chats = []
if (fs.existsSync(dbFile)) {
  let db = null
  try {
    db = new Database(dbFile, { readonly: true })
    for (const t of tables) {
      try {
        current[t] = db.prepare(`select count(*) c from ${t}`).get().c
      } catch {
        current[t] = 0
      }
    }
    try {
      chats = db
        .prepare(
          `SELECT c.date, j.jobName, j.address
           FROM chat_startup_log c
           LEFT JOIN job_info j ON c.encryptJobId = j.encryptJobId
           WHERE datetime(c.date) > datetime(?)
           ORDER BY c.date ASC`
        )
        .all(baseline.startedAt)
    } catch {
      chats = []
    }
  } catch {
    // Database may not be initialized yet on a fresh install.
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

const lines = []
lines.push(`# GeekGeekRun 当日汇报`)
lines.push('')
lines.push(`基线时间（本地）：${localDisplay(baseline.startedAt)}`)
lines.push('')
lines.push('| 指标 | 新增 |')
lines.push('| --- | ---: |')
for (const t of tables) lines.push(`| ${labels[t]} | ${current[t] - (baseline.counts?.[t] ?? 0)} |`)
lines.push('')
lines.push('## 开聊名单')
if (!chats.length) lines.push('（无）')
else for (const r of chats) lines.push(`- ${r.jobName || '(未知职位)'}${r.address ? ` @ ${r.address}` : ''} · ${localDisplay(r.date)}`)

const out = lines.join('\n') + '\n'
const day = localStamp().slice(0, 10)
const reportFile = path.join(logDir, `daily-report-${day}.md`)
fs.writeFileSync(reportFile, out)
console.log(`\n===== ${localStamp()} =====\n${out}`)
console.log('REPORT_FILE', reportFile)
