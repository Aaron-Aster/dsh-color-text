# Changelog

## 2.5.18 (2026-12-01)

- 结构模式混合降级：含控件/元素 ID 或非叶子块的段落改用高亮着色，保留文件引用、按钮的可点击性（括号会留少量透明占位）
- 切到高亮模式或关闭实验时清理降级高亮

## 2.5.17 (2026-12-01)

- 「模型使用」页把「+ 新建规则组」移到规则组列表上方
- 规则组的补充提示框改为自适应高度，聚焦和输入时随内容增高

## 2.5.16 (2026-11-30)

- 注入提示词去掉「每条规则只在对应语义出现时使用，不得堆砌」这条硬性规定，后续条目重新编号；设置页预览同步

## 2.5.15 (2026-11-29)

- 修复标记内文以单个 `]` 结尾时被吞掉：闭合判断改为最后两个 `]`（`\]\](?!\])`），并把富文本色名范围与普通路径统一
- 本地开发恢复为 link 安装（npm 2.5.14 仍在线）

## 2.5.14 (2026-11-29)

- 定向回收直接移除的 Text，保留同批移动时的伴生着色。
- 流式结束只重新排队受影响块。会话槽位变更限于已有或新加入的聊天根。
- 颜色刷新先处理待处理宿主记录，区分插件写入和宿主清空。

## 2.5.13 (2026-11-29)

- 颜色刷新末尾丢弃插件自身写入，修复“更新文本 + 立即改亮度”后正文消失
- 真实删除路径按 removedNodes 子树清理伴生记录与克隆（此前补丁未命中运行路径）
- 祖先属性变化只映射到实际 flow/预览根，聊天外内容不再占用结构队列
- 观察器补 data-slot，纯槽位切换会触发根归属更新
- 性能提示按深浅主题使用显式高对比色

## 2.5.12 (2026-11-29)

- 移除子树时按子树清理伴生记录，不再全量扫描 activeRecords
- 结构刷新根只登记真正的聊天 flow / 预览根，祖先属性变化不再把整页加入队列
- 监听 data-slot 变化，切会话根时及时更新归属
- 颜色刷新先处理挂起的清空记录，避免旧文本被重建
- 性能提示改为随主题配色，并按当前模式分别说明开销

## 2.5.11 (2026-11-29)

- 实验性选项增加醒目提示：兼容渲染会明显拖慢整体渲染，仅在需要跨格式标记时开启

## 2.5.10 (2026-11-29)

- 普通标记按新增子树与改动的 Text 进行增量着色，首次挂载和新会话根仍全量处理。
- 结构模式在动画帧内分批着色，取消 220 ms 等待并统一清理待执行任务。

## 2.5.9 (2026-11-29)

- 撤销嵌套列表父项的克隆（会改阅读顺序、父子克隆互相覆盖）；恢复严格叶子约束
- 调度收集 addedNodes 中的新候选块，同批新增+更新不再漏渲染
- 流式只阻止该块创建/重建克隆，同根其它块的失效清理照常执行
- 脏集合按当前模式登记，停用/切模式清空，避免保留已卸载 DOM
- 结构定时器在触发/停用/卸载时归零并移出集合，重载后可恢复
- 结构 pass 清理断链节点

## 2.5.8 (2026-11-29)

- 结构模式改为全局单次防抖（220ms），不再为每个块起 timer
- 只处理本轮 MutationRecord 标脏的块；首次进入才全量扫描
- 流式期间整根跳过结构处理
- 可见性检查不再逐级 getComputedStyle，改用属性选择器 + 块自身样式
- 高亮缓存按脏块失效，未变化块不再重复 innerHTML 比较

## 2.5.7 (2026-11-29)

- 按计算样式判断结构克隆的可见性，统一释放源属性与克隆记录，并处理源移出聊天根。
- 限定高亮的逻辑块边界，避免引用与内层段落重复登记 Range。
- 模型草稿保留独立基础修订号，冲突提示可保留草稿或取消编辑以查看最新配置。
- 色板仅在远端分片未变化时重试一次，停用后终止请求生命周期。
- 验证配置写入形状，补分片校验和同修订号并发测试。

## 2.5.6 (2026-11-29)

- 释放克隆改为空操作保护：没有活跃克隆/快照时不改写宿主属性
- 宿主本来隐藏（display:none 或 aria-hidden=true）的段落跳过，不生成克隆
- 克隆保留宿主原有 display/aria；快照在成功恢复后删除，重新着色时重新采集
- 容器筛选前先释放已有克隆（新增块级子元素不再显示旧内容）
- 高亮缓存在 childList 变更时按块失效
- 色板 409 自动重试预算为一次，定时器可被停用清理
- 模型 409 后标记冲突并拒绝继续整组写入，不再自动附带新 rev；设置页挂载时重新拉取配置
- 无 scope 的整份写入要求 palette 与 groups 数组

## 2.5.5 (2026-11-29)

- 克隆不再复制插件写入的隐藏状态；原始 display/priority/aria 独立保存并精确恢复
- 所有提前返回路径先释放旧克隆并恢复源（无标记、代码内、流式、含控件）
- 调度不再因缺少标记而跳过已有克隆的块
- 偏移映射在节点边界处归入下一节点，修复代码外标记被误跳
- 高亮缓存比较实际文本节点身份，同 HTML 替换也能失效
- Host 所有写入形状都要求整数 baseRev
- 客户端把已初始化的空色板应用为真正空色板
- 色板 409 重试限制为一次；模型 409 吸收服务器 rev 但仍不覆盖草稿
- 结构模式链接强调、主题/亮度刷新覆盖所有已挂载预览根

## 2.5.4 (2026-11-29)

- 恢复 Cordis `inject = ['connection']`（对象式声明会被当成实际依赖名，导致插件不启动）
- 克隆生命周期：源消失/移除、变成普通文本、无有效标记时删除克隆并精确恢复原 display/aria 属性
- 克隆缓存改用 innerHTML 签名，覆盖孙级结构与属性变化
- 含按钮/输入控件的块不克隆，保留宿主交互
- 候选块排除包含块级子元素的容器（引用内跨段/表格跨单元格不再整段搬移）
- 文本映射包含 MathML/SVG 文本，避免克隆里删掉公式
- 行内代码内部的标记跳过，不改写代码内容
- 高亮缓存改用 innerHTML 签名；所有已挂载预览根参与高亮
- 流式结束（data-streaming 移除）会触发重新扫描
- 取消/触发的定时器同步从集合移除；自检定时器纳入卸载清理
- CAS 收紧：带 scope 的 PUT 必须提供整数 baseRev，移除 legacy 放宽；无 scope 整份写入同样校验
- 字节限额按 UTF-8 字节计算
- 调色板分片写入会真正置 `paletteInitialized: true`

## 2.5.3 (2026-11-29)

- 结构模式调色板/亮度变更会重建克隆（此前只跟主题）
- 会话列表陈旧响应按请求序号丢弃
- DOM 模式文本映射包含行内代码，修复跨 code 标记丢内容
- 服务依赖改为可选（connection / webServer），旧宿主回退可达
- 带 scope 的 PUT 必须提供整数 baseRev（显式 legacy 头除外）；409 返回当前配置供客户端重试
- 调色板 409 自动读取新 rev 并重试一次；模型冲突不再自动覆盖草稿

## 2.5.2 (2026-11-29)

- 修复结构模式无限重建克隆导致界面卡死/崩溃：缓存按源文本判等，不再用克隆文本比较
- 结构模式预览日志改为 debug 开关控制

## 2.5.1 (2026-11-29)

- 高亮缓存校验子节点身份，避免同文本重渲染复用失效 Range
- 高亮匹配文本与 Range 使用同一份文本节点映射
- 链接高亮裁剪到与正文的实际交集；修复四位 hex 解析
- 结构模式：主题切换重建克隆、停用清理克隆/定时器/自检高亮/构造样式表
- 所有已挂载预览根参与模式切换与关闭清理
- 偏好迁移在初始化时立即写回
- Host：未知 scope、畸形 group-targets、未知组返回 400 且不写盘；目标去重并限 100 条；模型分片不再修改 paletteInitialized

## 2.5.0 (2026-11-29)

- 结构模式改为「克隆渲染」：原块设为隐藏，旁边插入处理后的克隆，不再移动 React 持有的子节点
- 认证路由补 `requestBody: 'buffered'`（修复 GET 在桥接层提前失败/400）
- PUT 读取前先检查 Content-Length
- 结构模式未知色名不再阻断后续标记
- 空色板 `paletteInitialized` 时视为同步完成
- 高亮诊断日志改为需 `localStorage['dsh-color-text:debug']='1'` 才输出

## 2.4.1 (2026-11-29)

- 链接强调恢复为「同色系提亮 + 实线下划线」，去掉灰底

## 2.4.0 (2026-11-29)

- 修复链接强调从未生效：selectNodeContents(a) 的边界落在 <a> 元素上而不是文本节点，导致偏移映射失败；改为取锚点内首尾文本节点

## 2.3.9 (2026-11-29)

- 链接强调改为半透明背景色；链接范围改按字符偏移计算，避开 Range 比较的边界问题

## 2.3.8 (2026-11-29)

- 高亮模式的链接强调改用 JS 计算的提亮色 + 简单下划线（去掉可能不被 ::highlight 支持的下划线粗细属性）

## 2.3.7 (2026-11-29)

- 关闭实验开关时同时还原设置页预览区（此前只还原了聊天区，示例仍保持渲染）

## 2.3.6 (2026-11-29)

- 模式迁移版本提到 3，确保旧存档一定落到结构模式
- 单选标签与说明文案更新：结构模式标注「默认」，说明改为两种模式的取舍

## 2.3.5 (2026-11-29)

- 结构模式设为默认并做一次性偏好迁移（旧存档中的 highlight 会被改为 dom，之后尊重用户选择）

## 2.3.4 (2026-11-29)

- 修复结构模式内部 emphasizeLink 调用未改名导致的异常
- 结构模式改为实验功能的默认模式

## 2.3.3 (2026-11-29)

- 修复结构模式内部仍调用旧函数名（collectTextNodes/pointAt/makeRange 等）导致处理被异常捕获、预览不生效

## 2.3.2 (2026-11-29)

- 修复结构模式定时器调用旧函数名 `processRichBlock` 导致的 ReferenceError

## 2.3.1 (2026-11-29)

- 结构模式预览增加诊断日志（模式、块数、含标记块数、包裹结果）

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
