# hello-xhxy

[访问 Hello xhxy 博客](https://fanyongqing7.github.io/hello-xhxy/)

[浏览全部文章](https://fanyongqing7.github.io/hello-xhxy/blog/)

[订阅 RSS](https://fanyongqing7.github.io/hello-xhxy/feed.xml)

[阅读 JavaGuide 章节目录](https://fanyongqing7.github.io/hello-xhxy/java-guide/)

[比较三版首页设计](https://fanyongqing7.github.io/hello-xhxy/designs/)

## 目录结构

```text
hello-xhxy/
├── content/                  # 按分类和文章维护知识与博客内容
│   ├── blog/                 # 博客文章源
│   │   ├── categories.json   # 分类定义与对应的知识库章节
│   │   └── <slug>/index.md   # 一篇文章一个目录，目录名即文章地址
│   ├── guide.json            # files 数组指定问答文章拼接顺序
│   ├── java/
│   │   └── java-基础面试题总结-上/
│   │       ├── index.md      # 每篇文章独立维护
│   │       ├── images/       # 图片目录示意，按需创建
│   │       └── files/        # 附件目录示意，按需创建
│   ├── ai/
│   ├── database/
│   ├── computer-science/
│   ├── algorithms/
│   ├── architecture/
│   ├── distributed/
│   ├── career/
│   └── reference/            # 全书概览与资料来源
├── src/                      # 人工维护的静态资源
│   ├── assets/               # 博客样式与脚本、问答样式与交互、设计预览数据
│   ├── designs/              # A / B / C 及 blog-preview 设计预览
│   └── .nojekyll             # GitHub Pages 静态发布标记
├── scripts/                  # 构建、博客与问答生成器、页面模板和发布脚本
├── tests/                    # 数据、构建、博客、发布及浏览器回归
├── docs/                     # 结构迁移实施记录
├── dist/                     # 完整站点构建产物，忽略提交
│   ├── index.html            # 博客首页
│   ├── blog/                 # 文章列表、分类、标签与文章页
│   ├── feed.xml              # RSS 2.0
│   ├── sitemap.xml
│   ├── assets/               # 含 articles/<分类>/<文章>/ 下的文章附件
│   ├── designs/
│   ├── java-guide/           # 章节总览、11 个阅读页和旧链接映射
│   └── .nojekyll
├── package.json              # 根目录构建、测试和发布命令
└── README.md
```

只维护并提交 `content/`、`src/`、`scripts/`、`tests/` 和项目配置。`dist/` 由构建生成，不直接编辑、不提交；重新构建会覆盖其中的内容。以下命令均在仓库根目录执行。

## 维护博客

### 新增一篇文章

在 `content/blog/` 下创建目录，目录名就是文章地址中的 slug（只允许小写字母、数字和连字符），正文写入 `index.md`。构建后地址为 `/blog/<slug>.html`。

```markdown
---
title: 文章标题
date: 2026-10-24
summary: 一句话摘要，用于列表、RSS 和页面描述。
tags: [Java, 并发]
category: java
draft: false
---

## 第一个小节

正文使用标准 Markdown。
```

front-matter 规则：

- `title`、`date`、`category` 必填；`date` 必须是有效的 `YYYY-MM-DD`。
- `category` 取 `content/blog/categories.json` 中的 `id`。
- `tags` 可选，英文或中文逗号分隔，也接受 `[A, B]` 写法；同一篇内不允许重复。
- `draft: true` 的文章不生成页面，也不进入首页、列表、RSS 和 sitemap；仍会参与 front-matter 校验。
- 字段拼错、日期不存在、标签重复或目录名不合法时构建直接失败，并保留旧 `dist/`。

标题、摘要、标签等文本会自动转义；正文由固定版本的 `marked` 在构建时渲染为静态 HTML，浏览器不加载 Markdown 解析器。

### 分类、标签与搜索

- `content/blog/categories.json` 定义分类：`id`、`name`、`english`、`description`，以及 `chapters`（知识库章节编号，从 1 开始）。首页按清单顺序展示分类简介和非零的文章数、章节数。点击分类查看对应文章和知识库章节，或从「全部文章」进入归档。
- 标签从文章自动汇总，`/blog/tags.html` 列出全部标签和数量；标签页与文章页的标签都指向 `/blog/index.html?tag=...`。
- 从左上角菜单搜索全部文章，或在文章列表页组合关键词与标签筛选。`/blog/index.html?q=RAG&tag=Agent` 可直接分享筛选结果。禁用 JavaScript 时仍可浏览全部文章。
- 首页、RSS 和 sitemap 均由构建生成；RSS 取最近 20 篇，sitemap 收录首页、列表、标签、分类、文章与知识库章节。

### 图片与附件

图片、附件放在文章自己的目录中，构建时复制到 `dist/assets/articles/blog/<slug>/` 并改写引用。Markdown 使用相对路径：

```markdown
![示意图](./images/a.png)
[下载附件](./files/demo.zip)
```

资源缺失、路径越出文章目录或包含符号链接时构建失败。外部链接和 `#锚点` 保持原样；引用其他文章请使用站内 URL。

### 页面模板与样式

- `scripts/build-blog.cjs` 生成首页、文章页、分类页、标签页、RSS 和 sitemap；`scripts/blog-template.html` 是页面骨架。
- 首页原句写在 `scripts/build-blog.cjs` 的 `renderHome` 中，禁用脚本时也可阅读。其他语录在 `src/assets/blog.js` 的 `quotes` 数组中维护。打字动画按等宽字格展开，建议使用含标点在内不超过 16 个全角字符的短句。
- 首页轮播图在 `scripts/build-blog.cjs` 的 `renderHome` 中维护。林间溪流、海湾落日和雪山星湖分别对应 `src/assets/` 下的 `woodland.webp`、`sunset.webp`、`starlake.webp`。内页及无脚本首页使用海湾落日。
- `src/assets/blog.css` 控制封面转场、光点、正文彩带和日夜配色。`src/assets/blog.js` 负责选图、主题切换、搜索、标签筛选和 `/` 快捷键。图标许可见 `src/assets/lucide-LICENSE.txt`。
- `src/blog/` 中与文章同名的独立 HTML 会保留原文排版。列表摘要、搜索和 RSS 仍使用对应 Markdown 的 `summary` 字段。
- 导航中的“知识库”指向现有 JavaGuide 问答页；`src/designs/` 保留 A / B / C 三版设计预览，仍使用 `catalog.js`、`home.js`、`library.css` 和 `site.css`，不再出现在博客主导航里。

## 维护问答页

- 编辑 `content/<分类>/<文章>/index.md` 维护内容。239 个三级专题与概览、资料来源共 241 篇独立存放，不再维护原来的巨型 Markdown 文件。
- `content/guide.json` 的 `files` 数组记录相对 `content/` 的文章路径，按原顺序拼接。部分文章开头保留旧 `##` 章标题；不要重排这些标题或手工修改题号。生成结果仍是 `dist/java-guide/index.html` 总览和 `chapter-01.html` 至 `chapter-11.html`，对应 9 个知识章节、深挖附录和资料来源。
- 新增文章时，创建 `content/<分类>/<文章>/index.md`，以 `### 专题标题` 开始并沿用问答格式，再把路径加入 `files` 中所属章节的位置。需要博客分类入口时，更新 `content/blog/categories.json` 的 `chapters`；需要设计预览入口时，再更新 `src/assets/catalog.js`。
- 构建使用固定版本的 `marked` 开发依赖，负责保留 Markdown 的链接、代码、列表和强调格式；浏览器无此依赖，也无需联网加载外部脚本。
- `scripts/build-guide.cjs` 负责转换问答，`scripts/guide-template.html` 负责页面结构，`src/assets/guide.css` / `src/assets/guide.js` 负责阅读样式与检索。修改内容、生成器、模板或静态源码后重新构建。
- `**Q：问题**` 与后续 `A：答案` 生成一组原生 `details` 折叠；`**追问：**` / `**追问解答：**` 生成第二层折叠，默认均收起。
- 左侧目录、章节入口及前后章节导航均打开独立页面；搜索只检索本章。旧的 `/java-guide/#章节`、子节及 `#q-编号` 链接通过总览页自动转到对应新页。
- 旧链接自动转页需要 JavaScript；关闭脚本后仍可通过总览目录手动进入任意章节并折叠答案。
- 浏览器回归包含键盘展开、嵌套追问、搜索、窄屏、深链接及禁用 JavaScript 的阅读。

问答正文的图片、附件规则与博客相同：放进对应文章目录，构建时复制到 `dist/assets/articles/<分类>/<文章>/` 并改写引用。

## 构建与验证

首次安装依赖：

```sh
npm install --no-package-lock
```

生成完整站点到 `dist/`：

```sh
npm run build
```

构建会复制 `src/` 中的静态资源，先从 `content/` 生成问答页，再生成博客首页、文章页、分类页、标签页、RSS 和 sitemap。可直接用浏览器打开 `dist/index.html` 查看博客首页。

运行回归测试；`npm test` 会先重新构建，再检查问答完整性、博客 front-matter 与产物、搜索边界、文档链接及构建与发布约束：

```sh
npm test
```

当前 Node 环境可加载 Playwright 且本机已安装 Chrome 时，可在构建后额外运行浏览器回归：

```sh
node tests/browser-check.cjs
node tests/blog-preview-check.cjs
```

两项检查直接通过 `file://` 读取 `dist/` 页面，不启动本地 Web 服务。Playwright 不属于项目依赖，首次安装命令不会安装它。

## 发布

1. 修改源码后运行 `npm test`，按需执行浏览器回归。
2. 检查并提交源码、测试和配置改动；不要提交 `dist/`。构建输入 `src/`、`content/`、`scripts/`、`package.json` 必须没有未提交修改。将 `src/`、`content/` 内被 Git 忽略的本地文件移出源码目录；发布期间避免并行编辑或提交构建输入，脚本会在构建前后检查。
3. 在仓库根目录执行：

   ```sh
   npm run deploy
   ```

发布命令检查构建输入后重新构建，通过独立临时 Git 索引，将 `dist/` 中的 `index.html`、`blog/`、`assets/`、`designs/`、`java-guide/`、`feed.xml`、`sitemap.xml` 和 `.nojekyll` 发布到专用 `gh-pages` 分支，不改动当前暂存区。推送采用普通快进方式；远端发生冲突时会失败，不强制覆盖其他人的发布。

GitHub Pages 从 `gh-pages` 自动发布。公网路径为 `/hello-xhxy/`（博客首页）、`/hello-xhxy/blog/`、`/hello-xhxy/java-guide/`、`/hello-xhxy/designs/` 和 `/hello-xhxy/feed.xml`，不增加 `src/` 或 `dist/` 这一层。仅推送 `main` 不会更新线上网站。
