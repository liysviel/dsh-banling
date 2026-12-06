# 发布到插件市场（dshmarket / Discover）

> 当前状态：仓库 <https://github.com/liysviel/dsh-banling> 已推送；目录 PR [#21440](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/pull/21440) 已提交、等合并；npm 版本未发（本机无 npm 登录）。

「dshmarket」有两个入口，背后是同一份社区目录：

| 入口 | 读的是什么 |
| --- | --- |
| 安装了 `dshmarket` 插件 → **插件 → 插件市场**页签 | `https://github.com/awesome-dsh-plugin/awesome-dsh-plugin` 的 `data/plugins/*.yml` 生成的列表（站点 `awesome-dsh-plugin.com`，镜像 `dshmarket.com`） |
| DSH 自带 **插件 → 发现（Discover）→ 索引源** | format 1 索引：`https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`（由同一个仓库的脚本生成并自动发到 npm） |

所以「发布到 dshmarket」= **把插件放进 awesome-dsh-plugin 这份目录**。不是上传到某个后台，也没有审核后台账号——一个 YAML 文件的 PR。

## 0. 硬性条件（先自检，都过了再提 PR）

- [x] `package.json` 里有 `dsh.bundle.patch`，且 `cordis.patch.yml` 在仓库根 —— 本包已满足（只有 `dsh.client` 的包**不可安装**，这是最常见的被拒原因）
- [x] 有真实可用的代码，不是占位仓库 —— `index.js` + `client.js` 是完整实现，`node test/smoke.mjs` 可自证
- [ ] 仓库建在 GitHub 上，**创建满 1 天**（CI 自动查）
- [ ] 仓库加了 topic **`dsh-plugin`**
- [ ] 描述属实、只讲功能、不带营销词

## 1. 建仓库并推上去（`liysviel` 已填好）

`package.json` 的 `homepage` / `repository` / `bugs`、`market/liysviel__dsh-banling.yml` 都已经指向 `github.com/liysviel/dsh-banling`，本地 `git init` 和首次提交也做完了，只剩「建远端 + 推」：

```sh
cd /d/ai-project/dsh-banling
git remote add origin https://github.com/liysviel/dsh-banling.git
git push -u origin main
```

远端要先在 <https://github.com/new> 建一个**空的 public 仓库**，名字 `dsh-banling`，**不要**勾 README / .gitignore / license（勾了会推不上去，得先 `git pull --rebase`）。

## 2. 发 npm（推荐，但不是必需）

- 发了：目录索引里会带版本号，DSH 的「发现」页可以直接点安装，`dshmarket` 的更新检测也能用。
- 不发：GitHub-only 条目照样能被收录，用户用 `dsh plugin add github:liysviel/dsh-banling` 装。

注意本机 npm 默认 registry 是淘宝镜像（`npm.taobao.org`），**只能读不能发**，必须显式指到官方：

```sh
npm login --registry=https://registry.npmjs.org
npm publish --registry=https://registry.npmjs.org
```

打包内容已核对（13 个文件，106.7 kB）：`index.js`、`client.js`、`cordis.patch.yml`、`locale/*.json`、`icon.svg`、`assets/icon-256.png`、`docs/`、`LICENSE`、`README.md`。`assets/icon-256.png` 是 `/banling/icon.png` 路由的真相，别从 `files` 里删。

## 3. 提 PR：只加一个文件

Fork `https://github.com/awesome-dsh-plugin/awesome-dsh-plugin`，新建 `data/plugins/<owner>__dsh-banling.yml`（文件名必须由 `url` 推出：`owner__repo.yml`，全小写）：

```yaml
url: https://github.com/liysviel/dsh-banling
name: liysviel/dsh-banling
category: identity
description:
  en: A customizable AI companion whose persona, worldview and way of speaking you write, who grows from a blank page, remembers your facts and catchphrases across sessions, and injects herself into every turn as a second brain.
  zh: 可定制的 AI 伴侣：性格、世界观、说话方式由你写，从零开始一起长，跨会话记住你的事和口头禅，常驻上下文当第二大脑。
icon: https://raw.githubusercontent.com/liysviel/dsh-banling/main/assets/icon-180.png
```

- `category` 只能取：`agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun`。这个插件主打人格与陪伴 → `identity`；想强调记忆就换 `memory`（别两个都占）。
- `icon` 必须是 **GitHub 图床上的位图**（png/jpg/webp），**不收 svg** —— 所以仓库里放了一份 `assets/icon-180.png`。路径里的分支名要真存在（默认 `main`）。
- `description` 里出现 `: `（冒号+空格）必须给整行加引号，否则 YAML 当嵌套键解析。上面 `en` 特意避开了冒号。
- 可选 `tarball:`——只有「从源码装不上」的插件才需要预构建包；本包是纯 JS，不需要。
- 不要写注释、不要手改 README（两个 README 由脚本从 `data/plugins/*.yml` 生成，合并后在 main 上自动重跑）。

PR 标题随意，正文写一句「新增 dsh-banling：可定制 AI 伴侣插件」+ 安装命令即可。

## 4. 本地先自检（可选但省一次红叉）

```sh
git clone https://github.com/awesome-dsh-plugin/awesome-dsh-plugin
cd awesome-dsh-plugin
npm ci && node scripts/generate-readme.mjs
```

它跑的就是 CI 那套条目校验：文件名 slug、`url` 形状、`category` 取值、`description.en` 非空单行、`icon` 是否为 GitHub 上的位图。非零退出会打印具体哪里错。

## 5. 合并之后

- 目录站与 `dshmarket` 的列表会随下一次构建出现（`dsh-plugin-catalog` 只在内容变化时发版，版本形如 `2026.1206.32024`）。
- DSH 的「发现」页读的是 jsDelivr 上的 `index.json`（15 秒超时，比 GitHub Pages 稳），所以**索引源填这一个地址**：
  `https://cdn.jsdelivr.net/npm/dsh-plugin-catalog/index.json`
- 有 npm 版本后，发现页会显示 `installed / update-available`，并给出精确安装参数 `dsh-banling@0.2.0`。
- 后续更新：改代码 → 提版本号 → `npm publish` → 目录里的版本会在下一次构建刷新；**条目文件不用改**（`url`/`name` 不变）。仓库归档或长期停更会被定期扫描并移除。

## 6. 不想上市场，只想自己人装

```sh
dsh plugin --profile desktop add github:liysviel/dsh-banling
# 或者用打好包的 tgz
dsh plugin --profile desktop add https://github.com/liysviel/dsh-banling/releases/download/v0.2.0/dsh-banling-0.2.0.tgz
```

桌面版的 profile 是 `desktop`；写 `web` 会装进 `profiles/web`，桌面端看不见。
