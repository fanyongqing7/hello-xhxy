### JDK 监控与诊断工具（jdk-monitoring-and-troubleshooting-tools）

**Q：jps、jstat、jinfo 分别适合查什么？**
A：`jps`（JVM Process Status）类似 UNIX 的 `ps`，列出当前用户有权访问且能被该工具发现的 JVM 进程（**不保证枚举系统中所有 Java 进程**）及 LVMID；`jps -q` 只输出 LVMID，`jps -l` 输出主类全名或 Jar 路径，`jps -v` 输出 JVM 启动参数，`jps -m` 输出传给 `main()` 的参数。`jstat`（JVM Statistics Monitoring Tool）监视虚拟机运行状态，可显示类信息、内存、垃圾收集、JIT 编译等数据，支持本地和远程（需 RMI），**在没有 GUI 的纯文本服务器上是运行期定位性能问题的首选工具**。`jinfo` 输出进程的全部参数与系统属性（第一部分系统属性、第二部分 JVM 参数），`jinfo -flag name vmid` 查具体参数值，`jinfo -flag [+|-]name vmid` 可动态开关**一部分标记为可管理的参数**——并非所有参数都支持运行时修改；JDK 9 之后 GC 日志要用 `-Xlog`，可通过 `jcmd VM.log` 运行时调整。
**追问：** 为什么 `jps` 看不到某些 Java 进程？
**追问解答：** 可能运行在不同用户、容器/PID 命名空间，Attach 权限受限，JVM 性能数据被禁用，或目标不是兼容的 HotSpot 进程。先用 `ps`、容器进程列表与启动命令确认 PID，再检查权限、JDK 工具版本及 `/tmp` 等附加机制依赖。不能据此认定“该进程不是 Java”。

**Q：jmap、jhat、jstack 分别怎么用？`kill -3` 生成的是哪一种？**
A：`jmap`（Memory Map for Java）用于生成堆转储快照，例如 `jmap -dump:format=b,file=heap.hprof <pid>`，还能查询终结器队列、Java 堆和类加载器信息（子命令随 JDK 版本变化，永久代只存在于旧版 HotSpot，现代 JDK 输出元空间/类加载器统计），部分功能受操作系统和目标进程附加权限限制。`jhat` 分析 heapdump 文件并启动 HTTP/HTML 服务器供浏览器查看。`jstack` 生成当前时刻的**线程快照**（每条线程正在执行的方法堆栈），用于定位长时间停顿——死锁、死循环、等待外部资源。要区分：**Linux/macOS 下 `kill -3 <pid>` 发的是 SIGQUIT，HotSpot 把 Java 线程栈打印到标准错误流，得到的是线程转储而不是堆转储**；而 `jmap -dump:live` 可能触发 Full GC，不能当无风险命令执行。
**追问：** 生产上直接 `jmap -dump` 有什么风险？
**追问解答：** heap dump 可能触发较长安全点暂停或 Full GC（取决于选项和工具）、占用大量磁盘与 IO，并包含密码、token、用户数据等敏感信息。先核对工具参数、空间、权限与业务容量，尽量在摘流量实例执行；制定加密、访问控制和删除期限。对正在 OOM 的进程还可能转储失败。

**Q：JConsole、VisualVM、MAT 各适合什么场景？**
A：`JConsole` 是 JDK 自带的可视化监视与管理控制台，可连本地或远程进程，查看程序概况、内存、线程，并能**一键检测死锁**（进入线程界面点检测死锁）。`VisualVM` 是「多合一」故障处理工具，能看 CPU/内存/线程/GC 并支持插件扩展，也常用于观察 `WT/ST` 等比例数据。`MAT`（Memory Analyzer Tool）专门分析 Heap Dump，通过 **Dominator Tree（支配树）** 找内存占用最大的对象群，通过**到 GC Roots 的引用链**判断泄漏路径，不要只根据对象数量下结论。
**追问：** 为什么分析内存泄漏一定要看引用链而不只看对象数量？
**追问解答：** 对象多可能是正常缓存、短期流量或尚未 GC；泄漏关键是本该释放的对象仍由 GC Roots 可达。沿 dominator tree 与到 Roots 的引用链，才能找到静态 Map、线程、类加载器等真正保留者。还要比较两次同等负载下的 dump，并注意弱引用、软引用及集合内部共享导致的误判。

