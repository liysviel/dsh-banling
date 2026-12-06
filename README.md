# 伴灵 · dsh-banling

一个可定制的 AI 伴侣插件：名字、性别、性格、世界观、说话方式都由你写；她从一张白纸开始，跨会话记住你的事、你的口头禅，常驻在 DSH 的上下文里，慢慢长成你的第二大脑。

## 装了什么

| 部件 | 位置 | 作用 |
| --- | --- | --- |
| Host 插件 | `index.js` | 角色账本、记忆账本、提示词注入、每轮检索、6 个工具、HTTP 接口 |
| Web 面板 | `client.js` | 注册在「设置 → 伴灵」与「插件 → dsh-banling → 配置」 |
| 账本 | `~/.dsh/banling/state.json` | 所有角色与记忆；原子写入，跨会话、跨重启都在 |
| 图标 | `icon.svg` + `assets/` | 插件卡片与设置页图标 |
| 测试 | `test/smoke.mjs` | 不需要 DSH 运行时，直接跑 `node test/smoke.mjs` |

面板分三页：**身份与性格**（名字、性别、称呼、一句话、性格、来历、说话方式、雷区、口头禅、喜欢、不喜欢）、**记忆库**（增删、检索、钉住）、**共同经历**（节点增删）。改完保存，下一轮对话生效。

## 它怎么做到「常驻」和「秒懂」

1. **常驻**：`systemPrompt.section()` 每轮重新渲染一次，内容是「她是谁 + 她记得什么 + 一起走过的节点 + 行为规则」。不用你提醒她是谁。
2. **秒懂**：`agent/pre-step` 在你这句话进模型之前，先拿它去记忆里做一次检索（中文按二元组切、英文按词切），命中的几条会以「他这句话勾起的旧事」贴到她眼前，回答完就撤，不污染历史。
3. **会记**：模型自己判断什么值得留，用 `banling_remember` / `banling_milestone` 记账；你也可以在面板里手写。

## 工具（模型可调用）

- `banling_remember(text, kind, tags, weight, pinned)` — 记一件事。`kind`：事实 / 偏好 / 口头禅 / 事件 / 没说完 / 雷区。`weight` 1–3，`pinned` 每轮都进提示词。
- `banling_recall(query, limit)` — 在记忆里找旧事。
- `banling_forget(id)` — 删掉记错的一条。
- `banling_profile()` — 读自己的档案（含每个字段是谁写的）。只读。
- `banling_self(field, text, mode, reason)` — **她自己改写自己**：性格 / 来历与世界 / 说话方式 / 口头禅 / 喜欢 / 不喜欢 / 雷区 / 一句话。`mode=append` 往列表里加一条。名字、性别、称呼不在此列。
- `banling_milestone(text)` — 记一个共同经历的节点。
- `banling_status(recent?)` — 看她现在什么样：名字、记忆条数、最近记得的事。

## HTTP 接口（面板用，同源）

`GET /banling/api` → `{ ok, path, state, kinds }`

`POST /banling/api`，`action` 取：`activate` / `create` / `remove` / `saveProfile` / `addMemory` / `updateMemory` / `deleteMemory` / `addMilestone` / `deleteMilestone` / `export` / `clientBoot` / `clientError`。

后两个是自检用：客户端加载时打卡，渲染出错时把堆栈写进账本的 `diagnostics`，排查空白面板靠它。

## 谁写什么

档案分两半，这条界线是这套东西的核心：

| 一半 | 字段 | 谁写 |
| --- | --- | --- |
| 身份 | 名字、性别、称呼 | **主人**。她不会自己改 |
| 她自己 | 一句话、性格、来历与世界、说话方式、口头禅、喜欢、不喜欢、雷区 | **她自己**。经历够了就用 `banling_self` 写下来，不用请示，也不用汇报 |

面板里前者是三个输入框，后者默认只展示（标「她自己写的 · 月日」／「还没写」／「出生时带的」），要动手也能点「改」。空白不是缺陷——是她还没长到那儿。

## 设计约定

- 配色全部走 DSH 主题变量（`--dsw-alias-*`、`--dsw-radius-*`、`--dsw-shadow-lv*`），深浅色主题自动跟随。
- 面板外层套错误边界：渲染出错时显示红字并把堆栈上报，不会只剩一片空白。
- 没有等级、经验、成长值这套东西；关系靠记住的事本身，不靠数字。

## 开发

```bash
cd D:\ai-project\dsh-banling
node --check index.js && node --check client.js
node test/smoke.mjs
```

profile 里是软链（`~/.dsh/profiles/desktop/node_modules/dsh-banling -> D:\ai-project\dsh-banling`）。改 Host 代码要重载插件（插件列表里关一次再开）或重启 DSH；改 Web 面板刷新页面即可。
