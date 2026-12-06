新增 dsh-banling：可定制的 AI 伴侣插件

## 这个插件

给每个用户一个可以自己塑造的常驻助手：

- **身份可配**：名字、称呼、性别由主人定；性格、来历、世界观、说话方式、口头禅、喜欢/不喜欢、雷区由它自己在使用中写下来（`banling_self`），面板里标明每个字段是「她自己写的」还是「你改的」。
- **跨会话记忆**：事实 / 偏好 / 口头禅 / 事件 / 没说完 / 雷区六类，可钉住（每轮都进上下文），账本落在 `~/.dsh/banling/state.json`，可导出 Markdown。
- **常驻上下文**：每轮把她的人格与记忆渲染成一段系统提示，配合 `agent/pre-step` 在断档时自动接回。
- **面板只在设置里**：设置 → 伴灵，三个页签（身份与性格 / 记忆库 / 共同经历），全部走 DSH 主题变量，深浅色自动跟随。

## 安装

```sh
dsh plugin --profile desktop add dsh-banling
# 未发 npm 时
dsh plugin --profile desktop add github:liysviel/dsh-banling
```

`package.json` 声明了 `dsh.bundle.patch`（`cordis.patch.yml`），Host 侧注册 4 个工具 + 1 段系统提示 + `/banling/api` 路由，客户端侧注册 `settings.section` / `settings.section.icon` / `plugins.bundle.config` 三个槽位。

## 自检

```sh
node test/smoke.mjs   # 30 项，exit 0
```

目录条目文件：`market/liysviel__dsh-banling.yml`，提交到 `data/plugins/liysviel__dsh-banling.yml`。
