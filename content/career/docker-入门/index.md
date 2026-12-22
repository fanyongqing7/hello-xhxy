### Docker 入门

**Q：镜像、容器、仓库是什么关系？为什么容器启动能做到秒级？**
A：镜像是**只读模板**，由多层 layer 叠加（如 `overlay2` 上层叠），层可在不同镜像间复用；容器 = 镜像 + 一层**可写层**的运行实例；仓库（Registry）用于分发镜像。秒级启动的关键是**分层 + UnionFS + 写时复制（CoW）**：不需要复制整个根文件系统，只挂一个可写层。代价是容器删除后可写层数据即丢失，因此数据必须放 volume；`docker history` 可以看清每一层来自哪条指令。

**Q：Docker 和虚拟机的本质区别是什么？**
A：虚拟机由 Hypervisor 虚拟出完整硬件，每个实例带独立内核，隔离强、开销大、启动分钟级；容器**共享宿主内核**，只做视图隔离（namespace）+ 资源限制（cgroup）+ 根文件系统隔离，启动毫秒到秒级、密度高。代价是隔离性弱于 VM：内核漏洞、时钟、`/proc` 等部分是共享的，容器内也不能跑不同版本的内核（Windows 容器需 Windows 内核）。

**Q：namespace 和 cgroup 分别负责什么？**
A：**namespace 决定"看得见什么"**：`pid`、`net`、`mnt`、`uts`、`ipc`、`user`、`cgroup`，实现进程号、网络栈、挂载点、主机名的隔离。**cgroup 决定"能用多少"**：CPU shares/quota、内存 limit、IO 权重，超限触发 OOM Killer（`--memory` 是硬限制，`--memory-swap` 控制交换）。`docker run --memory=512m --cpus=1` 本质就是替你写 cgroup 文件。只隔离不限流会拖垮宿主机，只限流不隔离会互相干扰。
**追问：** 容器内存超限被 OOM Kill，退出码通常是多少，和 JVM 的 OOM 有什么区别？
**追问解答：** Linux 进程被 SIGKILL 时容器常显示退出码 137（128+9）及 OOMKilled；JVM 抛 OutOfMemoryError 时进程可能仍运行或按启动参数退出，并留下 Java 异常/heap dump。查看容器事件、cgroup memory 和 JVM 日志区分，不能仅凭“内存高”判 Java 堆泄漏。

**Q：`CMD` 和 `ENTRYPOINT` 的区别是什么？**
A：`ENTRYPOINT` 是容器的**固定可执行体**，`CMD` 提供**默认参数**；`docker run image foo` 会**覆盖 `CMD`** 并追加到 `ENTRYPOINT` 之后。两者都只在运行时未指定命令时生效，且 Dockerfile 中多个同类指令只有**最后一个**生效。推荐组合：`ENTRYPOINT ["java","-jar","/app.jar"]` + `CMD ["--spring.profiles.active=prod"]`，既有默认行为又允许覆盖参数。用 shell 形式（不带中括号）会经过 `/bin/sh -c`，PID 1 变成 shell，**收不到 `SIGTERM`**，优雅停机失效。

**Q：Dockerfile 的关键指令与缓存最佳实践有哪些？**
A：核心指令：`FROM`/`RUN`/`COPY`/`ADD`/`CMD`/`ENTRYPOINT`/`ENV`/`WORKDIR`/`USER`/`VOLUME`/`HEALTHCHECK`。实践要点：**变化少的层放前面**以最大化命中缓存（先 `COPY pom.xml` 再 `mvn dependency:go-offline`，最后 `COPY src`）；`RUN` 合并命令并清理 `apt` 缓存；用 `.dockerignore` 缩小构建上下文；用 `COPY` 而不是 `ADD`（`ADD` 会解压归档、能拉远程 URL，语义不纯）；`WORKDIR` 代替 `cd`。每命中一次缓存就省一次全量重跑，这正是构建加速的核心。

**Q：多阶段构建解决什么问题？**
A：解决"构建工具链污染运行镜像"的问题。`FROM maven:3-eclipse-temurin-17 AS builder` 里编译打包，再用 `FROM eclipse-temurin:17-jre` 只 `COPY --from=builder /build/target/app.jar`。收益：镜像从数百 MB 降到几十 MB（不含 Maven 仓库、源码、构建缓存），攻击面更小，且**源码不进运行时镜像**。这是把镜像做小的第一手段。

**Q：容器网络模式有哪些，各自适用什么场景？**
A：`bridge`（默认）通过 `docker0` + NAT，需要 `-p` 暴露端口；`host` 共享宿主网络栈，无 NAT 但端口直接冲突；`none` 只有 `lo`；`container:NAME` 共享另一容器网络栈（sidecar 场景）；`overlay`/`macvlan` 用于跨主机。**用户自定义 bridge 网络自带 DNS**，容器间可用服务名互访，比默认 bridge 的 `--link`（已废弃）可靠，多容器应用应统一放进一个自定义网络。

**Q：volume 和 bind mount 怎么选？**
A：volume 由 Docker 管理，落在 `/var/lib/docker/volumes`，跨平台、可用 `docker volume` 备份/迁移、支持 `--mount` 的只读与 noexec，**生产首选**；bind mount 直接挂宿主路径，依赖宿主目录结构和权限（SELinux 还要加 `:Z`），**开发时挂代码最方便**；`tmpfs` 只存内存，适合敏感临时文件。判断标准：数据需要长期保存且由 Docker 生命周期管理 → volume；需要宿主直接编辑/查看 → bind mount。

