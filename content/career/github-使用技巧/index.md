### GitHub 使用技巧

**Q：开源协作里 fork + PR 的标准流程是什么？**
A：`fork` 得到自己的副本 → `git clone` 自己的副本 → 添加原仓库为上游：`git remote add upstream <原仓库>` → 从 `main` 开特性分支开发 → 推到自己副本 → 发起 Pull Request。保持同步：`git fetch upstream && git rebase upstream/main`（或 merge）。要点是**特性分支不要直接改 `main`**，一个 PR 只做一件事，便于 review 与回滚。

**Q：提交信息和 PR 描述应该怎么写？**
A：提交信息用约定式前缀（`feat:`/`fix:`/`docs:`/`refactor:`/`test:`/`chore:`），标题一行说清"做了什么"，正文说"为什么"和影响面，一次提交只做一件事。PR 描述建议包含：背景与目标、改动范围、验证方式（跑了什么测试/命令）、风险与回滚方式、关联 issue（`Closes #123`）。这类信息直接决定 reviewer 花 5 分钟还是 30 分钟，也是团队协作质量的直接体现。

**Q：分支保护与代码审查相关能力有哪些？**
A：GitHub 可对分支设置 protection rules：要求 PR 才能合并、要求指定数量 reviewer 批准、要求 CI 状态检查通过、要求代码所有者（CODEOWNERS）审查、禁止强制推送与删除。配合 `.github/pull_request_template.md` 统一 PR 结构、`CODEOWNERS` 自动指派负责人、Review 中用 suggestion 直接提交修改建议。这些规则是"防止误操作直接进主干"的工程护栏。

**Q：GitHub Actions、Issue、Projects 各自解决什么问题？**
A：Actions 是 CI/CD：用 `.github/workflows/*.yml` 定义触发器（push/PR/schedule）与 job，支持矩阵构建、缓存依赖、secret 注入；Issue 用于缺陷与需求跟踪，配合标签、里程碑和模板；Projects 把 Issue/PR 组织成看板做排期。三者串起来就是"需求 → 开发 → 自动校验 → 合并"的闭环，也是简历上可以体现工程协作意识的可展示物。

**Q：怎么用 GitHub 做技术展示？**
A：三件套：**README**（项目是什么、怎么跑、截图/架构图、关键设计取舍，让陌生人 30 秒看懂）、**Profile README**（同名仓库，展示技术栈、代表项目、博客链接）、**GitHub Pages**（把文档或 Demo 托管成可访问页面）。此外持续的提交记录和 issue 讨论能真实反映参与度。注意：**没有内容的博客/GitHub 链接不要往简历上写**，面试官点进去是空的反而减分。
**追问：** 简历上放 GitHub 链接，面试官最可能点开看什么？
**追问解答：** 通常先看置顶/最近项目的 README、提交历史、代码结构、测试、issue/PR 与你实际贡献；空仓库或一次性大提交难证明能力。把最相关项目放前面，写清场景、设计取舍、可运行验证和你的责任边界，避免夸大复制项目。

