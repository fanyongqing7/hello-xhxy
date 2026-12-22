---
title: 这个博客是怎么构建的
date: 2026-10-23
summary: 一个 Node 脚本、一份 Markdown 和一次原子替换：站点如何从源文件变成 GitHub Pages 上的静态页面。
tags: [构建, Node]
category: notes
---

## 一条命令

文章和知识库都从 Markdown 生成静态 HTML，没有前端框架，也不在浏览器里解析 Markdown：

```sh
npm run build   # 生成 dist/
npm test        # 构建并运行回归测试
npm run deploy  # 重新构建后推送到 gh-pages
```

构建脚本先把 `src/` 复制到临时目录，再依次生成知识库章节和博客页面，最后用整个目录替换 `dist/`。任何一步失败，上一版站点都会完整保留。

## 文章怎么变成页面

每篇文章是 `content/blog/<slug>/index.md`，开头用 front-matter 声明标题、日期、摘要、标签和分类：

| 字段 | 必填 | 说明 |
| --- | --- | --- |
| `title` | 是 | 文章标题 |
| `date` | 是 | `YYYY-MM-DD`，同时用于排序和 RSS |
| `summary` | 否 | 列表与 RSS 中显示的摘要 |
| `tags` | 否 | 逗号分隔，如 `[Java, 并发]` |
| `category` | 是 | 必须存在于 `content/blog/categories.json` |
| `draft` | 否 | 为 `true` 时不会出现在产物中 |

生成器按日期倒序输出文章页、标签页、分类页、RSS 和 sitemap。正文里的二、三级标题会自动生成锚点和右侧目录。

## 设计上的一点取舍

- 黑白、留白和等宽字体标记结构，颜色只用于强调，不依赖外部字体。
- 页面是静态 HTML，关闭 JavaScript 也能阅读；搜索和标签筛选只是渐进增强。
- 知识库与博客共用一套构建和发布流程，但仍然各自维护内容。

想看具体怎么新增文章，继续读 [写一篇新文章](./write-in-markdown.html)。
