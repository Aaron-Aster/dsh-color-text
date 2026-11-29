# dsh-color-text 审计与性能评估（v1.6.3）

> 审计对象：`dsh-color-text` 1.6.3（Host 系统提示注入 + Client 渲染双端插件）
> 更新时间：2026-11-29（完成真实会话扫描、并发竞态、跨站安全与 10,800 帧流式压测验收）

---

## 1. 结论摘要

| 维度 | 结论 |
|---|---|
| Token 消耗 | 未启用注入或无有效规则时 **0 增量**；启用有效规则后每轮约 **120–300 Token**（总注入硬上限 8,000 字符） |
| 网络与路由安全 | **零外网请求**；仅注册本机 `/dsh-color-text/config.json`（`GET`/`PUT`）与 `/dsh-color-text/sessions.json`（`GET`），校验 `Host`、`Sec-Fetch-Site`、`Origin` 与 `X-DSH-Color-Text: 1`，随插件停用自动注销 |
| 数据落盘 | Host 侧 `<DSH_HOME>/storages/dsh-color-text.json` 与 `dsh-color-text-sessions.json`（随机后缀 `.tmp` 原子替换 + 串行写队列）；Client 侧 `localStorage` 缓存调色板与悬浮球位置 |
| 注入与插值安全 | 宿主 `SystemPrompt` 不对变量值二次扫描 `{{}}`（无模板崩溃风险）；组名与规则 `when` 均已剥离控制符、换行符与分隔括号 |
| React 兼容性 | 保留宿主原始 `Text` 节点的非破坏性伴生 `<span data-dsh-color-wrap>` 架构；10,800 帧（3 分钟 60fps）富文本流式压测 **0 报错**，帧均耗时 `< 0.9 ms` |
| 多窗口与状态同步 | `palette` 与 `model` 采用分片 `PUT` 独立更新；预览浮层采用 `panelStack` 栈管理，多设置入口同开不抢占、不遮挡、不冲刷未保存草稿 |

---

## 2. 1.6.3 关键加固与实测指标

1. **跨源安全与路由生命周期**：跨源 `POST`/`PUT` 请求 100% 返回 `405`/`403`；插件停用后残留路由数为 `0`，热重载后配置实时同步至新实例。
2. **并发原子写**：20 路并发 `PUT` 请求在串行队列与随机后缀 `.tmp` 下成功率 `100%`（原 1.6.2 共享 `.tmp` 10 路并发失败 6 路）。
3. **本机 112 个真实 `.zstd` 会话日志核对**：倒序按帧提取最后一条 `session/title` 事件，本机 18 个可见会话标题准确率从 `39%`（7/18）提升至 **`100%`（18/18）**，首次索引冷扫 `冷扫约 2s（12ms 时间片让出，暖缓存 <1ms）`，二次缓存命中 `< 1 ms`。
4. **已知合理取舍**：
   - 跨独立 HTML 行内元素（如 `[[红:**加粗**]]`）不跨节点染色；
   - 同一会话中途切换规则组无法抹除历史消息中已出现的标记样式，建议在新会话应用新规则组。


---

## 15. 2.0.0 发布版合并记录（2026-11-29）

合并第三方发布级升级（v2.0.0），内置回归套件 `tests/run-tests.mjs` 全部通过（6/6）：

1. 插件市场元数据：`private:false`、`locale/zh.json` `locale/en.json`、`docs/DETAIL*.md`、`docs/preview.svg`、`icon.svg`
2. 深浅色主题：表面改用 `--dsw-alias-*` 令牌，监听 `body[data-ds-dark-theme]` 实时切换；浅色下过亮颜色自动按 OKLCH 压暗（`autoLightContrast`）
3. 预览浮层改为纯 React `PreviewOverlay`（`shell.overlay`），保留 `panelStack` 多窗口栈与窄窗内嵌回退
4. 模型使用页新增 4 套预设（极简重点 / 代码排障 / 学习总结 / English concise）与 `promptLang` 中英模板
5. 悬浮球支持当前会话规则组快切
6. 安全：严格端口级同源校验、请求体超限预挂载 catch、`.zstd` 帧大小过滤 + 单帧解压上限、空色板零注入
7. 体积：`icon.svg` + 内联矢量悬浮球图标替代 119KB PNG 与 base64，gzip 包体积下降约 71.6%

审计方实测：本机 112 个真实日志、18 个侧栏会话标题（含 37.7MB/32.5MB 大日志）100% 命中最新重命名。


---

## 16. 2.2.0 审计修复记录（2026-11-29）

针对第三方审计（v2.1.6）：

**已修复**
- P1-01/P1-02/P2-05/P2-06：实验富文本从 DOM Range 手术改为 CSS Custom Highlight API；节点不再移动，开关=清空高亮
- P1-03：路由迁移到 `ctx.connection.fetch`（宿主认证），无 Connection 的旧宿主回退 `webServer` 并保留 Host/Origin/Sec-Fetch-Site/自定义头校验
- P2-04：未知色名跳过并继续扫描同段后续标记
- P2-07：外部清空源文本时清理伴生色块；移除 `body` 兜底扫描
- P2-08：全局 180ms 防抖 + 按块缓存已算好的 Range；未变化块不重新匹配
- P2-09：主题切换重建高亮；链接强调改为高亮叠加
- P2-11：`paletteInitialized` 区分未初始化与空色板
- P2-12：`rev` 修订号 + 409 冲突处理；悬浮球 `group-targets` 原子写入
- P2-13：会话扫描缓存按 indexed/all 分离
- UX-01/02/03：会话重识别、实验开关跨实例同步、按钮语义与焦点管理

**仍未完全覆盖（下一轮）**
- P2-08：仍按内容根枚举块（只做 textContent 比较），未按 MutationRecord 精确标记脏块
- P2-13：已限制单次请求新增标题解析 40 个、候选 500 条；文档中的「100% 准确」仅限已验收样本
- P2-09：`color-mix` 对比度未逐个常用色实测；浅色主题的实际可读性需真机验收
- UX-02：会话列表只丢弃陈旧响应，未做请求级去重

**未做真机验收**：CSS Highlight API 在 DSH 桌面端（Electron 44）的实际渲染、流式期间的 Range 有效性、真实 KaTeX 结构。
