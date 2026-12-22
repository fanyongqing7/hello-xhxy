# Hello xhxy

[首页](https://fanyongqing7.github.io/) · [全部文章](https://fanyongqing7.github.io/blog/) · [专题目录](https://fanyongqing7.github.io/blog/study-000-overview.html) · [RSS](https://fanyongqing7.github.io/feed.xml)

个人学习博客。首页按 8 个一级分类和 38 个二级分类组织。点击一级分类可浏览整组，点击二级分类可直接看专题。归档支持按标题、摘要和标签搜索。

## 目录与分类

每篇文章的路径是 `content/blog/<一级分类>/<二级分类>/<文章名>/index.html`。分类名称和顺序由 [分类清单](content/blog/categories.json) 决定，文件夹名与其中的 `id` 对应。

| 一级分类 | 目录 | 二级分类 |
| --- | --- | --- |
| Java 核心 | [java](content/blog/java/) | Java 基础、Java 集合、Java 并发编程、JVM、Java IO |
| 开发框架 | [frameworks](content/blog/frameworks/) | Spring、Spring Boot、MyBatis、Netty |
| 数据库与中间件 | [database](content/blog/database/) | MySQL、Redis、消息队列、Elasticsearch、MongoDB |
| 计算机基础 | [os-network](content/blog/os-network/) | 数据结构与算法、计算机网络、操作系统、Linux |
| 架构与工程 | [architecture](content/blog/architecture/) | 设计模式、分布式系统、系统设计、高并发与高可用、安全与认证 |
| AI | [ai](content/blog/ai/) | 大语言模型、Agent、RAG、AI 编程、AI 工程实践 |
| 开发工具 | [tools](content/blog/tools/) | Git、Maven、Docker、Kubernetes、IDEA、GitHub |
| 个人成长 | [growth](content/blog/growth/) | 面试、职业发展、学习笔记、生活随笔 |

每篇文章只归入一个二级分类。成组问答（含标题里没有“面试”的题解）、面经、自测、简历与项目面试准备统一放在 [个人成长 → 面试](content/blog/growth/interview/)。在面试文章的头部注释中写入 `topic: mysql` 等技术类二级分类标识，即可按方向分组。原技术分类保留跳转入口，未指定方向的面试文章归入“综合与面经”。仅偶尔提到面试的学习笔记仍放在原技术专题。调整归属时将文章目录连同附件移动，保留文章目录名即可保持网址和图片链接不变。

## 写一篇文章

例如在 `content/blog/java/concurrency/` 下建立 `first-post/`，对应“Java 核心 → Java 并发编程”。文章目录名必须全站唯一，用小写英文字母开头，只用小写字母、数字和连字符，避开 `index`、`tags` 和 `category-` 前缀。发布后地址为 `/blog/first-post.html`。

在 `first-post/index.html` 里写入以下内容。

```html
<!--
title: 我的第一篇学习笔记
date: 2026-12-22
summary: 记录一次问题排查与验证。
tags: [Java, 并发]
-->

<h2>复现条件</h2>
<p>记录环境、输入和实际结果。</p>
<h2>如何验证</h2>
<p>对比修改前后的测试结果。</p>
```

- `title` 和 `date` 必填。分类由文件夹决定，文章头部不再填写 `category`。`summary` 和 `tags` 可选。在注释内加 `draft: true` 可让文章和附件暂不进入网站，推送到源码仓库的文件仍可见。
- 正文直接写受信任的 HTML 片段。站点统一生成标题、封面、日期、阅读时间、分类标签和翻页链接。`h2` 到 `h5` 自动进入目录，可用 `<h2 id="example">示例</h2>` 指定稳定锚点。代码示例中的尖括号需转义。
- 图片和附件放在同一篇文章的 `images/` 和 `files/` 下，用 `<img src="./images/diagram.png" alt="流程图">` 和 `<a href="./files/demo.txt">下载示例</a>` 引用。公开文章目录里的附件都会发布，只放可以公开的文件。
- 站内文章链接用 `<a href="./hello-blog.html">你好，博客</a>`。迁入专题保留 `q-1` 到 `q-1413` 的题号，请保留这些锚点以兼容已分享的链接。

## 构建与验证

构建和单元测试使用 Node.js 内置模块，已在 Node.js 22 下验证。在仓库根目录执行 `npm test` 会先生成整站，再验证文章、题号、附件、导航和发布范围。仅生成网站可用 `npm run build`。构建后可直接打开 `dist/index.html`。

| 路径 | 用途 |
| --- | --- |
| `content/blog/` | 全部文章、分类和各篇附件 |
| `scripts/build.cjs`、`scripts/build-blog.cjs`、`scripts/content.cjs` | 构建整站、生成页面及处理资源 |
| `scripts/blog-template.html`、`src/assets/blog.css`、`src/assets/blog.js` | 公共布局、文章排版、目录和封面交互 |
| `tests/` | 构建、内容、发布与浏览器检查 |
| `dist/` | 可直接发布的静态站点，由构建覆盖，不手工编辑或提交 |

如果环境可加载 Playwright 且已安装 Chrome，还可以运行 `node tests/browser-check.cjs`。检查直接打开本地静态文件。

## 发布

1. 通过测试后，提交并推送源码和附件。发布时 `src/`、`content/`、`scripts/` 和 `package.json` 需要与当前提交一致。
2. 运行 `npm run deploy`。脚本重新构建，通过独立 Git 索引将静态网站快进推送到 [fanyongqing7.github.io](https://github.com/fanyongqing7/fanyongqing7.github.io) 仓库的 `main` 分支，不会强制覆盖远端变更。
3. 等 GitHub Pages 完成发布，再核对首页与文章页。仅推送源码不会改变线上站点。

旧项目的 `gh-pages` 分支保留迁移时的网站副本。原 `/hello-xhxy/` 下的页面启用 JavaScript 后会自动转到根站，保留查询参数和题号。请将 RSS 订阅更新为 [根站订阅](https://fanyongqing7.github.io/feed.xml)。

原来的工具与面试合并页会跳转到首页的开发工具与个人成长区域。原章节页面已撤下。GitHub Pages 通过 `404.html` 兼容旧版 `/java-guide/` 地址。启用 JavaScript 时，带 `#q-编号` 的书签跳到对应文章的该题，旧章节链接进入该章首篇，旧总览进入专题目录。禁用脚本时可从缺页提示进入归档。
