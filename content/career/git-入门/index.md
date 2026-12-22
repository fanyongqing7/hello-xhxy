### Git 入门

**Q：Git 的三个区域和文件状态是怎么流转的？**
A：三个区域：**工作区**（working directory）、**暂存区/索引**（index，`.git/index`）、**本地仓库**（object database，含提交历史），再加上可选的远程仓库。状态流转是 `untracked/modified --git add--> staged --git commit--> committed`（进入仓库），`git commit -a` 可跳过手动 add（但不含新文件）。理解这一点就能明白为什么 `git status` 会同时给出"已暂存"和"未暂存"两组文件——同一文件可以同时存在两份不同内容。

**Q：`merge` 和 `rebase` 的区别是什么，什么时候用哪个？**
A：`merge` 保留两条历史线并生成一个合并提交，历史真实但图复杂；`rebase` 把当前分支的提交**逐个重放到**目标分支顶端，历史线性干净，但会**改写提交哈希**。判断标准：**已经推送到共享分支的提交不能 rebase**（会强迫他人强推、破坏协作）；个人特性分支在合并前用 `rebase` 保持线性（`git pull --rebase`）是常见做法。团队里也可以统一用 `merge --no-ff` 以 PR 为单位保留分组信息。

**Q：`git reset --soft`、`--mixed`、`--hard` 的区别？**
A：三者都移动 HEAD/分支指针。`--soft` 只移动指针，改动全部留在**暂存区**（用于"提交拆细/重写提交信息"）；`--mixed`（默认）移动指针并重置暂存区，改动留在**工作区**（用于"撤 add 保留代码"）；`--hard` 同时丢弃暂存区和工作区改动（**危险，未提交内容不可恢复**）。常记口诀：`--soft` 动 HEAD，`--mixed` 再动 index，`--hard` 连工作区一起动。

**Q：已经推送的提交怎么撤回——`reset` 还是 `revert`？**
A：共享分支用 **`revert`**：它生成一个**反向新提交**，不改变历史，其他人 `pull` 就能安全生效。`reset` + `push -f` 会改写已发布历史，导致他人本地分叉、被迫强推，只有在确认分支是个人独占时才可接受。若要撤掉的是最近一次提交且未推送，`git reset --soft HEAD~1` 最快；要撤中间的某次提交，用 `git revert <sha>`。两者都会留下痕迹：`reset` 靠 reflog 找回，`revert` 本身就在历史里。

**Q：`git rebase -i` 能做什么？**
A：交互式 rebase 是**历史整理工具**：`pick` 保留、`reword` 改提交信息、`edit` 停下修改、`squash` 合并到上一条并合并信息、`fixup` 合并但丢弃本条信息、`drop` 删除，还能**调整提交顺序**。典型用途：提交前把"修 bug 的零碎提交"压成一个、把错别字提交 `fixup` 掉、拆分过大的提交。前提同样是**只对未推送的个人提交使用**，否则就要强推。

**Q：`git stash` 和 `cherry-pick` 的典型用法？**
A：`git stash` 把工作区+暂存区的改动暂存起来、恢复干净工作区，用于"临时切分支救火"；`stash pop` 恢复并删除记录，`apply` 恢复但保留，`-u` 连未跟踪文件一起存，`list`/`show` 查看。`git cherry-pick <sha>` 把指定提交**复制**到当前分支（产生新哈希），用于把 hotfix 从 `main` 同步到已发布的 `release` 分支。注意 cherry-pick 不会带走该提交的上下文依赖，多个提交互相依赖时要按序挑。

**Q：误删了分支或提交还能找回吗？**
A：能，靠 **`git reflog`**（记录 HEAD 与分支引用的移动历史，默认保留 90 天，未引用对象可被 `git fsck --lost-found` 找回）。分支被删：`git reflog` 找到该分支最后一次提交的 sha，`git branch <name> <sha>` 即可恢复。`reset --hard` 丢失的提交同理。这是唯一能救"未推送历史"的手段，所以**危险操作前先记下 sha 或建个临时分支**。
**追问：** 什么情况下 reflog 也救不回来？
**追问解答：** Git reflog 只记录本地引用移动，若对象从未进入当前仓库、reflog 已过期并经 GC 清除、仓库被删除/损坏或强制清理了不可达对象，就可能无法恢复。先检查其他克隆、远端、备份和 dangling objects；reflog 不是持久备份方案。

**Q：多人协作出现冲突的正确处理流程是什么？**
A：冲突只是"同一处被两边修改"，Git 无法自动合并。流程：`git status` 看冲突文件 → 编辑并删除 `<<<<<<<`/`=======`/`>>>>>>>` 标记，保留正确结果 → `git add` 标记已解决 → `git commit`（merge）或 `git rebase --continue`（rebase）。放弃时 `--abort` 回到冲突前状态。关键是**先理解两边各自的意图再动手**，不要机械地选 ours/theirs；冲突解决完必须重新跑测试，因为语义冲突不会有标记。

