import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import Database from 'better-sqlite3'

const runtime = path.join(os.homedir(), '.geekgeekrun')
const storageDir = path.join(runtime, 'storage')
const baselineFile = path.join(storageDir, 'ego-run-baseline.json')
const tables = [
  'job_info',
  'chat_startup_log',
  'mark_as_not_suit_log',
  'chat_message_record',
  'llm_model_usage_record'
]

const db = new Database(path.join(storageDir, 'public.db'), { readonly: true })
const counts = {}
for (const table of tables) {
  counts[table] = db.prepare(`select count(*) c from ${table}`).get().c
}
db.close()

const baseline = {
  startedAt: new Date().toISOString(),
  counts
}
fs.writeFileSync(baselineFile, JSON.stringify(baseline, null, 2))
console.log('BASELINE', JSON.stringify(baseline))
