# Changelog

## 2.3.0 (2026-11-29)

- 实验页新增「渲染模式」二选一：
  - 高亮模式（默认）：CSS Highlight API，不移动节点，括号透明但占少量宽度
  - 结构模式：直接包裹 DOM，真正删除括号、排版干净，但会移动 React 节点（有崩溃风险）
- 两种模式都带 ⓘ 悬停说明

## 2.2.5 (2026-11-29)

- 跨格式标记的 `[[色名:` 与 `]]` 通过独立 highlight 设为透明，不再原样显示（字符仍占少量宽度）

## 2.2.4 (2026-11-29)

- 修复 connection.fetch 路由返回 400：Request URL 可能不是绝对地址，`new URL` 增加 base 回退

## 2.2.3 (2026-11-29)

- 高亮样式同时写入 `<style>` 与 `adoptedStyleSheets`，绕过可能的 CSP/样式作用域限制
- 新增「高亮自检」按钮与更详细的诊断（names/cssLen/sheet/firstRange）

## 2.2.2 (2026-11-29)

- 修复认证路由路径：连接层路由必须带 `/api` 前缀，客户端与 Host 统一改为 `/api/dsh-color-text/...`（此前 404 导致配置与会话列表不同步）

## 2.2.1 (2026-11-29)

- 实验页新增「重新应用」按钮与诊断日志（rich/link 状态、块数量、高亮数量）
- 宿主不支持 CSS Highlight API 时输出明确警告，不再静默失败

## 2.2.0 (2026-11-29)

审计修复版：实验性富文本改用 **CSS Custom Highlight API**，不再移动/删除 React 节点。

- P1-01/P1-02/P2-05/P2-06：移除 Range 手术；跨格式标记通过 `CSS.highlights` 上色，开关关闭即清空高亮，行内代码与公式保持完整
- P1-03：Host 路由迁移到 `ctx.connection.fetch` 认证路由；旧宿主自动回退 `webServer` 并保留来源校验
- P2-04：未知色名不再阻断同段后续标记
- P2-07：宿主清空源文本时清理伴生色块；不再回退扫描整个 `body`
- P2-08：高亮重建改为全局 180ms 防抖 + 按块缓存 Range，未变化块不再重新匹配
- P2-09：主题切换时重建高亮；链接强调改由高亮叠加实现，文案改为「提高对比度」
- P2-11：配置区分「未初始化」与「已保存空色板」
- P2-12：配置加入 `rev` 修订号，PUT 带 `baseRev` 冲突返回 409；悬浮球快切改为 `group-targets` 原子写入
- P2-13：会话扫描缓存按模式分离；单次请求新增标题解析上限 40 个、候选上限 500 条
- UX-01/02/03：悬浮球点击时重新识别会话；实验开关跨实例同步；悬浮球改为可聚焦按钮，自建窗口补焦点约束与恢复
- 文档：同步实验功能说明与版本号

## 2.1.6 (2026-11-29)

- 实验性选项新增「让链接更醒目」：链接文字同色系提亮（深色混白 / 浅色混黑）+ 2px 实线下划线、偏移 3px
- 实验页示例增加带链接的段落，可实时对比开关效果

## 2.1.5 (2026-11-29)

- 跨格式标记里的链接文字改为继承标记颜色（含链接内图标），不再被主题链接色盖住

## 2.1.4 (2026-11-29)

- 关闭实验开关时，聊天区里由块级处理包裹的标记也会还原成原文（此前只还原了设置页示例）
- 重新开启时立即重扫当前会话

## 2.1.3 (2026-11-29)

- 修复块级兼容处理从未被调度：flush 里漏了 scheduleRichBlocks（此前只有单节点标记生效）
- 现在含加粗/斜体/代码/公式的跨节点标记会按块进入 260ms 防抖处理

## 2.1.2 (2026-11-29)

- 修复实验性包裹的偏移错误：删除分隔符后内部区间起点应为 start，导致每开关一次括号向前漂移一格

## 2.1.1 (2026-11-29)

- 关闭实验开关时会把已包裹的标记还原成 `[[色名:...]]` 原文（保留内部加粗/斜体等格式）
- 实验页示例增加复杂公式与长段落，便于测试流式表现

## 2.1.0 (2026-11-29)

- 新增「实验性选项」分页：
  - 「兼容 Markdown / LaTeX 的标记渲染」开关（默认关闭）
  - 开启后用块级 Range 包裹：跨加粗、斜体、行内代码、公式的标记也能整体上色
  - 内置实时渲染示例，可当场对比开关效果
- 块级处理带 260ms 防抖，避免流式输出时频繁改动 DOM

## 2.0.8 (2026-11-29)

- 无 react-dom 的宿主环境回退为槽位渲染预览，不再强制内嵌
- 回归测试断言同步到当前版本/图标

## 2.0.7 (2026-11-29)

- 插件图标换回原来的深色磁贴位图 `icon.png`（`icon.svg` 保留在包内，仅文档/预览使用）

## 2.0.6 (2026-11-29)

- 自建设置窗口真正改用不透明表面（之前仍在用半透明 `--dsw-alias-bg-layer-1`），与预览面板统一

## 2.0.5 (2026-11-29)

- 自建设置窗口、预览面板、悬浮球面板统一为同一张不透明表面（深色 #191b21 / 浅色 #f6f7f9），不再透出背景文字
- 颜色下拉等小浮层同步统一

## 2.0.4 (2026-11-29)

- 修复亮度滑条拖不动：palette 事件不再重建行（保留行 id），拖拽不会因行重挂载而中断
- 自建设置窗口与预览面板统一为略实表面（深色 rgba(21,23,29,.965) / 浅色 rgba(247,248,250,.965) + 模糊）

## 2.0.3 (2026-11-29)

- 自建设置窗口背景改回主题令牌 + 模糊，不再接近不透明，介于原生窗口与纯实色之间
- 亮度滑条在 pointerdown 阶段阻断外层冒泡，避免被窗口/浮层抢走拖拽

## 2.0.2 (2026-11-29)

- 预览浮层改经 React portal 挂到 `document.body`，修复原生设置窗口打开时预览被设置窗口盖住（shell.overlay 层叠上下文问题）
- 无 react-dom 时自动回退为原有槽位渲染

## 2.0.1 (2026-11-29)

- 修复客户端未声明 `locale` 注入导致启动报 `cannot get property "locale" without inject`、插件列表整块加载失败

## 2.0.0

### Release Highlights
- **Marketplace & Localization Ready**: Added `locale/zh.json`, `locale/en.json`, `docs/DETAIL.md`, `docs/DETAIL.zh.md`, `docs/preview.svg` (640×300 pure-path vector graphic), vector `icon.svg`, `"private": false`, `"exports"`, `"files"` whitelist, and `dsh.client.inject: ["@deepseek-ai/dsh-client-ui-conversation"]`.
- **Full Light & Dark Theme Support**: Replaced all hardcoded dark surfaces with official `--dsw-alias-*` CSS tokens, added live theme-change observer, and introduced OKLCH-based `autoLightContrast` protection so bright colors (`#ffffff`, `#ffff00`, `#00ffff`) remain readable on light backgrounds.
- **Pure React `shell.overlay` Preview**: Migrated the docked preview panel from imperative `document.body.appendChild` to a declarative React `PreviewOverlay` slot with stack-based multi-window ownership (`panelStack`) and automatic inline fallback.
- **Cold-Start Presets, Bilingual Prompts & Quick Session Switcher**: Added 4 one-click rule presets, `zh`/`en` prompt template switch (`promptLang`), bilingual UI labels, accessible `role="switch"` controls, and current-session rule-group quick toggles inside the floating ball popup.
- **Zip-Bomb-Safe Exact Session Scanner & Security Tightening**: Added frame-size filtered (`<=16KB` compressed, `<=64KB` uncompressed) `.zstd` reverse-frame title extraction with persistent incremental cache, strict port-level `Origin === Host` validation, deduplicated palette menu keys, and strict empty-palette rule filtering (`validColors.has`).
- **75%+ Smaller Package Footprint**: Replaced 119KB `icon.png` and 64KB base64 PNG ball icons with crisp vector SVGs, and added a zero-dependency automated test suite (`npm test`).

## 1.6.3

- Scoped configuration patches (`scope: 'palette' | 'model'`) and serialized atomic Host writes (`configWriteChain`).
- Loopback/CSRF security gate (`Host`, `Origin`, `Sec-Fetch-Site`, `X-DSH-Color-Text`).
- Companion `Text` node architecture for React streaming safety and `conversation.chat.flow` scoped `MutationObserver`.
