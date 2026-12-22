---
title: 写一篇新文章
date: 2026-10-22
summary: 博客的目录结构、front-matter 字段、图片引用和发布流程。
tags: [写作, Markdown]
category: notes
---

## 新建一篇文章

在 `content/blog/` 下建一个目录，目录名就是文章地址里的 slug：

```text
content/blog/first-post/
├── index.md      # 正文，必须存在
└── images/       # 可选，图片和其他附件
```

`index.md` 开头必须有一段 front-matter：

```markdown
---
title: 标题
date: 2026-10-24
summary: 列表里显示的一句话摘要。
tags: [Java, 并发]
category: java
---
```

## 正文写法

正文是标准 Markdown：二级标题会进入右侧目录，图片放在文章目录里用相对路径引用：

```markdown
## 一个小节

![示意图](./images/diagram.png)
```

构建时图片会被复制到 `dist/assets/articles/blog/first-post/`，正文引用自动改写。指向站内其他页面或外部网站的链接保持原样。

分类必须先在 `content/blog/categories.json` 中注册。已有的九个分类对应知识库的九个章节，`notes` 用来放随笔。

## 发布

1. 本地运行 `npm test`，确认构建和测试通过。
2. 提交 `content/`、`src/`、`scripts/`、`tests/` 下的改动。
3. 运行 `npm run deploy`，把 `dist/` 发布到 `gh-pages` 分支。

GitHub Pages 随后会自动更新。公网地址仍是 `https://fanyongqing7.github.io/hello-xhxy/`，文章页形如 `/hello-xhxy/blog/first-post.html`。
