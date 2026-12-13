import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'

const envKeys = ['GGR_EGO_EXE', 'EGO_BROWSER_BIN', 'EGO_BROWSER_PATH', 'GGR_EGO_BROWSER']

function isFile(p) {
  try {
    return Boolean(p) && fs.statSync(p).isFile()
  } catch {
    return false
  }
}

function platformCandidates(kind) {
  const app = kind === 'app'
  const winNames = app
    ? ['ego.exe', 'ego lite.exe']
    : ['ego-browser.exe', 'ego.exe']
  const candidates = []

  if (process.platform === 'win32') {
    const roots = [
      process.env.ProgramFiles,
      process.env['ProgramFiles(x86)'],
      process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs') : null
    ].filter(Boolean)
    for (const root of roots) {
      for (const name of winNames) {
        candidates.push(path.join(root, 'Citro Labs', 'ego lite', 'Application', name))
        candidates.push(path.join(root, 'Citro Labs', 'ego lite', 'Application', 'Current', name))
      }
    }
  } else if (process.platform === 'darwin') {
    const names = app ? ['ego lite', 'ego'] : ['ego-browser', 'ego']
    if (!app) {
      for (const name of ['ego-browser', 'ego']) {
        candidates.push(path.join(os.homedir(), '.local', 'bin', name))
      }
    }
    for (const root of ['/Applications', path.join(os.homedir(), 'Applications')]) {
      for (const appName of ['ego lite.app', 'ego.app', 'ego-lite.app']) {
        for (const name of names) {
          candidates.push(path.join(root, appName, 'Contents', 'MacOS', name))
        }
      }
    }
    if (app) {
      for (const name of ['ego', 'ego lite', 'ego-lite']) {
        candidates.push(path.join(os.homedir(), '.local', 'bin', name))
      }
    }
  } else {
    const names = app ? ['ego', 'ego lite', 'ego-lite'] : ['ego-browser', 'ego', 'ego-lite']
    for (const dir of ['/opt/ego-lite', '/opt/ego', '/usr/local/bin', '/usr/bin', path.join(os.homedir(), '.local', 'bin')]) {
      for (const name of names) candidates.push(path.join(dir, name))
    }
  }
  return candidates
}

function findOnPath(kind) {
  const names = kind === 'app' ? ['ego', 'ego lite'] : ['ego-browser', 'ego']
  const which = process.platform === 'win32' ? 'where' : 'which'
  for (const name of names) {
    try {
      const output = execFileSync(which, [name], {
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
        timeout: 2000
      })
      const found = output.split(/\r?\n/).map((line) => line.trim()).find(Boolean)
      if (isFile(found)) return found
    } catch {
      // try the next name
    }
  }
  return null
}

/**
 * Resolve the ego lite executable without relying on a machine-specific path.
 * Set GGR_EGO_EXE or EGO_BROWSER_BIN to override.
 *
 * @param {{ kind?: 'browser' | 'app' }} [options]
 * @returns {string | null}
 */
export function findEgoExecutable({ kind = 'browser' } = {}) {
  for (const key of envKeys) {
    const value = process.env[key]?.trim()
    if (isFile(value)) return value
  }
  const candidates = [...platformCandidates(kind), ...platformCandidates(kind === 'app' ? 'browser' : 'app')]
  for (const candidate of candidates) {
    if (isFile(candidate)) return candidate
  }
  return findOnPath(kind)
}
