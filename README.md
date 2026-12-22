# Hello xhxy

[首页](https://fanyongqing7.github.io/hello-xhxy/) · [全部文章](https://fanyongqing7.github.io/hello-xhxy/blog/) · [专题目录](https://fanyongqing7.github.io/hello-xhxy/blog/study-000-overview.html) · [RSS](https://fanyongqing7.github.io/hello-xhxy/feed.xml)

个人学习博客。首页展示九个分类，归档按日期排列，支持按标题、摘要和标签搜索。原有 12 篇文章和迁入的 241 篇专题共用一套 HTML 阅读页。

## 写一篇文章

在 `content/blog/` 下创建目录，例如 `first-post`。目录名以小写英文字母开头，只用小写字母、数字和连字符，发布后对应 `/hello-xhxy/blog/first-post.html`。保留已有目录名可以避免旧链接失效。

在 `content/blog/first-post/index.html` 里写入以下内容。

```html
<!--
title: 我的第一篇学习笔记
date: 2026-12-22
summary: 记录一次问题排查与验证。
tags: [Java, 并发]
category: java
-->

<h2>复现条件</h2>
<p>记录环境、输入和实际结果。</p>
<h2>如何验证</h2>
<p>对比修改前后的测试结果。</p>
```

- `title`、`date` 和 `category` 必填。分类使用 [分类清单](content/blog/categories.json) 里的 `id`。`summary` 和 `tags` 可选。在注释内加 `draft: true` 可让文章和附件暂不进入网站，推送到源码仓库的文件仍可见。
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
| `src/designs/` | 保留的设计预览 |
| `tests/` | 构建、内容、发布与浏览器检查 |
| `dist/` | 可直接发布的静态站点，由构建覆盖，不手工编辑或提交 |

如果环境可加载 Playwright 且已安装 Chrome，还可以运行 `node tests/browser-check.cjs` 和 `node tests/blog-preview-check.cjs`。两者直接打开本地静态文件。

## 发布

1. 通过测试后，提交并推送源码和附件。发布时 `src/`、`content/`、`scripts/` 和 `package.json` 需要与当前提交一致。
2. 运行 `npm run deploy`。脚本重新构建，通过独立 Git 索引将网站快进推送到 `gh-pages`，不会强制覆盖远端变更。
3. 等 GitHub Pages 完成发布，再核对首页与文章页。仅推送源码不会改变线上站点。

原章节页面已撤下。GitHub Pages 通过 `404.html` 兼容旧版 `/java-guide/` 地址。启用 JavaScript 时，带 `#q-编号` 的书签跳到对应文章的该题，旧章节链接进入该章首篇，旧总览进入专题目录。禁用脚本时可从缺页提示进入归档。
