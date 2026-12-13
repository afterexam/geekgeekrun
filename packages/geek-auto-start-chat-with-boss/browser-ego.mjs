// Puppeteer-compatible facade backed by the ego browser.
// The worker keeps calling page.$, page.evaluate, page.waitForSelector, etc.;
// this module translates those calls to the ego `page` API over a local bridge.
import crypto from 'node:crypto'
import fs from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import os from 'node:os'
import { spawn } from 'node:child_process'
import { pathToFileURL, fileURLToPath } from 'node:url'
import { findEgoExecutable } from '@geekgeekrun/utils/ego-path.mjs'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export function isEgoAvailable() {
  return Boolean(findEgoExecutable())
}



async function getFreePort() {
  const server = net.createServer()
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const port = server.address().port
  await new Promise((r) => server.close(r))
  return port
}

function fnCode(fn) {
  return typeof fn === 'string' ? fn : fn.toString()
}

function serializeArgs(args) {
  return args.map((a) => (a instanceof EgoElement ? { __ggrElId: a.id } : a))
}

const NULL_HANDLE = {
  asElement: () => null,
  dispose: async () => {}
}

class EgoElement {
  constructor(page, id) {
    this.page = page
    this.id = id
  }
  asElement() {
    return this
  }
  async dispose() {}
  async evaluate(fn, ...args) {
    return this.page._rpc('elementEval', { id: this.id, code: fnCode(fn), args: serializeArgs(args) })
  }
  async click() {
    return this.page._rpc('elementClick', { id: this.id })
  }
  async scrollIntoView() {
    return this.evaluate((el) => {
      el.scrollIntoView({ block: 'center' })
    })
  }
  async boundingBox() {
    return this.page._rpc('elementBoundingBox', { id: this.id })
  }
  async focus() {
    return this.page._rpc('elementFocus', { id: this.id })
  }
  async type(text) {
    return this.page._rpc('elementType', { id: this.id, text })
  }
  async press(key) {
    await this.focus()
    return this.page.keyboard.press(key)
  }
  async $(selector) {
    const id = await this.page._rpc('query', { selector, rootId: this.id })
    return id ? new EgoElement(this.page, id) : null
  }
  async $$(selector) {
    const ids = (await this.page._rpc('queryAll', { selector, rootId: this.id })) || []
    return ids.map((id) => new EgoElement(this.page, id))
  }
}

class EgoPage {
  constructor(browser, pageId = 'main') {
    this.browser = browser
    this.pageId = pageId
    this._url = ''
    this._listeners = { request: [], response: [] }
    this._seenReq = new Set()
    this._seenRes = new Set()
    this._consumedRes = new Set()
    this._reqCache = new Map()
    this._netTimer = null
    this.keyboard = {
      type: (text) => this._rpc('keyboardType', { text }),
      press: (key) => this._rpc('keyboardPress', { key }),
      down: (key) => this._rpc('keyboardDown', { key }),
      up: (key) => this._rpc('keyboardUp', { key })
    }
    this.mouse = {
      move: (x, y) => this._rpc('mouseMove', { x, y }),
      wheel: (opts = {}) => this._rpc('mouseWheel', { deltaX: opts.deltaX ?? 0, deltaY: opts.deltaY ?? 0 }),
      click: (x, y) => this._rpc('mouseClick', { x, y })
    }
  }
  async _rpc(op, payload = {}) {
    if (process.env.GGR_DEBUG && op !== 'getNet') {
      console.error(`[ego-rpc] ${op} ${JSON.stringify(payload).slice(0, 200)}`)
    }
    const body = await this.browser._cmd({ op, pageId: this.pageId, ...payload })
    return body
  }
  url() {
    return this._url
  }
  title() {
    return this._rpc('title')
  }
  async goto(url) {
    const r = await this._rpc('goto', { url })
    if (r?.url) this._url = r.url
    this._resetNet()
    return r
  }
  async waitForNavigation() {
    const r = await this._rpc('waitForNavigation', { timeout: 30000 })
    this._url = (await this._rpc('url')) || this._url
    this._resetNet()
    return r
  }
  async bringToFront() {
    return this._rpc('bringToFront')
  }
  async goBack() {
    const r = await this._rpc('goBack')
    this._url = (await this._rpc('url')) || this._url
    this._resetNet()
    return r
  }
  async evaluate(fn, ...args) {
    return this._rpc('evaluate', { code: fnCode(fn), args: serializeArgs(args) })
  }
  async evaluateHandle(fn, ...args) {
    const id = await this._rpc('evaluateHandle', { code: fnCode(fn), args: serializeArgs(args) })
    return id ? new EgoElement(this, id) : NULL_HANDLE
  }
  async $(selector) {
    const id = await this._rpc('query', { selector })
    return id ? new EgoElement(this, id) : null
  }
  async $$(selector) {
    const ids = (await this._rpc('queryAll', { selector })) || []
    return ids.map((id) => new EgoElement(this, id))
  }
  async waitForSelector(selector, options = {}) {
    const id = await this._rpc('waitForSelector', { selector, timeout: options.timeout ?? 15000 })
    return id ? new EgoElement(this, id) : null
  }
  async waitForFunction(fn, options = {}, ...args) {
    const r = await this._rpc('waitForFunction', {
      code: fnCode(fn),
      args: serializeArgs(args),
      timeout: options?.timeout ?? 15000
    })
    this._url = (await this._rpc('url')) || this._url
    return r
  }
  async click(selector) {
    return this._rpc('click', { selector })
  }
  _responseFrom(e) {
    const req = this._reqCache.get(e.id)
    return {
      id: e.id,
      ts: e.ts,
      url: () => e.url,
      status: () => e.status,
      request: () => req || { url: () => e.url, postData: () => null },
      text: async () => e.body,
      json: async () => JSON.parse(e.body)
    }
  }
  _resetNet() {
    this._seenReq = new Set()
    this._seenRes = new Set()
    this._consumedRes = new Set()
    this._reqCache = new Map()
  }
  _syncReqCache(requests) {
    for (const r of requests || []) {
      if (!this._reqCache.has(r.id)) {
        this._reqCache.set(r.id, { id: r.id, url: () => r.url, postData: () => r.postData })
      }
    }
  }
  _startNetPolling() {
    if (this._netTimer) return
    this._netTimer = setInterval(async () => {
      try {
        const net = await this._rpc('getNet')
        this._syncReqCache(net.requests)
        for (const r of net.requests || []) {
          const key = `${r.id}:${r.url}`
          if (this._seenReq.has(key)) continue
          this._seenReq.add(key)
          const req = this._reqCache.get(r.id)
          for (const h of [...(this._listeners.request || [])]) {
            try {
              h(req)
            } catch {}
          }
        }
        for (const e of net.responses || []) {
          const key = `${e.id}:${e.url}`
          if (this._seenRes.has(key)) continue
          this._seenRes.add(key)
          const res = this._responseFrom(e)
          for (const h of [...(this._listeners.response || [])]) {
            try {
              h(res)
            } catch {}
          }
        }
      } catch {}
    }, 200)
    this._netTimer.unref?.()
  }
  async waitForResponse(predicate, options = {}) {
    const deadline = Date.now() + (options?.timeout ?? 30000)
    const since = Date.now() - 3000
    while (Date.now() < deadline) {
      try {
        const net = await this._rpc('getNet')
        this._syncReqCache(net.requests)
        for (const e of net.responses || []) {
          if (e.ts && e.ts < since) continue
          const key = `${e.id}:${e.url}`
          if (this._consumedRes.has(key)) continue
          const res = this._responseFrom(e)
          try {
            if (await predicate(res)) {
              this._consumedRes.add(key)
              return res
            }
          } catch {}
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 200))
    }
    throw new Error('WAIT_FOR_RESPONSE_TIMEOUT')
  }
  async setCookie() {
    return true
  }
  async cookies() {
    try {
      return JSON.parse(fs.readFileSync(path.join(os.homedir(), '.geekgeekrun', 'storage', 'boss-cookies.json'), 'utf8'))
    } catch {
      return []
    }
  }
  on(event, handler) {
    ;(this._listeners[event] ||= []).push(handler)
    this._startNetPolling()
  }
  once(event, handler) {
    const wrapped = (...args) => {
      this.off(event, wrapped)
      handler(...args)
    }
    this.on(event, wrapped)
  }
  setRequestInterception() {}
  off(event, handler) {
    const arr = this._listeners[event]
    if (!arr) return
    const i = arr.indexOf(handler)
    if (i >= 0) arr.splice(i, 1)
  }
  async close() {
    if (this._netTimer) {
      clearInterval(this._netTimer)
      this._netTimer = null
    }
    return this._rpc('closePage')
  }
}

class EgoBrowser {
  constructor(child, port, token, bridgeOut) {
    this.child = child
    this.port = port
    this.token = token
    this.bridgeOut = bridgeOut
    this._cookies = []
  }
  process() {
    return this.child
  }
  async _cmd(payload) {
    const res = await fetch(`http://127.0.0.1:${this.port}/cmd`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-ggr-token': this.token
      },
      body: JSON.stringify(payload)
    })
    const data = await res.json()
    if (!data.ok) throw new Error(data.error || 'EGO_BRIDGE_COMMAND_FAILED')
    return data.result
  }
  async pages() {
    const ids = (await this._cmd({ op: 'pages' })) || ['main']
    return ids.map((id) => new EgoPage(this, id))
  }
  async newPage() {
    const id = await this._cmd({ op: 'newPage' })
    return new EgoPage(this, id)
  }
  async close() {
    try {
      this.child.kill()
    } catch {}
    try {
      if (this.bridgeOut) fs.rmSync(this.bridgeOut, { force: true })
    } catch {}
  }
}

export async function launch() {
  const egoBin = findEgoExecutable()
  if (!egoBin) throw new Error('EGO_BROWSER_NOT_FOUND: install ego lite or set GGR_EGO_EXE / EGO_BROWSER_BIN')
  const port = await getFreePort()
  const bridgeCandidates = [
    process.env.GGR_EGO_BRIDGE,
    path.join(path.dirname(fileURLToPath(import.meta.url)), 'browser-ego-bridge.mjs'),
    path.join(process.resourcesPath || '', 'app.asar', 'node_modules', '@geekgeekrun', 'geek-auto-start-chat-with-boss', 'browser-ego-bridge.mjs'),
    path.join(process.resourcesPath || '', 'app.asar', 'node_modules', '@geekgeekrun', 'launch-bosszhipin-login-page-with-preload-extension', 'node_modules', '@geekgeekrun', 'geek-auto-start-chat-with-boss', 'browser-ego-bridge.mjs'),
    path.join(process.cwd(), 'packages', 'geek-auto-start-chat-with-boss', 'browser-ego-bridge.mjs'),
    path.join(process.cwd(), 'resources', 'app.asar', 'node_modules', '@geekgeekrun', 'geek-auto-start-chat-with-boss', 'browser-ego-bridge.mjs'),
    path.join(process.cwd(), 'browser-ego-bridge.mjs')
  ]
  const bridgeFile = bridgeCandidates.find((p) => p && fs.existsSync(p))
  if (!bridgeFile) throw new Error('EGO_BRIDGE_FILE_NOT_FOUND')
  const bridgeOutDir = path.join(os.homedir(), '.geekgeekrun')
  fs.mkdirSync(bridgeOutDir, { recursive: true })
  const bridgeOut = path.join(bridgeOutDir, `browser-ego-bridge-${process.pid}.mjs`)
  fs.writeFileSync(bridgeOut, fs.readFileSync(bridgeFile))
  const bridgePath = pathToFileURL(bridgeOut).href
  const token = crypto.randomBytes(16).toString('hex')
  const code = `globalThis.GGR_BRIDGE_PORT=${port}; globalThis.GGR_BRIDGE_TOKEN=${JSON.stringify(token)}; await import(${JSON.stringify(bridgePath)})`
  // The Linux port's CLI only accepts the entry script on stdin:
  // `ego-browser nodejs -e <code>` is rejected (prints usage, exit 2).
  // Feed the bootstrap code through stdin instead — this is also the
  // upstream ego-browser calling convention (heredoc script on stdin).
  const child = spawn(egoBin, ['nodejs'], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  })
  child.stdin.on('error', () => {})
  try {
    child.stdin.write(code)
    child.stdin.end()
  } catch {}
  const cleanupBridge = () => {
    try {
      fs.rmSync(bridgeOut, { force: true })
    } catch {}
  }
  let spawnErr = null
  child.once('error', (err) => {
    spawnErr = err
    cleanupBridge()
  })
  child.once('exit', cleanupBridge)
  let stderr = ''
  child.stderr.on('data', (d) => {
    stderr += d.toString()
    if (stderr.length > 8000) stderr = stderr.slice(-8000)
  })
  child.stdout.on('data', (d) => {
    const s = d.toString()
    if (process.env.GGR_EGO_DEBUG) process.stdout.write(`[ego-bridge] ${s}`)
  })
  const deadline = Date.now() + 30000
  while (Date.now() < deadline) {
    if (spawnErr) throw spawnErr
    if (child.exitCode != null) throw new Error(`EGO_BRIDGE_EXIT ${child.exitCode} ${stderr.slice(-1000)}`)
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`)
      if (res.ok) return new EgoBrowser(child, port, token, bridgeOut)
    } catch {}
    await sleep(300)
  }
  try {
    child.kill()
  } catch {}
  cleanupBridge()
  throw new Error(`EGO_BRIDGE_TIMEOUT ${stderr.slice(-1000)}`)
}
