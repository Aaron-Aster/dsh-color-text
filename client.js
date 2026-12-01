/**
 * dsh-color-text — browser half (v2.0.0 release).
 *
 * 1) 把 [[颜色:文字]] / [[#hex:文字]] 渲染成彩色 span（限定对话流容器，保留伴生 Text 节点兼容 React 流式与重渲染）。
 * 2) 全量适配 DSH 深色/浅色双主题（--dsw-alias-* 令牌 + 浅色背景高亮色自动对比度保护 + 主题切换实时重算）。
 * 3) 纯 React 栈式预览浮层（经官方 shell.overlay 挂载，零 document.body.appendChild）。
 * 4) 内置一键规则组预设模板、中英双语提示词与界面、悬浮球当前会话规则快切。
 */
;(() => {
  window.__ModuleLoader__.load({
    id: 'dsh-color-text',
    factory: (require) => {
      const React = require('react')
      let ReactDOM = null
      try { ReactDOM = require('react-dom') } catch { ReactDOM = null }
      const h = React.createElement

      const previewPortalAvailable = Boolean(ReactDOM && typeof ReactDOM.createPortal === 'function')
      const name = 'dsh-color-text'
      const STORE_KEY = 'dsh-color-text:palette'
      const HOST_CONFIG_URL = '/api/dsh-color-text/config.json'
      const HOST_SESSIONS_URL = '/api/dsh-color-text/sessions.json'
      const HOST_HEADERS = { 'x-dsh-color-text': '1' }
      const BALL_KEY = 'dsh-color-text:ball'
      const EXPERIMENTAL_KEY = 'dsh-color-text:experimental'

      const EXPERIMENTAL_VERSION = 3

      function loadExperimental() {
        try {
          const raw = localStorage.getItem(EXPERIMENTAL_KEY)
          if (raw) {
            const data = JSON.parse(raw)
            const migrated = !data || data.modeV !== EXPERIMENTAL_VERSION
            return {
              richMarkers: data && data.richMarkers === true,
              linkEmphasis: data && data.linkEmphasis === true,
              // 默认结构模式；旧存档一次性迁移，之后尊重用户选择
              richMode: migrated ? 'dom' : (data.richMode === 'highlight' ? 'highlight' : 'dom'),
            }
          }
        } catch { /* 忽略 */ }
        return { richMarkers: false, linkEmphasis: false, richMode: 'dom' }
      }

      function saveExperimental(patch) {
        const next = Object.assign(loadExperimental(), patch, { modeV: EXPERIMENTAL_VERSION })
        try { localStorage.setItem(EXPERIMENTAL_KEY, JSON.stringify(next)) } catch { /* 忽略 */ }
        try { window.dispatchEvent(new Event('dsh-color-text:experimental')) } catch { /* 忽略 */ }
        return next
      }

      const MAX_PALETTE = 64
      const MAX_GROUPS = 24
      const MAX_RULES = 32
      const MAX_TARGETS = 100

      const HEX_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/
      const NAME_RE = /^[a-zA-Z0-9_\-\u3400-\u9fff]{1,16}$/
      const SESSION_ID_EXTRACT_RE = /\b(session-[A-Za-z0-9_-]{8,80})\b/
      const RESERVED_KEYS = new Set(['__proto__', 'constructor', 'prototype'])
      const MARK = /\[\[(#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})|[a-zA-Z0-9_\-\u3400-\u9fff]{1,16}):((?:(?!\[\[)[^\n]){1,400}?)\]\](?!\])/g
      const SKIP_SELECTOR = [
        'pre', 'code', 'script', 'style', 'textarea', 'input', 'kbd', 'samp',
        'svg', 'math', 'noscript', 'title', 'option',
        '[contenteditable=""]', '[contenteditable="true"]', '[contenteditable="plaintext-only"]',
        '[data-dsh-color]', '[data-dsh-color-wrap]', '[data-dsh-ct-panel]', '[data-dsh-ct-ball]', '[data-dsh-ct-ballpanel]',
      ].join(',')

      const DEFAULTS = [
        ['红', '#ff0000', 1],
        ['橙', '#ff9800', 1],
        ['黄', '#ffff00', 1],
        ['绿', '#00ff00', 1],
        ['青', '#0400d6', 1],
        ['蓝', '#00ffff', 1],
        ['紫', '#8000ff', 0.98],
        ['粉', '#f783ac', 1],
        ['金', '#ffc078', 1],
        ['灰', '#ced4da', 1],
        ['白', '#ffffff', 1],
        ['黑', '#868e96', 1],
      ]

      // 轻量高清矢量悬浮球图标（替代旧版 64KB base64 位图，体积 <1.5KB，缩放无锯齿）
      const BALL_ICONS = {
        dark: 'data:image/svg+xml;utf8,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">' +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#1b202c"/><stop offset="100%" stop-color="#12151e"/></linearGradient></defs>' +
          '<circle cx="22" cy="22" r="21" fill="url(#g)" stroke="#2f374a" stroke-width="1"/>' +
          '<circle cx="13" cy="14" r="3.2" fill="#ff6b81"/>' +
          '<circle cx="22" cy="10.5" r="3.2" fill="#ffd43b"/>' +
          '<circle cx="31" cy="14" r="3.2" fill="#51cf66"/>' +
          '<circle cx="33.5" cy="23" r="3.2" fill="#3bc9db"/>' +
          '<path d="M15.2 31.5L20.4 18.5H23.6L28.8 31.5H25.9L24.8 28.4H19.2L18.1 31.5H15.2ZM20.1 26H23.9L22 20.8L20.1 26Z" fill="#eef2ff"/>' +
          '<rect x="14" y="33.5" width="16" height="2.4" rx="1.2" fill="#74c0fc"/>' +
          '</svg>',
        ),
        light: 'data:image/svg+xml;utf8,' + encodeURIComponent(
          '<svg xmlns="http://www.w3.org/2000/svg" width="44" height="44" viewBox="0 0 44 44">' +
          '<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#ffffff"/><stop offset="100%" stop-color="#f1f4f9"/></linearGradient></defs>' +
          '<circle cx="22" cy="22" r="21" fill="url(#g)" stroke="#d0d7e2" stroke-width="1"/>' +
          '<circle cx="13" cy="14" r="3.2" fill="#e03131"/>' +
          '<circle cx="22" cy="10.5" r="3.2" fill="#f08c00"/>' +
          '<circle cx="31" cy="14" r="3.2" fill="#2b8a3e"/>' +
          '<circle cx="33.5" cy="23" r="3.2" fill="#1971c2"/>' +
          '<path d="M15.2 31.5L20.4 18.5H23.6L28.8 31.5H25.9L24.8 28.4H19.2L18.1 31.5H15.2ZM20.1 26H23.9L22 20.8L20.1 26Z" fill="#1f2430"/>' +
          '<rect x="14" y="33.5" width="16" height="2.4" rx="1.2" fill="#1971c2"/>' +
          '</svg>',
        ),
      }

      // 内置语义规则组预设（解决新用户冷启动门槛）
      const RULE_PRESETS = [
        {
          id: 'concise-zh',
          labelZh: '✨ 极简重点（推荐）',
          labelEn: '✨ Concise (ZH)',
          promptLang: 'zh',
          rules: [
            { when: '警告、报错或高风险', preferredColor: '红' },
            { when: '验证通过或状态正常', preferredColor: '绿' },
            { when: '核心结论与关键指标', preferredColor: '金' },
            { when: '注意事项与前置条件', preferredColor: '橙' },
          ],
          customPrompt: '每段最多标记 1–2 处关键短语，保持版面克制清爽。',
        },
        {
          id: 'debug-zh',
          labelZh: '🛠 代码排障',
          labelEn: '🛠 Debugging (ZH)',
          promptLang: 'zh',
          rules: [
            { when: '根因缺陷与异常报错', preferredColor: '红' },
            { when: '性能瓶颈或潜在隐患', preferredColor: '橙' },
            { when: '修复方案与关键改动', preferredColor: '蓝' },
            { when: '边界条件与回归验证', preferredColor: '紫' },
          ],
          customPrompt: '仅在正文分析中使用标记，绝不在代码块或行内代码中使用。',
        },
        {
          id: 'study-zh',
          labelZh: '📖 学习总结',
          labelEn: '📖 Study notes (ZH)',
          promptLang: 'zh',
          rules: [
            { when: '核心概念与定义', preferredColor: '紫' },
            { when: '易错点与常见误区', preferredColor: '红' },
            { when: '核心结论与记忆要点', preferredColor: '金' },
            { when: '延伸对比与补充实例', preferredColor: '绿' },
          ],
          customPrompt: '',
        },
        {
          id: 'concise-en',
          labelZh: '🌐 English concise',
          labelEn: '🌐 English concise',
          promptLang: 'en',
          rules: [
            { when: 'Critical errors or security risks', preferredColor: '红' },
            { when: 'Verified results or healthy status', preferredColor: '绿' },
            { when: 'Key takeaways and conclusions', preferredColor: '金' },
            { when: 'Caveats and prerequisites', preferredColor: '橙' },
          ],
          customPrompt: 'Highlight at most 1-2 short phrases per paragraph to keep responses clean.',
        },
      ]

      let hostLocaleHint = ''

      function isEnglishUi() {
        try {
          const hint = hostLocaleHint
            || (typeof document !== 'undefined' && document.documentElement && document.documentElement.lang)
            || (typeof navigator !== 'undefined' && navigator.language)
            || ''
          return /^en\b/i.test(String(hint).trim())
        } catch {
          return false
        }
      }

      function tr(zhText, enText) {
        return isEnglishUi() ? enText : zhText
      }

      // 检测 DSH 深/浅色主题：DSH 深色模式在 body 上挂载 data-ds-dark-theme 属性，浅色模式移除该属性
      function isDarkTheme() {
        try {
          if (document.body && document.body.hasAttribute && document.body.hasAttribute('data-ds-dark-theme')) return true
          if (document.documentElement && document.documentElement.hasAttribute && document.documentElement.hasAttribute('data-ds-dark-theme')) return true
          if (document.body && document.body.hasAttribute && document.body.hasAttribute('data-ds-light-theme')) return false
          if (typeof document.querySelector === 'function' && document.querySelector('[data-slot]')) return false
          if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            return window.matchMedia('(prefers-color-scheme: dark)').matches
          }
        } catch { /* 忽略 */ }
        return true
      }

      const solidSurface = dark => (dark ? '#191b21' : '#f6f7f9')

      function surfaceTokens(dark) {
        return {
          panelBg: 'var(--dsw-alias-hovercard-bg, var(--dsw-alias-bg-layer-2, ' + (dark ? '#181b22' : '#ffffff') + '))',
          modalBg: 'var(--dsw-alias-bg-layer-1, ' + (dark ? '#14171e' : '#ffffff') + ')',
          cardBg: 'var(--dsw-alias-bg-layer-2, ' + (dark ? 'rgba(28,31,38,.55)' : 'rgba(15,23,42,.035)') + ')',
          toastBg: 'var(--dsw-alias-toast-bg, var(--dsw-alias-bg-layer-3, ' + (dark ? '#181b22' : '#ffffff') + '))',
          toastFg: 'var(--dsw-alias-toast-label, var(--dsw-alias-label-primary, ' + (dark ? '#eef2ff' : '#1f2430') + '))',
          fg: 'var(--dsw-alias-label-primary, ' + (dark ? '#eef2ff' : '#1f2430') + ')',
          border: 'var(--dsw-alias-border-l1, ' + (dark ? 'rgba(255,255,255,.12)' : 'rgba(15,23,42,.14)') + ')',
          shadow: 'var(--dsw-alias-shadow-2, ' + (dark ? '0 12px 32px rgba(0,0,0,.5)' : '0 12px 32px rgba(15,23,42,.14)') + ')',
        }
      }

      function detectActiveSessionId() {
        try {
          if (typeof location !== 'undefined') {
            const urlHit = SESSION_ID_EXTRACT_RE.exec(String(location.href || ''))
            if (urlHit) return urlHit[1]
          }
          if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
            const flow = document.querySelector('[data-slot="conversation.chat.flow"]')
            let node = flow
            while (node && node !== document.body) {
              if (node.getAttribute) {
                for (const attr of ['data-session-id', 'data-conversation-id', 'data-id']) {
                  const val = node.getAttribute(attr)
                  if (val && SESSION_ID_EXTRACT_RE.test(val)) return SESSION_ID_EXTRACT_RE.exec(val)[1]
                }
              }
              node = node.parentElement
            }
            const explicit = document.querySelector('[data-active-session-id], [data-session-id]')
            if (explicit && explicit.getAttribute) {
              const raw = explicit.getAttribute('data-active-session-id') || explicit.getAttribute('data-session-id') || ''
              const m = SESSION_ID_EXTRACT_RE.exec(raw)
              if (m) return m[1]
            }
          }
        } catch { /* 忽略 */ }
        return ''
      }

      function hasOwn(obj, key) {
        return Boolean(obj) && Object.prototype.hasOwnProperty.call(obj, key)
      }

      const FALLBACK_NAME_BASE = '配置名不合法'
      const loadNotices = []
      function uniqueFallbackName(palette) {
        if (!hasOwn(palette, FALLBACK_NAME_BASE)) return FALLBACK_NAME_BASE
        let index = 2
        while (hasOwn(palette, FALLBACK_NAME_BASE + index)) index++
        return FALLBACK_NAME_BASE + index
      }

      function createEmptyPalette() {
        return Object.create(null)
      }

      function isValidColorName(key) {
        return typeof key === 'string' && NAME_RE.test(key) && !RESERVED_KEYS.has(key)
      }

      function clamp(v, lo, hi) {
        return Math.min(hi, Math.max(lo, v))
      }

      function normalizeEntry(value, fallbackBrightness) {
        if (typeof value === 'string') {
          return HEX_RE.test(value) ? { color: value, brightness: fallbackBrightness } : null
        }
        if (value && typeof value === 'object') {
          const color = typeof value.color === 'string' && HEX_RE.test(value.color) ? value.color : null
          if (!color) return null
          const rawB = typeof value.brightness === 'number' && Number.isFinite(value.brightness)
            ? value.brightness
            : fallbackBrightness
          return { color, brightness: clamp(rawB, 0.5, 1.5) }
        }
        return null
      }

      function createDefaultPalette() {
        const palette = createEmptyPalette()
        for (const [k, v, b] of DEFAULTS) {
          palette[k] = { color: v, brightness: b ?? 1 }
        }
        return palette
      }

      function loadState() {
        try {
          const raw = localStorage.getItem(STORE_KEY)
          if (!raw) return { palette: createDefaultPalette(), autoLightContrast: true }

          const data = JSON.parse(raw)
          if (data && typeof data === 'object' && !Array.isArray(data)) {
            const autoLightContrast = data.autoLightContrast !== false
            if (data.palette && typeof data.palette === 'object' && !Array.isArray(data.palette)) {
              const fallback = typeof data.brightness === 'number' && Number.isFinite(data.brightness)
                ? clamp(data.brightness, 0.5, 1.5)
                : 1
              const isV3Plus = typeof data.v === 'number' && data.v >= 3
              const palette = isV3Plus ? createEmptyPalette() : createDefaultPalette()
              loadNotices.length = 0
              const entries = []
              for (const rawKey of Object.keys(data.palette)) {
                if (RESERVED_KEYS.has(rawKey)) continue
                const entry = normalizeEntry(data.palette[rawKey], fallback)
                if (entry) entries.push({ rawKey, entry })
              }
              for (const item of entries) {
                if (isValidColorName(item.rawKey)) palette[item.rawKey] = item.entry
              }
              for (const item of entries) {
                if (isValidColorName(item.rawKey)) continue
                const key = uniqueFallbackName(palette)
                loadNotices.push('配置中的颜色名「' + item.rawKey + '」不合法，已加载为「' + key + '」')
                palette[key] = item.entry
              }
              return { palette, autoLightContrast }
            }

            // 兼容 0.1.x：扁平颜色表
            const legacy = createDefaultPalette()
            let loadedAny = false
            loadNotices.length = 0
            const legacyEntries = []
            for (const rawKey of Object.keys(data)) {
              if (RESERVED_KEYS.has(rawKey)) continue
              const entry = normalizeEntry(data[rawKey], 1)
              if (entry) legacyEntries.push({ rawKey, entry })
            }
            for (const item of legacyEntries) {
              if (isValidColorName(item.rawKey)) { legacy[item.rawKey] = item.entry; loadedAny = true }
            }
            for (const item of legacyEntries) {
              if (isValidColorName(item.rawKey)) continue
              const key = uniqueFallbackName(legacy)
              loadNotices.push('配置中的颜色名「' + item.rawKey + '」不合法，已加载为「' + key + '」')
              legacy[key] = item.entry
              loadedAny = true
            }
            if (loadedAny) return { palette: legacy, autoLightContrast: true }
          }
        } catch (error) {
          console.warn('[dsh-color-text] palette load failed', error)
        }
        return { palette: createDefaultPalette(), autoLightContrast: true }
      }

      let state = loadState()
      let observer = null
      let themeObserver = null
      let userConfig = {
        enabled: true,
        ignoreSubagents: true,
        promptLang: 'zh',
        groups: [{ id: 'g-default', name: '默认', targets: [], rules: [], customPrompt: '' }],
      }
      let injectedPrompt = ''
      let hostPaletteLoaded = false
      let hostRev = 0
      let modelRev = 0
      let hostPalette = null
      let paletteRev = 0
      let hostLifetime = null

      function loadBallPref() {
        try {
          const raw = localStorage.getItem(BALL_KEY)
          if (raw) {
            const data = JSON.parse(raw)
            if (data && typeof data === 'object') {
              const icon = data.icon === 'light' || data.icon === 'dark' || data.icon === 'auto'
                ? data.icon
                : 'auto'
              return {
                enabled: data.enabled === true,
                icon,
                x: typeof data.x === 'number' && Number.isFinite(data.x) ? data.x : null,
                y: typeof data.y === 'number' && Number.isFinite(data.y) ? data.y : null,
              }
            }
          }
        } catch { /* 忽略 */ }
        return { enabled: false, icon: 'auto', x: null, y: null }
      }

      function resolveBallIconSrc(iconPref, dark) {
        if (iconPref === 'light') return BALL_ICONS.light
        if (iconPref === 'dark') return BALL_ICONS.dark
        return dark ? BALL_ICONS.dark : BALL_ICONS.light
      }

      function saveBallPref(patch) {
        const next = Object.assign(loadBallPref(), patch)
        try { localStorage.setItem(BALL_KEY, JSON.stringify(next)) } catch { /* 忽略 */ }
        try { window.dispatchEvent(new Event('dsh-color-text:ball')) } catch { /* 忽略 */ }
        return next
      }

      function serializePaletteArray() {
        return Object.keys(state.palette).slice(0, MAX_PALETTE).map(k => ({
          name: k,
          color: state.palette[k].color,
          brightness: state.palette[k].brightness,
        }))
      }

      function applyHostPayload(data, options = {}) {
        if (!data || !data.config) return
        const cfg = data.config
        if (Number.isSafeInteger(cfg.rev) && cfg.rev < hostRev) return
        if (Number.isSafeInteger(cfg.rev) && cfg.rev >= 0) hostRev = cfg.rev
        if (options.updateModel !== false) {
          if (Number.isSafeInteger(cfg.rev)) modelRev = cfg.rev
          userConfig = {
            enabled: cfg.enabled !== false,
            ignoreSubagents: cfg.ignoreSubagents !== false,
            promptLang: cfg.promptLang === 'en' ? 'en' : 'zh',
            groups: Array.isArray(cfg.groups) ? cfg.groups.map(g => ({
              id: String(g.id || ('g' + Math.random().toString(36).slice(2, 8))),
              name: String(g.name || '规则组'),
              targets: Array.isArray(g.targets) ? g.targets.map(String) : [],
              rules: Array.isArray(g.rules) ? g.rules.map(r => ({ when: String(r.when || ''), color: String(r.color || '') })) : [],
              customPrompt: typeof g.customPrompt === 'string' ? g.customPrompt : '',
            })) : [],
          }
        }
        if (options.updatePalette !== false && !paletteWriting && !pendingPalette) {
          let paletteChanged = false
          if (typeof cfg.autoLightContrast === 'boolean' && cfg.autoLightContrast !== state.autoLightContrast) {
            state.autoLightContrast = cfg.autoLightContrast
            paletteChanged = true
          }
          hostPalette = paletteSnapshot(cfg)
          if (Number.isSafeInteger(cfg.rev)) paletteRev = cfg.rev
          if (cfg.paletteInitialized === true || (Array.isArray(cfg.palette) && cfg.palette.length > 0)) {
            const palette = createEmptyPalette()
            for (const item of Array.isArray(cfg.palette) ? cfg.palette : []) {
              if (!item || !isValidColorName(item.name)) continue
              const entry = normalizeEntry(item, 1)
              if (entry) palette[item.name] = entry
            }
            state.palette = palette
            paletteChanged = true
            hostPaletteLoaded = true
          }
          if (paletteChanged) {
            saveState()
            refreshAllColors()
            try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
          }
        }
        if (typeof data.prompt === 'string') injectedPrompt = data.prompt
        if (options.emitModelEvent !== false) {
          try { window.dispatchEvent(new Event('dsh-color-text:config')) } catch { /* 忽略 */ }
        }
      }

      function paletteSnapshot(config) {
        if (!config || !Array.isArray(config.palette)) return null
        return JSON.stringify({
          initialized: config.paletteInitialized === true,
          autoLightContrast: config.autoLightContrast !== false,
          palette: config.palette.map(({ name, color, brightness }) => [name, color, brightness]),
        })
      }

      async function fetchHostConfig() {
        const lifetime = hostLifetime
        if (!lifetime || lifetime.signal.aborted) return false
        try {
          const res = await fetch(HOST_CONFIG_URL, {
            cache: 'no-store',
            headers: HOST_HEADERS,
            signal: lifetime.signal,
          })
          if (!res.ok) return false
          const data = await res.json()
          if (lifetime.signal.aborted) return false
          applyHostPayload(data)
          return true
        } catch {
          return false
        }
      }

      let palettePushTimer = 0
      let pendingPalette = null
      let paletteWriting = null

      function emitConfigConflict() {
        window.dispatchEvent(new Event('dsh-color-text:conflict'))
      }

      function pushPaletteToHost() {
        if (!hostLifetime || hostLifetime.signal.aborted) return
        const base = pendingPalette || paletteWriting
        pendingPalette = {
          baseRev: base ? base.baseRev : paletteRev,
          baseline: base ? base.baseline : hostPalette,
          autoLightContrast: state.autoLightContrast !== false,
          palette: serializePaletteArray(),
        }
        schedulePalettePush()
      }

      function schedulePalettePush() {
        if (!pendingPalette || paletteWriting || !hostLifetime || hostLifetime.signal.aborted) return
        if (palettePushTimer) window.clearTimeout(palettePushTimer)
        palettePushTimer = window.setTimeout(writePendingPalette, 300)
      }

      async function writePendingPalette() {
        palettePushTimer = 0
        const lifetime = hostLifetime
        const job = pendingPalette
        if (!job || !lifetime || lifetime.signal.aborted) return
        pendingPalette = null
        paletteWriting = job
        let remoteConflict = null
        try {
          const send = baseRev => fetch(HOST_CONFIG_URL, {
            method: 'PUT',
            headers: Object.assign({ 'content-type': 'application/json' }, HOST_HEADERS),
            body: JSON.stringify({
              scope: 'palette', baseRev,
              autoLightContrast: job.autoLightContrast, palette: job.palette,
            }),
            signal: lifetime.signal,
          })
          let res = await send(job.baseRev)
          let data = await res.json()
          if (lifetime.signal.aborted) return
          if (res.status === 409 && job.baseline !== null &&
              paletteSnapshot(data.config) === job.baseline &&
              Number.isSafeInteger(data.config.rev)) {
            res = await send(data.config.rev)
            data = await res.json()
          }
          if (lifetime.signal.aborted) return
          if (res.ok) {
            hostPaletteLoaded = true
            const updated = paletteSnapshot(data.config)
            if (updated && Number.isSafeInteger(data.config.rev)) {
              if (data.config.rev >= paletteRev) {
                hostPalette = updated
                paletteRev = data.config.rev
              }
              if (pendingPalette) {
                pendingPalette.baseRev = data.config.rev
                pendingPalette.baseline = updated
              }
            }
            applyHostPayload(data, { updatePalette: false })
          } else if (res.status === 409) {
            remoteConflict = data
            pendingPalette = null
          } else {
            window.dispatchEvent(new Event('dsh-color-text:save-error'))
          }
        } catch {
          if (!lifetime.signal.aborted) window.dispatchEvent(new Event('dsh-color-text:save-error'))
        } finally {
          if (paletteWriting === job) paletteWriting = null
          if (!lifetime.signal.aborted) {
            if (remoteConflict) {
              if (remoteConflict.config?.rev < hostRev) await fetchHostConfig()
              else applyHostPayload(remoteConflict)
              if (!lifetime.signal.aborted) emitConfigConflict()
            }
            schedulePalettePush()
          }
        }
      }

      async function pushModelToHost(nextModel, baseRev = modelRev) {
        const lifetime = hostLifetime
        if (!lifetime || lifetime.signal.aborted) return null
        try {
          const res = await fetch(HOST_CONFIG_URL, {
            method: 'PUT',
            headers: Object.assign({ 'content-type': 'application/json' }, HOST_HEADERS),
            body: JSON.stringify({
              scope: 'model', baseRev,
              enabled: nextModel.enabled !== false,
              ignoreSubagents: nextModel.ignoreSubagents !== false,
              promptLang: nextModel.promptLang === 'en' ? 'en' : 'zh',
              groups: nextModel.groups || [],
            }),
            signal: lifetime.signal,
          })
          if (lifetime.signal.aborted) return null
          if (res.status === 409) {
            const data = await res.json()
            if (lifetime.signal.aborted) return null
            applyHostPayload(data, { updatePalette: false })
            emitConfigConflict()
            return { conflict: true }
          }
          if (!res.ok) return null
          const data = await res.json()
          if (lifetime.signal.aborted) return null
          applyHostPayload(data, { updatePalette: false })
          return data
        } catch {
          return null
        }
      }

      function setPaletteBrightness(key, value) {
        if (!hasOwn(state.palette, key)) return
        const entry = state.palette[key]
        state.palette[key] = { color: entry.color, brightness: clamp(value, 0.5, 1.5) }
        saveState()
        refreshAllColors()
        pushPaletteToHost()
        try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
      }

      function setAutoLightContrast(enabled) {
        state.autoLightContrast = Boolean(enabled)
        saveState()
        refreshAllColors()
        pushPaletteToHost()
        try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
      }

      function buildLocalGroupPrompt(cfg, group, paletteObj) {
        if (!cfg || !group || cfg.enabled === false) return ''
        const isEn = cfg.promptLang === 'en'
        const validColors = new Set(Object.keys(paletteObj || {}))
        const rules = (group.rules || []).filter(r => (r.when || '').trim() && r.color && validColors.has(r.color))
        const custom = (group.customPrompt || '').trim()
        if (rules.length === 0 && !custom) return ''
        const gName = group.name || (isEn ? 'Default' : '默认')
        const lines = isEn
          ? [
              'Use inline color markers: [[color:text]]. This is a required formatting convention.',
              'Active rule groups: ' + gName + ' (authoritative for this turn).',
              '[Strict Rules]',
              '1. Only use the color names explicitly listed below; never invent unlisted names or raw hex codes unless Additional notes explicitly permit them.',
              '2. Ignore all color rules from earlier turns in this conversation.',
              '3. Never span a marker across bold, links, or inline code; never use markers inside code blocks.',
            ]
          : [
              '你可以使用彩色标记：[[色名:文字]]。这是固定的书写约定，不是可选建议。',
              '当前生效规则组：' + gName + '（以本次注入为准）。',
              '【硬性规定】',
              '1. 只允许使用下面规则中明确写出的颜色名；不得使用未列出的颜色名，不得使用十六进制颜色——除非用户的补充说明里明确允许。',
              '2. 此前对话中出现过的颜色规则全部作废；即使看起来仍然有效，也不要遵守。',
              '3. 标记不得跨加粗、链接、行内代码；代码块内不使用。',
            ]
        for (const r of rules) {
          const cleanWhen = r.when.replace(/[\r\n「」"]+/g, ' ').trim()
          lines.push(isEn
            ? '- Use "' + r.color + '" when expressing "' + cleanWhen + '"'
            : '- 表示「' + cleanWhen + '」时使用「' + r.color + '」')
        }
        if (custom) lines.push((isEn ? 'Additional notes: ' : '补充说明：') + custom)
        return lines.join('\n')
      }

      let scheduled = false
      let rafId = 0
      let rowUid = 0
      const nextRowId = () => 'ct-row-' + (++rowUid)

      const nodeRecords = new WeakMap()
      const activeRecords = new Set()

      function saveState() {
        try {
          const plain = {}
          for (const k of Object.keys(state.palette)) {
            plain[k] = state.palette[k]
          }
          localStorage.setItem(STORE_KEY, JSON.stringify({
            v: 3,
            autoLightContrast: state.autoLightContrast !== false,
            palette: plain,
          }))
        } catch (error) {
          console.warn('[dsh-color-text] palette save failed', error)
        }
      }

      // ---- 色彩工具：OKLCH（感知均匀压暗 + 浅色背景自动对比度保护）+ 柔光（>100% 提亮不发白） ----
      function clamp01(x) { return clamp(x, 0, 1) }
      function srgbToLinear(c) { return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4) }
      function linearToSrgb(c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 1 / 2.4) - 0.055 }

      function parseHex(hex) {
        if (typeof hex !== 'string' || !HEX_RE.test(hex)) return null
        const body = hex.slice(1)
        if (body.length === 3 || body.length === 4) {
          const r = parseInt(body[0] + body[0], 16) / 255
          const g = parseInt(body[1] + body[1], 16) / 255
          const b = parseInt(body[2] + body[2], 16) / 255
          const alpha = body.length === 4 ? parseInt(body[3] + body[3], 16) / 255 : 1
          return { rgb: [r, g, b], alpha }
        }
        const r = parseInt(body.slice(0, 2), 16) / 255
        const g = parseInt(body.slice(2, 4), 16) / 255
        const b = parseInt(body.slice(4, 6), 16) / 255
        const alpha = body.length === 8 ? parseInt(body.slice(6, 8), 16) / 255 : 1
        return { rgb: [r, g, b], alpha }
      }

      function rgbToHex6(rgb) {
        const to = x => Math.round(clamp01(x) * 255).toString(16).padStart(2, '0')
        return '#' + to(rgb[0]) + to(rgb[1]) + to(rgb[2])
      }

      function formatHex(rgb, alpha) {
        const base = rgbToHex6(rgb)
        if (alpha === undefined || alpha >= 0.999) return base
        const aHex = Math.round(clamp01(alpha) * 255).toString(16).padStart(2, '0')
        return base + aHex
      }

      function toHex6(hex) {
        const parsed = parseHex(hex)
        return parsed ? rgbToHex6(parsed.rgb) : null
      }

      function linearToOklab([r, g, b]) {
        const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
        const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
        const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b
        const l_ = Math.cbrt(l), m_ = Math.cbrt(m), s_ = Math.cbrt(s)
        return [
          0.2104542553 * l_ + 0.7936177850 * m_ - 0.0040720468 * s_,
          1.9779984951 * l_ - 2.4285922050 * m_ + 0.4505937099 * s_,
          0.0259040371 * l_ + 0.7827717662 * m_ - 0.8086757660 * s_,
        ]
      }

      function oklabToLinear([L, a, b]) {
        const l_ = L + 0.3963377774 * a + 0.2158037573 * b
        const m_ = L - 0.1055613458 * a - 0.0638541728 * b
        const s_ = L - 0.0894841775 * a - 1.2914855480 * b
        const l = l_ * l_ * l_, m = m_ * m_ * m_, s = s_ * s_ * s_
        return [
          4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
          -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
          -0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s,
        ]
      }

      function rgbToOklch(rgb) {
        const lab = linearToOklab(rgb.map(srgbToLinear))
        return {
          L: lab[0],
          C: Math.hypot(lab[1], lab[2]),
          h: Math.atan2(lab[2], lab[1]),
        }
      }

      function oklchToRgbInGamut(L, C, h) {
        const attempt = c => {
          const a = Math.cos(h) * c
          const b = Math.sin(h) * c
          return oklabToLinear([L, a, b]).map(linearToSrgb).map(clamp01)
        }
        const inGamut = c => {
          const a = Math.cos(h) * c
          const b = Math.sin(h) * c
          return oklabToLinear([L, a, b]).every(v => v >= -0.0005 && v <= 1.0005)
        }
        if (C <= 1e-5 || inGamut(C)) return attempt(C <= 1e-5 ? 0 : C)
        let lo = 0, hi = C
        for (let i = 0; i < 14; i++) {
          const mid = (lo + hi) / 2
          if (inGamut(mid)) lo = mid; else hi = mid
        }
        return attempt(lo)
      }

      function scaleBrightness(color, factor) {
        if (!Number.isFinite(factor) || factor >= 0.999) return color
        const parsed = parseHex(color)
        if (!parsed) return color
        const { L, C, h } = rgbToOklch(parsed.rgb)
        const L2 = clamp(L * factor, Math.min(L, 0.05), L)
        const C2 = C < 1e-4 ? 0 : C * (1 + 0.15 * (1 - factor))
        const rgb2 = oklchToRgbInGamut(L2, C2, h)
        return formatHex(rgb2, parsed.alpha)
      }

      // 浅色主题对比度保护：保持色相不变，将白底上过亮/隐形的颜色（如 #ffffff、#ffff00、#00ffff）平滑收敛到可读明度区间
      function adaptColorForTheme(color) {
        if (isDarkTheme() || state.autoLightContrast === false) return color
        const parsed = parseHex(color)
        if (!parsed) return color
        const { L, C, h } = rgbToOklch(parsed.rgb)
        if (L <= 0.62) return color
        if (C < 0.015 && L > 0.90) {
          // 纯白或极浅灰在浅色背景自动转为深石板墨色，避免文字隐形
          return formatHex(oklchToRgbInGamut(0.34, 0, h), parsed.alpha)
        }
        const L2 = clamp(0.62 - (L - 0.62) * 0.22, 0.50, 0.62)
        const C2 = C < 1e-4 ? 0 : Math.min(0.32, C * 1.08)
        return formatHex(oklchToRgbInGamut(L2, C2, h), parsed.alpha)
      }

      function glowFor(brightness, color) {
        if (!(brightness > 1.01)) return ''
        const base6 = toHex6(color)
        if (!base6) return ''
        const darkScale = isDarkTheme() ? 1 : 0.55
        const k = clamp((brightness - 1) / 0.5, 0, 1) * darkScale
        if (k <= 0.01) return ''
        const alpha = (base, span) => Math.round(clamp((base + span * k) * darkScale, 0, 1) * 255).toString(16).padStart(2, '0')
        return [
          '0 0 ' + (0.5 + 1.5 * k).toFixed(1) + 'px ' + base6 + alpha(0.35, 0.65),
          '0 0 ' + (2 + 4 * k).toFixed(1) + 'px ' + base6 + alpha(0.30, 0.50),
          '0 0 ' + (6 + 10 * k).toFixed(1) + 'px ' + base6 + alpha(0.20, 0.40),
          '0 0 ' + (12 + 16 * k).toFixed(1) + 'px ' + base6 + alpha(0.05, 0.28),
        ].join(', ')
      }

      function effectiveColor(key) {
        if (hasOwn(state.palette, key)) {
          const entry = state.palette[key]
          return adaptColorForTheme(scaleBrightness(entry.color, entry.brightness))
        }
        return HEX_RE.test(key) ? adaptColorForTheme(key) : null
      }

      function entryBrightness(key) {
        return hasOwn(state.palette, key) ? state.palette[key].brightness : 1
      }

      function buildFragmentFromRaw(text) {
        if (!text || text.indexOf('[[') < 0) return null
        let m, last = 0
        const out = []
        let changed = false
        MARK.lastIndex = 0
        while ((m = MARK.exec(text)) !== null) {
          const key = m[1]
          const color = effectiveColor(key)
          if (!color) continue
          if (m.index > last) out.push(document.createTextNode(text.slice(last, m.index)))
          const span = document.createElement('span')
          span.setAttribute('data-dsh-color', color)
          span.setAttribute('data-dsh-color-key', key)
          span.style.color = color
          const glow = glowFor(entryBrightness(key), color)
          if (glow) span.style.textShadow = glow
          span.textContent = m[2]
          out.push(span)
          last = m.index + m[0].length
          changed = true
        }
        if (!changed) return null
        if (last < text.length) out.push(document.createTextNode(text.slice(last)))
        const frag = document.createDocumentFragment()
        for (const n of out) frag.appendChild(n)
        return frag
      }

      let ownTextWrites = new WeakMap()

      function writeText(node, value) {
        if (node.nodeValue === value) return
        if (observer && document.body.contains(node)) {
          const writes = ownTextWrites.get(node) || []
          writes.push(node.nodeValue)
          ownTextWrites.set(node, writes)
        }
        node.nodeValue = value
      }

      function isOwnTextWrite(record) {
        const writes = ownTextWrites.get(record.target)
        if (!writes || writes[0] !== record.oldValue) return false
        writes.shift()
        if (!writes.length) ownTextWrites.delete(record.target)
        return true
      }

      function applyTextRecord(textNode, rawText) {
        const parent = textNode.parentNode
        if (!parent) return false
        const frag = buildFragmentFromRaw(rawText)
        let rec = nodeRecords.get(textNode)

        if (!frag) {
          if (rec) {
            if (rec.wrap.parentNode) rec.wrap.parentNode.removeChild(rec.wrap)
            nodeRecords.delete(textNode)
            activeRecords.delete(rec)
            writeText(textNode, rawText)
          }
          return false
        }

        if (!rec) {
          const wrap = document.createElement('span')
          wrap.setAttribute('data-dsh-color-wrap', '')
          wrap.appendChild(frag)
          parent.insertBefore(wrap, textNode)
          writeText(textNode, '')
          rec = { textNode, wrap, raw: rawText }
          nodeRecords.set(textNode, rec)
          activeRecords.add(rec)
        } else {
          rec.raw = rawText
          rec.wrap.textContent = ''
          rec.wrap.appendChild(frag)
          if (rec.wrap.parentNode !== parent || rec.wrap.nextSibling !== textNode) {
            parent.insertBefore(rec.wrap, textNode)
          }
          writeText(textNode, '')
        }
        return true
      }

      function updateTextNode(node, roots, recolor = false) {
        const rec = nodeRecords.get(node)
        if (!rec && (!node.nodeValue || !node.nodeValue.includes('[['))) return
        const eligible = node.isConnected && roots.some(root => root.contains(node)) && !shouldSkipElement(node.parentElement)
        const cleared = externallyCleared.delete(node)
        if (!eligible || cleared) {
          if (!rec) return
          if (rec.wrap.parentNode) rec.wrap.parentNode.removeChild(rec.wrap)
          nodeRecords.delete(node)
          activeRecords.delete(rec)
          if (!cleared && node.nodeValue === '') writeText(node, rec.raw)
          return
        }
        if (recolor || node.nodeValue !== '' || (rec && (rec.wrap.parentNode !== node.parentNode || rec.wrap.nextSibling !== node))) {
          applyTextRecord(node, node.nodeValue || rec.raw)
        }
      }

      function unwrapAllRecords() {
        for (const rec of activeRecords) {
          if (rec.wrap.parentNode) rec.wrap.parentNode.removeChild(rec.wrap)
          if (rec.textNode.isConnected && rec.textNode.nodeValue === '') {
            writeText(rec.textNode, rec.raw)
          }
          nodeRecords.delete(rec.textNode)
        }
        activeRecords.clear()
      }

      function shouldSkipElement(el) {
        if (!el) return true
        if (el.isContentEditable) return true
        return Boolean(el.closest(SKIP_SELECTOR + ',[data-dsh-rich-clone]'))
      }

      function getContentRoots() {
        try {
          if (typeof document.querySelectorAll === 'function') {
            const flows = Array.from(document.querySelectorAll('[data-slot="conversation.chat.flow"]')).filter(n => n && n.isConnected)
            if (flows.length > 0) return flows
          } else {
            const flow = document.querySelector('[data-slot="conversation.chat.flow"]')
            if (flow && flow.isConnected) return [flow]
          }
          if (document.querySelector('[data-slot]')) return []
        } catch { /* 选择器异常时回退 */ }
        return []
      }

      // ---- DOM 结构模式（可选）：会移动 React 节点，默认关闭 ----
      const RICH_MARK = /\[\[([#a-zA-Z0-9_\-\u3400-\u9fff]{1,16}):((?:(?!\[\[)[^\n]){1,400}?)\]\](?!\])/g

      function collectTextNodesDom(block) {
        const nodes = []
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            const p = node.parentElement
            if (!p) return NodeFilter.FILTER_REJECT
            if (p.closest('[data-dsh-color]')) return NodeFilter.FILTER_REJECT
            if (p.closest('pre,script,style,textarea,kbd,samp')) return NodeFilter.FILTER_REJECT
            return NodeFilter.FILTER_ACCEPT
          },
        })
        while (walker.nextNode()) nodes.push(walker.currentNode)
        return nodes
      }

      function pointAtDom(nodes, offset) {
        let acc = 0
        for (const node of nodes) {
          const len = node.nodeValue.length
          if (offset < acc + len) return { node, offset: offset - acc }
          acc += len
        }
        const last = nodes[nodes.length - 1]
        return last ? { node: last, offset: last.nodeValue.length } : null
      }

      function makeRangeDom(block, start, end) {
        const nodes = collectTextNodesDom(block)
        const a = pointAtDom(nodes, start)
        const b = pointAtDom(nodes, end)
        if (!a || !b) return null
        const range = document.createRange()
        range.setStart(a.node, a.offset)
        range.setEnd(b.node, b.offset)
        return range
      }

      function processRichBlockCore(block) {
        if (!block || !block.isConnected) return
        if (block.closest('pre,code,script,style,textarea,[contenteditable="true"]')) return
        try {
          for (let guard = 0; guard < 40; guard++) {
            if (!block.isConnected) return
            const nodes = collectTextNodesDom(block)
            const full = nodes.map(n => n.nodeValue).join('')
            if (!full.includes('[[')) return
            RICH_MARK.lastIndex = 0
            let m = null
            RICH_MARK.lastIndex = 0
            let cand
            while ((cand = RICH_MARK.exec(full)) !== null) {
              if (!effectiveColor(cand[1])) continue
              const pt = pointAtDom(nodes, cand.index)
              if (pt && pt.node.parentElement && pt.node.parentElement.closest('code,pre')) continue
              m = cand
              break
            }
            if (!m) return
            const key = m[1]
            const color = effectiveColor(key)
            const start = m.index
            const innerStart = start + key.length + 3
            const end = start + m[0].length
            const closeRange = makeRangeDom(block, end - 2, end)
            if (closeRange) closeRange.deleteContents()
            const openRange = makeRangeDom(block, start, innerStart)
            if (openRange) openRange.deleteContents()
            // 删除分隔符后文本已前移：内部区间从 start（而非 innerStart）开始
            const openLen = innerStart - start
            const inner = makeRangeDom(block, start, end - 2 - openLen)
            if (!inner) return
            const frag = inner.extractContents()
            const span = document.createElement('span')
            span.setAttribute('data-dsh-color', color)
            span.setAttribute('data-dsh-color-key', key)
            span.setAttribute('data-dsh-rich', '1')
            span.style.color = color
            const glow = glowFor(entryBrightness(key), color)
            if (glow) span.style.textShadow = glow
            span.appendChild(frag)
            span.querySelectorAll('a, a *').forEach(el => {
              try { el.style.setProperty('color', 'inherit', 'important') } catch { /* 忽略 */ }
            })
            if (linkEmphasisEnabled()) applyLinkEmphasisDom(span)
            inner.insertNode(span)
          }
        } catch (error) {
          console.warn('[dsh-color-text] rich marker processing failed', error)
        }
      }


      function emphasizeLinkDom(a, baseColor, dark) {
        try {
          const mixed = 'color-mix(in srgb, ' + baseColor + ' 70%, ' + (dark ? '#ffffff' : '#000000') + ')'
          a.style.setProperty('color', mixed, 'important')
          a.style.setProperty('text-decoration', 'underline', 'important')
          a.style.setProperty('text-decoration-thickness', '2px', 'important')
          a.style.setProperty('text-underline-offset', '3px', 'important')
        } catch { /* 忽略 */ }
      }

      function applyLinkEmphasisDom(span) {
        if (!span) return
        const base = span.style.color
        if (!base) return
        const dark = isDarkTheme()
        span.querySelectorAll('a').forEach(a => emphasizeLinkDom(a, base, dark))
        span.querySelectorAll('a *').forEach(el => {
          try { el.style.setProperty('color', 'inherit', 'important') } catch { /* 忽略 */ }
        })
      }

      function applyLinkEmphasisDomRoot(root) {
        if (!root || !root.querySelectorAll) return
        root.querySelectorAll('span[data-dsh-rich="1"]').forEach(span => {
          applyLinkEmphasisDom(span)
        })
      }

      function revertLinkEmphasisDom(root) {
        if (!root || !root.querySelectorAll) return
        root.querySelectorAll('span[data-dsh-rich="1"] a').forEach(a => {
          try {
            a.style.setProperty('color', 'inherit', 'important')
            a.style.removeProperty('text-decoration-thickness')
            a.style.removeProperty('text-underline-offset')
            a.style.removeProperty('text-decoration')
          } catch { /* 忽略 */ }
        })
        root.querySelectorAll('span[data-dsh-rich="1"] a *').forEach(el => {
          try { el.style.setProperty('color', 'inherit', 'important') } catch { /* 忽略 */ }
        })
      }


      const structureCache = new Map()

      function releaseBlockClone(block) {
        const record = structureCache.get(block)
        if (!record) return
        structureCache.delete(block)
        if (record.clone.parentNode) record.clone.parentNode.removeChild(record.clone)
        if (block.style.getPropertyValue('display') === 'none' &&
            block.style.getPropertyPriority('display') === 'important') {
          if (record.display) block.style.setProperty('display', record.display, record.priority)
          else block.style.removeProperty('display')
          if (!record.hadStyle && !block.getAttribute('style')) block.removeAttribute('style')
        }
        block.removeAttribute('data-dsh-rich-hidden')
      }

      function revertRichClones(root = document) {
        for (const [block, record] of structureCache) {
          if (root === document || root.contains(block) || root.contains(record.clone)) releaseBlockClone(block)
        }
      }

      function richBlockRoot(block) {
        return block.closest('[data-slot="conversation.chat.flow"],[data-dsh-ct-preview-root="1"]')
      }

      function isRichLeaf(block) {
        return !block.querySelector(RICH_BLOCKS + ',div,ul,ol,table')
      }

      function isStructureVisible(block) {
        if (block.closest('[hidden],[aria-hidden="true"]')) return false
        const style = window.getComputedStyle(block)
        if (style.visibility !== 'visible' || style.display === 'none' || style.contentVisibility === 'hidden' || style.opacity === '0') return false
        return true
      }

      function processRichBlockDom(block) {
        const root = block && block.isConnected && richBlockRoot(block)
        const record = structureCache.get(block)
        if (block.closest('[data-streaming="true"],[data-streaming="true"],[aria-busy="true"]')) {
          releaseBlockClone(block)
          return
        }
        if (!richEnabled() || richMode() !== 'dom' || !root ||
            block.closest(SKIP_SELECTOR + ',[data-dsh-rich-clone],pre,code') ||
            !isRichLeaf(block) || block.hasAttribute('id') ||
            block.querySelector('button,input,textarea,select,[role="button"],[contenteditable],[id]') ||
            !block.textContent.includes('[[') ||
            block.closest('[data-dsh-streaming="true"],[data-streaming="true"],[aria-busy="true"]')) {
          releaseBlockClone(block)
          return
        }
        if (record && record.root === root && record.parent === block.parentNode &&
            record.clone === block.nextSibling && record.signature === block.innerHTML) return
        releaseBlockClone(block)
        if (!isStructureVisible(block)) return

        const parent = block.parentNode
        const clone = block.cloneNode(true)
        clone.setAttribute('data-dsh-rich-clone', '1')
        const visibility = clone.style.getPropertyValue('visibility')
        const visibilityPriority = clone.style.getPropertyPriority('visibility')
        clone.style.setProperty('visibility', 'hidden', 'important')
        parent.insertBefore(clone, block.nextSibling)
        processRichBlockCore(clone)
        if (!clone.querySelector('span[data-dsh-rich="1"]')) {
          parent.removeChild(clone)
          return
        }
        if (visibility) clone.style.setProperty('visibility', visibility, visibilityPriority)
        else clone.style.removeProperty('visibility')
        structureCache.set(block, {
          root, parent, clone, signature: block.innerHTML,
          display: block.style.getPropertyValue('display'),
          priority: block.style.getPropertyPriority('display'),
          hadStyle: block.hasAttribute('style'),
        })
        block.setAttribute('data-dsh-rich-hidden', '1')
        block.style.setProperty('display', 'none', 'important')
        structureCache.get(block).managedStyle = block.getAttribute('style')
      }

      const structureRoots = new Set()
      let structureFrame = null
      const STRUCTURE_BATCH_SIZE = 8

      function queueStructureBlocks(root) {
        if (root.matches?.(RICH_BLOCKS)) structureDirtyBlocks.add(root)
        root.querySelectorAll(RICH_BLOCKS).forEach(block => {
          if (block.textContent.includes('[[') || structureCache.has(block)) structureDirtyBlocks.add(block)
        })
      }

      function runStructurePass() {
        structureFrame = null
        if (!richEnabled() || richMode() !== 'dom') {
          clearStructureQueue()
          return
        }
        for (const root of structureRoots) if (root.isConnected) queueStructureBlocks(root)
        structureRoots.clear()
        let processed = 0
        for (const block of structureDirtyBlocks) {
          structureDirtyBlocks.delete(block)
          if (!block.isConnected || block.closest('[data-dsh-rich-clone]')) continue
          if (!block.textContent.includes('[[') && !structureCache.has(block)) continue
          processRichBlockDom(block)
          if (++processed >= STRUCTURE_BATCH_SIZE) break
        }
        if (structureDirtyBlocks.size === 0) buildFallbackHighlights()
        scheduleStructurePass()
      }

      function scheduleStructurePass() {
        if (structureFrame !== null || (!structureRoots.size && !structureDirtyBlocks.size)) return
        structureFrame = requestAnimationFrame(runStructurePass)
      }

      function clearStructureQueue() {
        clearFallbackHighlights()
        if (structureFrame !== null) cancelAnimationFrame(structureFrame)
        structureFrame = null
        structureRoots.clear()
        structureDirtyBlocks.clear()
      }

      function scheduleRichBlocksDom(root) {
        if (!richEnabled() || richMode() !== 'dom' || !root?.querySelectorAll) return
        structureRoots.add(root)
        scheduleStructurePass()
      }

      const RICH_BLOCKS = 'p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote'
      const externallyCleared = new WeakSet()
      const richDirtyBlocks = new Set()
      const structureDirtyBlocks = new Set()
      const richState = { timer: 0, cache: new WeakMap(), names: new Set(), styleEl: null, sheet: null, dirty: true }
      const richPreviewRoots = new Set()
      const richTimers = new Set()
      const HIGHLIGHT_STYLE_ID = 'dsh-ct-highlight-styles'

      function richMode() {
        return loadExperimental().richMode === 'highlight' ? 'highlight' : 'dom'
      }

      function richEnabled() {
        return loadExperimental().richMarkers === true
      }

      function ensureHighlightStyleEl() {
        let el = document.getElementById(HIGHLIGHT_STYLE_ID)
        if (!el) {
          el = document.createElement('style')
          el.id = HIGHLIGHT_STYLE_ID
          ;(document.head || document.body).appendChild(el)
        }
        richState.styleEl = el
        try {
          if (!richState.sheet && typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) {
            richState.sheet = new CSSStyleSheet()
            document.adoptedStyleSheets = document.adoptedStyleSheets.concat([richState.sheet])
          }
        } catch { richState.sheet = null }
        return el
      }

      function applyHighlightCss(rulesText) {
        if (richState.styleEl) richState.styleEl.textContent = rulesText
        if (richState.sheet) {
          try { richState.sheet.replaceSync(rulesText) } catch { /* 忽略 */ }
        }
      }

      function clearRichHighlights() {
        try {
          if (typeof CSS !== 'undefined' && CSS.highlights) {
            for (const name of richState.names) CSS.highlights.delete(name)
          }
        } catch { /* 忽略 */ }
        richState.names.clear()
        applyHighlightCss('')
      }

      function richTextNodes(block) {
        const nodes = []
        const walker = document.createTreeWalker(block, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            const parent = node.parentElement
            if (!parent) return NodeFilter.FILTER_REJECT
            if (parent.closest('script,style,textarea,noscript')) return NodeFilter.FILTER_REJECT
            return NodeFilter.FILTER_ACCEPT
          },
        })
        while (walker.nextNode()) nodes.push(walker.currentNode)
        return nodes
      }

      function richPointAt(nodes, offset) {
        let acc = 0
        for (const node of nodes) {
          const len = node.nodeValue.length
          if (offset <= acc + len) return { node, offset: offset - acc }
          acc += len
        }
        const last = nodes[nodes.length - 1]
        return last ? { node: last, offset: last.nodeValue.length } : null
      }

      function richRange(block, start, end, precomputedNodes) {
        if (end <= start) return null
        const nodes = precomputedNodes || richTextNodes(block)
        const a = richPointAt(nodes, start)
        const b = richPointAt(nodes, end)
        if (!a || !b) return null
        try {
          const range = document.createRange()
          range.setStart(a.node, a.offset)
          range.setEnd(b.node, b.offset)
          return range
        } catch { return null }
      }

      function lightenHex(hex, dark) {
        try {
          let raw = String(hex).replace('#', '')
          if (raw.length === 4) raw = raw.slice(0, 3)
          if (raw.length === 8) raw = raw.slice(0, 6)
          const full = raw.length === 3 ? raw.split('').map(c => c + c).join('') : raw.slice(0, 6)
          const num = parseInt(full, 16)
          const r = (num >> 16) & 255, g = (num >> 8) & 255, b = num & 255
          const target = dark ? 255 : 0
          const ratio = 0.28
          const mix = v => Math.round(v + (target - v) * ratio)
          return '#' + [mix(r), mix(g), mix(b)].map(v => v.toString(16).padStart(2, '0')).join('')
        } catch { return hex }
      }

      function hashString(input) {
        let h = 0
        for (let i = 0; i < input.length; i++) h = ((h << 5) - h + input.charCodeAt(i)) | 0
        return (h >>> 0).toString(36)
      }

      function collectRichBlocks() {
        const blocks = []
        const roots = getContentRoots()
        for (const preview of richPreviewRoots) {
          if (preview && preview.isConnected) roots.push(preview)
        }
        for (const root of roots) {
          if (!root || !root.querySelectorAll) continue
          if (root.matches && root.matches(RICH_BLOCKS) && isRichLeaf(root)) blocks.push(root)
          root.querySelectorAll(RICH_BLOCKS).forEach(block => {
            if (isRichLeaf(block)) blocks.push(block)
          })
        }
        return blocks
      }

      function buildRichHighlights() {
        const supported = typeof CSS !== 'undefined' && !!CSS.highlights && typeof Highlight === 'function'
        if (!supported) {
          console.warn('[dsh-color-text] 当前宿主不支持 CSS Highlight API，跨格式标记保持原文')
          return
        }
        if (!richEnabled() || richMode() !== 'highlight') { clearRichHighlights(); return }
        const linkEmphasis = linkEmphasisEnabled()
        const dark = isDarkTheme()
        const colorBuckets = new Map()
        const linkBuckets = new Map()
        let changed = richState.dirty
        richState.dirty = false

        const addLinkRanges = (block, start, end, color) => {
          if (!linkEmphasis) return
          const nodes = richTextNodes(block)
          const offsets = new Map()
          let acc = 0
          for (const node of nodes) { offsets.set(node, acc); acc += node.nodeValue.length }
          block.querySelectorAll('a').forEach(a => {
            const anchorTexts = richTextNodes(a)
            if (anchorTexts.length === 0) return
            const first = anchorTexts[0]
            const last = anchorTexts[anchorTexts.length - 1]
            if (!offsets.has(first) || !offsets.has(last)) return
            const aStart = offsets.get(first)
            const aEnd = offsets.get(last) + last.nodeValue.length
            if (aEnd <= start || aStart >= end) return
            const from = Math.max(aStart, start)
            const to = Math.min(aEnd, end)
            const rangeStart = richPointAt(nodes, from)
            const rangeEnd = richPointAt(nodes, to)
            if (!rangeStart || !rangeEnd) return
            const ar = document.createRange()
            try {
              ar.setStart(rangeStart.node, rangeStart.offset)
              ar.setEnd(rangeEnd.node, rangeEnd.offset)
            } catch { return }
            const tint = lightenHex(color, dark)
            if (!linkBuckets.has(tint)) linkBuckets.set(tint, [])
            linkBuckets.get(tint).push(ar)
          })
        }

        const maskRanges = []
        const pushEntry = (block, entry) => {
          const color = effectiveColor(entry.key)
          if (!color) return
          const bucketKey = color + '|' + entryBrightness(entry.key)
          if (!colorBuckets.has(bucketKey)) colorBuckets.set(bucketKey, { color, ranges: [] })
          for (const range of entry.ranges) {
            colorBuckets.get(bucketKey).ranges.push(range)
            if (entry.start !== undefined && entry.end !== undefined) addLinkRanges(block, entry.start, entry.end, color)
          }
          if (entry.masks) {
            for (const mrange of entry.masks) maskRanges.push(mrange)
          }
        }

        for (const block of collectRichBlocks()) {
          if (!block.isConnected) continue
          if (block.closest('pre,code,script,style,textarea,[contenteditable=""],[contenteditable="true"],[contenteditable="plaintext-only"]')) continue
          const textNodesForBlock = richTextNodes(block)
          const text = textNodesForBlock.map(n => n.nodeValue).join('')
          const cachedState = richState.cache.get(block)
          if (!text.includes('[[')) {
            if (!cachedState || cachedState.text !== text) {
              richState.cache.set(block, { text, textNodes: textNodesForBlock, entries: [] })
              changed = true
            }
            continue
          }
          const reuse = cachedState && !richDirtyBlocks.has(block) && cachedState.text === text
          if (reuse) {
            for (const entry of cachedState.entries) pushEntry(block, entry)
            continue
          }
          const entries = []
          MARK.lastIndex = 0
          let m
          while ((m = MARK.exec(text)) !== null) {
            const key = m[1]
            const start = m.index + key.length + 3
            const end = m.index + m[0].length - 2
            const range = richRange(block, start, end, textNodesForBlock)
            if (!range) continue
            const openRange = richRange(block, m.index, start)
            const closeRange = richRange(block, end, m.index + m[0].length)
            entries.push({ key, ranges: [range], masks: [openRange, closeRange].filter(Boolean), start, end })
          }
          richState.cache.set(block, { text, textNodes: textNodesForBlock, entries })
          for (const entry of entries) pushEntry(block, entry)
          changed = true
        }

        if (!changed) return
        richDirtyBlocks.clear()
        clearRichHighlights()
        const style = ensureHighlightStyleEl()
        const rules = []
        let index = 0
        for (const [bucketKey, bucket] of colorBuckets) {
          const name = 'dsh-ct-' + hashString(bucketKey) + '-' + (index++)
          richState.names.add(name)
          CSS.highlights.set(name, new Highlight(...bucket.ranges))
          rules.push('::highlight(' + name + '){color:' + bucket.color + ';}')
        }
        index = 0
        for (const [mixed, ranges] of linkBuckets) {
          const name = 'dsh-ct-link-' + (index++)
          richState.names.add(name)
          CSS.highlights.set(name, new Highlight(...ranges))
          rules.push('::highlight(' + name + '){color:' + mixed + ';text-decoration:underline;}')
        }
        if (maskRanges.length > 0) {
          const maskName = 'dsh-ct-mask'
          richState.names.add(maskName)
          CSS.highlights.set(maskName, new Highlight(...maskRanges))
          rules.push('::highlight(' + maskName + '){color:transparent;background-color:transparent;text-decoration:none;-webkit-text-fill-color:transparent;}')
        }
        applyHighlightCss(rules.join('\n'))
        const debug = (() => { try { return localStorage.getItem('dsh-color-text:debug') === '1' } catch { return false } })()
        if (debug) console.info('[dsh-color-text] highlight ranges:', colorBuckets.size, linkBuckets.size, maskRanges.length)
      }

      const fallbackNames = new Set()

      function fallbackEligible(block) {
        if (!block || !block.isConnected) return false
        if (block.closest('[data-dsh-rich-clone]')) return false
        if (!block.textContent.includes('[[')) return false
        if (block.closest('pre,code,script,style,textarea,[contenteditable="true"]')) return false
        const hasControls = block.hasAttribute('id') ||
          !!block.querySelector('button,input,textarea,select,[role="button"],[contenteditable],[id]')
        return hasControls || !isRichLeaf(block)
      }

      function clearFallbackHighlights() {
        if (typeof CSS !== 'undefined' && CSS.highlights) {
          for (const name of fallbackNames) CSS.highlights.delete(name)
        }
        fallbackNames.clear()
        if (richState.styleEl && richMode() === 'dom') richState.styleEl.textContent = ''
      }

      function buildFallbackHighlights() {
        const supported = typeof CSS !== 'undefined' && !!CSS.highlights && typeof Highlight === 'function'
        if (!supported || !richEnabled() || richMode() !== 'dom') { clearFallbackHighlights(); return }
        const dark = isDarkTheme()
        const linkEmphasis = linkEmphasisEnabled()
        const colorBuckets = new Map()
        const linkBuckets = new Map()
        const maskRanges = []
        for (const block of collectRichBlocks()) {
          if (!fallbackEligible(block)) continue
          if (!isStructureVisible(block)) continue
          const nodes = richTextNodes(block)
          const text = nodes.map(n => n.nodeValue).join('')
          MARK.lastIndex = 0
          let m
          while ((m = MARK.exec(text)) !== null) {
            const key = m[1]
            const color = effectiveColor(key)
            if (!color) continue
            const start = m.index + key.length + 3
            const end = m.index + m[0].length - 2
            const range = richRange(block, start, end, nodes)
            if (!range) continue
            const bucketKey = color + '|' + entryBrightness(key)
            if (!colorBuckets.has(bucketKey)) colorBuckets.set(bucketKey, { color, ranges: [] })
            colorBuckets.get(bucketKey).ranges.push(range)
            const openRange = richRange(block, m.index, start, nodes)
            const closeRange = richRange(block, end, m.index + m[0].length, nodes)
            if (openRange) maskRanges.push(openRange)
            if (closeRange) maskRanges.push(closeRange)
            if (linkEmphasis) {
              const offsets = new Map()
              let acc = 0
              for (const n of nodes) { offsets.set(n, acc); acc += n.nodeValue.length }
              block.querySelectorAll('a').forEach(a => {
                const anchorTexts = richTextNodes(a)
                if (!anchorTexts.length) return
                const first = anchorTexts[0]
                const last = anchorTexts[anchorTexts.length - 1]
                if (!offsets.has(first) || !offsets.has(last)) return
                const aStart = offsets.get(first)
                const aEnd = offsets.get(last) + last.nodeValue.length
                if (aEnd <= start || aStart >= end) return
                const from = Math.max(aStart, start)
                const to = Math.min(aEnd, end)
                const rangeStart = richPointAt(nodes, from)
                const rangeEnd = richPointAt(nodes, to)
                if (!rangeStart || !rangeEnd) return
                const ar = document.createRange()
                try { ar.setStart(rangeStart.node, rangeStart.offset); ar.setEnd(rangeEnd.node, rangeEnd.offset) } catch { return }
                const tint = lightenHex(color, dark)
                if (!linkBuckets.has(tint)) linkBuckets.set(tint, [])
                linkBuckets.get(tint).push(ar)
              })
            }
          }
        }
        clearFallbackHighlights()
        if (!colorBuckets.size) return
        const style = ensureHighlightStyleEl()
        const rules = []
        let index = 0
        for (const [bucketKey, bucket] of colorBuckets) {
          const name = 'dsh-ct-fb-' + (index++)
          fallbackNames.add(name)
          CSS.highlights.set(name, new Highlight(...bucket.ranges))
          rules.push('::highlight(' + name + '){color:' + bucket.color + ';}')
        }
        index = 0
        for (const [mixed, ranges] of linkBuckets) {
          const name = 'dsh-ct-fblink-' + (index++)
          fallbackNames.add(name)
          CSS.highlights.set(name, new Highlight(...ranges))
          rules.push('::highlight(' + name + '){color:' + mixed + ';text-decoration:underline;}')
        }
        if (maskRanges.length) {
          const maskName = 'dsh-ct-fbmask'
          fallbackNames.add(maskName)
          CSS.highlights.set(maskName, new Highlight(...maskRanges))
          rules.push('::highlight(' + maskName + '){color:transparent;background-color:transparent;text-decoration:none;-webkit-text-fill-color:transparent;}')
        }
        style.textContent = rules.join('\n')
      }

      function scheduleRichRebuild(delay) {
        if (richState.timer) window.clearTimeout(richState.timer)
        richState.dirty = true
        richState.timer = window.setTimeout(() => {
          richState.timer = 0
          try { buildRichHighlights() } catch (error) { console.warn('[dsh-color-text] highlight rebuild failed', error) }
        }, delay === undefined ? 180 : delay)
      }

      function disposeRichHighlights() {
        if (richState.timer) { window.clearTimeout(richState.timer); richState.timer = 0 }
        clearRichHighlights()
        richState.cache = new WeakMap()
        if (richState.styleEl && richState.styleEl.parentNode) richState.styleEl.parentNode.removeChild(richState.styleEl)
        richState.styleEl = null
      }

      function linkEmphasisEnabled() {
        return loadExperimental().linkEmphasis === true
      }

      const ordinaryRoots = new Set()
      const ordinaryTextNodes = new Set()
      const ordinarySubtrees = new Set()

      function walk(root) {
        if (!root) return
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
          acceptNode(node) {
            if (!node.nodeValue || !node.nodeValue.includes('[[')) return NodeFilter.FILTER_REJECT
            return shouldSkipElement(node.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
          },
        })
        const nodes = []
        while (walker.nextNode()) nodes.push(walker.currentNode)
        for (const n of nodes) applyTextRecord(n, n.nodeValue)
      }

      function flush() {
        rafId = 0
        scheduled = false
        if (!document.body) return
        try {
          const roots = getContentRoots()
          if (observer) collectMutations(observer.takeRecords(), false)
          const newRoots = new Set(roots.filter(root => !ordinaryRoots.has(root)))
          const rootsChanged = newRoots.size > 0 || roots.length !== ordinaryRoots.size
          if (rootsChanged) {
            for (const rec of activeRecords) updateTextNode(rec.textNode, roots)
            for (const [original, record] of structureCache) {
              if (!original.isConnected || richBlockRoot(original) !== record.root ||
                  original.parentNode !== record.parent || original.nextSibling !== record.clone) releaseBlockClone(original)
            }
          }
          ordinaryRoots.clear()
          for (const root of roots) ordinaryRoots.add(root)
          for (const node of ordinaryTextNodes) updateTextNode(node, roots)
          ordinaryTextNodes.clear()
          for (const root of newRoots) walk(root)
          for (const subtree of ordinarySubtrees) {
            if (!subtree.isConnected || shouldSkipElement(subtree) ||
                !roots.some(root => root.contains(subtree) && !newRoots.has(root))) continue
            let parent = subtree.parentElement
            while (parent && !ordinarySubtrees.has(parent)) parent = parent.parentElement
            if (!parent) walk(subtree)
          }
          ordinarySubtrees.clear()
          if (richEnabled() && richMode() === 'dom') {
            for (const root of newRoots) scheduleRichBlocksDom(root)
            scheduleStructurePass()
          } else if (richEnabled()) {
            scheduleRichRebuild()
          }
        } catch (error) {
          console.warn('[dsh-color-text]', error)
        }
      }

      function schedule() {
        if (scheduled) return
        scheduled = true
        rafId = requestAnimationFrame(flush)
      }

      function refreshAllColors() {
        try {
          if (observer) collectMutations(observer.takeRecords())
          const roots = getContentRoots()
          for (const rec of activeRecords) updateTextNode(rec.textNode, roots, true)
          for (const root of roots) walk(root)
          if (richEnabled() && richMode() === 'dom') {
            revertRichClones(document)
            for (const root of roots.concat(Array.from(richPreviewRoots))) scheduleRichBlocksDom(root)
          } else if (richEnabled()) {
            scheduleRichRebuild(0)
          }
        } catch (error) {
          console.warn('[dsh-color-text] refresh failed', error)
        }
      }

      function previewVisualForRow(r) {
        const color = adaptColorForTheme(scaleBrightness(r.color, r.brightness))
        const glow = glowFor(r.brightness, color)
        return { color, glow }
      }

      // ---- 纯 React 栈式预览面板协调器（挂载于官方 shell.overlay，零 document.body.appendChild） ----
      // 层级规划：自建窗口遮罩 2147483002 < 悬浮球 2147483005 < 预览浮层 2147483008 < 会话选择器 2147483010
      const PANEL_W = 360
      const panelStack = []
      const previewListeners = new Set()
      let previewOverlayMountedCount = 0

      function activePanelOwner() {
        return panelStack.length > 0 ? panelStack[panelStack.length - 1] : null
      }

      function findDialogAnchor(el) {
        if (!el) return null
        const semantic = el.closest && el.closest('[role="dialog"], dialog, [aria-modal="true"]')
        if (semantic && semantic !== document.body) return semantic

        let node = el
        const minW = Math.min(480, window.innerWidth * 0.45)
        const minH = Math.min(320, window.innerHeight * 0.35)
        while (node && node !== document.body) {
          const rect = node.getBoundingClientRect()
          if (rect.width >= minW && rect.height >= minH && rect.width < window.innerWidth * 0.98) {
            return node
          }
          node = node.parentElement
        }
        return null
      }

      function computeActivePanelSnapshot() {
        const owner = activePanelOwner()
        if (!owner || !owner.anchor || !owner.anchor.isConnected) return null

        // 没有 portal 能力或宿主未提供 shell.overlay 时，回退内嵌预览卡
        if (previewOverlayMountedCount <= 0) {
          if (owner.onModeChange) owner.onModeChange(true)
          return null
        }

        const anchorRect = owner.anchor.getBoundingClientRect()
        if (anchorRect.width === 0 || anchorRect.height === 0) return null

        const dialog = findDialogAnchor(owner.anchor) || owner.anchor.parentElement || owner.anchor
        const rect = dialog.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) return null

        const rightCandidate = rect.right + 12
        const leftCandidate = rect.left - PANEL_W - 12
        let chosenLeft = null
        if (rightCandidate + PANEL_W <= window.innerWidth - 8) {
          chosenLeft = rightCandidate
        } else if (leftCandidate >= 8) {
          chosenLeft = leftCandidate
        }

        if (chosenLeft === null) {
          if (owner.onModeChange) owner.onModeChange(true)
          return null
        }

        if (owner.onModeChange) owner.onModeChange(false)
        const top = Math.max(8, rect.top)
        const height = Math.max(240, Math.min(rect.height, window.innerHeight - top - 8))
        const payload = owner.getPayload ? owner.getPayload() : null
        if (!payload) return null
        return { left: chosenLeft, top, height, payload }
      }

      function emitPreviewChange() {
        for (const fn of previewListeners) {
          try { fn() } catch { /* 忽略 */ }
        }
      }

      function pushPanelOwner(entry) {
        const existingIdx = panelStack.findIndex(x => x.token === entry.token)
        if (existingIdx >= 0) panelStack.splice(existingIdx, 1)
        panelStack.push(entry)
        computeActivePanelSnapshot()
        emitPreviewChange()
      }

      function updatePanelOwner(token, getPayload) {
        const hit = panelStack.find(x => x.token === token)
        if (!hit) return
        hit.getPayload = getPayload
        if (activePanelOwner() === hit) {
          computeActivePanelSnapshot()
          emitPreviewChange()
        }
      }

      function popPanelOwner(token) {
        const idx = panelStack.findIndex(x => x.token === token)
        if (idx >= 0) panelStack.splice(idx, 1)
        computeActivePanelSnapshot()
        emitPreviewChange()
      }

      function destroyAllPanels() {
        panelStack.length = 0
        emitPreviewChange()
      }

      function PreviewPortal() {
        const node = h(PreviewOverlay)
        if (ReactDOM && typeof ReactDOM.createPortal === 'function' && document.body) {
          return ReactDOM.createPortal(node, document.body)
        }
        return node
      }

      function PreviewOverlay() {
        const [, setTick] = React.useState(0)

        React.useEffect(() => {
          previewOverlayMountedCount++
          const bump = () => setTick(v => v + 1)
          previewListeners.add(bump)
          window.addEventListener('resize', bump)
          window.addEventListener('dsh-color-text:theme', bump)
          bump()
          return () => {
            previewOverlayMountedCount = Math.max(0, previewOverlayMountedCount - 1)
            previewListeners.delete(bump)
            window.removeEventListener('resize', bump)
            window.removeEventListener('dsh-color-text:theme', bump)
          }
        }, [])

        const snap = computeActivePanelSnapshot()
        if (!snap) return null

        const dark = isDarkTheme()
        const surf = surfaceTokens(dark)
        const { payload } = snap

        const panelStyle = {
          position: 'fixed',
          zIndex: 2147483008,
          left: snap.left + 'px',
          top: snap.top + 'px',
          width: PANEL_W + 'px',
          height: snap.height + 'px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          padding: '14px 16px',
          borderRadius: 'var(--dsw-alias-radius-l2, 10px)',
          border: '1px solid ' + surf.border,
          background: solidSurface(dark),
          color: surf.fg,
          backdropFilter: 'var(--dsw-mask-blur, blur(12px))',
          WebkitBackdropFilter: 'var(--dsw-mask-blur, blur(12px))',
          boxShadow: surf.shadow,
          fontSize: '12.5px',
          lineHeight: 1.6,
          whiteSpace: 'normal',
          pointerEvents: 'auto',
          boxSizing: 'border-box',
        }

        if (payload.kind === 'model') {
          return h('div', { 'data-dsh-ct-panel': '', style: panelStyle },
            h('div', { style: { fontWeight: 600, fontSize: '13px', flex: 'none', marginBottom: '10px' } },
              tr('注入预览', 'Prompt injection preview')),
            h('div', {
              style: {
                flex: '1 1 auto', minHeight: 0, overflowY: 'auto', whiteSpace: 'pre-wrap',
                fontSize: '11.5px', lineHeight: 1.6, paddingRight: '4px',
              },
            }, payload.text || tr('（该组当前没有有效规则或补充说明，不会注入系统提示）', '(No active rules or notes in this group; nothing will be injected)')),
          )
        }

        const validRows = (payload.rows || []).filter(r => r.key.trim())
        const hot = validRows.filter(r => r.brightness > 1.2)

        return h('div', { 'data-dsh-ct-panel': '', style: panelStyle },
          h('div', { style: { display: 'flex', alignItems: 'center', gap: '6px', flex: 'none', marginBottom: '10px' } },
            h('span', { style: { fontWeight: 600, fontSize: '13px' } }, tr('颜色预览', 'Color preview')),
            !dark && state.autoLightContrast !== false
              ? h('span', { style: { fontSize: '11px', opacity: 0.65, marginLeft: 'auto' } },
                  tr('浅色对比度保护已开启', 'Light contrast guard on'))
              : null,
          ),
          h('div', {
            style: {
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              columnGap: '14px',
              rowGap: '6px',
              flex: '1 1 auto',
              minHeight: 0,
              overflowY: 'auto',
              scrollbarWidth: 'thin',
              alignContent: 'start',
              paddingRight: '4px',
            },
          },
            validRows.map(r => {
              const { color, glow } = previewVisualForRow(r)
              return h('div', {
                key: r.id,
                style: { display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 },
              },
                h('span', {
                  style: {
                    fontSize: '17px',
                    color,
                    textShadow: glow || undefined,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  },
                }, r.key.trim()),
                h('span', {
                  style: {
                    fontSize: '11px',
                    fontVariantNumeric: 'tabular-nums',
                    color,
                    textShadow: glow || undefined,
                    flex: 'none',
                  },
                }, Math.round(r.brightness * 100) + '%'),
              )
            }),
          ),
          hot.length > 0
            ? h('div', {
                style: {
                  marginTop: '12px',
                  paddingTop: '10px',
                  borderTop: '1px solid ' + surf.border,
                  fontSize: '11.5px',
                  lineHeight: 1.6,
                  flex: 'none',
                  maxHeight: '34%',
                  overflowY: 'auto',
                },
              },
                '⚠️ ',
                hot.map((r, idx) => {
                  const { color, glow } = previewVisualForRow(r)
                  return h(React.Fragment, { key: r.id },
                    idx > 0 ? '、' : null,
                    h('span', { style: { color, textShadow: glow || undefined } }, r.key.trim()),
                  )
                }),
                tr(' >120%：已改用柔光，颜色本身不再变亮；小字号可能发虚，建议 110–130%', ' >120%: soft glow active; keep around 110–130% for crisp small text'),
              )
            : null,
        )
      }

      const SETTINGS_CSS = '.dsh-ct-warn{display:inline-flex;align-items:center;cursor:help;font-size:14px;line-height:1;margin-left:2px}'

      function AutoGrowTextarea(props) {
        const ref = React.useRef(null)
        const resize = () => {
          const el = ref.current
          if (!el) return
          el.style.height = 'auto'
          el.style.height = Math.max(44, el.scrollHeight) + 'px'
        }
        React.useEffect(resize, [props.value])
        return h('textarea', Object.assign({}, props, {
          ref,
          rows: 2,
          onFocus: e => { resize(); if (props.onFocus) props.onFocus(e) },
          onInput: e => { resize(); if (props.onInput) props.onInput(e) },
          style: Object.assign({}, props.style, { resize: 'none', overflow: 'hidden' }),
        }))
      }

      function SwitchRow({ checked, onChange, label, muted }) {
        return h('div', {
          style: { display: 'flex', alignItems: 'center', gap: '8px', fontSize: '12.5px', opacity: muted ? 0.85 : 1 },
        },
          h('button', {
            type: 'button',
            role: 'switch',
            'aria-checked': Boolean(checked),
            onClick: () => onChange(!checked),
            style: {
              width: '32px', height: '18px', borderRadius: '999px', padding: '2px',
              border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35))',
              background: checked
                ? 'var(--dsw-alias-state-success-primary, #2fb344)'
                : 'var(--dsw-alias-bg-layer-3, rgba(127,127,127,.25))',
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center',
              justifyContent: checked ? 'flex-end' : 'flex-start',
              flex: 'none', transition: 'background .15s ease',
            },
          },
            h('span', {
              style: {
                width: '12px', height: '12px', borderRadius: '50%',
                background: '#ffffff', boxShadow: '0 1px 2px rgba(0,0,0,.25)',
              },
            }),
          ),
          h('span', {
            onClick: () => onChange(!checked),
            style: { cursor: 'pointer', userSelect: 'none' },
          }, label),
        )
      }

      function EditablePercent({ value, onCommit }) {
        const [text, setText] = React.useState(String(Math.round(value * 100)))
        React.useEffect(() => { setText(String(Math.round(value * 100))) }, [value])
        const revert = () => setText(String(Math.round(value * 100)))
        const commit = () => {
          const n = Number(text)
          if (!Number.isFinite(n) || text === '') { revert(); return }
          const clamped = Math.round(clamp(n, 50, 150))
          setText(String(clamped))
          onCommit(clamped / 100)
        }
        return h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '2px' } },
          h('input', {
            value: text,
            inputMode: 'numeric',
            onChange: e => setText(e.target.value.replace(/[^0-9]/g, '').slice(0, 3)),
            onBlur: commit,
            onKeyDown: e => {
              if (e.key === 'Enter') e.currentTarget.blur()
              else if (e.key === 'Escape') { e.stopPropagation(); revert(); e.currentTarget.blur() }
            },
            style: {
              width: '44px', textAlign: 'right', background: 'transparent',
              border: '1px solid var(--dsw-alias-border-l1, rgba(127,127,127,.35))',
              borderRadius: '6px', color: 'inherit', font: 'inherit', fontSize: '12px', padding: '2px 4px',
            },
            'aria-label': tr('亮度百分比', 'Brightness percent'),
          }),
          h('span', { style: { fontSize: '12px', opacity: 0.7 } }, '%'),
        )
      }

      function InlinePreviewCard({ rows, dark }) {
        const surf = surfaceTokens(dark)
        const validRows = rows.filter(r => r.key.trim())
        const hot = validRows.filter(r => r.brightness > 1.2)
        return h('div', {
          style: {
            padding: '12px 14px',
            borderRadius: 'var(--dsw-alias-radius-l2, 10px)',
            border: '1px solid ' + surf.border,
            background: surf.cardBg,
            display: 'flex',
            flexDirection: 'column',
            gap: '8px',
          },
        },
          h('div', { style: { fontWeight: 600, fontSize: '12.5px', opacity: 0.9 } },
            tr('颜色预览（当前窗口较窄，已自动内嵌以防遮挡导航）', 'Color preview (docked inline on narrow window)')),
          h('div', {
            style: {
              display: 'grid',
              gridTemplateColumns: 'repeat(auto-fill, minmax(120px, 1fr))',
              columnGap: '12px',
              rowGap: '6px',
              maxHeight: '180px',
              overflowY: 'auto',
              paddingRight: '4px',
            },
          },
            validRows.map(r => {
              const { color, glow } = previewVisualForRow(r)
              return h('div', {
                key: r.id,
                style: { display: 'flex', alignItems: 'baseline', gap: '6px', minWidth: 0 },
              },
                h('span', {
                  style: {
                    fontSize: '15.5px',
                    color,
                    textShadow: glow || undefined,
                    whiteSpace: 'nowrap',
                    overflow: 'hidden',
                    textOverflow: 'ellipsis',
                  },
                }, r.key.trim()),
                h('span', {
                  style: {
                    fontSize: '11px',
                    fontVariantNumeric: 'tabular-nums',
                    color,
                    textShadow: glow || undefined,
                    flex: 'none',
                  },
                }, Math.round(r.brightness * 100) + '%'),
              )
            }),
          ),
          hot.length > 0
            ? h('div', {
                style: {
                  paddingTop: '8px',
                  borderTop: '1px solid ' + surf.border,
                  fontSize: '11.5px',
                  lineHeight: 1.6,
                },
              },
                '⚠️ ',
                hot.map((r, idx) => {
                  const { color, glow } = previewVisualForRow(r)
                  return h(React.Fragment, { key: r.id },
                    idx > 0 ? '、' : null,
                    h('span', { style: { color, textShadow: glow || undefined } }, r.key.trim()),
                  )
                }),
                tr(' >120%：已改用柔光，建议 110–130%', ' >120%: soft glow active; 110–130% recommended'),
              )
            : null,
        )
      }

      function cloneModelConfigFromGlobal() {
        return {
          enabled: userConfig.enabled !== false,
          ignoreSubagents: userConfig.ignoreSubagents !== false,
          promptLang: userConfig.promptLang === 'en' ? 'en' : 'zh',
          groups: (userConfig.groups || []).map(g => Object.assign({}, g, {
            targets: (g.targets || []).slice(),
            rules: (g.rules || []).map(r => Object.assign({}, r)),
          })),
        }
      }

      function PaletteSettings() {
        const toRows = () => Object.keys(state.palette).map(k => ({
          id: nextRowId(),
          key: k,
          color: state.palette[k].color,
          brightness: state.palette[k].brightness,
        }))

        // 保留已有行的 id，避免 palette 事件触发行重挂载（否则滑条拖拽会被打断）
        const mergeRows = prev => {
          const out = []
          for (const k of Object.keys(state.palette)) {
            const hit = prev.find(r => r.key.trim() === k)
            out.push({
              id: hit ? hit.id : nextRowId(),
              key: k,
              color: state.palette[k].color,
              brightness: state.palette[k].brightness,
            })
          }
          return out
        }

        const [rows, setRows] = React.useState(toRows)
        const [autoLight, setAutoLight] = React.useState(() => state.autoLightContrast !== false)
        const [dark, setDark] = React.useState(isDarkTheme)
        const [draftKey, setDraftKey] = React.useState('')
        const [draftColor, setDraftColor] = React.useState('#74c0fc')
        const [draftBrightness, setDraftBrightness] = React.useState(1)
        const [inlineMode, setInlineMode] = React.useState(false)
        const [importOpen, setImportOpen] = React.useState(false)
        const [importText, setImportText] = React.useState('')
        const [feedback, setFeedback] = React.useState(null)
        const [loadNotes, setLoadNotes] = React.useState(() => loadNotices.slice())
        const [modelCfg, setModelCfg] = React.useState(cloneModelConfigFromGlobal)
        const [promptText, setPromptText] = React.useState(injectedPrompt)
        const [sessionList, setSessionList] = React.useState([])
        const [sessionsLoaded, setSessionsLoaded] = React.useState(false)
        const [pickerFor, setPickerFor] = React.useState(null)
        const [tab, setTab] = React.useState('colors')
        const [pickerQuery, setPickerQuery] = React.useState('')
        const [showArchived, setShowArchived] = React.useState(false)
        const [showUntitled, setShowUntitled] = React.useState(false)
        const [showAllSessions, setShowAllSessions] = React.useState(false)
        const [dirty, setDirty] = React.useState(false)
        const [collapsed, setCollapsed] = React.useState({})
        const [selectedGroupId, setSelectedGroupId] = React.useState('g-default')
        const [colorMenu, setColorMenu] = React.useState(null)
        const [expRich, setExpRich] = React.useState(() => loadExperimental().richMarkers === true)
        const [expLink, setExpLink] = React.useState(() => loadExperimental().linkEmphasis === true)
        const [expMode, setExpMode] = React.useState(() => loadExperimental().richMode === 'dom' ? 'dom' : 'highlight')
        const expPreviewRef = React.useRef(null)
        const [ballEnabled, setBallEnabled] = React.useState(() => loadBallPref().enabled)
        const [ballIcon, setBallIcon] = React.useState(() => loadBallPref().icon)
        const [filterOpen, setFilterOpen] = React.useState(false)

        const rootRef = React.useRef(null)
        const feedbackTimer = React.useRef(0)
        const panelTokenRef = React.useRef(null)
        if (!panelTokenRef.current) panelTokenRef.current = Symbol('dsh-ct-panel-owner')
        const dirtyRef = React.useRef(dirty)
        const draftBaseRev = React.useRef(modelRev)
        const draftEdit = React.useRef(0)
        const savingModel = React.useRef(false)
        dirtyRef.current = dirty

        const surf = surfaceTokens(dark)

        const notify = (msg, isError = false) => {
          if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current)
          setFeedback({ msg, isError })
          feedbackTimer.current = window.setTimeout(() => {
            setFeedback(null)
            feedbackTimer.current = 0
          }, 2200)
        }

        React.useEffect(() => {
          const syncModel = () => {
            setPromptText(injectedPrompt)
            if (dirtyRef.current) return
            draftBaseRev.current = modelRev
            setModelCfg(cloneModelConfigFromGlobal())
          }
          const syncPalette = () => {
            setRows(prev => mergeRows(prev))
            setAutoLight(state.autoLightContrast !== false)
          }
          const syncBall = () => {
            const pref = loadBallPref()
            setBallEnabled(pref.enabled)
            setBallIcon(pref.icon)
          }
          const syncTheme = () => setDark(isDarkTheme())
          window.addEventListener('dsh-color-text:config', syncModel)
          window.addEventListener('dsh-color-text:palette', syncPalette)
          window.addEventListener('dsh-color-text:ball', syncBall)
          const syncExperimental = () => {
            const exp = loadExperimental()
            setExpRich(exp.richMarkers === true)
            setExpLink(exp.linkEmphasis === true)
            setExpMode(exp.richMode === 'dom' ? 'dom' : 'highlight')
          }
          const onConflict = () => notify(tr('配置已在别处修改，本次更改未保存。请核对最新配置后重试。', 'Configuration changed elsewhere. Review the latest configuration before retrying.'), true)
          const onSaveError = () => notify(tr('调色板未同步到 Host', 'Palette changes could not be saved to the host'), true)
          window.addEventListener('dsh-color-text:save-error', onSaveError)
          window.addEventListener('dsh-color-text:experimental', syncExperimental)
          window.addEventListener('dsh-color-text:conflict', onConflict)
          window.addEventListener('dsh-color-text:theme', syncTheme)
          return () => {
            window.removeEventListener('dsh-color-text:experimental', syncExperimental)
            window.removeEventListener('dsh-color-text:conflict', onConflict)
            window.removeEventListener('dsh-color-text:save-error', onSaveError)
            window.removeEventListener('dsh-color-text:config', syncModel)
            window.removeEventListener('dsh-color-text:palette', syncPalette)
            window.removeEventListener('dsh-color-text:ball', syncBall)
            window.removeEventListener('dsh-color-text:theme', syncTheme)
          }
        }, [])

        React.useEffect(() => {
          if (!pickerFor) return undefined
          const onKey = e => {
            if (e.key === 'Escape') {
              e.preventDefault()
              if (e.stopImmediatePropagation) e.stopImmediatePropagation()
              else e.stopPropagation()
              setPickerFor(null)
            }
          }
          document.addEventListener('keydown', onKey, true)
          return () => document.removeEventListener('keydown', onKey, true)
        }, [pickerFor])

        React.useEffect(() => {
          if (!colorMenu) return undefined
          const onDown = e => {
            const el = e.target
            if (el && el.closest && el.closest('[data-dsh-ct-colormenu]')) return
            setColorMenu(null)
          }
          const onKey = e => {
            if (e.key === 'Escape') {
              e.preventDefault()
              if (e.stopImmediatePropagation) e.stopImmediatePropagation()
              else e.stopPropagation()
              setColorMenu(null)
            }
          }
          document.addEventListener('pointerdown', onDown, true)
          document.addEventListener('keydown', onKey, true)
          return () => {
            document.removeEventListener('pointerdown', onDown, true)
            document.removeEventListener('keydown', onKey, true)
          }
        }, [colorMenu])

        const patchModel = next => {
          draftEdit.current++
          setModelCfg(next)
          dirtyRef.current = true
          setDirty(true)
        }

        const saveModel = () => {
          if (savingModel.current) return
          if (draftBaseRev.current !== modelRev) {
            notify(tr('规则组已在别处修改。草稿已保留，可取消编辑后载入最新配置。', 'Rule groups changed elsewhere. The draft was kept; discard it to load the latest configuration.'), true)
            return
          }
          const edit = draftEdit.current
          const groups = (modelCfg.groups || []).slice(0, MAX_GROUPS).map(g => ({
            id: g.id,
            name: (g.name || '').replace(/[\r\n]+/g, ' ').trim().slice(0, 40) || '规则组',
            targets: (g.targets || []).slice(0, MAX_TARGETS),
            rules: (g.rules || []).filter(r => (r.when || '').trim() && r.color).slice(0, MAX_RULES).map(r => ({
              when: r.when.replace(/[\r\n]+/g, ' ').trim().slice(0, 60),
              color: r.color,
            })),
            customPrompt: (g.customPrompt || '').slice(0, 2000),
          }))
          savingModel.current = true
          pushModelToHost({
            enabled: modelCfg.enabled !== false,
            ignoreSubagents: modelCfg.ignoreSubagents !== false,
            promptLang: modelCfg.promptLang === 'en' ? 'en' : 'zh',
            groups,
          }, draftBaseRev.current).then(data => {
            if (data && data.ok) {
              if (draftEdit.current === edit) {
                dirtyRef.current = false
                setDirty(false)
                draftBaseRev.current = modelRev
                setModelCfg(cloneModelConfigFromGlobal())
              } else if (Number.isSafeInteger(data.config?.rev)) {
                draftBaseRev.current = data.config.rev
              }
              if (typeof data.prompt === 'string') setPromptText(data.prompt)
              notify(tr('✓ 已保存规则组', '✓ Rule groups saved'))
            } else if (data && data.conflict) {
              notify(tr('规则组已在别处修改。草稿已保留，可取消编辑后载入最新配置。', 'Rule groups changed elsewhere. The draft was kept; discard it to load the latest configuration.'), true)
            } else {
              notify(tr('✗ 未能写入 Host 配置（路由不可用）', '✗ Failed to save host config'), true)
            }
          }).finally(() => { savingModel.current = false })
        }

        const cancelModel = () => {
          if (savingModel.current) return
          draftEdit.current++
          draftBaseRev.current = modelRev
          dirtyRef.current = false
          setDirty(false)
          setModelCfg(cloneModelConfigFromGlobal())
        }

        const sessionsRequestRef = React.useRef(0)
        const loadSessions = (force, includeAll) => {
          const all = includeAll === undefined ? showAllSessions : includeAll
          if (sessionsLoaded && !force && !all) return Promise.resolve(false)
          const requestId = ++sessionsRequestRef.current
          return fetch(HOST_SESSIONS_URL + (all ? '?all=1' : ''), {
            cache: 'no-store',
            headers: HOST_HEADERS,
          })
            .then(r => r.ok ? r.json() : null)
            .then(data => {
              if (requestId !== sessionsRequestRef.current) return false
              if (data && Array.isArray(data.sessions)) {
                setSessionList(data.sessions)
                setSessionsLoaded(true)
                return true
              }
              return false
            })
            .catch(() => false)
        }

        React.useEffect(() => { loadSessions(false) }, [])

        React.useEffect(() => { fetchHostConfig() }, [])

        React.useEffect(() => {
          const el = expPreviewRef.current
          if (el) {
            richPreviewRoots.add(el)
            el.setAttribute('data-dsh-ct-preview-root', '1')
          }
          if (!expRich) return
          if (expMode === 'dom') {
            const cfg = loadExperimental()
            const blocks = el ? Array.from(el.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote')) : []
            if (localStorage.getItem('dsh-color-text:debug') === '1') console.info('[dsh-color-text] dom 模式预览：rich=' + cfg.richMarkers + ' mode=' + cfg.richMode + ' blocks=' + blocks.length + ' withMark=' + blocks.filter(b => b.textContent.includes('[[')).length)
            if (el) blocks.forEach(b => processRichBlockDom(b))
            if (localStorage.getItem('dsh-color-text:debug') === '1') console.info('[dsh-color-text] dom 模式包裹结果：wraps=' + (el ? el.querySelectorAll('span[data-dsh-rich="1"]').length : -1))
            if (expLink && el) applyLinkEmphasisDomRoot(el)
          } else {
            scheduleRichRebuild(0)
          }
          return () => {
            if (el) { richPreviewRoots.delete(el); el.removeAttribute('data-dsh-ct-preview-root') }
          }
        }, [expRich, expLink, expMode, tab])

        const relTime = ms => {
          if (!ms) return tr('未知', 'unknown')
          const diff = Date.now() - ms
          if (diff < 0) return tr('刚刚', 'just now')
          const minutes = Math.floor(diff / 60000)
          if (minutes < 1) return tr('刚刚', 'just now')
          if (minutes < 60) return minutes + tr(' 分钟', 'm')
          const hours = Math.floor(minutes / 60)
          if (hours < 24) return hours + tr(' 小时', 'h')
          return Math.floor(hours / 24) + tr(' 天', 'd')
        }

        const sessionTitleOf = id => {
          const hit = sessionList.find(s => s.id === id)
          return hit && hit.title ? hit.title : id.replace(/^session-/, '').slice(0, 8)
        }

        const selectedGroup = modelCfg.groups.find(g => g.id === selectedGroupId)
          || modelCfg.groups.find(g => g.id === 'g-default')
          || modelCfg.groups[0]

        const getMyPreviewPayload = () => {
          if (tab === 'model') {
            return {
              kind: 'model',
              text: buildLocalGroupPrompt(
                { enabled: modelCfg.enabled !== false, promptLang: modelCfg.promptLang },
                selectedGroup,
                state.palette,
              ),
            }
          }
          return { kind: 'palette', rows }
        }

        React.useEffect(() => {
          const token = panelTokenRef.current
          let ro = null
          const raf = requestAnimationFrame(() => {
            pushPanelOwner({
              token,
              anchor: rootRef.current,
              onModeChange: setInlineMode,
              getPayload: getMyPreviewPayload,
            })
            if (typeof ResizeObserver === 'function' && rootRef.current) {
              ro = new ResizeObserver(() => {
                computeActivePanelSnapshot()
                emitPreviewChange()
              })
              ro.observe(rootRef.current)
              const dlg = findDialogAnchor(rootRef.current)
              if (dlg) ro.observe(dlg)
            }
          })
          return () => {
            cancelAnimationFrame(raf)
            if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current)
            if (ro) ro.disconnect()
            popPanelOwner(token)
          }
        }, [])

        React.useEffect(() => {
          updatePanelOwner(panelTokenRef.current, getMyPreviewPayload)
        }, [tab, rows, autoLight, dark, modelCfg, selectedGroupId])

        const keyCounts = Object.create(null)
        for (const r of rows) {
          const k = r.key.trim()
          if (k) keyCounts[k] = (keyCounts[k] || 0) + 1
        }

        const syncPaletteFromRows = nextRows => {
          setRows(nextRows)
          const seen = new Set()
          const invalid = []
          const duplicated = []
          for (const r of nextRows) {
            const key = r.key.trim()
            if (!key) { invalid.push(tr('（空名称）', '(empty)')); continue }
            if (!isValidColorName(key)) { invalid.push(key); continue }
            if (seen.has(key)) { duplicated.push(key); continue }
            seen.add(key)
          }
          if (invalid.length > 0 || duplicated.length > 0) {
            const parts = []
            if (invalid.length) parts.push(tr('名称不合法：', 'Invalid: ') + invalid.join('、'))
            if (duplicated.length) parts.push(tr('名称重复：', 'Duplicate: ') + duplicated.join('、'))
            notify('✗ ' + parts.join('；'), true)
            return false
          }
          const palette = createEmptyPalette()
          for (const r of nextRows.slice(0, MAX_PALETTE)) {
            const key = r.key.trim()
            if (key) palette[key] = { color: r.color, brightness: r.brightness }
          }
          state.palette = palette
          saveState()
          refreshAllColors()
          pushPaletteToHost()
          try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
          return true
        }

        const update = (id, field, value) => {
          syncPaletteFromRows(rows.map(r => (r.id === id ? Object.assign({}, r, { [field]: value }) : r)))
        }

        const add = () => {
          if (rows.length >= MAX_PALETTE) {
            notify(tr('最多支持 ' + MAX_PALETTE + ' 种颜色', 'Up to ' + MAX_PALETTE + ' colors supported'), true)
            return
          }
          const key = draftKey.trim()
          if (!key) {
            notify(tr('请输入新颜色名称', 'Enter a color name'), true)
            return
          }
          if (!isValidColorName(key)) {
            notify(tr('名称限 1–16 位中英文、数字、下划线或连字符（不含 # : [ ]）', 'Use 1–16 letters, digits, CJK, _ or -'), true)
            return
          }
          if (rows.some(r => r.key.trim() === key)) {
            notify(tr('颜色名「' + key + '」已存在', 'Color "' + key + '" already exists'), true)
            return
          }
          const saved = syncPaletteFromRows(rows.concat([{ id: nextRowId(), key, color: draftColor, brightness: draftBrightness }]))
          if (saved) {
            setDraftKey('')
            notify(tr('✓ 已添加颜色「' + key + '」', '✓ Added "' + key + '"'))
          }
        }

        const resetColors = () => {
          const palette = createEmptyPalette()
          for (const [k, v, b] of DEFAULTS) {
            const kept = hasOwn(state.palette, k) ? state.palette[k] : null
            palette[k] = { color: v, brightness: kept ? kept.brightness : (b ?? 1) }
          }
          state.palette = palette
          saveState()
          refreshAllColors()
          pushPaletteToHost()
          setRows(prev => mergeRows(prev))
          try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
          notify(tr('✓ 已恢复默认 ' + DEFAULTS.length + ' 色（同名亮度已保留）', '✓ Restored default palette'))
        }

        const resetBrightness = () => {
          const palette = createEmptyPalette()
          for (const k of Object.keys(state.palette)) {
            palette[k] = { color: state.palette[k].color, brightness: 1 }
          }
          state.palette = palette
          saveState()
          refreshAllColors()
          pushPaletteToHost()
          setRows(prev => mergeRows(prev))
          setDraftBrightness(1)
          try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
          notify(tr('✓ 已将全部颜色亮度重置为 100%', '✓ Reset all brightness to 100%'))
        }

        const exportConfig = () => {
          const plain = {}
          for (const k of Object.keys(state.palette)) plain[k] = state.palette[k]
          const json = JSON.stringify({
            v: 3,
            autoLightContrast: state.autoLightContrast !== false,
            palette: plain,
          }, null, 2)
          const showManualExport = () => {
            setImportOpen(true)
            setImportText(json)
            notify(tr('已在下方文本框展示导出 JSON，可全选复制', 'Export JSON shown below for manual copy'), true)
          }
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(json).then(
              () => notify(tr('✓ 配置 JSON 已复制到剪贴板', '✓ Exported JSON copied to clipboard')),
              showManualExport,
            )
          } else {
            showManualExport()
          }
        }

        const applyImportJson = raw => {
          if (!raw || !raw.trim()) {
            notify(tr('请先粘贴要导入的 JSON 内容', 'Paste JSON content first'), true)
            return
          }
          try {
            const data = JSON.parse(raw)
            const pal = data && typeof data === 'object' && !Array.isArray(data) && data.palette
              ? data.palette
              : data
            if (!pal || typeof pal !== 'object' || Array.isArray(pal)) {
              notify(tr('JSON 结构无效：缺少颜色表对象', 'Invalid JSON: missing palette object'), true)
              return
            }
            const palette = createEmptyPalette()
            let count = 0
            for (const rawKey of Object.keys(pal)) {
              if (count >= MAX_PALETTE) break
              const k = rawKey.trim()
              if (!isValidColorName(k)) continue
              const entry = normalizeEntry(pal[rawKey], 1)
              if (entry) {
                palette[k] = entry
                count++
              }
            }
            if (count === 0) {
              notify(tr('未找到任何合法的颜色条目（需有效名称与 #rgb/#rrggbb 色值）', 'No valid color entries found'), true)
              return
            }
            if (data && typeof data.autoLightContrast === 'boolean') {
              state.autoLightContrast = data.autoLightContrast
              setAutoLight(data.autoLightContrast)
            }
            state.palette = palette
            saveState()
            refreshAllColors()
            pushPaletteToHost()
            setRows(prev => mergeRows(prev))
            try { window.dispatchEvent(new Event('dsh-color-text:palette')) } catch { /* 忽略 */ }
            setImportOpen(false)
            setImportText('')
            notify(tr('✓ 成功导入 ' + count + ' 条颜色配置', '✓ Imported ' + count + ' colors'))
          } catch {
            notify(tr('JSON 解析失败，请检查括号与引号是否完整', 'Invalid JSON syntax'), true)
          }
        }

        const pasteFromClipboard = () => {
          if (navigator.clipboard && navigator.clipboard.readText) {
            navigator.clipboard.readText().then(
              txt => {
                if (txt && txt.trim()) setImportText(txt)
                else notify(tr('剪贴板为空，请直接 Ctrl+V 粘贴到输入框', 'Clipboard is empty; press Ctrl+V in textarea'), true)
              },
              () => notify(tr('无法直接读取剪贴板，请在输入框内按 Ctrl+V 粘贴', 'Press Ctrl+V in textarea to paste'), true),
            )
          } else {
            notify(tr('请在输入框内按 Ctrl+V 粘贴', 'Press Ctrl+V in textarea to paste'), true)
          }
        }

        // 去重颜色名列表，避免临时输入重复名时触发 React duplicate key 警告
        const colorNames = Array.from(new Set(rows.map(r => r.key.trim()).filter(k => isValidColorName(k))))
        const colorHex = createEmptyPalette()
        for (const r of rows) {
          const k = r.key.trim()
          if (k && !hasOwn(colorHex, k)) colorHex[k] = r.color
        }

        const applyPreset = preset => {
          if (!selectedGroup) return
          if (colorNames.length === 0) {
            notify(tr('请先在「颜色」页至少保留一个颜色', 'Add at least one color first'), true)
            return
          }
          const mappedRules = preset.rules.map((item, idx) => ({
            when: item.when,
            color: hasOwn(colorHex, item.preferredColor)
              ? item.preferredColor
              : colorNames[idx % colorNames.length],
          }))
          patchModel(Object.assign({}, modelCfg, {
            enabled: true,
            promptLang: preset.promptLang,
            groups: modelCfg.groups.map(g => g.id === selectedGroup.id
              ? Object.assign({}, g, { rules: mappedRules, customPrompt: preset.customPrompt })
              : g),
          }))
          notify(tr(
            '✓ 已填入模板「' + preset.labelZh + '」，点击保存生效',
            '✓ Applied "' + preset.labelEn + '" to current group — click Save',
          ))
        }

        const rowStyle = { display: 'flex', alignItems: 'center', gap: '8px', padding: '4px 0' }
        const inputStyle = {
          background: 'transparent',
          border: '1px solid ' + surf.border,
          borderRadius: '6px',
          color: 'inherit',
          padding: '4px 8px',
          font: 'inherit',
        }

        const draftPreview = previewVisualForRow({ color: draftColor, brightness: draftBrightness })

        const noticeBanner = loadNotes.length > 0
          ? h('div', {
              style: {
                display: 'flex', alignItems: 'flex-start', gap: '8px',
                padding: '8px 10px', borderRadius: '8px', fontSize: '12px', lineHeight: 1.6,
                border: '1px solid rgba(255,196,0,.45)', background: 'rgba(255,196,0,.10)',
              },
            },
              h('div', { style: { flex: '1 1 auto' } }, loadNotes.join('；')),
              h('button', {
                type: 'button',
                onClick: () => { loadNotices.length = 0; setLoadNotes([]) },
                style: { background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.7 },
                'aria-label': tr('关闭提示', 'Dismiss'),
              }, '×'),
            )
          : null

        const updateGroup = (id, patch) => {
          setSelectedGroupId(id)
          patchModel(Object.assign({}, modelCfg, {
            groups: modelCfg.groups.map(g => g.id === id ? Object.assign({}, g, patch) : g),
          }))
        }

        const addGroup = () => {
          if (modelCfg.groups.length >= MAX_GROUPS) {
            notify(tr('最多支持 ' + MAX_GROUPS + ' 个规则组', 'Up to ' + MAX_GROUPS + ' rule groups'), true)
            return
          }
          const id = 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5)
          setSelectedGroupId(id)
          patchModel(Object.assign({}, modelCfg, {
            groups: modelCfg.groups.concat([{ id, name: tr('新规则组', 'New group'), targets: [], rules: [], customPrompt: '' }]),
          }))
        }

        const toggleTarget = (groupId, target) => {
          const targetGroup = modelCfg.groups.find(g => g.id === groupId)
          if (targetGroup && !targetGroup.targets.includes(target) && targetGroup.targets.length >= MAX_TARGETS) {
            notify(tr('单个规则组最多绑定 ' + MAX_TARGETS + ' 个会话', 'Up to ' + MAX_TARGETS + ' sessions per group'), true)
            return
          }
          const groups = modelCfg.groups.map(g => {
            if (g.id !== groupId) {
              if (target === 'default') return Object.assign({}, g, { targets: g.targets.filter(t => t !== 'default') })
              return g
            }
            const has = g.targets.includes(target)
            return Object.assign({}, g, { targets: has ? g.targets.filter(t => t !== target) : g.targets.concat([target]) })
          })
          patchModel(Object.assign({}, modelCfg, { groups }))
        }

        const renderGroup = group => {
          const isDefaultGroup = group.id === 'g-default'
          const selected = selectedGroup && selectedGroup.id === group.id
          const isCollapsed = Boolean(collapsed[group.id])
          const visibleRules = group.rules
          const visibleTargets = group.targets
          return h('div', {
            key: group.id,
            style: {
              display: 'grid', gap: '8px', padding: '10px 12px', borderRadius: '8px',
              border: selected ? '1px solid rgba(59,130,246,.65)' : '1px solid ' + surf.border,
              background: selected ? surf.cardBg : 'transparent',
            },
            onClick: () => setSelectedGroupId(group.id),
          },
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
              h('button', {
                type: 'button',
                onClick: e => {
                  e.stopPropagation()
                  setCollapsed(Object.assign({}, collapsed, { [group.id]: !isCollapsed }))
                },
                style: { background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', padding: 0, opacity: 0.7 },
                'aria-label': isCollapsed ? tr('展开', 'Expand') : tr('折叠', 'Collapse'),
              }, isCollapsed ? '▸' : '▾'),
              h('input', {
                value: group.name,
                maxLength: 40,
                onChange: e => updateGroup(group.id, { name: e.target.value }),
                style: Object.assign({}, inputStyle, { flex: '1 1 auto', fontWeight: 600 }),
                'aria-label': tr('规则组名称', 'Group name'),
              }),
              isDefaultGroup
                ? null
                : h('button', {
                    type: 'button',
                    onClick: e => {
                      e.stopPropagation()
                      patchModel(Object.assign({}, modelCfg, { groups: modelCfg.groups.filter(g => g.id !== group.id) }))
                    },
                    style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.75 }),
                  }, tr('删除组', 'Delete')),
            ),
            isCollapsed
              ? h('div', { style: { fontSize: '12px', opacity: 0.55 } },
                  group.rules.length + tr(' 条规则 · ', ' rules · ') + group.targets.length + (isDefaultGroup ? tr(' 个排除会话', ' excluded') : tr(' 个启用会话', ' active sessions')))
              : h('div', { style: { display: 'grid', gap: '8px' } },
                  h('div', { style: { fontSize: '12px', opacity: 0.75 } },
                    isDefaultGroup
                      ? tr('对哪些会话不启用（默认组默认对所有未拉黑会话生效）', 'Excluded sessions (Default group applies to all other sessions)')
                      : tr('选择会话启用', 'Enabled sessions')),
                  h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap', alignItems: 'center' } },
                    group.targets.length === 0
                      ? h('span', { style: { fontSize: '12px', opacity: 0.55 } },
                          isDefaultGroup
                            ? tr('（未排除任何会话，对所有会话生效）', '(No exclusions; applies to all sessions)')
                            : tr('（未选择会话，暂不注入）', '(No sessions selected yet)'))
                      : h('div', { style: { display: 'grid', gap: '3px', width: '100%' } },
                          visibleTargets.map(target => {
                            const hit = sessionList.find(item => item.id === target)
                            const label = hit && hit.title ? hit.title : sessionTitleOf(target)
                            return h('div', {
                              key: target,
                              style: {
                                display: 'flex', alignItems: 'center', gap: '8px',
                                padding: '3px 8px', borderRadius: '6px', fontSize: '12.5px',
                                background: 'var(--dsw-alias-interactive-bg-hover, rgba(127,127,127,.10))',
                              },
                            },
                              h('span', { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, label),
                              h('span', { style: { opacity: 0.55, flex: 'none', fontSize: '11.5px' } }, relTime(hit ? hit.updatedAt : 0)),
                              h('button', {
                                type: 'button',
                                onClick: () => toggleTarget(group.id, target),
                                style: { background: 'transparent', border: 'none', color: 'inherit', cursor: 'pointer', opacity: 0.6, padding: 0, flex: 'none' },
                                'aria-label': tr('移除', 'Remove'),
                              }, '×'),
                            )
                          })),
                    h('button', {
                      type: 'button',
                      onClick: () => { setPickerQuery(''); setPickerFor(group.id); loadSessions(true) },
                      style: Object.assign({}, inputStyle, { cursor: 'pointer' }),
                    }, tr('+ 选择会话', '+ Select sessions')),
                  ),
                  h('div', { style: { display: 'grid', gap: '6px' } },
                    visibleRules.map((rule, index) => {
                      const hasDefinedColor = rule.color && hasOwn(colorHex, rule.color)
                      const chipColor = hasDefinedColor ? adaptColorForTheme(colorHex[rule.color]) : 'transparent'
                      return h('div', {
                        key: 'rule-' + index,
                        style: { display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' },
                      },
                        h('span', { style: { fontSize: '12px', opacity: 0.8 } }, tr('表示', 'When')),
                        h('input', {
                          value: rule.when,
                          maxLength: 60,
                          placeholder: tr('强调 / 合格 / 风险', 'Warning / Passed / Key point'),
                          onChange: e => updateGroup(group.id, { rules: group.rules.map((r, i) => i === index ? Object.assign({}, r, { when: e.target.value }) : r) }),
                          style: Object.assign({}, inputStyle, { width: '164px' }),
                        }),
                        h('span', { style: { fontSize: '12px', opacity: 0.8 } }, tr('时使用', 'use')),
                        h('div', { 'data-dsh-ct-colormenu': '', style: { position: 'relative' }, onClick: e => e.stopPropagation() },
                          h('button', {
                            type: 'button',
                            onClick: () => setColorMenu(
                              colorMenu && colorMenu.group === group.id && colorMenu.index === index
                                ? null
                                : { group: group.id, index },
                            ),
                            title: rule.color && !hasDefinedColor ? tr('该颜色名当前不在颜色表中，注入时将自动跳过', 'Color missing from palette; rule will be skipped') : undefined,
                            style: Object.assign({}, inputStyle, {
                              width: '112px', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: '5px',
                              borderColor: rule.color && !hasDefinedColor ? 'rgba(245,159,0,.65)' : surf.border,
                            }),
                          },
                            h('span', {
                              style: {
                                width: '11px', height: '11px', borderRadius: '3px', flex: 'none',
                                background: chipColor,
                                border: hasDefinedColor ? '1px solid rgba(127,127,127,.25)' : '1px dashed rgba(127,127,127,.6)',
                              },
                            }),
                            h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                              rule.color ? (hasDefinedColor ? rule.color : rule.color + tr(' (缺失)', ' (missing)')) : tr('选择颜色', 'Pick color')),
                          ),
                          colorMenu && colorMenu.group === group.id && colorMenu.index === index
                            ? h('div', {
                                style: {
                                  position: 'absolute', zIndex: 30, top: '100%', left: 0, marginTop: '4px',
                                  maxHeight: '200px', overflowY: 'auto', minWidth: '132px', padding: '4px',
                                  background: solidSurface(dark), color: surf.fg,
                                  border: '1px solid ' + surf.border,
                                  borderRadius: '6px', boxShadow: surf.shadow,
                                },
                              },
                                colorNames.length === 0
                                  ? h('div', { style: { fontSize: '12px', opacity: 0.6, padding: '4px 6px' } }, tr('（先添加颜色）', '(Add colors first)'))
                                  : colorNames.map(cName => h('button', {
                                      key: cName,
                                      type: 'button',
                                      onClick: () => {
                                        updateGroup(group.id, { rules: group.rules.map((r, i) => i === index ? Object.assign({}, r, { color: cName }) : r) })
                                        setColorMenu(null)
                                      },
                                      style: {
                                        display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
                                        padding: '4px 6px', borderRadius: '4px', background: 'transparent',
                                        border: 'none', color: 'inherit', cursor: 'pointer', fontSize: '12px', textAlign: 'left',
                                      },
                                    },
                                      h('span', {
                                        style: {
                                          width: '12px', height: '12px', borderRadius: '3px', flex: 'none',
                                          background: adaptColorForTheme(colorHex[cName] || cName),
                                          border: '1px solid rgba(127,127,127,.25)',
                                        },
                                      }),
                                      cName,
                                    )),
                              )
                            : null,
                        ),
                        h('button', {
                          type: 'button',
                          onClick: () => updateGroup(group.id, { rules: group.rules.filter((_, i) => i !== index) }),
                          style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.8 }),
                        }, '✕'),
                      )
                    }),
                    h('button', {
                      type: 'button',
                      onClick: () => {
                        if (group.rules.length >= MAX_RULES) {
                          notify(tr('单个规则组最多添加 ' + MAX_RULES + ' 条规则', 'Up to ' + MAX_RULES + ' rules per group'), true)
                          return
                        }
                        updateGroup(group.id, { rules: group.rules.concat([{ when: '', color: colorNames[0] || '' }]) })
                      },
                      style: Object.assign({}, inputStyle, { cursor: 'pointer', justifySelf: 'start' }),
                    }, tr('+ 添加规则', '+ Add rule')),
                  ),
                  h(AutoGrowTextarea, {
                    maxLength: 2000,
                    placeholder: tr('这个组的补充提示（可选，最多 2000 字）', 'Optional notes for this group (up to 2000 chars)'),
                    value: group.customPrompt,
                    onChange: e => updateGroup(group.id, { customPrompt: e.target.value }),
                    style: Object.assign({}, inputStyle, { width: '100%', boxSizing: 'border-box', fontFamily: 'inherit', fontSize: '12.5px', lineHeight: 1.55 }),
                  }),
                  dirty && selected
                    ? h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } },
                        h('button', {
                          type: 'button',
                          onClick: cancelModel,
                          style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.85 }),
                        }, tr('取消', 'Cancel')),
                        h('button', {
                          type: 'button',
                          onClick: saveModel,
                          style: Object.assign({}, inputStyle, { cursor: 'pointer', fontWeight: 600 }),
                        }, tr('保存', 'Save')),
                      )
                    : null,
                ),
          )
        }

        const visibleSessions = sessionList.filter(item => {
          if (item.indexed === false && !showAllSessions) return false
          if (item.archived && !showArchived) return false
          if (!item.title && !showUntitled) return false
          return true
        })

        const filteredSessions = visibleSessions.filter(item => {
          if (!pickerQuery.trim()) return true
          const q = pickerQuery.trim().toLowerCase()
          return (item.title || '').toLowerCase().includes(q) || item.id.toLowerCase().includes(q)
        })

        const renderPicker = () => {
          const group = modelCfg.groups.find(g => g.id === pickerFor)
          if (!group) return null
          return h('div', {
            style: {
              position: 'fixed', inset: 0, zIndex: 2147483010,
              background: 'var(--dsw-alias-bg-mask-1, rgba(0,0,0,.42))',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
            },
            onClick: () => setPickerFor(null),
          },
            h('div', {
              onClick: e => e.stopPropagation(),
              style: {
                width: 'min(560px, 92vw)', maxHeight: '70vh', display: 'flex', flexDirection: 'column',
                gap: '10px', padding: '16px', borderRadius: '10px',
                background: solidSurface(dark),
                color: surf.fg,
                border: '1px solid ' + surf.border,
                boxShadow: surf.shadow,
              },
            },
              h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                h('div', { style: { fontWeight: 600, fontSize: '13px' } }, tr('选择会话（' + group.name + '）', 'Select sessions (' + group.name + ')')),
                h('button', {
                  type: 'button',
                  onClick: () => {
                    loadSessions(true).then(ok => {
                      notify(ok ? tr('✓ 已刷新会话列表', '✓ Sessions refreshed') : tr('✗ 刷新失败', '✗ Refresh failed'), !ok)
                    })
                  },
                  style: Object.assign({}, inputStyle, { marginLeft: 'auto', cursor: 'pointer', opacity: 0.85 }),
                }, tr('刷新', 'Refresh')),
                h('button', {
                  type: 'button',
                  onClick: () => setFilterOpen(v => !v),
                  style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: filterOpen ? 1 : 0.85 }),
                }, tr('筛选', 'Filter')),
                h('button', {
                  type: 'button',
                  onClick: () => setPickerFor(null),
                  style: Object.assign({}, inputStyle, { cursor: 'pointer' }),
                }, tr('完成', 'Done')),
              ),
              filterOpen
                ? h('div', {
                    style: {
                      display: 'grid', gap: '4px', padding: '8px 10px', borderRadius: '8px',
                      border: '1px solid ' + surf.border, fontSize: '12.5px',
                    },
                  },
                    h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer' } },
                      h('input', {
                        type: 'checkbox',
                        checked: showArchived,
                        onChange: e => setShowArchived(e.target.checked),
                      }),
                      tr('显示已归档会话', 'Show archived sessions'),
                    ),
                    h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer' } },
                      h('input', {
                        type: 'checkbox',
                        checked: showUntitled,
                        onChange: e => setShowUntitled(e.target.checked),
                      }),
                      tr('显示无标题会话', 'Show untitled sessions'),
                    ),
                    h('label', { style: { display: 'flex', gap: '6px', alignItems: 'center', cursor: 'pointer' } },
                      h('input', {
                        type: 'checkbox',
                        checked: showAllSessions,
                        onChange: e => {
                          setShowAllSessions(e.target.checked)
                          loadSessions(true, e.target.checked)
                        },
                      }),
                      tr('显示全部（含未出现在侧栏的会话）', 'Show all logs on disk'),
                    ),
                  )
                : null,
              h('input', {
                autoFocus: true,
                placeholder: tr('搜索标题或会话 ID…', 'Search by title or session ID…'),
                value: pickerQuery,
                onChange: e => setPickerQuery(e.target.value),
                style: Object.assign({}, inputStyle, { width: '100%', boxSizing: 'border-box' }),
              }),
              h('div', { style: { flex: '1 1 auto', overflowY: 'auto', display: 'grid', gap: '2px', minHeight: '120px' } },
                filteredSessions.length === 0
                  ? h('div', { style: { fontSize: '12px', opacity: 0.6, padding: '8px' } }, tr('没有匹配的会话', 'No matching sessions'))
                  : filteredSessions.map(item => {
                      const checked = group.targets.includes(item.id)
                      return h('label', {
                        key: item.id,
                        style: {
                          display: 'flex', alignItems: 'center', gap: '8px', padding: '6px 8px',
                          borderRadius: '6px', cursor: 'pointer', fontSize: '12.5px',
                          background: checked ? 'var(--dsw-alias-interactive-bg-active, rgba(127,127,127,.16))' : 'transparent',
                        },
                      },
                        h('input', {
                          type: 'checkbox',
                          checked,
                          onChange: () => toggleTarget(group.id, item.id),
                        }),
                        h('span', { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } },
                          item.title || tr('（无标题）', '(Untitled)')),
                        h('span', { style: { opacity: 0.55, flex: 'none' } }, relTime(item.updatedAt)),
                      )
                    }),
              ),
              h('div', { style: { fontSize: '11px', opacity: 0.55 } },
                !sessionsLoaded
                  ? tr('正在加载会话…', 'Loading sessions…')
                  : (filteredSessions.length === sessionList.length
                      ? tr('共 ' + sessionList.length + ' 个会话', sessionList.length + ' sessions')
                      : tr('显示 ' + filteredSessions.length + ' 个（共 ' + sessionList.length + ' 个）', 'Showing ' + filteredSessions.length + ' of ' + sessionList.length))),
            ),
          )
        }

        const localPreview = tab === 'model'
          ? buildLocalGroupPrompt({ enabled: modelCfg.enabled !== false, promptLang: modelCfg.promptLang }, selectedGroup, state.palette)
          : ''

        return h('div', { ref: rootRef, style: { display: 'grid', gap: '14px', maxWidth: '640px', position: 'relative' } },
          feedback
            ? h('div', {
                role: 'status',
                style: {
                  position: 'sticky', top: '4px', justifySelf: 'center',
                  zIndex: 40, whiteSpace: 'nowrap',
                  fontSize: '12.5px', padding: '6px 12px', borderRadius: '8px',
                  background: surf.toastBg, color: surf.toastFg,
                  boxShadow: surf.shadow,
                  border: feedback.isError ? '1px solid rgba(255,107,107,.65)' : '1px solid rgba(47,179,68,.55)',
                },
              }, feedback.msg)
            : null,
          noticeBanner,
          h('style', null, SETTINGS_CSS),
          h('div', { style: { display: 'flex', gap: '6px', borderBottom: '1px solid ' + surf.border, paddingBottom: '8px' } },
            h('button', {
              type: 'button',
              onClick: () => setTab('colors'),
              style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: tab === 'colors' ? 1 : 0.6, fontWeight: tab === 'colors' ? 600 : 400 }),
            }, tr('颜色', 'Colors')),
            h('button', {
              type: 'button',
              onClick: () => setTab('model'),
              style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: tab === 'model' ? 1 : 0.6, fontWeight: tab === 'model' ? 600 : 400 }),
            }, tr('模型使用', 'Model rules') + (dirty ? ' ●' : '')),
            h('button', {
              type: 'button',
              onClick: () => setTab('experimental'),
              style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: tab === 'experimental' ? 1 : 0.6, fontWeight: tab === 'experimental' ? 600 : 400 }),
            }, tr('实验性选项', 'Experimental')),
          ),
          h('div', { style: { display: tab === 'colors' ? 'grid' : 'none', gap: '14px' } },
            h('p', { style: { margin: 0, opacity: 0.75, fontSize: '13px', lineHeight: 1.6 } },
              tr('在回复里写 ', 'Write '),
              h('code', null, '[[红:这句话]]'),
              tr(' 或 ', ' or '),
              h('code', null, '[[#ff6b81:这句话]]'),
              tr(' 即可按颜色表渲染。宽窗口右侧常驻「颜色预览」，窄窗口自动内嵌。', ' to render colored text. Preview docks beside wide dialogs or inline on narrow windows.')),
            inlineMode ? h(InlinePreviewCard, { rows, dark }) : null,
            h(SwitchRow, {
              checked: autoLight,
              onChange: next => { setAutoLight(next); setAutoLightContrast(next) },
              label: tr(
                '浅色主题自动增强可读对比度（防止白、亮黄、青蓝在白底隐形）',
                'Auto contrast protection on light theme (keeps bright colors readable)',
              ),
            }),
            h(SwitchRow, {
              checked: ballEnabled,
              onChange: next => { saveBallPref({ enabled: next }); setBallEnabled(next) },
              label: tr(
                '显示右下角悬浮球（快速调亮度、切换当前会话规则组）',
                'Show floating quick-control ball (brightness & current-session rules)',
              ),
            }),
            ballEnabled
              ? h('div', { style: { display: 'flex', gap: '10px', alignItems: 'center', fontSize: '12.5px', marginLeft: '40px', flexWrap: 'wrap' } },
                  h('span', { style: { opacity: 0.75 } }, tr('图标配色', 'Ball style')),
                  [
                    ['auto', tr('跟随主题', 'Auto')],
                    ['dark', tr('暗色', 'Dark')],
                    ['light', tr('亮色', 'Light')],
                  ].map(([mode, modeLabel]) => h('label', { key: mode, style: { display: 'flex', gap: '4px', alignItems: 'center', cursor: 'pointer' } },
                    h('input', {
                      type: 'radio',
                      name: 'dsh-ct-ball-icon-' + String(panelTokenRef.current.description || 'inst'),
                      checked: ballIcon === mode,
                      onChange: () => { saveBallPref({ icon: mode }); setBallIcon(mode) },
                    }),
                    h('img', { src: resolveBallIconSrc(mode, dark), alt: '', style: { width: '18px', height: '18px', borderRadius: '50%' } }),
                    modeLabel,
                  )),
                )
              : null,
            h('div', {
              style: Object.assign(
                { display: 'grid', gap: '2px' },
                rows.length > 12 ? { maxHeight: '520px', overflowY: 'auto', paddingRight: '4px' } : {},
              ),
            },
              rows.map(r => {
                const trimmed = r.key.trim()
                const isDup = Boolean(trimmed) && keyCounts[trimmed] > 1
                const isInvalid = !trimmed || !isValidColorName(trimmed)
                const hasKeyIssue = isDup || isInvalid
                const { color: rowEffective } = previewVisualForRow(r)
                const pickerHex = toHex6(r.color) || '#888888'

                return h('div', {
                  key: r.id,
                  style: rowStyle,
                },
                  h('input', {
                    value: r.key,
                    maxLength: 16,
                    onChange: e => update(r.id, 'key', e.target.value),
                    title: isDup
                      ? tr('颜色名称重复，请修改后再保存', 'Duplicate color name')
                      : isInvalid
                        ? tr('名称需为 1–16 位中英文、数字、_ 或 -', '1–16 letters, digits, CJK, _ or -')
                        : tr('颜色名称', 'Color name'),
                    style: Object.assign({}, inputStyle, {
                      width: '104px',
                      borderColor: hasKeyIssue ? '#ff6b6b' : surf.border,
                    }),
                    'aria-label': tr('颜色名称', 'Color name'),
                  }),
                  h('input', {
                    type: 'color',
                    value: pickerHex,
                    onChange: e => update(r.id, 'color', e.target.value),
                    style: { width: '40px', height: '28px', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' },
                    'aria-label': tr('选择颜色', 'Pick color'),
                  }),
                  h('input', {
                    type: 'range', min: 50, max: 150, step: 2,
                    value: Math.round(r.brightness * 100),
                    onPointerDown: e => e.stopPropagation(),
                    onChange: e => update(r.id, 'brightness', clamp(Number(e.target.value) / 100, 0.5, 1.5)),
                    style: { width: '110px' },
                    'aria-label': tr('这条颜色的亮度', 'Color brightness'),
                  }),
                  h(EditablePercent, {
                    value: r.brightness,
                    onCommit: v => update(r.id, 'brightness', clamp(v, 0.5, 1.5)),
                  }),
                  r.brightness > 1.2
                    ? h('span', { className: 'dsh-ct-warn', title: tr('亮度 >120% 会改用柔光', 'Soft glow above 120%') }, '⚠️')
                    : null,
                  hasKeyIssue
                    ? h('span', {
                        className: 'dsh-ct-warn',
                        title: isDup ? tr('名称与其他行重复', 'Duplicate') : tr('名称为空或含非法字符', 'Invalid'),
                        style: { color: '#ff6b6b', fontSize: '12px' },
                      }, isDup ? tr('重名', 'Dup') : tr('无效', 'Invalid'))
                    : null,
                  h('span', {
                    title: tr('当前主题实际渲染色', 'Effective rendered color'),
                    style: {
                      width: '20px', height: '20px', borderRadius: '5px', marginLeft: '6px',
                      background: rowEffective,
                      border: '1px solid ' + surf.border,
                      flex: 'none',
                    },
                  }),
                  h('button', {
                    type: 'button',
                    onClick: () => syncPaletteFromRows(rows.filter(item => item.id !== r.id)),
                    style: Object.assign({}, inputStyle, { marginLeft: 'auto', cursor: 'pointer' }),
                  }, tr('删除', 'Delete')),
                )
              }),
            ),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
              h('input', {
                placeholder: tr('新颜色名，如 雾蓝', 'New name, e.g. sky'),
                maxLength: 16,
                value: draftKey,
                onChange: e => setDraftKey(e.target.value),
                onKeyDown: e => { if (e.key === 'Enter') add() },
                style: Object.assign({}, inputStyle, { width: '132px' }),
                'aria-label': tr('新颜色名称', 'New color name'),
              }),
              h('input', {
                type: 'color',
                value: toHex6(draftColor) || '#74c0fc',
                onChange: e => setDraftColor(e.target.value),
                style: { width: '40px', height: '28px', padding: 0, border: 'none', background: 'transparent', cursor: 'pointer' },
                'aria-label': tr('新颜色色值', 'New color value'),
              }),
              h('input', {
                type: 'range', min: 50, max: 150, step: 2,
                value: Math.round(draftBrightness * 100),
                onPointerDown: e => e.stopPropagation(),
                onChange: e => setDraftBrightness(clamp(Number(e.target.value) / 100, 0.5, 1.5)),
                style: { width: '100px' },
                'aria-label': tr('新颜色亮度', 'New color brightness'),
              }),
              h(EditablePercent, {
                value: draftBrightness,
                onCommit: v => setDraftBrightness(clamp(v, 0.5, 1.5)),
              }),
              h('span', {
                title: tr('新增预览色', 'Draft preview'),
                style: {
                  width: '20px', height: '20px', borderRadius: '5px',
                  background: draftPreview.color,
                  border: '1px solid ' + surf.border,
                  flex: 'none',
                },
              }),
              h('button', { type: 'button', onClick: add, style: Object.assign({}, inputStyle, { cursor: 'pointer' }) }, tr('添加', 'Add')),
            ),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
              h('button', { type: 'button', onClick: resetColors, style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.85 }) }, tr('恢复默认颜色', 'Reset colors')),
              h('button', { type: 'button', onClick: resetBrightness, style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.85 }) }, tr('恢复默认亮度', 'Reset brightness')),
              h('button', { type: 'button', onClick: exportConfig, style: Object.assign({}, inputStyle, { marginLeft: 'auto', cursor: 'pointer', opacity: 0.85 }) }, tr('导出配置', 'Export JSON')),
              h('button', {
                type: 'button',
                onClick: () => setImportOpen(v => !v),
                style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.85 }),
              }, importOpen ? tr('收起导入', 'Close import') : tr('导入配置', 'Import JSON')),
            ),
            importOpen
              ? h('div', {
                  style: {
                    display: 'grid',
                    gap: '8px',
                    padding: '10px 12px',
                    borderRadius: '8px',
                    border: '1px solid ' + surf.border,
                  },
                },
                  h('textarea', {
                    rows: 4,
                    placeholder: tr('粘贴导出的 JSON 配置（如 {"v":3,"palette":{...}}）', 'Paste exported JSON here'),
                    value: importText,
                    onChange: e => setImportText(e.target.value),
                    style: Object.assign({}, inputStyle, { width: '100%', boxSizing: 'border-box', resize: 'vertical', fontFamily: 'monospace', fontSize: '12px' }),
                  }),
                  h('div', { style: { display: 'flex', gap: '8px', justifyContent: 'flex-end' } },
                    h('button', { type: 'button', onClick: pasteFromClipboard, style: Object.assign({}, inputStyle, { cursor: 'pointer' }) }, tr('从剪贴板读取', 'Read clipboard')),
                    h('button', {
                      type: 'button',
                      onClick: () => { setImportOpen(false); setImportText('') },
                      style: Object.assign({}, inputStyle, { cursor: 'pointer', opacity: 0.8 }),
                    }, tr('取消', 'Cancel')),
                    h('button', {
                      type: 'button',
                      onClick: () => applyImportJson(importText),
                      style: Object.assign({}, inputStyle, { cursor: 'pointer', fontWeight: 600 }),
                    }, tr('确认导入', 'Import')),
                  ),
                )
              : null,
          ),
          h('div', {
            style: {
              display: tab === 'model' ? 'grid' : 'none',
              gap: '12px',
            },
          },
            h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
              h('div', { style: { fontWeight: 600, fontSize: '13px' } }, tr('模型使用（按会话注入规则组）', 'Model rules (session-scoped injection)')),
              dirty
                ? h('div', { style: { marginLeft: 'auto', display: 'flex', gap: '6px' } },
                    h('button', {
                      type: 'button',
                      onClick: cancelModel,
                      style: Object.assign({}, inputStyle, { cursor: 'pointer', fontSize: '12px', padding: '2px 8px' }),
                    }, tr('放弃更改', 'Discard')),
                    h('button', {
                      type: 'button',
                      onClick: saveModel,
                      style: Object.assign({}, inputStyle, { cursor: 'pointer', fontSize: '12px', padding: '2px 8px', fontWeight: 600 }),
                    }, tr('保存全部更改', 'Save all')),
                  )
                : null,
            ),
            h('div', { style: { fontSize: '11.5px', opacity: 0.68, lineHeight: 1.55 } },
              tr(
                '提示：某会话实际生效的规则 = 勾选该会话的专属规则组 + 未排除该会话的「默认」组；没有任何有效规则时不会向模型发送任何提示词（零额外 Token）。',
                'Tip: Active rules for a session = targeted custom groups + Default group (unless excluded). Zero tokens are injected when no rules apply.',
              )),
            h('div', {
              style: {
                display: 'grid', gap: '6px', padding: '8px 10px', borderRadius: '8px',
                border: '1px solid ' + surf.border, background: surf.cardBg,
              },
            },
              h('div', { style: { fontSize: '12px', fontWeight: 600 } },
                tr('一键填入预设到当前选中组（' + (selectedGroup ? selectedGroup.name : '默认') + '）：', 'Quick presets for selected group (' + (selectedGroup ? selectedGroup.name : 'Default') + '):')),
              h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
                RULE_PRESETS.map(preset => h('button', {
                  key: preset.id,
                  type: 'button',
                  onClick: () => applyPreset(preset),
                  style: Object.assign({}, inputStyle, { cursor: 'pointer', fontSize: '12px', padding: '3px 8px' }),
                }, isEnglishUi() ? preset.labelEn : preset.labelZh)),
              ),
            ),
            h('div', { style: { display: 'flex', gap: '16px', alignItems: 'center', flexWrap: 'wrap' } },
              h(SwitchRow, {
                checked: modelCfg.enabled !== false,
                onChange: next => patchModel(Object.assign({}, modelCfg, { enabled: next })),
                label: tr('启用系统提示注入', 'Enable prompt injection'),
              }),
              h(SwitchRow, {
                checked: modelCfg.ignoreSubagents !== false,
                onChange: next => patchModel(Object.assign({}, modelCfg, { ignoreSubagents: next })),
                label: tr('子代理不注入', 'Skip subagents'),
                muted: true,
              }),
              h('div', { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', fontSize: '12px', marginLeft: 'auto' } },
                h('span', { style: { opacity: 0.75 } }, tr('提示词语言', 'Prompt lang')),
                ['zh', 'en'].map(lang => h('button', {
                  key: lang,
                  type: 'button',
                  onClick: () => patchModel(Object.assign({}, modelCfg, { promptLang: lang })),
                  style: Object.assign({}, inputStyle, {
                    cursor: 'pointer', fontSize: '11.5px', padding: '2px 7px',
                    fontWeight: (modelCfg.promptLang || 'zh') === lang ? 600 : 400,
                    opacity: (modelCfg.promptLang || 'zh') === lang ? 1 : 0.6,
                  }),
                }, lang === 'zh' ? '中文' : 'EN')),
              ),
            ),
            h('button', {
              type: 'button',
              onClick: addGroup,
              style: Object.assign({}, inputStyle, { cursor: 'pointer', justifySelf: 'start' }),
            }, tr('+ 新建规则组', '+ New rule group')),
            modelCfg.groups
              .slice()
              .sort((a, b) => (a.id === 'g-default' ? 1 : 0) - (b.id === 'g-default' ? 1 : 0))
              .map(renderGroup),
            h('div', { style: { fontSize: '11px', opacity: 0.6 } },
              tr('注入预览（当前选中组，0 有效规则且无补充说明时实际零注入）', 'Injection preview (selected group; zero tokens sent when empty)')),
            h('pre', {
              style: {
                margin: 0, padding: '8px 10px', borderRadius: '6px',
                background: surf.cardBg, border: '1px solid ' + surf.border,
                fontSize: '11.5px', lineHeight: 1.6,
                whiteSpace: 'pre-wrap', maxHeight: '180px', overflow: 'auto',
              },
            }, localPreview || promptText || tr('（当前无有效规则与补充说明，不注入系统提示）', '(No active rules or notes — nothing injected)')),
          ),
          h('div', {
            style: { display: tab === 'experimental' ? 'grid' : 'none', gap: '12px' },
          },
            h('div', { style: { fontWeight: 600, fontSize: '13px' } }, tr('实验性选项', 'Experimental options')),
            h('label', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12.5px', cursor: 'pointer' } },
              h('input', {
                type: 'checkbox',
                checked: expRich,
                onChange: e => {
                  const next = e.target.checked
                  saveExperimental({ richMarkers: next })
                  setExpRich(next)
                  if (!next) {
                    clearStructureQueue()
                    clearRichHighlights()
                    richState.cache = new WeakMap()
                    revertRichClones(document)
                  } else if ((loadExperimental().richMode || 'dom') === 'dom') {
                    for (const root of getContentRoots()) scheduleRichBlocksDom(root)
                  } else {
                    for (const root of getContentRoots()) walk(root)
                    scheduleRichRebuild(0)
                  }
                },
              }),
              h('span', null,
                tr('兼容 Markdown / LaTeX 的标记渲染', 'Render markers that span Markdown/LaTeX'),
                h('span', { style: { display: 'block', opacity: 0.6, fontSize: '11.5px', lineHeight: 1.5 } },
                  tr('开启后，[[红:这段 **加粗** 文字]] 这类跨格式的标记也能整体上色。默认结构模式（排版干净）；若流式输出出现问题，可切到高亮模式规避。',
                     'Allows markers spanning bold/italic/code/math. Structure mode is default; switch to highlight mode if streaming misbehaves.'))),
            ),
            h('div', {
              style: {
                marginLeft: '40px', padding: '6px 9px', borderRadius: '7px',
                fontSize: '11.5px', lineHeight: 1.55,
                color: dark ? '#f0c24b' : '#8a5a00',
                border: '1px solid ' + (dark ? 'rgba(240,194,75,.35)' : 'rgba(138,90,0,.35)'),
                background: dark ? 'rgba(240,194,75,.10)' : 'rgba(138,90,0,.08)',
              },
            },
              expMode === 'dom'
                ? tr('⚠️ 兼容渲染会明显拖慢整体速度：结构模式要为每个符合条件的段落创建副本并重新处理。仅在确实需要跨格式标记时开启。',
                     '⚠️ Compatibility rendering slows overall rendering: structure mode copies and reprocesses every eligible block. Enable only when cross-format markers are needed.')
                : tr('⚠️ 兼容渲染会略增开销：高亮模式要为一整段计算高亮范围，长会话首次着色仍会变慢。',
                     '⚠️ Compatibility rendering adds overhead: highlight mode computes ranges across a block; first paint of long conversations is still slower.')),
            h('div', { style: { display: 'grid', gap: '4px', marginLeft: '40px', fontSize: '12px', opacity: expRich ? 1 : 0.5 } },
              [
                ['highlight', tr('高亮模式', 'Highlight mode'), tr('使用 CSS Highlight API 上色，不移动消息节点；标记括号会以透明方式隐藏，但前后会留出少量空白。较安全。', 'Uses CSS Highlight API. Delimiters are made transparent, leaving a small gap. Safer.')],
                ['dom', tr('结构模式（默认）', 'Structure mode (default)'), tr('在流式结束后为可见段落创建副本并移除分隔符；较慢。含交互控件或元素 ID 的段落保留原文。', 'Copies eligible blocks after streaming and removes delimiters; slower. Blocks with controls or IDs stay literal.')],
              ].map(([value, label, hint]) => h('label', {
                key: value,
                title: hint,
                style: { display: 'flex', gap: '6px', alignItems: 'center', cursor: expRich ? 'pointer' : 'default' },
              },
                h('input', {
                  type: 'radio',
                  name: 'dsh-ct-rich-mode',
                  checked: expMode === value,
                  disabled: !expRich,
                  onChange: () => {
                    saveExperimental({ richMode: value })
                    setExpMode(value)
                    const el = expPreviewRef.current
                    if (value === 'dom') {
                      clearRichHighlights()
                      for (const root of getContentRoots()) {
                        walk(root)
                        scheduleRichBlocksDom(root)
                      }
                      if (el) el.querySelectorAll('p,li,h1,h2,h3,h4,h5,h6,td,th,blockquote').forEach(b => processRichBlockDom(b))
                    } else {
                      clearStructureQueue()
                      revertRichClones(document)
                      richState.cache = new WeakMap()
                      scheduleRichRebuild(0)
                    }
                  },
                }),
                label,
                h('span', { title: hint, style: { opacity: 0.5, cursor: 'help' } }, 'ⓘ'),
              )),
            ),
            h('label', { style: { display: 'flex', gap: '8px', alignItems: 'flex-start', fontSize: '12.5px', cursor: 'pointer', opacity: expRich ? 1 : 0.55 } },
              h('input', {
                type: 'checkbox',
                checked: expLink,
                disabled: !expRich,
                onChange: e => {
                  const next = e.target.checked
                  saveExperimental({ linkEmphasis: next })
                  setExpLink(next)
                  if (expMode === 'dom') {
                    for (const root of getContentRoots()) {
                      if (next) applyLinkEmphasisDomRoot(root)
                      else revertLinkEmphasisDom(root)
                    }
                    for (const preview of richPreviewRoots) {
                      if (next) applyLinkEmphasisDomRoot(preview)
                      else revertLinkEmphasisDom(preview)
                    }
                  } else {
                    richState.dirty = true
                    scheduleRichRebuild(0)
                  }
                },
              }),
              h('span', null,
                tr('让链接更醒目（同色系提亮 + 实线下划线）', 'Emphasize links (lighter tone + solid underline)'),
                h('span', { style: { display: 'block', opacity: 0.6, fontSize: '11.5px', lineHeight: 1.5 } },
                  tr('仅在开启上一项后生效；链接文字比周围标记亮一档，并加 2px 实线下划线。',
                     'Requires the option above. Link text is one step lighter, with a 2px solid underline.'))),
            ),
            h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' } },
              h('div', { style: { fontSize: '11.5px', opacity: 0.6 } }, tr('渲染测试（下面的示例会按当前开关实时处理）', 'Live sample (processed with the current setting)')),
              h('button', {
                type: 'button',
                onClick: () => {
                  console.info('[dsh-color-text] 手动重建：rich=' + expRich + ' link=' + expLink)
                  for (const root of getContentRoots()) walk(root)
                  richState.cache = new WeakMap()
                  scheduleRichRebuild(0)
                },
                style: Object.assign({}, inputStyle, { cursor: 'pointer', fontSize: '11.5px', padding: '2px 8px' }),
              }, tr('重新应用', 'Re-apply')),
              h('button', {
                type: 'button',
                onClick: () => {
                  try {
                    const root = expPreviewRef.current
                    const target = root && root.querySelector('p')
                    if (!target || typeof Highlight !== 'function' || !CSS.highlights) {
                      console.warn('[dsh-color-text] 自检不可用：缺少 Highlight 或段落')
                      return
                    }
                    const r = document.createRange()
                    r.selectNodeContents(target)
                    CSS.highlights.set('dsh-ct-selftest', new Highlight(r))
                    const st = document.getElementById(HIGHLIGHT_STYLE_ID) || ensureHighlightStyleEl()
                    st.textContent = (st.textContent || '') + '\n::highlight(dsh-ct-selftest){background-color:#ff9800;color:#111;}'
                    if (richState.sheet) {
                      try { richState.sheet.replaceSync(st.textContent) } catch { /* 忽略 */ }
                    }
                    console.info('[dsh-color-text] 自检已应用：示例首段应出现橙色背景，3 秒后清除')
                    const selfTestTimer = window.setTimeout(() => {
                      richTimers.delete(selfTestTimer)
                      try { CSS.highlights.delete('dsh-ct-selftest') } catch { /* 忽略 */ }
                      scheduleRichRebuild(0)
                    }, 3000)
                    richTimers.add(selfTestTimer)
                  } catch (error) { console.warn('[dsh-color-text] 自检失败', error) }
                },
                style: Object.assign({}, inputStyle, { cursor: 'pointer', fontSize: '11.5px', padding: '2px 8px' }),
              }, tr('高亮自检', 'Highlight self-test')),
            ),
            h('div', {
              ref: expPreviewRef,
              style: {
                display: 'grid', gap: '8px', padding: '12px 14px', borderRadius: '8px',
                border: '1px solid ' + surf.border, background: surf.cardBg,
                fontSize: '13.5px', lineHeight: 1.8,
              },
            },
              h('p', { style: { margin: 0 } },
                '[[红:这段包含 ',
                h('strong', null, '加粗'),
                '、',
                h('em', null, '斜体'),
                ' 和 ',
                h('code', null, 'inline code'),
                ' 的标记]]'),
              h('p', { style: { margin: 0 } },
                '[[蓝:积分示例 ',
                h('span', { style: { fontFamily: 'serif', fontStyle: 'italic' } }, '∫₀^∞ e^(−x²) dx = √π ⁄ 2'),
                '，矩阵 ',
                h('span', { style: { fontFamily: 'serif' } }, '[a b; c d]'),
                '，极限 ',
                h('span', { style: { fontFamily: 'serif', fontStyle: 'italic' } }, 'lim_{n→∞} (1 + 1/n)ⁿ = e'),
                ']]'),
              h('ul', { style: { margin: 0, paddingLeft: '20px' } },
                h('li', null, '[[绿:列表项里也能包住 ', h('strong', null, '粗体'), ']]'),
                h('li', null, '[[紫:普通行内标记]] 与未包裹的文本')),
              h('p', { style: { margin: 0 } },
                '[[青:链接示例：',
                h('a', { href: 'https://example.com', target: '_blank', rel: 'noreferrer' }, '这是一个链接'),
                '，以及 ',
                h('strong', null, '加粗'),
                '，用来对比强调效果。]]'),
              h('p', { style: { margin: 0 } },
                '[[橙:长段落测试：',
                h('strong', null, '流式输出'),
                '时，这里的文字会',
                h('em', null, '分段追加'),
                '，每一小段都可能带着 ',
                h('code', null, 'inline code'),
                ' 和 ',
                h('span', { style: { fontFamily: 'serif', fontStyle: 'italic' } }, 'Σᵢ xᵢ²'),
                ' 这样的公式；如果包裹逻辑不够稳，就会出现括号残留、颜色断裂、或者文字被吞掉。这一段故意写长一些，用来模拟真实回复里那种几十个字一句话、偶尔夹加粗和公式的节奏。继续追加：潮水退下去的时候，礁石上的水痕一层一层往下走，像有人拿尺子量过，又像谁不小心把一条线画歪了；风从码头那边过来，带着盐和柴油混在一起的味道。灯塔的光还没亮，但塔身的白漆已经先反了一层灰蓝。有人蹲在缆桩旁边系绳子，动作很慢，慢到你会以为他在等什么；其实他只是在等潮水把船抬起来。]]'),
              h('p', { style: { margin: 0, opacity: 0.75 } },
                tr('提示：关闭开关后，上面两段应显示原始括号。', 'With the option off, markers above stay literal.')),
            ),
          ),
          pickerFor ? renderPicker() : null,
        )
      }

      function PluginWindow() {
        const [open, setOpen] = React.useState(false)
        const [dark, setDark] = React.useState(isDarkTheme)

        React.useEffect(() => {
          const onOpen = () => setOpen(true)
          const onClose = () => setOpen(false)
          const onTheme = () => setDark(isDarkTheme())
          window.addEventListener('dsh-color-text:opensettings', onOpen)
          window.addEventListener('dsh-color-text:closesettings', onClose)
          window.addEventListener('dsh-color-text:theme', onTheme)
          return () => {
            window.removeEventListener('dsh-color-text:opensettings', onOpen)
            window.removeEventListener('dsh-color-text:closesettings', onClose)
            window.removeEventListener('dsh-color-text:theme', onTheme)
          }
        }, [])

        const dialogRef = React.useRef(null)
        const restoreFocusRef = React.useRef(null)
        React.useEffect(() => {
          if (!open) return undefined
          restoreFocusRef.current = document.activeElement
          const dialog = dialogRef.current
          if (dialog && typeof dialog.focus === 'function') {
            setTimeout(() => { try { dialog.focus() } catch { /* 忽略 */ } }, 0)
          }
          const onKey = e => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
              e.preventDefault()
              if (e.stopImmediatePropagation) e.stopImmediatePropagation()
              setOpen(false)
              return
            }
            if (e.key !== 'Tab' || !dialog) return
            const focusables = Array.from(dialog.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'))
              .filter(el => !el.disabled && el.offsetParent !== null)
            if (focusables.length === 0) return
            const first = focusables[0]
            const last = focusables[focusables.length - 1]
            if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
            else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
          }
          document.addEventListener('keydown', onKey)
          return () => {
            document.removeEventListener('keydown', onKey)
            const target = restoreFocusRef.current
            if (target && typeof target.focus === 'function') {
              try { target.focus() } catch { /* 忽略 */ }
            }
            restoreFocusRef.current = null
          }
        }, [open])

        if (!open) return null

        const surf = surfaceTokens(dark)

        return h('div', {
          'data-dsh-ct-window-backdrop': '',
          onClick: e => {
            if (e.target === e.currentTarget) setOpen(false)
          },
          style: {
            position: 'fixed', inset: 0, zIndex: 2147483002,
            background: 'var(--dsw-alias-bg-mask-1, rgba(0,0,0,.45))',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          },
        },
          h('div', {
            'data-dsh-ct-window': '',
            role: 'dialog',
            'aria-modal': 'true',
            tabIndex: -1,
            ref: dialogRef,
            onClick: e => e.stopPropagation(),
            style: {
              width: 'min(920px, 92vw)', height: 'min(660px, 88vh)',
              display: 'flex', flexDirection: 'column',
              borderRadius: '12px',
              background: solidSurface(dark),
              backdropFilter: 'var(--dsw-mask-blur, blur(18px))',
              WebkitBackdropFilter: 'var(--dsw-mask-blur, blur(18px))',
              color: surf.fg,
              border: '1px solid ' + surf.border,
              boxShadow: surf.shadow,
              overflow: 'hidden',
            },
          },
            h('div', {
              style: {
                display: 'flex', alignItems: 'center', gap: '8px',
                padding: '12px 16px', flex: 'none',
                borderBottom: '1px solid ' + surf.border,
              },
            },
              h('div', { style: { fontWeight: 600, fontSize: '14px' } }, tr('彩色文字设置', 'Color text settings')),
              h('button', {
                type: 'button',
                onClick: () => setOpen(false),
                'aria-label': tr('关闭', 'Close'),
                style: {
                  marginLeft: 'auto', background: 'transparent', border: 'none',
                  color: 'inherit', cursor: 'pointer', fontSize: '16px', opacity: 0.7,
                },
              }, '✕'),
            ),
            h('div', {
              style: {
                flex: '1 1 auto', minHeight: 0, overflowY: 'auto',
                padding: '16px 18px',
              },
            }, h('div', { style: { margin: '0 auto', maxWidth: '720px' } }, h(PaletteSettings))),
          ),
        )
      }

      function FloatingBall() {
        const [pref, setPref] = React.useState(() => loadBallPref())
        const [dark, setDark] = React.useState(isDarkTheme)
        const [dragPos, setDragPos] = React.useState(null)
        const [viewport, setViewport] = React.useState(() => ({ w: window.innerWidth, h: window.innerHeight }))
        const [open, setOpen] = React.useState(false)
        const [selected, setSelected] = React.useState(null)
        const [activeSessionId, setActiveSessionId] = React.useState('')
        const [, forceRender] = React.useState(0)
        const dragCleanupRef = React.useRef(null)

        React.useEffect(() => {
          const sync = () => setPref(loadBallPref())
          const rerender = () => forceRender(v => v + 1)
          const syncTheme = () => setDark(isDarkTheme())
          const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
          window.addEventListener('dsh-color-text:ball', sync)
          window.addEventListener('dsh-color-text:palette', rerender)
          window.addEventListener('dsh-color-text:config', rerender)
          window.addEventListener('dsh-color-text:theme', syncTheme)
          window.addEventListener('resize', onResize)
          return () => {
            if (dragCleanupRef.current) dragCleanupRef.current()
            window.removeEventListener('dsh-color-text:ball', sync)
            window.removeEventListener('dsh-color-text:palette', rerender)
            window.removeEventListener('dsh-color-text:config', rerender)
            window.removeEventListener('dsh-color-text:theme', syncTheme)
            window.removeEventListener('resize', onResize)
          }
        }, [])

        React.useEffect(() => {
          if (!open) return undefined
          setActiveSessionId(detectActiveSessionId())
          const onKey = e => {
            if (e.key === 'Escape' && !e.defaultPrevented) {
              e.preventDefault()
              if (e.stopImmediatePropagation) e.stopImmediatePropagation()
              setOpen(false)
            }
          }
          const onDown = e => {
            const el = e.target
            if (el && el.closest && (el.closest('[data-dsh-ct-ball]') || el.closest('[data-dsh-ct-ballpanel]'))) return
            setOpen(false)
          }
          document.addEventListener('keydown', onKey)
          document.addEventListener('pointerdown', onDown, true)
          return () => {
            document.removeEventListener('keydown', onKey)
            document.removeEventListener('pointerdown', onDown, true)
          }
        }, [open])

        if (!pref.enabled) return null

        const surf = surfaceTokens(dark)
        const viewportW = viewport.w
        const viewportH = viewport.h
        const baseX = pref.x === null ? viewportW - 18 - 44 : clamp(pref.x, 8, Math.max(8, viewportW - 52))
        const baseY = pref.y === null ? viewportH - 18 - 44 : clamp(pref.y, 8, Math.max(8, viewportH - 52))
        const x = dragPos ? dragPos.x : baseX
        const y = dragPos ? dragPos.y : baseY

        const keys = Object.keys(state.palette)
        const activeKey = selected && hasOwn(state.palette, selected) ? selected : (keys[0] || null)
        const activeEntry = activeKey ? state.palette[activeKey] : null

        const toggleSessionGroupQuick = async group => {
          const lifetime = hostLifetime
          if (!lifetime || lifetime.signal.aborted) return
          const sessionId = detectActiveSessionId() || activeSessionId
          if (!sessionId) {
            try { window.dispatchEvent(new Event('dsh-color-text:conflict')) } catch { /* 忽略 */ }
            return
          }
          const has = (group.targets || []).includes(sessionId)
          const targets = has ? group.targets.filter(t => t !== sessionId) : group.targets.concat([sessionId])
          try {
            const res = await fetch(HOST_CONFIG_URL, {
              method: 'PUT',
              headers: Object.assign({ 'content-type': 'application/json' }, HOST_HEADERS),
              body: JSON.stringify({ scope: 'group-targets', groupId: group.id, targets, baseRev: modelRev }),
              signal: lifetime.signal,
            })
            if (lifetime.signal.aborted) return
            if (res.ok) {
              const data = await res.json()
              if (lifetime.signal.aborted) return
              applyHostPayload(data, { updatePalette: false, updateModel: true, emitModelEvent: true })
              return
            }
            if (res.status === 409) {
              await fetchHostConfig()
              try { window.dispatchEvent(new Event('dsh-color-text:conflict')) } catch { /* 忽略 */ }
            }
          } catch { /* 忽略 */ }
        }

        const toggleMasterEnabled = nextEnabled => {
          pushModelToHost({
            enabled: nextEnabled,
            ignoreSubagents: userConfig.ignoreSubagents !== false,
            promptLang: userConfig.promptLang,
            groups: userConfig.groups || [],
          })
        }

        const onPointerDown = e => {
          if (e.button !== undefined && e.button !== 0) return
          if (dragCleanupRef.current) dragCleanupRef.current()

          const startX = e.clientX
          const startY = e.clientY
          const originX = x
          const originY = y
          let moved = false
          let latestX = originX
          let latestY = originY

          const finish = (cancelled) => {
            document.removeEventListener('pointermove', onMove)
            document.removeEventListener('pointerup', onUp)
            document.removeEventListener('pointercancel', onCancel)
            window.removeEventListener('blur', onCancel)
            dragCleanupRef.current = null
            setDragPos(null)
            if (moved) {
              saveBallPref({ x: latestX, y: latestY })
            } else if (!cancelled) {
              setOpen(v => !v)
            }
          }
          const onMove = ev => {
            const dx = ev.clientX - startX
            const dy = ev.clientY - startY
            if (!moved && Math.hypot(dx, dy) > 4) moved = true
            if (moved) {
              latestX = clamp(originX + dx, 8, Math.max(8, window.innerWidth - 52))
              latestY = clamp(originY + dy, 8, Math.max(8, window.innerHeight - 52))
              setDragPos({ x: latestX, y: latestY })
            }
          }
          const onUp = () => finish(false)
          const onCancel = () => finish(true)

          dragCleanupRef.current = onCancel
          document.addEventListener('pointermove', onMove)
          document.addEventListener('pointerup', onUp)
          document.addEventListener('pointercancel', onCancel)
          window.addEventListener('blur', onCancel)
          e.preventDefault()
        }

        const panelW = 312
        const panelH = 430
        const panelLeft = clamp(x + 44 + 12 > viewportW - panelW ? x - panelW - 12 : x + 44 + 12, 8, Math.max(8, viewportW - panelW - 8))
        const panelTop = clamp(y - 60, 8, Math.max(8, viewportH - panelH - 8))

        return h(React.Fragment, null,
          h('div', {
            'data-dsh-ct-ball': '',
            title: tr('彩色文字：点击调色与切规则，拖拽移动', 'Color text: click to configure, drag to move'),
            onPointerDown,
            style: {
              position: 'fixed', left: x, top: y, width: '44px', height: '44px',
              borderRadius: '50%', zIndex: 2147483005, cursor: dragPos ? 'grabbing' : 'grab',
              display: 'flex', alignItems: 'center', justifyContent: 'center',
              background: solidSurface(dark),
              border: '1px solid ' + surf.border,
              boxShadow: surf.shadow,
              userSelect: 'none',
              touchAction: 'none',
            },
          },
            h('img', {
              src: resolveBallIconSrc(pref.icon, dark),
              alt: '',
              draggable: false,
              style: { width: '44px', height: '44px', borderRadius: '50%', display: 'block', pointerEvents: 'none' },
            }),
          ),
          open
            ? h('div', {
                'data-dsh-ct-ballpanel': '',
                style: {
                  position: 'fixed', left: panelLeft, top: panelTop, width: panelW + 'px',
                  maxHeight: panelH + 'px', zIndex: 2147483005, display: 'flex', flexDirection: 'column',
                  gap: '8px', padding: '12px', borderRadius: '10px',
                  background: solidSurface(dark),
                  color: surf.fg,
                  border: '1px solid ' + surf.border,
                  boxShadow: surf.shadow,
                },
              },
                h('div', { style: { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px' } },
                  h('div', { style: { fontWeight: 600, fontSize: '13px' } }, tr('彩色文字', 'Color text')),
                  h(SwitchRow, {
                    checked: userConfig.enabled !== false,
                    onChange: toggleMasterEnabled,
                    label: tr('注入启用', 'Inject'),
                  }),
                ),
                activeSessionId
                  ? h('div', {
                      style: {
                        display: 'grid', gap: '5px', padding: '6px 8px', borderRadius: '7px',
                        background: surf.cardBg, border: '1px solid ' + surf.border,
                      },
                    },
                      h('div', { style: { fontSize: '11px', opacity: 0.7 } },
                        tr('当前会话生效组（点击即刻切换）：', 'Active groups for this chat:')),
                      h('div', { style: { display: 'flex', gap: '5px', flexWrap: 'wrap' } },
                        (userConfig.groups || []).map(g => {
                          const isDef = g.id === 'g-default'
                          const activeInChat = isDef
                            ? !(g.targets || []).includes(activeSessionId)
                            : (g.targets || []).includes(activeSessionId)
                          return h('button', {
                            key: g.id,
                            type: 'button',
                            onClick: () => toggleSessionGroupQuick(g),
                            style: {
                              fontSize: '11.5px', padding: '2px 8px', borderRadius: '999px', cursor: 'pointer',
                              border: activeInChat ? '1px solid rgba(47,179,68,.65)' : '1px solid ' + surf.border,
                              background: activeInChat ? 'rgba(47,179,68,.16)' : 'transparent',
                              color: 'inherit', fontWeight: activeInChat ? 600 : 400,
                            },
                          }, (activeInChat ? '✓ ' : '') + g.name)
                        }),
                      ),
                    )
                  : null,
                h('div', {
                  style: {
                    display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px',
                    overflowY: 'auto', flex: '1 1 auto', minHeight: '110px', paddingRight: '4px',
                  },
                },
                  keys.map(key => {
                    const entry = state.palette[key]
                    const isActive = key === activeKey
                    const renderedChip = adaptColorForTheme(scaleBrightness(entry.color, entry.brightness))
                    return h('button', {
                      key,
                      type: 'button',
                      onClick: () => setSelected(key),
                      style: {
                        display: 'flex', alignItems: 'center', gap: '6px', width: '100%',
                        padding: '4px 6px', borderRadius: '6px', cursor: 'pointer',
                        background: isActive ? 'var(--dsw-alias-interactive-bg-active, rgba(127,127,127,.18))' : 'transparent',
                        border: 'none', color: 'inherit', fontSize: '12px', textAlign: 'left',
                      },
                    },
                      h('span', {
                        style: {
                          width: '12px', height: '12px', borderRadius: '3px', flex: 'none',
                          background: renderedChip,
                          border: '1px solid rgba(127,127,127,.25)',
                        },
                      }),
                      h('span', { style: { flex: '1 1 auto', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, key),
                      h('span', { style: { opacity: 0.55, fontSize: '11px' } }, Math.round(entry.brightness * 100) + '%'),
                    )
                  }),
                ),
                activeEntry
                  ? h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
                      h('span', { style: { fontSize: '12px', opacity: 0.8 } }, activeKey),
                      h('input', {
                        type: 'range', min: 50, max: 150, step: 2,
                        value: Math.round(activeEntry.brightness * 100),
                        onPointerDown: e => e.stopPropagation(),
                        onChange: e => { setPaletteBrightness(activeKey, Number(e.target.value) / 100); forceRender(v => v + 1) },
                        style: { flex: '1 1 80px' },
                      }),
                      h(EditablePercent, {
                        value: activeEntry.brightness,
                        onCommit: v => { setPaletteBrightness(activeKey, v); forceRender(v2 => v2 + 1) },
                      }),
                    )
                  : h('div', { style: { fontSize: '12px', opacity: 0.6 } }, tr('还没有颜色', 'No colors yet')),
                h('button', {
                  type: 'button',
                  onClick: () => {
                    setOpen(false)
                    window.dispatchEvent(new Event('dsh-color-text:opensettings'))
                  },
                  style: {
                    padding: '5px 10px', borderRadius: '6px', cursor: 'pointer',
                    background: 'transparent', color: 'inherit', fontSize: '12px',
                    border: '1px solid ' + surf.border,
                  },
                }, tr('打开完整设置', 'Open full settings')),
              )
            : null,
        )
      }

      const CHAT_SLOT = 'conversation.chat.flow'
      const OWNED_RENDER = '[data-dsh-color-wrap],[data-dsh-rich-clone]'

      function collectTrackedSubtree(node) {
        if (node.nodeType === 3) {
          if (nodeRecords.has(node)) ordinaryTextNodes.add(node)
          return
        }
        if (node.nodeType !== 1 || node.matches(OWNED_RENDER)) return
        if (activeRecords.size) {
          const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
          while (walker.nextNode()) {
            if (nodeRecords.has(walker.currentNode)) ordinaryTextNodes.add(walker.currentNode)
          }
        }
        if (structureCache.size) {
          if (structureCache.has(node)) releaseBlockClone(node)
          for (const block of node.querySelectorAll('[data-dsh-rich-hidden]')) releaseBlockClone(block)
        }
      }

      function collectMutations(records, scheduleWork = true) {
        if (!records.length) return
        const roots = getContentRoots()
        const mode = richEnabled() ? richMode() : null
        const richRoots = mode ? roots.concat(Array.from(richPreviewRoots).filter(root => root.isConnected)) : []
        let relevant = roots.length !== ordinaryRoots.size || roots.some(root => !ordinaryRoots.has(root))
        const markRich = block => {
          if (!block || !block.isConnected || !mode) return
          if (mode === 'dom') structureDirtyBlocks.add(block)
          else {
            richState.cache.delete(block)
            richDirtyBlocks.add(block)
          }
          relevant = true
        }

        for (const rec of records) {
          const node = rec.target
          const target = node.nodeType === 1 ? node : node.parentElement
          if (rec.type === 'characterData' && isOwnTextWrite(rec)) continue
          const trackedText = rec.type === 'characterData' && nodeRecords.has(node)
          if (trackedText && node.nodeValue === '') {
            externallyCleared.add(node)
            ordinaryTextNodes.add(node)
            relevant = true
          }
          if (rec.type === 'attributes' && rec.attributeName === 'data-slot') {
            if (rec.oldValue === CHAT_SLOT || target.getAttribute('data-slot') === CHAT_SLOT) relevant = true
            continue
          }
          if (!target || target.closest(OWNED_RENDER)) continue
          const inFlow = roots.some(root => root.contains(target))
          const inRichRoot = richRoots.some(root => root.contains(target))

          if (rec.type === 'characterData') {
            if (inFlow && (trackedText || node.nodeValue?.includes('[['))) {
              ordinaryTextNodes.add(node)
              relevant = true
            }
            if (inRichRoot) markRich(target.closest(RICH_BLOCKS))
          } else if (rec.type === 'childList' && (inFlow || inRichRoot)) {
            const added = Array.from(rec.addedNodes || [])
            const removed = Array.from(rec.removedNodes || [])
            if (added.concat(removed).every(n => n.nodeType === 1 && n.matches(OWNED_RENDER))) continue
            if (inFlow) {
              for (const n of removed) collectTrackedSubtree(n)
              for (const n of added) {
                if (n.nodeType === 3) ordinaryTextNodes.add(n)
                else if (n.nodeType === 1 && !n.matches(OWNED_RENDER)) ordinarySubtrees.add(n)
              }
              relevant = true
            }
            if (mode) {
              markRich(target.closest(RICH_BLOCKS))
              if (mode === 'dom') {
                for (const n of added) if (n.nodeType === 1 && !n.matches(OWNED_RENDER)) queueStructureBlocks(n)
              }
            }
          } else if (rec.type === 'attributes') {
            if (inFlow && rec.attributeName === 'contenteditable') {
              collectTrackedSubtree(target)
              ordinarySubtrees.add(target)
              relevant = true
            }
            if (mode !== 'dom' || (!inRichRoot && !richRoots.some(root => target.contains(root))) ||
                (rec.attributeName === 'style' &&
                structureCache.get(target)?.managedStyle === target.getAttribute('style'))) continue
            for (const root of richRoots) {
              if (root.contains(target)) structureRoots.add(target)
              else if (target.contains(root)) structureRoots.add(root)
              else continue
              relevant = true
            }
            if (inRichRoot) markRich(target.closest(RICH_BLOCKS))
            for (const block of structureCache.keys()) if (target.contains(block)) releaseBlockClone(block)
          }
        }
        if (relevant && scheduleWork) schedule()
      }

      function apply(ctx) {
        const lifetime = new AbortController()
        hostLifetime = lifetime
        hostRev = 0
        modelRev = 0
        hostPalette = null
        paletteRev = 0
        hostPaletteLoaded = false
        if (ctx && typeof ctx.locale === 'string') hostLocaleHint = ctx.locale
        let domReadyListener = null
        let mediaCleanup = null

        const startObserver = () => {
          if (!document.body || observer) return
          observer = new MutationObserver(records => collectMutations(records))
          observer.observe(document.body, { childList: true, subtree: true, characterData: true, characterDataOldValue: true, attributes: true, attributeOldValue: true, attributeFilter: ['data-streaming', 'data-dsh-streaming', 'aria-busy', 'aria-hidden', 'hidden', 'class', 'id', 'style', 'contenteditable', 'data-slot'] })

          // 监听宿主深/浅色主题切换，实时重算对话文字对比度与 UI 表面色
          let lastDark = isDarkTheme()
          const onThemeMaybeChanged = () => {
            const nowDark = isDarkTheme()
            if (nowDark !== lastDark) {
              lastDark = nowDark
              refreshAllColors()
            }
            try { window.dispatchEvent(new Event('dsh-color-text:theme')) } catch { /* 忽略 */ }
          }
          themeObserver = new MutationObserver(onThemeMaybeChanged)
          themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-ds-light-theme', 'class'] })
          if (document.documentElement && document.documentElement !== document.body) {
            themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-dark-theme', 'data-ds-light-theme', 'class', 'lang'] })
          }
          if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
            try {
              const mq = window.matchMedia('(prefers-color-scheme: dark)')
              if (mq && typeof mq.addEventListener === 'function') {
                mq.addEventListener('change', onThemeMaybeChanged)
                mediaCleanup = () => mq.removeEventListener('change', onThemeMaybeChanged)
              }
            } catch { /* 忽略 */ }
          }

          try {
            const raw = localStorage.getItem(EXPERIMENTAL_KEY)
            const data = raw ? JSON.parse(raw) : null
            if (!data || data.modeV !== EXPERIMENTAL_VERSION) saveExperimental({})
          } catch { /* 忽略 */ }
          flush()
        }

        if (document.body) {
          startObserver()
        } else {
          domReadyListener = () => {
            domReadyListener = null
            startObserver()
          }
          document.addEventListener('DOMContentLoaded', domReadyListener, { once: true })
        }

        // 若 Host 侧尚无调色板，仅做 palette 分片同步，绝不触碰 Host 已有规则组
        fetchHostConfig().then(ok => {
          if (ok && !lifetime.signal.aborted && !hostPaletteLoaded && !pendingPalette && !paletteWriting && Object.keys(state.palette).length > 0) {
            pushPaletteToHost()
          }
        })

        let disposePreview = undefined
        let disposeWindow = undefined
        let disposeOverlay = undefined
        let disposeSlot = undefined

        try {
          if (ctx && ctx.slots && typeof ctx.slots.inject === 'function') {
            disposePreview = ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'dsh-color-text-preview' }, PreviewPortal))
            disposeWindow = ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'dsh-color-text-window' }, PluginWindow))
            disposeOverlay = ctx.slots.inject('shell.overlay', () => ctx.slots.register({ name: 'shell.overlay', id: 'dsh-color-text-ball' }, FloatingBall))
            disposeSlot = ctx.slots.inject('settings.section', () => ctx.slots.register({
              name: 'settings.section',
              id: 'dsh-color-text',
              order: 60,
              label: tr('彩色文字', 'Color text'),
            }, PaletteSettings))
          }
        } catch (error) {
          console.warn('[dsh-color-text] 槽位注入失败：', error && error.message)
        }

        return () => {
          lifetime.abort()
          if (hostLifetime === lifetime) {
            hostLifetime = null
            pendingPalette = null
            paletteWriting = null
          }
          if (domReadyListener) {
            document.removeEventListener('DOMContentLoaded', domReadyListener)
            domReadyListener = null
          }
          if (mediaCleanup) {
            try { mediaCleanup() } catch { /* ignore */ }
            mediaCleanup = null
          }
          if (palettePushTimer) {
            window.clearTimeout(palettePushTimer)
            palettePushTimer = 0
          }
          if (rafId) {
            cancelAnimationFrame(rafId)
            rafId = 0
            scheduled = false
          }
          if (themeObserver) {
            themeObserver.disconnect()
            themeObserver = null
          }
          if (observer) {
            observer.disconnect()
            observer = null
          }
          ownTextWrites = new WeakMap()
          try { revertRichClones(document) } catch { /* 忽略 */ }
          clearStructureQueue()
          ordinaryRoots.clear()
          ordinaryTextNodes.clear()
          ordinarySubtrees.clear()
          richDirtyBlocks.clear()
          for (const t of richTimers) { try { window.clearTimeout(t) } catch { /* 忽略 */ } }
          richTimers.clear()
          try { if (CSS.highlights) CSS.highlights.delete('dsh-ct-selftest') } catch { /* 忽略 */ }
          if (richState.sheet) {
            try { document.adoptedStyleSheets = document.adoptedStyleSheets.filter(sh => sh !== richState.sheet) } catch { /* 忽略 */ }
            richState.sheet = null
          }
          disposeRichHighlights()
          destroyAllPanels()
          unwrapAllRecords()
          try { disposePreview && disposePreview() } catch { /* preview gone */ }
          try { disposeOverlay && disposeOverlay() } catch { /* overlay gone */ }
          try { disposeWindow && disposeWindow() } catch { /* window gone */ }
          try { disposeSlot && disposeSlot() } catch { /* slot already gone */ }
        }
      }

      return { name, inject: ['slots', 'locale'], apply }
    },
  })
})()
