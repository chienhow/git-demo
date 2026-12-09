---
name: wechat-miniprogram-cloud-delivery
description: 把微信小程序（微信云开发）项目从需求澄清、设计、代码落地、本地验证，到真实编译、云函数部署、真机自动化验证、提审材料准备的全流程交付方法论。适用于用户要求"做一个/改造一个微信小程序""从零交付小程序""用微信开发者工具真实编译/上传/提审""云开发项目要能真跑起来并准备提审"等场景。含单云函数 action 路由架构、四层验证体系、开发者工具 CLI 踩坑、订阅消息配置、无 git 回滚策略。当用户提到小程序 + 云开发 + 要真实跑通/提审时触发。
agent_created: true
---

# 微信小程序云开发全流程交付

## 用途

把「微信小程序 + 微信云开发」项目从一句话需求，交付到「真实编译通过 + 云函数部署 + 真机验证 + 提审材料齐备」的可复用工作流。核心价值不是写代码，而是把**踩坑才有的硬结论**固化下来——CLI 端口、自动化验证、订阅消息限制、回滚策略、四层验证。

## 何时使用

- 从零做或大改一个微信小程序，且用微信云开发（云函数 + 云数据库）。
- 用户要求「真实编译」「别让我手动操作」「准备提审材料」「上传体验版」。
- 需要在真实云环境验证代码是否生效，而不只是本地 mock。

## 核心原则（先读，决定成败）

1. **绝不编造外部资源 ID**：AppID、云环境 ID、订阅消息模板 ID、云调用权限——这些是微信账号下的真实资源，只能来自用户提供或云函数运行时读取。编一个假 ID 填进去会导致功能必然失败，且误导用户以为配好了。
2. **先备份再改**：无 git 时，复制整个项目目录做回滚基线，再在副本上改。原项目保持不动。
3. **不可逆操作先确认**：上传体验版、提交审核、发布、删除数据、写生产库——声明清单、等明确表态才做。「随便」「都行」不算确认。
4. **只读验证优先**：真实云验证默认只调只读 action，或用会被权限/参数校验提前拒绝的调用，绝不污染真实业务库。

## 工作流（7 阶段）

按顺序执行，每阶段产出物见括号。详细命令和踩坑见 `references/`。

### 阶段 1 · 需求澄清与业务口径确认

先把模糊需求拆成可执行的硬口径，再动手。用「点（单条数据）—线（流程/状态机）—面（角色与页面）」三维梳理。

必须确认的维度（缺失就用 AskUserQuestion，最多 3 个、给选项）：
- 使用范围（内部 / 公开）、角色划分（谁用什么）
- 核心状态机（有哪些状态、如何流转、如何取消）
- 数据去留（保留旧数据？旧集合如何处理）
- 是否涉及计价/支付/评价/定位——不做的要显式排除
- 权限与鉴权方式（码登录 / 微信登录 / 混合）

产出：一份业务口径清单（可直接作为 README 骨架）。

### 阶段 2 · 设计稿（可选，用户要界面规划时）

按页面清单逐一输出：页面名、角色、核心元素、状态。设计稿与代码分离，避免边设计边写码。

### 阶段 3 · 代码落地

1. **复制基线**：`cp -r <原项目> <新项目>`，改 `project.config.json` 的 projectname。**原项目不动**。
2. **后端**：单云函数 `api`，用 `action` 路由集中分发（`switch(action)`）。openid 从 `cloud.getWXContext()` 取，不信任前端传的身份。集合自举（云函数启动时 ensureCollections）保证新集合自动创建。
3. **前端**：公共层（app.js/wxss/api.js/date.js）+ 页面四件套（js/wxml/wxss/json）。WXML 不支持 `indexOf()` 等 JS 方法，改数据驱动。
4. **权限**：所有管理 action 服务端 `requireAdmin/requireDriver` 校验，前端隐藏入口只是体验，不是安全边界。

架构细节见 `references/cloud-function-architecture.md`。

### 阶段 4 · 四层本地验证（全绿才能进真实环境）

| 层 | 脚本 | 验证内容 |
|---|---|---|
| 逻辑 mock | `mock-*.test.js` | 用内存数据库模拟云数据库，跑完整业务链路（生成/派单/状态机/取消/审核） |
| 原生校验 | `native-check.js` | 页面四件套齐全、WXML 标签与括号配对、WXSS、路由合法 |
| 静态自检 | `selfcheck.js` | 残留旧标识、action 引用、字符串拼写 |
| 页面联调 | `e2e-pages-v7.js` | 15 页加载 + 事件方法齐全（静态结构层面） |

再加 `node --check` 逐个检查 JS 语法。脚本模板见 `scripts/` 和 `references/verification-playbook.md`。

**断言失败先分类**：是测试断言写错，还是真 bug？改断言前先确认真实行为。曾出现「撤销取消被状态机提前跳过」真 bug，也出现过多次「断言写错」——不要一律改断言。

### 阶段 5 · 真实编译与云函数部署

用微信开发者工具 CLI，不用 GUI 手点。完整命令、端口、管道陷阱见 `references/devtools-cli-pitfalls.md`。

关键步骤：
1. 确认 CLI 登录：`cli islogin` → `{"login":true}`
2. 编译：`cli preview --project <path> --port <IDE服务端口> ...`
3. 部署云函数：`cli cloud functions deploy --env <envId> -r --names api --project <path>`
4. 上传体验版：`cli upload -v <版本> -d "<说明>" --project <path>`（**需用户明确确认时机**）

Windows 注意：`.bat` 用 PowerShell 调，Bash 直调会因路径空格报错。CLI 若调 `reg.exe` 被安全软件拦，让用户从程序黑名单移除 `reg.exe`，不要反复重试。

### 阶段 6 · 真机自动化验证

先开自动化端口，再用 `miniprogram-automator` 在模拟器里真实调用云函数。端口启动的坑见 `references/devtools-cli-pitfalls.md`——这一步曾反复失败，正确做法务必照参考文档。

1. **只读云验证**：`e2e-cloud-v83.js` 模板——探登录、集合自举、新 action 识别、已移除 action 返回未知、权限/参数校验。全程只读。
2. **真机页面遍历**：`e2e-device-pages.js` 模板——逐页 `wx.reLaunch`，确认渲染、无 console 报错。

模拟器身份通常为 guest（未绑定），负责人专属 action 会返回「仅负责人可操作」——这是正确表现，不是 bug，断言要按身份分类。

### 阶段 7 · 提审材料与交付

- 桌面建材料目录：提审清单、功能截图、测试账号、审核备注、预览二维码、详细报告。
- 报告里如实列出：验证结果、已知限制、需用户提供的外部资源、未完成项。
- **不擅自上传/提审/发布**。列清单、等确认。

## 订阅消息（涉及微信通知时必读）

模板 ID 和关键词字段名是微信平台真实资源，**不能猜、不能编**。可靠做法：把真实模板 ID 写进配置，云函数用 `cloud.openapi.subscribeMessage.getTemplateList({})` 运行时拉取模板 content，正则解析 `{{thing1.DATA}}` 真实 key，按中文关键词语义映射。字段名来自微信，不臆造；同步失败静默降级为站内提醒。

完整实现与权限声明见 `references/subscribe-message.md`。

## 验证基线（本次实战数据，供对照）

同类项目最终达到：逻辑 mock 59/0、页面联调 60/0、native 0/0、selfcheck FAIL 0、真机页面遍历 15/15、真实云只读 33/0、真实编译通过（约 100 KB）。

## Resources

- `references/cloud-function-architecture.md` — 单云函数 action 路由、状态机、权限校验、集合设计
- `references/devtools-cli-pitfalls.md` — 开发者工具 CLI 全部踩坑（端口/管道/reg.exe/automator 兼容）
- `references/subscribe-message.md` — 订阅消息模板 ID、字段自动同步、云调用权限
- `references/verification-playbook.md` — 四层验证脚本设计、断言分类、真机验证模板说明
- `scripts/e2e-cloud-readonly.template.js` — 真实云只读验证脚本模板
- `scripts/e2e-device-pages.template.js` — 真机页面遍历脚本模板
