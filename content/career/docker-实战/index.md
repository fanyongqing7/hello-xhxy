### Docker 实战

**Q：生产用的容器为什么必须做资源限制，OOM 怎么定位？**
A：不限制资源的容器可以吃掉宿主全部内存/CPU，导致同宿主机其他服务被拖死，且故障域失去边界。做法：`--memory`、`--cpus`、`--pids-limit`，编排里配 `resources.limits/requests`。定位时 `docker inspect` 看 `State.OOMKilled`、`docker stats` 看实时用量、`cgroup` 内存事件里看 `oom_kill` 计数，再结合应用日志确认是正常业务增长还是内存泄漏。JVM 场景要注意容器内堆大小需要 `-XX:MaxRAMPercentage`，老 JDK 版本读不到 cgroup 限制会按宿主机内存算堆。

**Q：容器启动后立刻退出（秒退）或无限重启，怎么排查？**
A：三步走：`docker ps -a` 看退出码与状态；`docker logs <id>` 看最后输出（配置错误、端口占用、依赖未就绪最常见）；`docker inspect` 看 `ExitCode` 和 `State.OOMKilled`。若是"命令立刻结束"，通常是容器主进程不是常驻进程（例如把 `ENTRYPOINT` 写成前台脚本但脚本 `nohup` 了服务，PID 1 退出即销毁）。重启循环则先 `--restart=no` 停掉策略，再逐项排除依赖（数据库未就绪要给 `depends_on` + 健康检查，而不是靠 `restart` 硬撞）。

**Q：`docker compose` 解决什么问题？和直接用 `docker run` 的差别在哪？**
A：Compose 用一份 `compose.yaml` 声明多服务及其网络、卷、环境变量、依赖关系和健康检查，一条 `up -d` 拉起整套环境，适合**单机多容器**的开发与测试；跨主机编排要交给 Kubernetes/Swarm。它相对 `docker run` 的关键增益是：统一网络与 DNS（服务名互访）、`depends_on` 结合 `condition: service_healthy` 控制启动顺序、配置可版本化纳管、`down -v` 可整体清理。生产不推荐用 Compose 做高可用编排。

**Q：容器里的时区和编码经常出问题，怎么统一？**
A：镜像里默认是 UTC，且 `tzdata` 常常没装。做法是在 Dockerfile 里装 `tzdata` 并设 `ENV TZ=Asia/Shanghai`（或挂载 `/etc/localtime` 与 `/etc/timezone`），JVM 再加 `-Duser.timezone=Asia/Shanghai`；编码统一设 `ENV LANG=C.UTF-8`、`-Dfile.encoding=UTF-8`。这类问题表现为"日志时间差 8 小时""中文乱码"，属于上线前就该固定掉的基线，而不是出问题再查。

**Q：容器的日志和健康检查该怎么做？**
A：日志要**打到 stdout/stderr**，不要写在容器内文件里，否则 `docker logs` 看不到、日志还随容器销毁。配置 json-file 的 `max-size`/`max-file` 防止日志写满磁盘，生产再由采集器（Filebeat/Fluent Bit）送到中心化平台。健康检查用 `HEALTHCHECK` 或编排的 liveness/readiness：**liveness 失败要重启，readiness 失败只摘流量**，两者混用会导致"依赖抖动就重启应用"。健康检查命令要探测业务就绪（能连上 DB/Redis），而不是只 `curl /`。

**Q：镜像安全和瘦身有哪些必做项？**
A：基础镜像用官方 slim/alpine 或 distroless；**以非 root 运行**（`USER app`，容器逃逸的第一道墙）；不在 Dockerfile 里写密钥（用构建参数或运行时注入，`--secret` 而不是 `ARG`）；固定基础镜像 tag 甚至 digest 避免上游漂移；及时更新基础镜像修补 CVE，用 `docker scout`/Trivy 扫漏洞；只暴露必要端口、只装必要包。瘦身同时降低攻击面，两个目标方向一致。

**Q：`COPY`/`RUN` 的层缓存什么时候会失效，怎么利用？**
A：只要某条指令的**输入内容变化**（`COPY` 的源文件内容或元数据、`RUN` 的命令字符串、`ENV` 值），该层及其**之后所有层**的缓存全部失效。利用方式就是把依赖描述文件与源码分开：先 `COPY pom.xml` + `RUN mvn dependency:go-offline`，再 `COPY src` + `RUN mvn package`，这样改业务代码不会重新下载依赖。反之把所有源码和构建一起 `COPY .` 会让每次改动都全量重建。

