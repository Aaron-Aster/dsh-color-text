/**
 * Zero-dependency release verification suite for dsh-color-text v2.0.0.
 * Run with: npm test (or node tests/run-tests.mjs)
 */
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { performance } from 'node:perf_hooks'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import zlib from 'node:zlib'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')

let passed = 0
async function test(title, fn) {
  const t0 = performance.now()
  await fn()
  const ms = (performance.now() - t0).toFixed(1)
  passed++
  console.log(`  PASS  ${title} (${ms}ms)`)
}

// ---------- Minimal DOM + React Hooks Test Harness for client.js ----------

class MockNode {
  constructor(nodeType) {
    this.nodeType = nodeType
    this.parentNode = null
    this.childNodes = []
    this.ownerDocument = null
  }
  get parentElement() {
    return this.parentNode && this.parentNode.nodeType === 1 ? this.parentNode : null
  }
  get nextSibling() {
    if (!this.parentNode) return null
    const i = this.parentNode.childNodes.indexOf(this)
    return i >= 0 && i + 1 < this.parentNode.childNodes.length ? this.parentNode.childNodes[i + 1] : null
  }
  get isConnected() {
    let cur = this
    while (cur) {
      if (cur === (this.ownerDocument && this.ownerDocument.documentElement)) return true
      cur = cur.parentNode
    }
    return false
  }
  contains(other) {
    let cur = other
    while (cur) {
      if (cur === this) return true
      cur = cur.parentNode
    }
    return false
  }
}

class MockText extends MockNode {
  constructor(text, doc) {
    super(3)
    this._val = String(text ?? '')
    this.ownerDocument = doc
  }
  get nodeValue() { return this._val }
  set nodeValue(v) {
    const prev = this._val
    this._val = String(v ?? '')
    if (this.ownerDocument) {
      this.ownerDocument._recordMutation({ type: 'characterData', target: this, oldValue: prev, addedNodes: [] })
    }
  }
  get textContent() { return this._val }
  set textContent(v) { this.nodeValue = v }
}

class MockFragment extends MockNode {
  constructor(doc) {
    super(11)
    this.ownerDocument = doc
  }
  appendChild(child) {
    if (child.parentNode) child.parentNode.removeChild(child)
    child.parentNode = this
    this.childNodes.push(child)
    return child
  }
}

function matchesSingleSelector(el, sel) {
  const s = sel.trim()
  if (!s || el.nodeType !== 1) return false
  const attrMatch = /^\[([a-zA-Z0-9_-]+)(?:="([^"]*)")?\]$/.exec(s)
  if (attrMatch) {
    const [, name, val] = attrMatch
    if (!el.attributes.has(name)) return false
    return val === undefined ? true : el.attributes.get(name) === val
  }
  return el.tagName.toLowerCase() === s.toLowerCase()
}

function matchesSelectorList(el, selectorList) {
  return selectorList.split(',').some(part => matchesSingleSelector(el, part))
}

class MockElement extends MockNode {
  constructor(tagName, doc) {
    super(1)
    this.tagName = String(tagName).toUpperCase()
    this.ownerDocument = doc
    this.attributes = new Map()
    this.style = {}
    this.isContentEditable = false
    this._rect = { left: 160, top: 60, right: 820, bottom: 660, width: 660, height: 600 }
  }
  setAttribute(k, v) {
    const oldValue = this.getAttribute(k)
    this.attributes.set(k, String(v))
    if (this.ownerDocument) {
      this.ownerDocument._recordMutation({ type: 'attributes', attributeName: k, oldValue, target: this, addedNodes: [] })
    }
  }
  removeAttribute(k) {
    const oldValue = this.getAttribute(k)
    if (this.attributes.delete(k) && this.ownerDocument) {
      this.ownerDocument._recordMutation({ type: 'attributes', attributeName: k, oldValue, target: this, addedNodes: [] })
    }
  }
  hasAttribute(k) { return this.attributes.has(k) }
  getAttribute(k) { return this.attributes.has(k) ? this.attributes.get(k) : null }
  appendChild(child) { return this.insertBefore(child, null) }
  insertBefore(node, refNode) {
    if (node.nodeType === 11) {
      const items = node.childNodes.slice()
      node.childNodes.length = 0
      for (const item of items) {
        item.parentNode = null
        this.insertBefore(item, refNode)
      }
      return node
    }
    if (node.parentNode) node.parentNode.removeChild(node)
    const idx = refNode ? this.childNodes.indexOf(refNode) : -1
    if (idx >= 0) this.childNodes.splice(idx, 0, node)
    else this.childNodes.push(node)
    node.parentNode = this
    if (this.ownerDocument) {
      this.ownerDocument._recordMutation({ type: 'childList', target: this, addedNodes: [node] })
    }
    return node
  }
  removeChild(child) {
    const idx = this.childNodes.indexOf(child)
    if (idx < 0) throw new Error('NotFoundError: removeChild target is not a child of this node')
    this.childNodes.splice(idx, 1)
    child.parentNode = null
    if (this.ownerDocument) {
      this.ownerDocument._recordMutation({ type: 'childList', target: this, addedNodes: [], removedNodes: [child] })
    }
    return child
  }
  get textContent() {
    return this.childNodes.map(c => c.textContent).join('')
  }
  set textContent(v) {
    const removedNodes = this.childNodes.slice()
    for (const c of this.childNodes) c.parentNode = null
    this.childNodes.length = 0
    if (v !== '' && v !== null && v !== undefined) {
      const t = new MockText(String(v), this.ownerDocument)
      t.parentNode = this
      this.childNodes.push(t)
    }
    if (this.ownerDocument) {
      this.ownerDocument._recordMutation({ type: 'childList', target: this, addedNodes: this.childNodes.slice(), removedNodes })
    }
  }
  matches(sel) { return matchesSelectorList(this, sel) }
  closest(sel) {
    let cur = this
    while (cur && cur.nodeType === 1) {
      if (cur.matches(sel)) return cur
      cur = cur.parentElement
    }
    return null
  }
  querySelectorAll(sel) {
    const out = []
    const visit = n => {
      for (const c of n.childNodes) {
        if (c.nodeType === 1) {
          if (c.matches(sel)) out.push(c)
          visit(c)
        }
      }
    }
    visit(this)
    return out
  }
  querySelector(sel) {
    return this.querySelectorAll(sel)[0] || null
  }
  getBoundingClientRect() { return this._rect }
}

function createClientEnv(initialUrl = 'http://127.0.0.1:43120/#/chat/session-abcd1234efgh5678', exposeBrightness = false) {
  const listeners = new Map()
  const docListeners = new Map()
  const observers = new Set()
  let rafSeq = 0
  const rafQueue = new Map()

  const doc = {
    documentElement: null,
    body: null,
    appendBodyCount: 0,
    createElement: tag => new MockElement(tag, doc),
    createTextNode: txt => new MockText(txt, doc),
    createDocumentFragment: () => new MockFragment(doc),
    querySelectorAll: sel => doc.documentElement.querySelectorAll(sel),
    querySelector: sel => doc.documentElement.querySelector(sel),
    addEventListener: (type, fn) => {
      if (!docListeners.has(type)) docListeners.set(type, new Set())
      docListeners.get(type).add(fn)
    },
    removeEventListener: (type, fn) => {
      docListeners.get(type)?.delete(fn)
    },
    dispatchEvent: (ev) => {
      const set = docListeners.get(ev.type)
      if (set) for (const fn of Array.from(set)) fn(ev)
    },
    createTreeWalker: (root, _what, filter) => {
      const list = []
      const collect = node => {
        for (const c of node.childNodes) {
          if (c.nodeType === 3) {
            const verdict = filter ? filter.acceptNode(c) : 1
            if (verdict === 1) list.push(c)
          } else if (c.nodeType === 1) {
            collect(c)
          }
        }
      }
      collect(root)
      let idx = -1
      return {
        get currentNode() { return idx >= 0 ? list[idx] : null },
        nextNode() {
          idx++
          return idx < list.length ? list[idx] : null
        },
      }
    },
    _recordMutation(rec) {
      for (const obs of observers) obs._push(rec)
    },
  }

  doc.documentElement = new MockElement('html', doc)
  doc.documentElement.lang = 'zh-CN'
  doc.body = new MockElement('body', doc)
  doc.documentElement.appendChild(doc.body)
  const origBodyAppend = doc.body.appendChild.bind(doc.body)
  doc.body.appendChild = child => {
    doc.appendBodyCount++
    return origBodyAppend(child)
  }

  class MockMutationObserver {
    constructor(cb) {
      this.cb = cb
      this.records = []
      this.options = null
      this.targets = new Set()
    }
    observe(target, options) {
      this.targets.add(target)
      this.options = options || {}
      observers.add(this)
    }
    disconnect() {
      this.records.length = 0
      observers.delete(this)
    }
    takeRecords() {
      const out = this.records.splice(0)
      return out
    }
    _push(rec) {
      if (rec.type === 'attributes') {
        if (!this.options.attributes) return
        if (!this.targets.has(rec.target) &&
            !(this.options.subtree && Array.from(this.targets).some(target => target.contains(rec.target)))) return
        if (Array.isArray(this.options.attributeFilter) && !this.options.attributeFilter.includes(rec.attributeName)) return
      } else if (!this.options.childList && !this.options.characterData) {
        return
      }
      this.records.push(rec)
    }
    _flushNow() {
      if (this.records.length === 0) return
      const batch = this.records.splice(0)
      this.cb(batch, this)
    }
  }

  const storage = new Map()
  const localStorage = {
    getItem: k => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: k => storage.delete(k),
  }

  // Minimal stateful React renderer for functional components
  function createReactHarness() {
    let currentInstance = null
    let hookIdx = 0
    const Fragment = Symbol('Fragment')

    const ReactMock = {
      Fragment,
      createElement(type, props, ...children) {
        const flat = []
        const pushChild = c => {
          if (Array.isArray(c)) c.forEach(pushChild)
          else if (c !== null && c !== undefined && c !== false && c !== true) flat.push(c)
        }
        children.forEach(pushChild)
        return { type, props: Object.assign({}, props, { children: flat }) }
      },
      useState(init) {
        const inst = currentInstance
        const i = hookIdx++
        if (i >= inst.hooks.length) {
          inst.hooks.push({ value: typeof init === 'function' ? init() : init })
        }
        const slot = inst.hooks[i]
        const setter = next => {
          const val = typeof next === 'function' ? next(slot.value) : next
          if (val !== slot.value) {
            slot.value = val
            inst.rerender()
          }
        }
        return [slot.value, setter]
      },
      useRef(init) {
        const inst = currentInstance
        const i = hookIdx++
        if (i >= inst.hooks.length) inst.hooks.push({ current: init })
        return inst.hooks[i]
      },
      useEffect(fn, deps) {
        const inst = currentInstance
        const i = hookIdx++
        const prev = inst.hooks[i]
        const changed = !prev || !deps || !prev.deps || deps.some((d, idx) => d !== prev.deps[idx])
        if (changed) {
          inst.pendingEffects.push(() => {
            if (prev && typeof prev.cleanup === 'function') prev.cleanup()
            const cleanup = fn()
            inst.hooks[i] = { deps, cleanup }
          })
          if (!prev) inst.hooks[i] = { deps, cleanup: null }
        }
      },
    }

    function mount(Component, anchorEl) {
      const subInstances = new Map()
      let visitedKeys = new Set()
      const inst = {
        hooks: [],
        pendingEffects: [],
        tree: null,
        unmounted: false,
        rerender() {
          if (inst.unmounted) return
          visitedKeys = new Set()
          currentInstance = inst
          hookIdx = 0
          inst.pendingEffects = []
          const vnode = ReactMock.createElement(Component, {})
          inst.tree = renderVNode(vnode, 'root')
          currentInstance = null
          for (const [k, sub] of Array.from(subInstances.entries())) {
            if (!visitedKeys.has(k)) {
              sub.unmount()
              subInstances.delete(k)
            }
          }
          const effects = inst.pendingEffects.splice(0)
          for (const ef of effects) ef()
        },
        unmount() {
          inst.unmounted = true
          for (const sub of subInstances.values()) sub.unmount()
          subInstances.clear()
          for (const h of inst.hooks) {
            if (h && typeof h.cleanup === 'function') h.cleanup()
          }
        },
      }

      function renderVNode(vnode, pathKey) {
        if (vnode === null || vnode === undefined || typeof vnode === 'boolean') return null
        if (typeof vnode === 'string' || typeof vnode === 'number') return String(vnode)
        if (vnode.type === Fragment) {
          return (vnode.props.children || []).map((c, idx) => renderVNode(c, `${pathKey}.${idx}`)).filter(Boolean)
        }
        if (typeof vnode.type === 'function') {
          visitedKeys.add(pathKey)
          let sub = subInstances.get(pathKey)
          if (!sub) {
            sub = {
              hooks: [],
              pendingEffects: [],
              unmounted: false,
              lastProps: vnode.props,
              rerender() { inst.rerender() },
              unmount() {
                sub.unmounted = true
                for (const h of sub.hooks) {
                  if (h && typeof h.cleanup === 'function') h.cleanup()
                }
              },
            }
            subInstances.set(pathKey, sub)
          }
          const prevInst = currentInstance
          const prevIdx = hookIdx
          currentInstance = sub
          hookIdx = 0
          sub.pendingEffects = []
          const out = vnode.type(vnode.props)
          currentInstance = prevInst
          hookIdx = prevIdx
          const rendered = renderVNode(out, `${pathKey}>fn`)
          const effects = sub.pendingEffects.splice(0)
          for (const ef of effects) ef()
          return rendered
        }
        if (vnode.props && vnode.props.ref && typeof vnode.props.ref === 'object') {
          vnode.props.ref.current = anchorEl || doc.body
        }
        const kids = (vnode.props.children || []).map((c, idx) => renderVNode(c, `${pathKey}.${idx}`)).filter(x => x !== null)
        return { tag: vnode.type, props: vnode.props, children: kids }
      }

      inst.rerender()
      return inst
    }

    function findNodes(node, pred, out = []) {
      if (!node) return out
      if (Array.isArray(node)) {
        node.forEach(n => findNodes(n, pred, out))
        return out
      }
      if (typeof node === 'object' && node.tag) {
        if (pred(node)) out.push(node)
        if (node.children) node.children.forEach(c => findNodes(c, pred, out))
      }
      return out
    }

    function textOf(node) {
      if (node === null || node === undefined) return ''
      if (typeof node === 'string') return node
      if (Array.isArray(node)) return node.map(textOf).join('')
      if (typeof node === 'object' && node.children) return node.children.map(textOf).join('')
      return ''
    }

    return { ReactMock, mount, findNodes, textOf }
  }

  const reactHarness = createReactHarness()
  const fetchCalls = []
  let fetchResponder = async (url, init) => ({
    ok: true,
    json: async () => ({
      ok: true,
      config: {
        enabled: true,
        ignoreSubagents: true,
        autoLightContrast: true,
        promptLang: 'zh',
        palette: [],
        groups: [
          { id: 'g-default', name: '默认', targets: [], rules: [], customPrompt: '' },
          { id: 'g-review', name: '代码审查', targets: [], rules: [{ when: '缺陷', color: '红' }], customPrompt: '' },
        ],
      },
      prompt: '',
      sessions: [],
    }),
  })

  let loadedModule = null
  const win = {
    innerWidth: 1440,
    innerHeight: 900,
    __ModuleLoader__: {
      load(def) {
        loadedModule = def.factory(id => {
          if (id === 'react') return reactHarness.ReactMock
          throw new Error('Unexpected require: ' + id)
        })
      },
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set())
      listeners.get(type).add(fn)
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn)
    },
    dispatchEvent(ev) {
      const set = listeners.get(ev.type)
      if (set) for (const fn of Array.from(set)) fn(ev)
      return true
    },
    setTimeout: (fn, ms) => setTimeout(fn, Math.min(ms || 0, 15)),
    clearTimeout: id => clearTimeout(id),
    matchMedia: () => ({ matches: true, addEventListener() {}, removeEventListener() {} }),
  }

  const requestAnimationFrame = fn => {
    const id = ++rafSeq
    rafQueue.set(id, fn)
    return id
  }
  const cancelAnimationFrame = id => rafQueue.delete(id)

  const flushAll = () => {
    for (const obs of Array.from(observers)) obs._flushNow()
    const cbs = Array.from(rafQueue.values())
    rafQueue.clear()
    for (const cb of cbs) cb()
  }

  const context = vm.createContext({
    window: win,
    AbortController,
    document: doc,
    localStorage,
    navigator: { language: 'zh-CN', clipboard: { writeText: async () => {} } },
    location: { href: initialUrl },
    Event: class MockEvent { constructor(type) { this.type = type } },
    NodeFilter: { SHOW_TEXT: 4, FILTER_ACCEPT: 1, FILTER_REJECT: 2 },
    MutationObserver: MockMutationObserver,
    ResizeObserver: class { observe() {} disconnect() {} },
    requestAnimationFrame,
    cancelAnimationFrame,
    fetch: (url, init) => {
      fetchCalls.push({ url, init })
      return fetchResponder(url, init)
    },
    console,
    Symbol,
    Set,
    Map,
    WeakMap,
    Object,
    Array,
    Number,
    String,
    Boolean,
    Math,
    JSON,
    Date,
    RegExp,
    Promise,
    parseInt,
    encodeURIComponent,
  })

  let code = fs.readFileSync(path.join(ROOT, 'client.js'), 'utf8')
  if (exposeBrightness) {
    code = code.replace("return { name, inject: ['slots', 'locale'], apply }",
      "return { name, inject: ['slots', 'locale'], apply, setPaletteBrightness }")
  }
  vm.runInContext(code, context, { filename: 'client.js' })

  return {
    win,
    doc,
    localStorage,
    loadedModule,
    reactHarness,
    fetchCalls,
    setFetchResponder: fn => { fetchResponder = fn },
    flushAll,
  }
}

// ---------- Test Execution ----------

console.log('\ndsh-color-text release verification suite\n')

await test('1. Package metadata, locales, DETAIL.md, and SVG vector assets comply with DSH specs', async () => {
  const pkg = JSON.parse(await fsp.readFile(path.join(ROOT, 'package.json'), 'utf8'))
  assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.version), 'version must be semver')
  assert.equal(pkg.private, false)
  assert.equal(pkg.icon, 'icon.png')
  assert.ok(Array.isArray(pkg.files) && !pkg.files.includes('tests'))
  assert.equal(pkg.exports['./locale/*.json'], './locale/*.json')
  assert.equal(pkg.exports['./icon'], './icon.png')
  assert.ok(pkg.dsh.client.inject.includes('@deepseek-ai/dsh-client-ui-conversation'))

  const zh = JSON.parse(await fsp.readFile(path.join(ROOT, 'locale/zh.json'), 'utf8'))
  const en = JSON.parse(await fsp.readFile(path.join(ROOT, 'locale/en.json'), 'utf8'))
  assert.equal(zh.meta.title, '彩色文字')
  assert.equal(en.meta.title, 'Color text')
  assert.equal(en.meta.detail, 'docs/DETAIL.md')
  assert.equal(zh.meta.detail, 'docs/DETAIL.zh.md')

  for (const mdFile of ['docs/DETAIL.md', 'docs/DETAIL.zh.md']) {
    const md = (await fsp.readFile(path.join(ROOT, mdFile), 'utf8')).trim()
    assert.match(md, /^!\[[^\]]+\]\(preview\.svg\)$/, `${mdFile} should contain only the preview image`)
  }

  const previewSvg = await fsp.readFile(path.join(ROOT, 'docs/preview.svg'), 'utf8')
  assert.match(previewSvg, /width="640"/)
  assert.match(previewSvg, /height="300"/)
  assert.match(previewSvg, /viewBox="0 0 640 300"/)
  for (const forbidden of ['<text', '<style', '<script', '<foreignObject']) {
    assert.equal(previewSvg.includes(forbidden), false, `preview.svg must not contain ${forbidden}`)
  }

  const clientSrc = await fsp.readFile(path.join(ROOT, 'client.js'), 'utf8')
  const clientCodeOnly = clientSrc.replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '')
  assert.equal(clientCodeOnly.includes('document.body.appendChild'), false, 'client.js must not call document.body.appendChild')
  assert.equal(clientCodeOnly.includes('#14161b'), false, 'client.js must not hardcode dark-only #14161b surface')
  assert.equal(clientCodeOnly.includes('rgba(18,20,25,.985)'), false, 'client.js must not hardcode dark-only modal surface')

  let bundleBytes = 0
  let gzipBytes = 0
  for (const rel of ['package.json', 'cordis.patch.yml', 'index.js', 'client.js', 'icon.svg', 'docs/preview.svg', 'locale/zh.json', 'locale/en.json']) {
    const rawBuf = await fsp.readFile(path.join(ROOT, rel))
    bundleBytes += rawBuf.length
    gzipBytes += zlib.gzipSync(rawBuf).length
  }
  assert.ok(bundleBytes < 260 * 1024, `Expected raw bundle <260KB, got ${bundleBytes} bytes`)
  assert.ok(gzipBytes < 75 * 1024, `Expected gzipped payload <75KB, got ${gzipBytes} bytes`)
})

await test('2. Host security gate blocks cross-origin, cross-port, DNS rebinding, missing header & oversized body', async () => {
  const tmpHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-ct-sec-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmpHome
  try {
    const hostMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href + '?t=' + Date.now())
    const routes = new Map()
    const disposers = []
    const ctx = {
      webServer: {
        getOrigin: () => 'http://127.0.0.1:43120',
        register(route) {
          routes.set(route.path, route.handler)
          return () => routes.delete(route.path)
        },
      },
      effect(fn) { disposers.push(fn()) },
    }
    hostMod.apply(ctx)

    async function callRoute(routePath, { method = 'GET', headers = {}, body = '' } = {}) {
      const handler = routes.get(routePath)
      const req = new EventEmitter()
      req.method = method
      req.url = routePath
      req.headers = headers
      req.destroy = () => {}
      const resHeaders = {}
      let status = 200
      let rawOut = ''
      const res = {
        get statusCode() { return status },
        set statusCode(v) { status = v },
        setHeader(k, v) { resHeaders[k.toLowerCase()] = v },
        end(str) { rawOut = str || '' },
      }
      const p = handler(req, res)
      if (method === 'PUT' || body) {
        setImmediate(() => {
          if (body) req.emit('data', Buffer.from(body))
          req.emit('end')
        })
      }
      await p
      return { status, headers: resHeaders, data: rawOut ? JSON.parse(rawOut) : null }
    }

    // POST -> 405
    const r405 = await callRoute('/api/dsh-color-text/config.json', { method: 'POST', headers: { host: '127.0.0.1:43120' } })
    assert.equal(r405.status, 405)
    assert.equal(r405.headers.allow, 'GET, PUT')

    // DNS rebinding Host -> 403
    const rHost = await callRoute('/api/dsh-color-text/config.json', { headers: { host: 'attacker.evil.com' } })
    assert.equal(rHost.status, 403)

    // Sec-Fetch-Site: cross-site -> 403
    const rFetchSite = await callRoute('/api/dsh-color-text/config.json', {
      headers: { host: '127.0.0.1:43120', 'sec-fetch-site': 'cross-site' },
    })
    assert.equal(rFetchSite.status, 403)

    // Cross-port localhost Origin -> 403 (strict port check)
    const rCrossPort = await callRoute('/api/dsh-color-text/config.json', {
      headers: { host: '127.0.0.1:43120', origin: 'http://127.0.0.1:8080' },
    })
    assert.equal(rCrossPort.status, 403)
    assert.equal(rCrossPort.data.error, 'origin mismatch')

    // Missing custom header on PUT -> 403
    const rNoHeader = await callRoute('/api/dsh-color-text/config.json', {
      method: 'PUT',
      headers: { host: '127.0.0.1:43120', 'content-type': 'application/json' },
      body: JSON.stringify({ scope: 'palette', palette: [] }),
    })
    assert.equal(rNoHeader.status, 403)

    // Oversized body (>256KB) -> 413
    const huge = JSON.stringify({ pad: 'x'.repeat(270 * 1024) })
    const rHuge = await callRoute('/api/dsh-color-text/config.json', {
      method: 'PUT',
      headers: { host: '127.0.0.1:43120', 'content-type': 'application/json', 'x-dsh-color-text': '1' },
      body: huge,
    })
    assert.equal(rHuge.status, 413)
    assert.match(rHuge.data.error, /body too large/)

    for (const d of disposers) d()
    assert.equal(routes.size, 0, 'Routes must be cleanly unregistered on plugin dispose')
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await fsp.rm(tmpHome, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 })
  }
})

await test('3. Host revision conflicts, serialized writes, bilingual prompts & empty-palette zero-injection', async () => {
  const tmpHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-ct-race-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmpHome
  try {
    const hostMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href + '?t=' + Date.now() + '-race')
    const routes = new Map()
    const disposers = []
    let registeredVarFn = null
    const ctx = {
      webServer: {
        getOrigin: () => 'http://127.0.0.1:43120',
        register(route) {
          routes.set(route.path, route.handler)
          return () => routes.delete(route.path)
        },
      },
      systemPrompt: {
        variable(_name, fn) { registeredVarFn = fn; return () => { registeredVarFn = null } },
        section() { return () => {} },
      },
      effect(fn) { disposers.push(fn()) },
    }
    hostMod.apply(ctx)

    async function putJson(payload) {
      const handler = routes.get('/api/dsh-color-text/config.json')
      const req = new EventEmitter()
      req.method = 'PUT'
      req.url = '/api/dsh-color-text/config.json'
      req.headers = {
        host: '127.0.0.1:43120',
        origin: 'http://127.0.0.1:43120',
        'content-type': 'application/json',
        'x-dsh-color-text': '1',
      }
      req.destroy = () => {}
      let rawOut = ''
      const res = { statusCode: 200, setHeader() {}, end(s) { rawOut = s } }
      const p = handler(req, res)
      setImmediate(() => {
        req.emit('data', Buffer.from(JSON.stringify(payload)))
        req.emit('end')
      })
      await p
      return JSON.parse(rawOut)
    }

    // Serialize 20 palette & model writes with increasing baseRev (CAS)
    let rev = 0
    const runPut = async payload => {
      const out = await putJson(Object.assign({ baseRev: rev }, payload))
      if (out && out.config && Number.isInteger(out.config.rev)) rev = out.config.rev
      return out
    }
    const tasks = []
    for (let i = 0; i < 10; i++) {
      tasks.push(() => runPut({
        scope: 'palette',
        autoLightContrast: true,
        palette: [
          { name: '红', color: '#ff0000', brightness: 1 },
          { name: '绿', color: '#00ff00', brightness: 1 },
          { name: '__proto__', color: '#123456', brightness: 1 },
        ],
      }))
      tasks.push(() => runPut({
        scope: 'model',
        enabled: true,
        ignoreSubagents: true,
        promptLang: i === 9 ? 'en' : 'zh',
        groups: [
          {
            id: 'g-default',
            name: 'Default',
            targets: [],
            rules: [{ when: 'Critical error\ninjected line', color: '红' }],
            customPrompt: '',
          },
        ],
      }))
    }
    const results = []
    for (const task of tasks) results.push(await task())
    assert.ok(results.every(r => r.ok === true))

    const savedOnDisk = JSON.parse(await fsp.readFile(path.join(tmpHome, 'storages/dsh-color-text.json'), 'utf8'))
    assert.equal(savedOnDisk.palette.length, 2, '__proto__ must be stripped and palette preserved across model PUTs')
    assert.equal(savedOnDisk.promptLang, 'en')
    assert.equal(Object.prototype.hasOwnProperty.call(savedOnDisk, '__proto__'), false)

    const leftoverTmp = (await fsp.readdir(path.join(tmpHome, 'storages'))).filter(f => f.endsWith('.tmp'))
    assert.equal(leftoverTmp.length, 0, 'No atomic .tmp files may remain')

    // Verify English prompt output & subagent skip
    const enPrompt = registeredVarFn({ agent: { id: 'session-12345678abcd', session: { header: { delegationDepth: 0 } } } })
    assert.match(enPrompt, /\[Strict Rules\]/)
    assert.match(enPrompt, /- Use "红" when expressing "Critical error injected line"/)

    const subPrompt = registeredVarFn({ agent: { id: 'session-12345678abcd', session: { header: { delegationDepth: 1 } } } })
    assert.equal(subPrompt, '', 'Subagents must receive zero prompt injection when ignoreSubagents is true')

    // A malformed partition must not replace stored rules or colors.
    const configFile = path.join(tmpHome, 'storages/dsh-color-text.json')
    const beforeInvalidWrites = await fsp.readFile(configFile, 'utf8')
    for (const malformed of [
      { scope: 'model', baseRev: rev },
      { scope: 'palette', baseRev: rev },
      { baseRev: rev },
      { scope: 'model', groups: [], baseRev: -1 },
    ]) {
      assert.equal((await putJson(malformed)).ok, false)
    }
    assert.equal(await fsp.readFile(configFile, 'utf8'), beforeInvalidWrites)

    const concurrent = await Promise.all([
      putJson({ scope: 'palette', baseRev: rev, palette: savedOnDisk.palette }),
      putJson({ scope: 'model', baseRev: rev, groups: savedOnDisk.groups }),
    ])
    assert.equal(concurrent.filter(result => result.ok).length, 1)
    assert.equal(concurrent.find(result => !result.ok).error, 'revision conflict')
    rev = concurrent.find(result => result.ok).config.rev

    // Verify empty palette strict check: rules referencing missing colors produce zero injection
    await runPut({ scope: 'palette', palette: [] })
    const emptyPalettePrompt = registeredVarFn({ agent: { id: 'session-12345678abcd', session: { header: { delegationDepth: 0 } } } })
    assert.equal(emptyPalettePrompt, '', 'Empty palette must not inject rules whose colors do not exist')

    for (const d of disposers) d()
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await fsp.rm(tmpHome, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 })
  }
})

await test('4. Zip-bomb-safe zstd reverse scanner resolves head, mid-file & tail renames on >2MB logs', async () => {
  const tmpHome = await fsp.mkdtemp(path.join(os.tmpdir(), 'dsh-ct-zstd-'))
  const prevHome = process.env.DSH_HOME
  process.env.DSH_HOME = tmpHome
  try {
    const wsDir = path.join(tmpHome, 'sessions', 'ws1')
    const idMidRenamed = 'session-midrenam123456'
    const idTailRenamed = 'session-tailrenm123456'
    await fsp.mkdir(path.join(wsDir, idMidRenamed), { recursive: true })
    await fsp.mkdir(path.join(wsDir, idTailRenamed), { recursive: true })
    await fsp.mkdir(path.join(tmpHome, 'storages'), { recursive: true })

    // Create >2MB multi-frame zstd logs with realistic ~2KB frames + zip-bomb frames (>512KB uncompressed) + mid-file rename
    const headFrame = zlib.zstdCompressSync(Buffer.from('{"type":"session/title","title":"首轮自动标题 Alpha"}\n'))
    const midRenameFrame = zlib.zstdCompressSync(Buffer.from('{"type":"session/title","title":"中途重命名标题 Beta"}\n'))
    const zipBombFrame = zlib.zstdCompressSync(Buffer.from('{"type":"tool/output","payload":"' + 'Z'.repeat(512 * 1024) + '"}\n'))
    const normalPayload = Buffer.allocUnsafe(2048)
    for (let i = 0; i < normalPayload.length; i++) normalPayload[i] = 65 + ((i * 31 + 17) % 57)
    const fillerFrame = zlib.zstdCompressSync(Buffer.concat([
      Buffer.from('{"type":"assistant/delta","text":"'),
      normalPayload,
      Buffer.from('"}\n'),
    ]))
    const halfCount = Math.ceil((0.85 * 1024 * 1024) / fillerFrame.length)
    const halfBlob = Buffer.concat([
      zipBombFrame,
      ...Array.from({ length: halfCount }, () => fillerFrame),
      zipBombFrame,
    ])
    const tailRenameFrame = zlib.zstdCompressSync(Buffer.from('{"type":"session/title","title":"尾部重命名标题 Omega"}\n'))

    const bufMidRenamed = Buffer.concat([headFrame, halfBlob, midRenameFrame, halfBlob])
    const bufTailRenamed = Buffer.concat([headFrame, halfBlob, midRenameFrame, halfBlob, tailRenameFrame])
    assert.ok(bufMidRenamed.length > 1.6 * 1024 * 1024, 'Synthetic log must exceed 1.6MB')

    await fsp.writeFile(path.join(wsDir, idMidRenamed, 'session.v4.jsonl.zstd'), bufMidRenamed)
    await fsp.writeFile(path.join(wsDir, idTailRenamed, 'session.v4.jsonl.zstd'), bufTailRenamed)
    await fsp.writeFile(path.join(tmpHome, 'storages/workspace.json'), JSON.stringify({
      tables: { workspaces: { w1: { sessionIds: [idMidRenamed, idTailRenamed] } } },
    }))

    const hostMod = await import(pathToFileURL(path.join(ROOT, 'index.js')).href + '?t=' + Date.now() + '-zstd')
    const routes = new Map()
    const disposers = []
    hostMod.apply({
      webServer: {
        register(r) { routes.set(r.path, r.handler); return () => {} },
      },
      effect(fn) { disposers.push(fn()) },
    })

    const req = new EventEmitter()
    req.method = 'GET'
    req.url = '/api/dsh-color-text/sessions.json'
    req.headers = { host: '127.0.0.1:43120' }
    let rawOut = ''
    const t0 = performance.now()
    await routes.get('/api/dsh-color-text/sessions.json')(req, { statusCode: 200, setHeader() {}, end(s) { rawOut = s } })
    const elapsed = performance.now() - t0
    const parsed = JSON.parse(rawOut)

    const byId = new Map(parsed.sessions.map(s => [s.id, s.title]))
    assert.equal(byId.get(idMidRenamed), '中途重命名标题 Beta')
    assert.equal(byId.get(idTailRenamed), '尾部重命名标题 Omega')
    assert.ok(elapsed < 350, `Expected fast zip-bomb-safe scan <350ms, took ${elapsed.toFixed(1)}ms`)

    for (const d of disposers) d()
  } finally {
    if (prevHome === undefined) delete process.env.DSH_HOME
    else process.env.DSH_HOME = prevHome
    await fsp.rm(tmpHome, { recursive: true, force: true, maxRetries: 3, retryDelay: 30 })
  }
})

await test('5. Client streaming companion Text node, Light/Dark contrast guard & live theme switch', async () => {
  const env = createClientEnv()
  const { doc, loadedModule, flushAll } = env

  // Start in Dark theme
  doc.body.setAttribute('data-ds-dark-theme', '')
  const flow = doc.createElement('div')
  flow.setAttribute('data-slot', 'conversation.chat.flow')
  doc.body.appendChild(flow)

  const slots = new Map()
  const dispose = loadedModule.apply({
    slots: {
      inject(_slotName, fn) { return fn() },
      register(meta, Comp) { slots.set(meta.id, Comp); return () => slots.delete(meta.id) },
    },
  })

  // Simulate React streaming into a single Text node
  const p = doc.createElement('p')
  const reactText = doc.createTextNode('')
  p.appendChild(reactText)
  flow.appendChild(p)

  const stream = '结论：[[白:纯白高亮]] 且 [[黄:亮黄提示]] 正常。'
  for (let i = 1; i <= stream.length; i += 3) {
    reactText.nodeValue = stream.slice(0, i)
    flushAll()
  }
  reactText.nodeValue = stream
  flushAll()

  assert.equal(reactText.parentNode, p, 'Original React Text node must stay attached to parent <p>')
  assert.equal(reactText.nodeValue, '', 'Companion Text node value is cleared while wrapper displays colored spans')

  const spansDark = p.querySelectorAll('[data-dsh-color]')
  assert.equal(spansDark.length, 2)
  assert.equal(spansDark[0].getAttribute('data-dsh-color'), '#ffffff', 'Dark theme preserves #ffffff')
  assert.equal(spansDark[1].getAttribute('data-dsh-color'), '#ffff00', 'Dark theme preserves #ffff00')

  // Switch DSH to Light theme (remove data-ds-dark-theme on body) -> autoLightContrast clamps invisible colors
  doc.body.removeAttribute('data-ds-dark-theme')
  flushAll()

  const spansLight = p.querySelectorAll('[data-dsh-color]')
  assert.equal(spansLight.length, 2)
  assert.notEqual(spansLight[0].getAttribute('data-dsh-color'), '#ffffff', 'Light theme clamps invisible #ffffff to dark ink')
  assert.notEqual(spansLight[1].getAttribute('data-dsh-color'), '#ffff00', 'Light theme clamps glaring #ffff00 to readable ochre')

  // React reconciler removeChild(reactText) must never throw
  assert.doesNotThrow(() => {
    // Unwrap on plugin dispose restores raw text cleanly
    dispose()
  })
  assert.equal(reactText.nodeValue, stream)
  assert.equal(p.querySelectorAll('[data-dsh-color-wrap]').length, 0)
  assert.equal(doc.appendBodyCount, 1, 'Only our test flow div was appended to body; plugin made 0 body.appendChild calls')
})

await test('6. Client React PreviewOverlay multi-window stack, rule presets & FloatingBall session switcher', async () => {
  const env = createClientEnv('http://127.0.0.1:43120/#/chat/session-abcd1234efgh5678')
  const { win, doc, localStorage, loadedModule, reactHarness, fetchCalls, flushAll } = env

  doc.body.setAttribute('data-ds-dark-theme', '')
  localStorage.setItem('dsh-color-text:ball', JSON.stringify({ enabled: true, icon: 'auto', x: 1200, y: 760 }))

  const registeredSlots = new Map()
  const dispose = loadedModule.apply({
    slots: {
      inject(_slotName, fn) { return fn() },
      register(meta, Comp) { registeredSlots.set(meta.id, Comp); return () => registeredSlots.delete(meta.id) },
    },
  })
  await new Promise(r => setTimeout(r, 20))

  const PreviewOverlay = registeredSlots.get('dsh-color-text-preview')
  const PaletteSettings = registeredSlots.get('dsh-color-text')
  const PluginWindow = registeredSlots.get('dsh-color-text-window')
  const FloatingBall = registeredSlots.get('dsh-color-text-ball')
  assert.ok(PreviewOverlay && PaletteSettings && PluginWindow && FloatingBall, 'All 4 slots must register')

  // Create two dialog anchors (native settings + custom PluginWindow)
  const nativeDialog = doc.createElement('div')
  nativeDialog.setAttribute('role', 'dialog')
  doc.body.appendChild(nativeDialog)

  const customDialog = doc.createElement('div')
  customDialog.setAttribute('role', 'dialog')
  doc.body.appendChild(customDialog)

  const overlayInst = reactHarness.mount(PreviewOverlay, doc.body)
  const settingsInst1 = reactHarness.mount(PaletteSettings, nativeDialog)
  const windowInst = reactHarness.mount(PluginWindow, customDialog)
  flushAll()
  overlayInst.rerender()

  // Native settings owns PreviewOverlay initially (palette preview)
  assert.match(reactHarness.textOf(overlayInst.tree), /颜色预览/)

  // Open PluginWindow simultaneously -> PluginWindow pushes onto panelStack without destroying native settings
  win.dispatchEvent(new contextEvent('dsh-color-text:opensettings'))
  function contextEvent(t) { return { type: t } }
  windowInst.rerender()
  flushAll()
  overlayInst.rerender()

  // Switch PluginWindow's PaletteSettings to "模型使用" tab and click English preset
  const modelTabBtn = reactHarness.findNodes(windowInst.tree, n => n.tag === 'button' && reactHarness.textOf(n).startsWith('模型使用'))[0]
  assert.ok(modelTabBtn)
  modelTabBtn.props.onClick()
  windowInst.rerender()
  overlayInst.rerender()
  assert.match(reactHarness.textOf(overlayInst.tree), /注入预览/, 'Top-of-stack PluginWindow controls PreviewOverlay')

  const enPresetBtn = reactHarness.findNodes(windowInst.tree, n => n.tag === 'button' && reactHarness.textOf(n).includes('English concise'))[0]
  assert.ok(enPresetBtn, 'Built-in English preset button must exist')
  enPresetBtn.props.onClick()
  windowInst.rerender()
  overlayInst.rerender()
  assert.match(reactHarness.textOf(overlayInst.tree), /\[Strict Rules\]/, 'Preset populates English rules into live preview')

  // Close PluginWindow -> PreviewOverlay seamlessly returns ownership to native settings (colors tab)!
  win.dispatchEvent(new contextEvent('dsh-color-text:closesettings'))
  windowInst.rerender()
  overlayInst.rerender()
  assert.match(reactHarness.textOf(overlayInst.tree), /颜色预览/, 'Popping PluginWindow restores native settings preview')

  // Mount FloatingBall, open popup via pointerdown+pointerup, and toggle current-session group pill
  const ballInst = reactHarness.mount(FloatingBall, doc.body)
  const ballDiv = reactHarness.findNodes(ballInst.tree, n => n.props && Object.prototype.hasOwnProperty.call(n.props, 'data-dsh-ct-ball'))[0]
  assert.ok(ballDiv)
  ballDiv.props.onPointerDown({ button: 0, clientX: 1210, clientY: 770, preventDefault() {} })
  doc.dispatchEvent({ type: 'pointerup' })
  ballInst.rerender()

  const reviewPill = reactHarness.findNodes(ballInst.tree, n => n.tag === 'button' && reactHarness.textOf(n).includes('代码审查'))[0]
  assert.ok(reviewPill, 'FloatingBall must display current-session quick group pill')
  const beforeCalls = fetchCalls.length
  reviewPill.props.onClick()
  await new Promise(r => setTimeout(r, 15))
  const groupPut = fetchCalls
    .slice(beforeCalls)
    .filter(c => c.init && c.init.method === 'PUT')
    .map(c => JSON.parse(c.init.body))
    .find(b => b.scope === 'group-targets')
  assert.ok(groupPut, 'Clicking quick group pill must send atomic group-targets PUT to Host')
  assert.equal(groupPut.groupId, 'g-review')
  assert.deepEqual(groupPut.targets, ['session-abcd1234efgh5678'])

  overlayInst.unmount()
  settingsInst1.unmount()
  windowInst.unmount()
  ballInst.unmount()
  dispose()
  assert.equal(doc.appendBodyCount, 2, 'Zero imperative document.body.appendChild calls from PreviewOverlay or PaletteSettings')
})

await test('7. Audit regression guards: no DOM range surgery, highlight API path, authenticated host routes', async () => {
  const clientSrc = await fsp.readFile(path.join(ROOT, 'client.js'), 'utf8')
  assert.ok(clientSrc.includes('CSS.highlights'), 'rich markers must keep the highlight path')
  assert.ok(clientSrc.includes("richMode() === 'dom'") || clientSrc.includes("richMode === 'dom'"), 'DOM mode must be gated by explicit mode')
  assert.ok(clientSrc.includes('processRichBlockDom'), 'DOM mode must exist as an opt-in path')
  assert.ok(clientSrc.includes('CSS.highlights'), 'rich markers must use CSS Highlight API')
  assert.ok(clientSrc.includes("scope: 'group-targets'"), 'ball quick toggle must use atomic group-targets patch')
  const hostSrc = await fsp.readFile(path.join(ROOT, 'index.js'), 'utf8')
  assert.ok(hostSrc.includes('connection.fetch') && hostSrc.includes("requestBody: 'buffered'"), 'host must register authenticated connection routes with requestBody')
  assert.ok(hostSrc.includes('baseRev'), 'host must enforce revision conflicts')
})

await test('8. Incremental text processing leaves chat history untouched and discovers new roots', async () => {
  const { doc, loadedModule, flushAll } = createClientEnv()
  const appendParagraph = (parent, text) => {
    const p = doc.createElement('p')
    const source = doc.createTextNode(text)
    p.appendChild(source)
    parent.appendChild(p)
    return { p, source }
  }
  const appendFlow = () => {
    const flow = doc.createElement('div')
    flow.setAttribute('data-slot', 'conversation.chat.flow')
    doc.body.appendChild(flow)
    return flow
  }

  const flow = appendFlow()
  for (let i = 0; i < 250; i++) appendParagraph(flow, 'History ' + i)
  const tail = appendParagraph(flow, 'Streaming')
  const dispose = loadedModule.apply({})
  flushAll()

  let walks = 0
  const createTreeWalker = doc.createTreeWalker
  doc.createTreeWalker = (...args) => {
    walks++
    return createTreeWalker(...args)
  }

  tail.source.nodeValue = '[[红:new text]]'
  flushAll()
  assert.equal(tail.p.textContent, 'new text')
  assert.equal(walks, 0, 'Tail changes must not use a tree walk')

  tail.source.nodeValue = 'transient'
  tail.source.nodeValue = ''
  const added = appendParagraph(flow, '[[绿:added]]')
  flushAll()
  assert.equal(tail.p.textContent, '')
  assert.equal(added.p.textContent, 'added')
  assert.equal(walks, 1, 'Scan only the newly appended paragraph')

  const outside = doc.createElement('aside')
  doc.body.appendChild(outside)
  outside.appendChild(added.p)
  flushAll()
  assert.equal(added.p.textContent, '[[绿:added]]')
  assert.equal(added.p.querySelectorAll('[data-dsh-color-wrap]').length, 0)

  doc.body.removeChild(flow)
  const newFlow = appendFlow()
  const first = appendParagraph(newFlow, '[[红:replacement flow]]')
  flushAll()
  assert.equal(first.p.textContent, 'replacement flow')
  dispose()
})

await test('9. Direct Text replacement, refresh ordering and slot retargeting preserve the current text', () => {
  const { doc, loadedModule, flushAll } = createClientEnv(undefined, true)
  const flow = doc.createElement('main')
  flow.setAttribute('data-slot', 'conversation.chat.flow')
  doc.body.appendChild(flow)
  const p = doc.createElement('p')
  let source = doc.createTextNode('[[红:stale]]')
  p.appendChild(source)
  flow.appendChild(p)
  const dispose = loadedModule.apply({})

  p.removeChild(source)
  source = doc.createTextNode('fresh')
  p.appendChild(source)
  flushAll()
  assert.equal(p.textContent, 'fresh')
  assert.equal(p.querySelectorAll('[data-dsh-color-wrap]').length, 0)

  source.nodeValue = '[[红:old]]'
  flushAll()
  source.nodeValue = ''
  loadedModule.setPaletteBrightness('红', 0.9)
  flushAll()
  assert.equal(p.textContent, '', 'Explicit host clear must remain cleared after refresh')

  source.nodeValue = '[[红:new]]'
  loadedModule.setPaletteBrightness('红', 0.8)
  flushAll()
  assert.equal(p.textContent, 'new', 'A plugin-owned clear must not remove the new wrapper')

  const second = doc.createElement('main')
  const next = doc.createElement('p')
  next.textContent = '[[绿:next]]'
  second.appendChild(next)
  doc.body.appendChild(second)
  flushAll()
  flow.removeAttribute('data-slot')
  second.setAttribute('data-slot', 'conversation.chat.flow')
  flushAll()
  assert.equal(p.textContent, '[[红:new]]')
  assert.equal(next.textContent, 'next')
  flushAll()

  let inspections = 0
  const contains = second.contains
  second.contains = function (...args) {
    inspections++
    return contains.apply(this, args)
  }
  flow.setAttribute('data-slot', 'settings.unrelated')
  flushAll()
  assert.equal(inspections, 0, 'Unrelated slot change must not inspect the active flow')
  dispose()
})

console.log(`\nAll ${passed} release test suites passed.\n`)
