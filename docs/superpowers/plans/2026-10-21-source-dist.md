# 源码与构建产物分离实施计划

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development. 按以下步骤实施并验证。

**Goal:** 内容、静态源码、工具和测试各有归属，网站全部生成到忽略提交的 `dist/`，公网 URL 保持不变。

**Architecture:** `content/` 是 Markdown 维护源；`src/` 是人工维护的静态页面、资源和设计预览；`scripts/` 是生成器、模板和发布器；`tests/` 验证源码与构建结果。构建先写临时目录，成功后替换 `dist/`；发布重新构建，并使用临时 Git 索引形成仅含静态文件的发布树。

**Tech Stack:** 保留 CommonJS、Node 内置测试和固定版本 marked；不新增依赖或锁文件。

## 1. 锁定现有行为

- [x] 安装已声明依赖，运行 `npm --prefix pages test`，确认六项现有测试全部通过。
- [x] 新增 `tests/build.test.cjs`，覆盖完整输出、源码不变、重建删除旧产物，以及生成失败保留已有产物；先确认新增测试失败。

## 2. 移动维护文件

- [x] 将 Markdown 原样移动至 `content/JavaGuide_面试知识体系.md`，保留用户未提交内容。
- [x] 将人工页面与资源移动到 `src/`；`designs/designs.css` 移为 `assets/site.css`，同步首页、三版预览和模板引用。
- [x] 将工具、测试和 package.json 移到根目录对应位置；预览检查脚本移动到 `tests/blog-preview-check.cjs`。
- [x] 删除旧位置的生成文件，忽略 `dist/`、构建临时目录及本机元数据。

## 3. 构建与发布

- [x] `scripts/build-guide.cjs` 保留解析行为，导出接收内容源与输出目录的 `buildGuide`。
- [x] 新增 `scripts/build.cjs`，导出 `buildSite(root)`；复制 src、生成章节，成功后替换 dist。
- [x] 根 package.json 提供 `build`、`test`、`deploy`，测试先构建再执行 Node 测试。
- [x] 发布器检查构建输入是否已提交，重新构建，通过临时 Git 索引生成白名单发布树，保留超时和非强制推送。

## 4. 验证与交付

- [x] 更新测试中的内容源、静态源码与 dist 路径，保留原有问答、搜索及旧链接回归。
- [x] 更新 README 的目录、命令、发布步骤与浏览器验证方法。
- [x] 运行 `npm test`（内含 `npm run build`），10 项通过；两项一次性文件浏览器检查均通过，未启动服务。
- [x] 只读审查迁移 diff，核对源内容与预览文件完整、发布索引隔离、路径引用和临时目录清理；需求与代码质量复核均通过。

本次仅完成本地迁移及验证；发布操作由维护者在检查并提交源码后执行。

审查补充的永久回归：发布构建前后检查输入与 HEAD；拒绝源码内被 Git 忽略的本地文件，避免临时索引强制收录。两项均先观察到预期失败，再实施修复。
