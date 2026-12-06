// Long-lived ego page bridge. Started by browser-ego/index.mjs through
// `ego-browser nodejs`; speaks JSON over localhost HTTP.
import http from 'node:http'

const port = Number(globalThis.GGR_BRIDGE_PORT)
if (!port) {
  console.error('GGR_BRIDGE_PORT missing')
  process.exit(2)
}

const taskSpaceName = process.env.GGR_EGO_TASK_SPACE || `geekgeekrun-ego-${process.pid}`
const task = await taskSpace(taskSpaceName)
const existingPages = await task.pages()
const mainPage = existingPages[0] || (await task.newPage())
const pages = new Map([['main', mainPage]])
let pageSeq = 0
let elementSeq = 0

function pageOf(id) {
  return pages.get(id || 'main') || mainPage
}

async function runEval(page, code, arg) {
  return page.evaluate(
    async ({ code, arg }) => {
      const src = String(code || '').trim()
      const looksLikeFn = /^(async\s*)?(function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/.test(src)
      const fn = looksLikeFn ? eval(`(${code})`) : null
      if (fn) return await fn(arg)
      // String expression: evaluate against the page document.
      return eval(code)
    },
    { code, arg: arg ?? null }
  )
}

async function assignElement(page, selector) {
  return page.evaluate((sel) => {
    const query = String(sel || '').trim();
    const xpathQuery = query.startsWith('xpath/') || query.startsWith('xpath=') ? query.slice(6) : query;
    let el = null
    try {
      el = (xpathQuery.startsWith('//') || xpathQuery.startsWith('('))
        ? document.evaluate(xpathQuery, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue
        : document.querySelector(xpathQuery)
    } catch {}
    if (!el) return null
    const id = `ggr-${Date.now()}-${(window.__ggrSeq = (window.__ggrSeq || 0) + 1)}`
    el.setAttribute('data-ggr-id', id)
    return id
  }, selector)
}

async function assignAll(page, selector) {
  return page.evaluate((sel) => {
    const query = String(sel || '').trim();
    const xpathQuery = query.startsWith('xpath/') || query.startsWith('xpath=') ? query.slice(6) : query;
    let list = []
    try {
      list = (xpathQuery.startsWith('//') || xpathQuery.startsWith('('))
        ? (() => { const r = document.evaluate(xpathQuery, document, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null); return Array.from({ length: r.snapshotLength }, (_, i) => r.snapshotItem(i)) })()
        : [...document.querySelectorAll(xpathQuery)]
    } catch {}
    return list.map((el) => {
      const id = `ggr-${Date.now()}-${(window.__ggrSeq = (window.__ggrSeq || 0) + 1)}`
      el.setAttribute('data-ggr-id', id)
      return id
    })
  }, selector)
}

async function elementEval(page, id, code, arg) {
  return page.evaluate(
    async ({ id, code, arg }) => {
      const el = document.querySelector(`[data-ggr-id="${id}"]`)
      if (!el) return null
      const src = String(code || '').trim()
      const looksLikeFn = /^(async\s*)?(function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/.test(src)
      const fn = looksLikeFn ? eval(`(${code})`) : null
      if (fn) return await fn(el, arg)
      return eval(code)
    },
    { id, code, arg: arg ?? null }
  )
}

async function waitForFunction(page, code, arg, timeout) {
  const deadline = Date.now() + (timeout || 15000)
  while (Date.now() < deadline) {
    try {
      const v = await runEval(page, code, arg)
      if (v) return true
    } catch {}
    await page.waitForTimeout(200)
  }
  throw new Error('WAIT_FOR_FUNCTION_TIMEOUT')
}

async function installNet(page) {
  try {
    await page.evaluate(() => {
      if (window.__ggrNet?.installed) return
      const net = (window.__ggrNet = { installed: true, seq: 0, requests: [], responses: [] })
      const pushReq = (method, url, postData) => {
        const id = ++net.seq
        net.requests.push({
          id,
          ts: Date.now(),
          method: method || 'GET',
          url: String(url || ''),
          postData: postData == null ? null : String(postData)
        })
        return id
      }
      const pushRes = (id, url, status, body) => {
        net.responses.push({
          id,
          ts: Date.now(),
          url: String(url || ''),
          status,
          body: typeof body === 'string' ? body : String(body ?? '')
        })
      }
      const origFetch = window.fetch
      if (origFetch) {
        window.fetch = async function (input, init) {
          const url = typeof input === 'string' ? input : input?.url
          const id = pushReq(init?.method || 'GET', url, init?.body)
          const res = await origFetch.apply(this, arguments)
          try {
            res
              .clone()
              .text()
              .then((t) => pushRes(id, res.url || url, res.status, t))
              .catch(() => {})
          } catch {}
          return res
        }
      }
      const XO = XMLHttpRequest.prototype.open
      const XS = XMLHttpRequest.prototype.send
      XMLHttpRequest.prototype.open = function (method, url) {
        this.__ggr = { method, url }
        return XO.apply(this, arguments)
      }
      XMLHttpRequest.prototype.send = function (body) {
        const xhr = this
        const id = pushReq(xhr.__ggr?.method || 'GET', xhr.__ggr?.url || '', body)
        xhr.addEventListener('load', () => {
          try {
            pushRes(id, xhr.responseURL || xhr.__ggr?.url, xhr.status, xhr.responseText)
          } catch {}
        })
        return XS.apply(this, arguments)
      }
    })
  } catch {}
}

async function getNet(page) {
  try {
    return await page.evaluate(() =>
      window.__ggrNet
        ? {
            requests: window.__ggrNet.requests.slice(-200),
            responses: window.__ggrNet.responses.slice(-200)
          }
        : { requests: [], responses: [] }
    )
  } catch {
    return { requests: [], responses: [] }
  }
}

const handlers = {
  async health() {
    return 'ok'
  },
  async url({ pageId }) {
    return await pageOf(pageId).url()
  },
  async title({ pageId }) {
    return await pageOf(pageId).title()
  },
  async getNet({ pageId }) {
    return await getNet(pageOf(pageId))
  },
  async goto({ pageId, url }) {
    try {
      await pageOf(pageId).goto(url, { timeout: 30000 })
    } catch (e) {
      await installNet(pageOf(pageId))
      return { timedOut: true, message: e.message, url: await pageOf(pageId).url() }
    }
    await installNet(pageOf(pageId))
    return { ok: true, url: await pageOf(pageId).url() }
  },
  async waitForNavigation({ pageId, timeout }) {
    try {
      await pageOf(pageId).waitForLoadState('domcontentloaded', { timeout: timeout || 30000 })
    } catch {}
    await installNet(pageOf(pageId))
    return true
  },
  async bringToFront({ pageId }) {
    try {
      await pageOf(pageId).evaluate(() => window.focus())
    } catch {}
    return true
  },
  async goBack({ pageId }) {
    try {
      await pageOf(pageId).evaluate(() => history.back())
    } catch {}
    return true
  },
  async evaluate({ pageId, code, arg }) {
    return await runEval(pageOf(pageId), code, arg)
  },
  async evaluateHandle({ pageId, code, arg }) {
    const page = pageOf(pageId)
    const id = await page.evaluate(
      async ({ code, arg }) => {
        const src = String(code || '').trim()
        const looksLikeFn = /^(async\s*)?(function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/.test(src)
        const fn = looksLikeFn ? eval(`(${code})`) : null
        const el = fn ? await fn(arg) : eval(code)
        if (!el || el.nodeType !== 1) return null
        const id = `ggr-${Date.now()}-${(window.__ggrSeq = (window.__ggrSeq || 0) + 1)}`
        el.setAttribute('data-ggr-id', id)
        return id
      },
      { code, arg: arg ?? null }
    )
    return id
  },
  async query({ pageId, selector }) {
    return await assignElement(pageOf(pageId), selector)
  },
  async queryAll({ pageId, selector }) {
    return await assignAll(pageOf(pageId), selector)
  },
  async elementEval({ pageId, id, code, arg }) {
    return await elementEval(pageOf(pageId), id, code, arg)
  },
  async elementClick({ pageId, id }) {
    return await elementEval(pageOf(pageId), id, `(el) => { el.scrollIntoView({ block: 'center' }); el.click(); return true }`, null)
  },
  async elementBoundingBox({ pageId, id }) {
    return await elementEval(
      pageOf(pageId),
      id,
      `(el) => { const r = el.getBoundingClientRect(); return { x: r.x, y: r.y, width: r.width, height: r.height } }`,
      null
    )
  },
  async elementFocus({ pageId, id }) {
    return await elementEval(pageOf(pageId), id, `(el) => { el.focus(); return true }`, null)
  },
  async elementType({ pageId, id, text }) {
    const page = pageOf(pageId)
    await elementEval(page, id, `(el) => { el.focus(); return true }`, null)
    await page.keyboard.type(text)
    return true
  },
  async click({ pageId, selector }) {
    await pageOf(pageId).evaluate((sel) => (() => { const q = String(sel || '').trim(); const x = q.startsWith('xpath/') || q.startsWith('xpath=') ? q.slice(6) : q; return (x.startsWith('//') || x.startsWith('(')) ? document.evaluate(x, document, null, XPathResult.FIRST_ORDERED_NODE_TYPE, null).singleNodeValue : document.querySelector(x) })()?.click(), selector)
    return true
  },
  async waitForSelector({ pageId, selector, timeout }) {
    const page = pageOf(pageId)
    const isXPath = /^\s*(xpath[=/]|\/\/|\()/.test(String(selector || ''))
    if (!isXPath) {
      try {
        await page.waitForSelector(selector, { timeout: timeout || 15000 })
      } catch {}
      return await assignElement(page, selector)
    }
    const deadline = Date.now() + (timeout || 15000)
    while (Date.now() < deadline) {
      const id = await assignElement(page, selector)
      if (id) return id
      await page.waitForTimeout(200)
    }
    return null
  },
  async waitForFunction({ pageId, code, arg, timeout }) {
    return await waitForFunction(pageOf(pageId), code, arg, timeout)
  },
  async mouseMove({ pageId, x, y }) {
    await pageOf(pageId).mouse.move(x, y)
    return true
  },
  async mouseWheel({ pageId, deltaX, deltaY }) {
    await pageOf(pageId).mouse.wheel({ deltaX: deltaX ?? 0, deltaY: deltaY ?? 0 })
    return true
  },
  async mouseClick({ pageId, x, y }) {
    await pageOf(pageId).mouse.click(x, y)
    return true
  },
  async keyboardType({ pageId, text }) {
    await pageOf(pageId).keyboard.type(text)
    return true
  },
  async keyboardPress({ pageId, key }) {
    await pageOf(pageId).keyboard.press(key)
    return true
  },
  async keyboardDown({ pageId, key }) {
    await pageOf(pageId).keyboard.down(key)
    return true
  },
  async keyboardUp({ pageId, key }) {
    await pageOf(pageId).keyboard.up(key)
    return true
  },
  async newPage() {
    const p = await task.newPage()
    const id = `p${++pageSeq}`
    pages.set(id, p)
    return id
  },
  async pages() {
    return ['main']
  },
  async closePage({ pageId }) {
    const p = pageOf(pageId)
    if (p !== mainPage) {
      try {
        await p.close()
      } catch {}
      pages.delete(pageId)
    }
    return true
  },
  async setCookie() {
    // The ego profile is already logged in; injecting HttpOnly cookies through
    // CDP is blocked by ego. Keep the profile session instead.
    return true
  },
  async cookies() {
    return []
  },
  async fakeResponse() {
    await new Promise((r) => setTimeout(r, 600))
    return true
  }
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*')
  if (req.method === 'GET' && req.url === '/health') {
    res.writeHead(200)
    res.end('ok')
    return
  }
  if (req.method !== 'POST' || req.url !== '/cmd') {
    res.writeHead(404)
    res.end('not found')
    return
  }
  let body = ''
  req.on('data', (c) => (body += c))
  req.on('end', async () => {
    try {
      const payload = JSON.parse(body || '{}')
      const handler = handlers[payload.op]
      if (!handler) throw new Error(`UNKNOWN_OP ${payload.op}`)
      const result = await handler(payload)
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, result }))
    } catch (e) {
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: false, error: e.message }))
    }
  })
})
server.listen(port, '127.0.0.1', () => console.log('EGO_BRIDGE_READY', port))
