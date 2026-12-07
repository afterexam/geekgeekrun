import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
const require = createRequire(import.meta.url)
const Database = require(process.env.GGR_SQLITE_MODULE || 'better-sqlite3')

const runtime = path.join(os.homedir(), '.geekgeekrun')
const storageDir = path.join(runtime, 'storage')
const baselineFile = path.join(storageDir, 'ego-run-baseline.json')
const dbFile = path.join(storageDir, 'public.db')
const tables = [
  'job_info',
  'chat_startup_log',
  'mark_as_not_suit_log',
  'chat_message_record',
  'llm_model_usage_record'
]

function localStamp(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`
}

fs.mkdirSync(storageDir, { recursive: true })

const counts = {}
for (const table of tables) counts[table] = 0

if (fs.existsSync(dbFile)) {
  let db = null
  try {
    db = new Database(dbFile, { readonly: true })
    for (const table of tables) {
      try {
        counts[table] = db.prepare(`select count(*) c from ${table}`).get().c
      } catch {
        counts[table] = 0
      }
    }
  } catch {
    // The database is created/migrated on first app launch; a baseline of 0 is enough.
  } finally {
    try {
      db?.close()
    } catch {}
  }
}

const baseline = {
  startedAt: new Date().toISOString(),
  counts
}
fs.writeFileSync(baselineFile, JSON.stringify(baseline, null, 2))
console.log('BASELINE', JSON.stringify(baseline))
