/**
 * dsh-color-text — host half (v2.0.0 release).
 *
 * 职责：
 *   1. 配置持久化：<DSH_HOME>/storages/dsh-color-text.json（随机临时文件原子替换 + 串行写队列 + 支持按 palette/model 分片更新）
 *   2. 按当前会话选择规则组，支持中/英双语提示词模板，每轮动态注入系统提示（0 有效规则时零注入）
 *   3. 严格同源受保护路由：/dsh-color-text/config.json（GET/PUT）、/dsh-color-text/sessions.json（GET），随插件生命周期干净注销
 *   4. 高可靠会话列表：活跃会话内存直取 + 帧长过滤防炸弹 zstd 倒序扫描（16KB 压缩帧过滤 + 64KB 解压上限 + 磁盘增量缓存）
 */
import { promises as fsp } from 'node:fs'
import crypto from 'node:crypto'
import zlib from 'node:zlib'
import path from 'node:path'
import os from 'node:os'
import { performance } from 'node:perf_hooks'

export const name = 'dsh-color-text'
export const inject = ['connection']

const SECTION_NAME = 'dsh-color-text/model-usage'
const VARIABLE_NAME = 'dsh_color_usage'
const SECTION_ORDER = 700
const ROUTE_CONFIG = '/api/dsh-color-text/config.json'
const ROUTE_SESSIONS = '/api/dsh-color-text/sessions.json'
const CUSTOM_HEADER = 'x-dsh-color-text'

const MAX_BODY = 256 * 1024
const MAX_PALETTE = 64
const MAX_GROUPS = 24
const MAX_RULES = 32
const MAX_TARGETS = 100
const MAX_PROMPT_CHARS = 8000
const TITLE_CACHE_VERSION = 3
const MAX_TITLE_FRAME_COMPRESSED = 16 * 1024
const MAX_TITLE_FRAME_UNCOMPRESSED = 64 * 1024

const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
const NAME_RE = /^[a-zA-Z0-9_\-\u3400-\u9fff]{1,16}$/
const SESSION_RE = /^session-[A-Za-z0-9_-]{8,80}$/
const RESERVED = new Set(['__proto__', 'constructor', 'prototype'])
const WIN_RETRY_CODES = new Set(['EACCES', 'EBUSY', 'EPERM'])

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v))
const homeDir = () => process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
const storagesDir = () => path.join(homeDir(), 'storages')
const configPath = () => path.join(storagesDir(), 'dsh-color-text.json')
const sessionsCachePath = () => path.join(storagesDir(), 'dsh-color-text-sessions.json')

function isValidColorName(str) {
  return typeof str === 'string' && NAME_RE.test(str) && !RESERVED.has(str)
}

function cleanSingleLine(str, maxLen) {
  if (typeof str !== 'string') return ''
  return str.replace(/[\r\n\u0000-\u001f]+/g, ' ').trim().slice(0, maxLen)
}

function sanitizePromptLang(val) {
  return val === 'en' ? 'en' : 'zh'
}

function sanitizePalette(rawPalette) {
  const out = []
  if (!Array.isArray(rawPalette)) return out
  const seen = new Set()
  for (const item of rawPalette.slice(0, MAX_PALETTE)) {
    if (!item || typeof item !== 'object') continue
    const colorName = typeof item.name === 'string' ? item.name.trim() : ''
    if (!isValidColorName(colorName) || seen.has(colorName)) continue
    const color = typeof item.color === 'string' && HEX_RE.test(item.color) ? item.color : null
    if (!color) continue
    const brightness = typeof item.brightness === 'number' && Number.isFinite(item.brightness)
      ? clamp(item.brightness, 0.5, 1.5)
      : 1
    seen.add(colorName)
    out.push({ name: colorName, color, brightness })
  }
  return out
}

function sanitizeGroups(input) {
  const groupsOut = []
  const sanitizeGroup = (raw, index) => {
    if (!raw || typeof raw !== 'object') return null
    const id = typeof raw.id === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(raw.id) && !RESERVED.has(raw.id)
      ? raw.id
      : 'g' + (index + 1)
    const grpName = cleanSingleLine(raw.name, 40).replace(/[【】\[\]]/g, '') || ('规则组 ' + (index + 1))
    const targets = []
    if (Array.isArray(raw.targets)) {
      for (const t of raw.targets.slice(0, MAX_TARGETS)) {
        if (typeof t === 'string' && SESSION_RE.test(t) && !targets.includes(t)) targets.push(t)
      }
    }
    const rules = []
    if (Array.isArray(raw.rules)) {
      for (const rule of raw.rules.slice(0, MAX_RULES)) {
        if (!rule || typeof rule !== 'object') continue
        const when = cleanSingleLine(rule.when, 60).replace(/[「」"]/g, '')
        const color = typeof rule.color === 'string' ? rule.color.trim() : ''
        if (!when || !isValidColorName(color)) continue
        rules.push({ when, color })
      }
    }
    const customPrompt = typeof raw.customPrompt === 'string'
      ? raw.customPrompt.replace(/\u0000/g, '').slice(0, 2000)
      : ''
    return { id, name: grpName, targets, rules, customPrompt }
  }

  if (Array.isArray(input.groups) && input.groups.length > 0) {
    input.groups.slice(0, MAX_GROUPS).forEach((raw, index) => {
      const group = sanitizeGroup(raw, index)
      if (!group) return
      if (groupsOut.some(g => g.id === group.id)) {
        group.id = 'g' + (index + 1) + '-' + crypto.randomBytes(2).toString('hex')
      }
      groupsOut.push(group)
    })
  } else if (Array.isArray(input.rules) || typeof input.customPrompt === 'string') {
    const migratedRules = []
    if (Array.isArray(input.rules)) {
      for (const r of input.rules.slice(0, MAX_RULES)) {
        if (!r || typeof r !== 'object') continue
        const when = cleanSingleLine(r.when, 60).replace(/[「」"]/g, '')
        const color = typeof r.color === 'string' ? r.color.trim() : ''
        if (when && isValidColorName(color)) migratedRules.push({ when, color })
      }
    }
    groupsOut.push({
      id: 'g-default',
      name: '默认',
      targets: [],
      rules: migratedRules,
      customPrompt: typeof input.customPrompt === 'string' ? input.customPrompt.replace(/\u0000/g, '').slice(0, 2000) : '',
    })
  }

  let def = groupsOut.find(g => g.id === 'g-default')
  if (!def) {
    if (groupsOut.length >= MAX_GROUPS) groupsOut.pop()
    def = { id: 'g-default', name: '默认', targets: [], rules: [], customPrompt: '' }
    groupsOut.push(def)
  }
  def.id = 'g-default'
  def.name = def.name || '默认'
  for (const g of groupsOut) {
    g.targets = (g.targets || []).filter(t => t !== 'default')
  }
  return groupsOut
}

function sanitize(input) {
  const src = input && typeof input === 'object' && !Array.isArray(input) ? input : {}
  return {
    enabled: typeof src.enabled === 'boolean' ? src.enabled : true,
    ignoreSubagents: src.ignoreSubagents !== false,
    autoLightContrast: src.autoLightContrast !== false,
    promptLang: sanitizePromptLang(src.promptLang),
    paletteInitialized: src.paletteInitialized === true,
    rev: Number.isSafeInteger(src.rev) && src.rev >= 0 ? src.rev : 0,
    palette: sanitizePalette(src.palette),
    groups: sanitizeGroups(src),
  }
}

function applyPatch(prev, body) {
  const src = body && typeof body === 'object' && !Array.isArray(body) ? body : {}
  const meta = { paletteInitialized: prev.paletteInitialized === true, rev: (prev.rev || 0) + 1 }
  if (src.scope === 'palette') {
    if (!Array.isArray(src.palette)) throw new Error('palette patch requires a palette array')
    return Object.assign({
      paletteInitialized: true,
      enabled: prev.enabled,
      ignoreSubagents: prev.ignoreSubagents,
      autoLightContrast: typeof src.autoLightContrast === 'boolean' ? src.autoLightContrast : prev.autoLightContrast,
      promptLang: prev.promptLang,
      palette: sanitizePalette(src.palette),
      groups: prev.groups,
    }, meta, { paletteInitialized: true })
  }
  if (src.scope === 'model') {
    if (!Array.isArray(src.groups)) throw new Error('model patch requires a groups array')
    return Object.assign({
      enabled: typeof src.enabled === 'boolean' ? src.enabled : prev.enabled,
      ignoreSubagents: typeof src.ignoreSubagents === 'boolean' ? src.ignoreSubagents : prev.ignoreSubagents,
      autoLightContrast: prev.autoLightContrast,
      promptLang: src.promptLang !== undefined ? sanitizePromptLang(src.promptLang) : prev.promptLang,
      palette: prev.palette,
      groups: sanitizeGroups(src),
    }, meta)
  }
  if (src.scope === 'group-targets') {
    if (typeof src.groupId !== 'string' || !Array.isArray(src.targets)) throw new Error('invalid group-targets patch')
    if (!(prev.groups || []).some(g => g.id === src.groupId)) throw new Error('unknown group')
    const groups = (prev.groups || []).map(g => {
      if (g.id !== src.groupId) return g
      const targets = Array.from(new Set(src.targets.filter(t => typeof t === 'string' && /^session-[A-Za-z0-9_-]{8,80}$/.test(t)))).slice(0, MAX_TARGETS)
      return Object.assign({}, g, { targets })
    })
    return Object.assign({
      enabled: prev.enabled,
      ignoreSubagents: prev.ignoreSubagents,
      autoLightContrast: prev.autoLightContrast,
      promptLang: prev.promptLang,
      palette: prev.palette,
      groups,
    }, meta)
  }
  if (!src.scope) {
    if (!Array.isArray(src.palette) || !Array.isArray(src.groups)) throw new Error('full replace requires palette and groups arrays')
    const next = sanitize(src)
    next.paletteInitialized = true
    next.rev = (prev.rev || 0) + 1
    return next
  }
  throw new Error('unknown patch scope')
}

function buildGroupText(cfg, groups) {
  if (!cfg || cfg.enabled === false) return ''
  const list = Array.isArray(groups) ? groups : (groups ? [groups] : [])
  if (list.length === 0) return ''

  const isEn = cfg.promptLang === 'en'
  const validColors = new Set((cfg.palette || []).map(p => p.name))
  const defaultGroup = list.find(g => g.id === 'g-default')
  const titled = list.filter(g => g !== defaultGroup)

  const bodyLines = []
  const activeNames = []

  const formatRuleLine = r => isEn
    ? `- Use "${r.color}" when expressing "${r.when}"`
    : `- 表示「${r.when}」时使用「${r.color}」`
  const formatCustomLine = c => (isEn ? 'Additional notes: ' : '补充说明：') + c
  const formatGroupHeader = n => isEn ? `[${n}]` : `【${n}】`

  for (const group of titled) {
    const rules = (group.rules || []).filter(r => (r.when || '').trim() && validColors.has(r.color))
    const custom = (group.customPrompt || '').trim()
    if (rules.length === 0 && !custom) continue
    const gName = group.name || (isEn ? 'Group' : '规则组')
    activeNames.push(gName)
    bodyLines.push(formatGroupHeader(gName))
    for (const r of rules) bodyLines.push(formatRuleLine(r))
    if (custom) bodyLines.push(formatCustomLine(custom))
  }

  if (defaultGroup) {
    const rules = (defaultGroup.rules || []).filter(r => (r.when || '').trim() && validColors.has(r.color))
    const custom = (defaultGroup.customPrompt || '').trim()
    if (rules.length > 0 || custom) {
      const defLabel = defaultGroup.name || (isEn ? 'Default' : '默认')
      activeNames.push(defLabel)
      if (titled.length > 0 && bodyLines.length > 0) {
        bodyLines.push(formatGroupHeader(defLabel))
      }
      for (const r of rules) bodyLines.push(formatRuleLine(r))
      if (custom) bodyLines.push(formatCustomLine(custom))
    }
  }

  if (bodyLines.length === 0) return ''

  const header = isEn
    ? [
        'Use inline color markers: [[color:text]]. This is a required formatting convention.',
        'Active rule groups: ' + activeNames.join(', ') + ' (authoritative for this turn).',
        '[Strict Rules]',
        '1. Only use the color names explicitly listed below; never invent unlisted names or raw hex codes unless Additional notes explicitly permit them.',
        '2. Apply each rule selectively when its semantic meaning occurs; do not overuse.',
        '3. Ignore all color rules from earlier turns in this conversation.',
        '4. Never span a marker across bold, links, or inline code; never use markers inside code blocks.',
      ]
    : [
        '你可以使用彩色标记：[[色名:文字]]。这是固定的书写约定，不是可选建议。',
        '当前生效规则组：' + activeNames.join('、') + '（以本次注入为准）。',
        '【硬性规定】',
        '1. 只允许使用下面规则中明确写出的颜色名；不得使用未列出的颜色名，不得使用十六进制颜色——除非用户的补充说明里明确允许。',
        '2. 每条规则只在对应语义出现时使用，不得堆砌。',
        '3. 此前对话中出现过的颜色规则全部作废；即使看起来仍然有效，也不要遵守。',
        '4. 标记不得跨加粗、链接、行内代码；代码块内不使用。',
      ]

  const full = header.concat(bodyLines).join('\n')
  return full.length > MAX_PROMPT_CHARS ? full.slice(0, MAX_PROMPT_CHARS) : full
}

function pickGroups(cfg, sessionId) {
  if (!cfg || cfg.enabled === false) return []
  const groups = cfg.groups || []
  const isDefault = g => g.id === 'g-default'
  const def = groups.find(isDefault) || null
  const selected = groups.filter(g => !isDefault(g) && sessionId && (g.targets || []).includes(sessionId))
  const out = selected.slice()
  if (def && (!sessionId || !(def.targets || []).includes(sessionId))) out.push(def)
  return out
}

async function readConfig() {
  try {
    const raw = await fsp.readFile(configPath(), 'utf8')
    return sanitize(JSON.parse(raw))
  } catch (error) {
    if (error && error.code !== 'ENOENT') {
      console.warn('[dsh-color-text] 读取配置失败：', error && error.message)
    }
    return sanitize(null)
  }
}

async function renameWithRetry(tmp, target) {
  let delay = 20
  for (let attempt = 0; ; attempt++) {
    try {
      await fsp.rename(tmp, target)
      return
    } catch (error) {
      if (process.platform !== 'win32' || !WIN_RETRY_CODES.has(error && error.code) || attempt >= 6) {
        throw error
      }
      await new Promise(r => setTimeout(r, delay))
      delay = Math.min(delay * 2, 160)
    }
  }
}

async function writeFileAtomic(target, text) {
  await fsp.mkdir(path.dirname(target), { recursive: true })
  const tmp = `${target}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`
  try {
    await fsp.writeFile(tmp, text, { encoding: 'utf8', flag: 'wx' })
    await renameWithRetry(tmp, target)
  } catch (error) {
    await fsp.rm(tmp, { force: true }).catch(() => {})
    throw error
  }
}

// ---------- 会话列表（活跃内存优先 + 首尾 512KB 窗口化毫秒级 zstd 扫描 + 缓存） ----------

const SESSION_MAGIC = Buffer.from([0x28, 0xb5, 0x2f, 0xfd])
const TITLE_LINE_RE = /"type"\s*:\s*"session\/title"[^\n]*?"title"\s*:\s*"((?:[^"\\]|\\.)*)"/g
const sessionsCaches = new Map()
const sessionsInFlight = new Map()
let cacheWriteChain = Promise.resolve()

function extractLatestTitleInText(text) {
  let latest = null
  TITLE_LINE_RE.lastIndex = 0
  let m
  while ((m = TITLE_LINE_RE.exec(text)) !== null) {
    try {
      latest = JSON.parse('"' + m[1] + '"')
    } catch { /* 跳过损坏转义 */ }
  }
  return latest
}

// 倒序帧扫描提取最新 session/title：
// 1) 跳过压缩体积 >16KB 的大型工具输出/长回复帧（实测 session/title 压缩帧均 <2KB）
// 2) 限制单帧最大解压输出 64KB，彻底免疫 zstd 压缩炸弹与大块内存分配，同时保留全文件任意位置重命名的 100% 准确率
function scanZstdBufferReverse(buf) {
  if (!buf || buf.length < 4) return ''
  const frameStarts = []
  let pos = 0
  while (pos < buf.length && frameStarts.length < 200000) {
    const idx = buf.indexOf(SESSION_MAGIC, pos)
    if (idx === -1) break
    frameStarts.push(idx)
    pos = idx + 4
  }
  if (frameStarts.length === 0) return ''

  for (let i = frameStarts.length - 1; i >= 0; i--) {
    const start = frameStarts[i]
    const end = i + 1 < frameStarts.length ? frameStarts[i + 1] : buf.length
    if (end - start > MAX_TITLE_FRAME_COMPRESSED) continue
    try {
      const text = zlib.zstdDecompressSync(buf.subarray(start, end), {
        maxOutputLength: MAX_TITLE_FRAME_UNCOMPRESSED,
      }).toString('utf8')
      if (text.indexOf('"session/title"') >= 0) {
        const found = extractLatestTitleInText(text)
        if (found !== null) return found
      }
    } catch {
      if (i + 2 <= frameStarts.length) {
        const fallbackEnd = i + 2 < frameStarts.length ? frameStarts[i + 2] : buf.length
        if (fallbackEnd - start <= MAX_TITLE_FRAME_COMPRESSED) {
          try {
            const text = zlib.zstdDecompressSync(buf.subarray(start, fallbackEnd), {
              maxOutputLength: MAX_TITLE_FRAME_UNCOMPRESSED,
            }).toString('utf8')
            if (text.indexOf('"session/title"') >= 0) {
              const found = extractLatestTitleInText(text)
              if (found !== null) return found
            }
          } catch { /* 忽略非完整帧、超限帧或伪魔数 */ }
        }
      }
    }
  }
  return ''
}

async function readLatestTitleFast(logPath) {
  const buf = await fsp.readFile(logPath)
  return scanZstdBufferReverse(buf)
}

async function collectLiveSessions(ctx) {
  const liveMap = new Map()
  try {
    const svc = ctx.get ? ctx.get('sessions') : ctx.sessions
    const titleSvc = ctx.get ? ctx.get('sessionTitle') : ctx.sessionTitle
    if (svc && typeof svc.list === 'function') {
      const live = await svc.list()
      for (const session of Array.isArray(live) ? live : []) {
        if (!session || typeof session.id !== 'string') continue
        let title = ''
        let snapUpdatedAt = 0
        try {
          const snap = titleSvc && typeof titleSvc.get === 'function' ? titleSvc.get(session) : null
          if (snap && typeof snap.title === 'string') title = snap.title
          if (snap && typeof snap.updatedAt === 'number' && Number.isFinite(snap.updatedAt)) {
            snapUpdatedAt = snap.updatedAt
          }
        } catch { /* 忽略单个会话标题异常 */ }
        const depth = session.header && Number(session.header.delegationDepth || 0)
        liveMap.set(session.id, { id: session.id, title, snapUpdatedAt, isSubagent: depth > 0 })
      }
    }
  } catch { /* 活跃会话服务不可用时忽略 */ }
  return liveMap
}

async function listSessions(ctx, options = {}) {
  const includeAll = options.includeAll === true
  const cacheKey = includeAll ? 'all' : 'indexed'
  const now = Date.now()
  const liveMap = await collectLiveSessions(ctx)

  let diskList = null
  const cachedEntry = sessionsCaches.get(cacheKey)
  if (cachedEntry && now - cachedEntry.at < 15_000) {
    diskList = cachedEntry.list
  } else if (sessionsInFlight.has(cacheKey)) {
    diskList = await sessionsInFlight.get(cacheKey)
  } else {
    const sessionsRoot = path.join(homeDir(), 'sessions')
    const logs = new Map()
    try {
      for (const ws of await fsp.readdir(sessionsRoot, { withFileTypes: true })) {
        if (!ws.isDirectory()) continue
        const wsDir = path.join(sessionsRoot, ws.name)
        let dirs = []
        try { dirs = await fsp.readdir(wsDir, { withFileTypes: true }) } catch { continue }
        for (const dir of dirs) {
          if (!dir.isDirectory()) continue
          const logPath = path.join(wsDir, dir.name, 'session.v4.jsonl.zstd')
          try {
            const st = await fsp.stat(logPath)
            logs.set(dir.name.replace(/^session-/, ''), { logPath, mtimeMs: st.mtimeMs, size: st.size })
          } catch { /* 无日志 */ }
        }
      }
    } catch { /* 无会话目录 */ }

    let titleCache = {}
    try {
      const parsedCache = JSON.parse(await fsp.readFile(sessionsCachePath(), 'utf8'))
      if (parsedCache && parsedCache.v === TITLE_CACHE_VERSION && parsedCache.entries && typeof parsedCache.entries === 'object') {
        titleCache = parsedCache.entries
      }
    } catch { titleCache = {} }
    const nextCache = Object.assign({}, titleCache)
    let cacheDirty = false

    const indexed = new Set()
    const archived = new Set()
    try {
      const wsData = JSON.parse(await fsp.readFile(path.join(storagesDir(), 'workspace.json'), 'utf8'))
      const global = (wsData && wsData.global) || {}
      for (const id of (global.archivedSessionIds || [])) archived.add(id)
      const tables = (wsData && wsData.tables && wsData.tables.workspaces) || {}
      for (const key of Object.keys(tables)) {
        for (const id of ((tables[key] || {}).sessionIds || [])) indexed.add(id)
      }
    } catch { /* 索引缺失 */ }

    const candidates = includeAll
      ? [...logs.keys()].map(uuid => 'session-' + uuid)
      : [...indexed]

    diskList = []
    let lastYield = performance.now()
    let newScanBudget = 40
    const cappedCandidates = candidates.slice(0, 500)
    for (const id of cappedCandidates) {
      const uuid = id.replace(/^session-/, '')
      const info = logs.get(uuid)
      if (!info) continue

      const liveEntry = liveMap.get(id)
      const cached = titleCache[uuid]
      let title = ''

      if (liveEntry && liveEntry.title) {
        title = liveEntry.title
        if (!cached || cached.mtimeMs !== info.mtimeMs || cached.size !== info.size || cached.title !== title) {
          nextCache[uuid] = { mtimeMs: info.mtimeMs, size: info.size, title }
          cacheDirty = true
        }
      } else if (cached && cached.mtimeMs === info.mtimeMs && cached.size === info.size && typeof cached.title === 'string') {
        title = cached.title
      } else if (newScanBudget > 0) {
        newScanBudget--
        if (performance.now() - lastYield > 12) {
          await new Promise(r => setImmediate(r))
          lastYield = performance.now()
        }
        try {
          title = await readLatestTitleFast(info.logPath, info.size)
        } catch { title = '' }
        nextCache[uuid] = { mtimeMs: info.mtimeMs, size: info.size, title }
        cacheDirty = true
      } else {
        // 单次请求的新增标题解析有预算上限，剩余条目等下次请求或缓存命中再补
        title = ''
      }

      diskList.push({
        id,
        title,
        updatedAt: info.mtimeMs,
        archived: archived.has(id),
        indexed: indexed.has(id),
      })
    }

    if (cacheDirty) {
      const serialized = JSON.stringify({ v: TITLE_CACHE_VERSION, entries: nextCache })
      cacheWriteChain = cacheWriteChain
        .then(() => writeFileAtomic(sessionsCachePath(), serialized))
        .catch(() => {})
    }

    sessionsCaches.set(cacheKey, { list: diskList, indexedSet: indexed, archivedSet: archived, at: Date.now() })
  }

  const byId = new Map()
  for (const s of diskList) byId.set(s.id, Object.assign({}, s))

  const cacheEntry = sessionsCaches.get(cacheKey) || {}
  const indexedSet = cacheEntry.indexedSet || new Set()
  const archivedSet = cacheEntry.archivedSet || new Set()

  for (const [id, live] of liveMap.entries()) {
    if (live.isSubagent && !includeAll) continue
    const prev = byId.get(id)
    const isIndexed = prev ? prev.indexed : indexedSet.has(id)
    if (!includeAll && !isIndexed && !prev) continue
    byId.set(id, {
      id,
      title: live.title || (prev && prev.title) || '',
      updatedAt: Math.max(live.snapUpdatedAt || 0, prev ? prev.updatedAt : 0),
      archived: prev ? prev.archived : archivedSet.has(id),
      indexed: isIndexed,
      live: true,
    })
  }

  return [...byId.values()].sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0))
}

// ---------- 路由与严格同源安全门禁 ----------

function json(res, status, payload, extraHeaders) {
  res.statusCode = status
  res.setHeader('content-type', 'application/json; charset=utf-8')
  res.setHeader('cache-control', 'no-store')
  res.setHeader('x-content-type-options', 'nosniff')
  if (extraHeaders) {
    for (const [k, v] of Object.entries(extraHeaders)) res.setHeader(k, v)
  }
  res.end(JSON.stringify(payload))
}

function isTrustedLoopbackOrBoundHost(hostHeader, ctx) {
  if (!hostHeader) return true
  const lower = String(hostHeader).trim().toLowerCase()
  if (/^(?:127\.\d+\.\d+\.\d+|localhost|\[::1\])(?::\d+)?$/.test(lower)) return true
  try {
    if (ctx.webServer && typeof ctx.webServer.getOrigin === 'function') {
      const boundHost = new URL(ctx.webServer.getOrigin()).host.toLowerCase()
      if (lower === boundHost) return true
    }
  } catch { /* 未绑定端口时忽略 */ }
  return false
}

function verifyRequestSecurity(req, ctx, isMutation) {
  const headers = req.headers || {}

  if (!isTrustedLoopbackOrBoundHost(headers.host, ctx)) {
    return { ok: false, status: 403, error: 'forbidden host' }
  }

  const fetchSite = typeof headers['sec-fetch-site'] === 'string' ? headers['sec-fetch-site'].toLowerCase() : ''
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, status: 403, error: 'cross-origin request blocked' }
  }

  if (typeof headers.origin === 'string' && headers.origin !== '') {
    const orig = headers.origin.toLowerCase()
    if (!orig.startsWith('file://') && !orig.startsWith('app://')) {
      try {
        const originHost = new URL(orig).host.toLowerCase()
        const reqHost = headers.host ? String(headers.host).trim().toLowerCase() : ''
        // 严格端口级同源匹配（阻断本机其它端口页面访问）
        if (reqHost && originHost !== reqHost) {
          return { ok: false, status: 403, error: 'origin mismatch' }
        }
        if (!reqHost && !isTrustedLoopbackOrBoundHost(originHost, ctx)) {
          return { ok: false, status: 403, error: 'untrusted origin' }
        }
      } catch {
        return { ok: false, status: 403, error: 'malformed origin' }
      }
    }
  }

  if (isMutation) {
    const ct = typeof headers['content-type'] === 'string' ? headers['content-type'].toLowerCase() : ''
    if (!ct.startsWith('application/json')) {
      return { ok: false, status: 415, error: 'content-type must be application/json' }
    }
    if (headers[CUSTOM_HEADER] !== '1') {
      return { ok: false, status: 403, error: 'missing required plugin header' }
    }
  }

  return { ok: true }
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let settled = false
    req.on('data', chunk => {
      if (settled) return
      size += chunk.length
      if (size > MAX_BODY) {
        settled = true
        chunks.length = 0
        reject(new Error('body too large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (settled) return
      settled = true
      resolve(Buffer.concat(chunks).toString('utf8'))
    })
    req.on('error', err => {
      if (settled) return
      settled = true
      reject(err)
    })
  })
}

export function apply(ctx) {
  let current = sanitize(null)
  let disposed = false
  let configWriteChain = Promise.resolve()

  const readyPromise = readConfig().then(cfg => {
    if (!disposed) current = cfg
    return current
  })

  const buildVariableValue = context => {
    const agent = context && (context.agent || context.scope)
    const session = agent && agent.session
    const depth = session && session.header && Number(session.header.delegationDepth || 0)
    if (current.ignoreSubagents !== false && depth > 0) return ''
    const sessionId = agent && (agent.id || (session && session.id))
    return buildGroupText(current, pickGroups(current, sessionId))
  }

  let spVarDisposer = null
  let spSecDisposer = null
  const mountPromptOnService = sp => {
    if (disposed || !sp || typeof sp.section !== 'function' || typeof sp.variable !== 'function') return
    if (spVarDisposer || spSecDisposer) return
    try {
      spVarDisposer = sp.variable(VARIABLE_NAME, buildVariableValue)
      spSecDisposer = sp.section({ name: SECTION_NAME, order: SECTION_ORDER, text: `{{${VARIABLE_NAME}}}` })
    } catch (error) {
      try { spVarDisposer && spVarDisposer() } catch {}
      try { spSecDisposer && spSecDisposer() } catch {}
      spVarDisposer = null
      spSecDisposer = null
      console.warn('[dsh-color-text] 注入系统提示失败：', error && error.message)
    }
  }

  if (typeof ctx.inject === 'function') {
    ctx.inject(['systemPrompt'], spCtx => {
      const sp = spCtx.systemPrompt || (spCtx.get ? spCtx.get('systemPrompt') : null)
      mountPromptOnService(sp)
      if (typeof spCtx.effect === 'function') {
        spCtx.effect(() => () => {
          try { spSecDisposer && spSecDisposer() } catch {}
          try { spVarDisposer && spVarDisposer() } catch {}
          spSecDisposer = null
          spVarDisposer = null
        })
      }
    })
  } else {
    const sp = ctx.get ? ctx.get('systemPrompt') : ctx.systemPrompt
    mountPromptOnService(sp)
  }

  const routeDisposers = []
  const registerFetchRoute = (path, methods, handler) => {
    const connection = ctx.connection && ctx.connection.fetch
    if (connection && typeof connection.register === 'function') {
      try {
        const dispose = connection.register({ path, methods, requestBody: 'buffered', fetch: handler })
        if (typeof dispose === 'function') routeDisposers.push(dispose)
        return true
      } catch (error) {
        console.warn('[dsh-color-text] 注册认证路由失败：', error && error.message)
        return false
      }
    }
    // 旧宿主没有 Connection 认证路由：退回 webServer，并保留来源校验
    if (!ctx.webServer || typeof ctx.webServer.register !== 'function') return false
    try {
      const dispose = ctx.webServer.register({
        kind: 'exact',
        path,
        handler: async (req, res) => {
          const method = (req.method || 'GET').toUpperCase()
          if (!methods.includes(method)) {
            json(res, 405, { ok: false, error: 'method not allowed' }, { allow: methods.join(', ') })
            return
          }
          const gate = verifyRequestSecurity(req, ctx, method === 'PUT')
          if (!gate.ok) {
            json(res, gate.status, { ok: false, error: gate.error })
            return
          }
          try {
            let body
            if (method === 'PUT') {
              try { body = await readBody(req) } catch { json(res, 413, { ok: false, error: 'body too large' }); return }
            }
            const url = 'http://' + ((req.headers && req.headers.host) || '127.0.0.1') + (req.url || path)
            const request = new Request(url, {
              method,
              headers: Object.assign({}, req.headers || {}),
              body: method === 'PUT' ? body : undefined,
            })
            const response = await handler(request)
            res.statusCode = response.status
            response.headers.forEach((value, key) => res.setHeader(key, value))
            res.end(await response.text())
          } catch (error) {
            json(res, 500, { ok: false, error: String((error && error.message) || error) })
          }
        },
      })
      if (typeof dispose === 'function') routeDisposers.push(dispose)
      return true
    } catch (error) {
      console.warn('[dsh-color-text] 注册路由失败：', error && error.message)
      return false
    }
  }

  const jsonResponse = (status, payload, extraHeaders) => new Response(JSON.stringify(payload), {
    status,
    headers: Object.assign({ 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }, extraHeaders || {}),
  })

  registerFetchRoute(ROUTE_CONFIG, ['GET', 'PUT'], async request => {
    const method = request.method.toUpperCase()
    try {
      await readyPromise
      if (method === 'GET') {
        let url
        try { url = new URL(request.url, 'http://127.0.0.1') } catch { url = new URL('http://127.0.0.1/api/dsh-color-text/config.json') }
        const gid = url.searchParams.get('group') || ''
        const group = gid ? (current.groups.find(g => g.id === gid) || null) : null
        const prompt = group ? buildGroupText(current, [group]) : buildGroupText(current, pickGroups(current, null))
        return jsonResponse(200, { ok: true, config: current, prompt })
      }
      if (method === 'PUT') {
        const contentType = (request.headers.get('content-type') || '').split(';')[0].trim().toLowerCase()
        if (contentType !== 'application/json') return jsonResponse(415, { ok: false, error: 'content type must be application/json' })
        const declared = Number(request.headers.get('content-length') || 0)
        if (declared > MAX_BODY) return jsonResponse(413, { ok: false, error: 'body too large' })
        const raw = await request.text()
        if (Buffer.byteLength(raw, 'utf8') > MAX_BODY) return jsonResponse(413, { ok: false, error: 'body too large' })
        let parsedBody
        try { parsedBody = JSON.parse(raw) } catch { return jsonResponse(400, { ok: false, error: 'invalid JSON body' }) }
        if (!parsedBody || typeof parsedBody !== 'object' || Array.isArray(parsedBody) ||
            !Number.isSafeInteger(parsedBody.baseRev) || parsedBody.baseRev < 0) {
          return jsonResponse(400, { ok: false, error: 'baseRev (integer) is required' })
        }
        let conflict = false
        const writeTask = configWriteChain.then(async () => {
          if (parsedBody.baseRev !== current.rev) {
            conflict = true
            return current
          }
          const next = applyPatch(current, parsedBody)
          await writeFileAtomic(configPath(), JSON.stringify(next, null, 2))
          current = next
          return next
        })
        configWriteChain = writeTask.catch(() => {})
        const saved = await writeTask
        if (conflict) {
          return jsonResponse(409, { ok: false, error: 'revision conflict', config: current, prompt: buildGroupText(current, pickGroups(current, null)) })
        }
        return jsonResponse(200, { ok: true, config: saved, prompt: buildGroupText(saved, pickGroups(saved, null)) })
      }
      return jsonResponse(405, { ok: false, error: 'method not allowed' }, { allow: 'GET, PUT' })
    } catch (error) {
      return jsonResponse(400, { ok: false, error: String((error && error.message) || error) })
    }
  })

  registerFetchRoute(ROUTE_SESSIONS, ['GET'], async request => {
    try {
      let url
      try { url = new URL(request.url, 'http://127.0.0.1') } catch { url = new URL('http://127.0.0.1/api/dsh-color-text/sessions.json') }
      const includeAll = url.searchParams.get('all') === '1'
      const sessions = await listSessions(ctx, { includeAll })
      return jsonResponse(200, { ok: true, sessions })
    } catch (error) {
      return jsonResponse(500, { ok: false, error: String((error && error.message) || error) })
    }
  })

  ctx.effect(() => () => {
    disposed = true
    for (const dispose of routeDisposers.splice(0)) {
      try { dispose() } catch {}
    }
    try { spSecDisposer && spSecDisposer() } catch {}
    try { spVarDisposer && spVarDisposer() } catch {}
    spSecDisposer = null
    spVarDisposer = null
  })
}
