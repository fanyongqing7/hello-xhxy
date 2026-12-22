### JVM 参数（jvm-parameters-intro）

**Q：-Xms、-Xmx、-Xmn、-Xss 分别控制什么？为什么服务端常把 Xms 和 Xmx 设为相同值？**
A：`-Xms` 设初始堆大小、`-Xmx` 设最大堆大小（`-Xms4G -Xmx4G`）、`-Xmn`/`-XX:NewSize`/`-XX:MaxNewSize` 控制新生代大小、`-Xss` 设单线程栈大小。服务端把 `-Xms` 与 `-Xmx` 设为相同值，**可以减少运行时动态调整堆容量（扩缩容）带来的开销**；但如果希望低负载时归还未使用的堆内存，就需要保留伸缩空间。反例：**ZGC 在 `-Xms` 等于 `-Xmx` 时无法通过 Uncommit 归还堆内存**，所以要按延迟目标和内存成本权衡。另外要注意：新生代默认大小受 JVM 实现、平台、收集器、堆大小和自适应策略影响，**不存在适用于所有环境的固定推荐值**；G1 场景通常也不建议照搬以固定年轻代大小为中心的旧配置。
**追问：** 容器里设置堆大小时还要考虑哪些内存？
**追问解答：** 容器内存限制还承载元空间、线程栈、直接内存、代码缓存、GC/JIT、JNI/本地库和页缓存等；只把 Xmx 设到容器上限会被 OOM killer 杀掉。估算峰值 RSS，留出弹性，结合 MaxRAMPercentage、Xss、MaxDirectMemorySize 和 NMT 观察；容器 OOMKilled 与 Java heap space OOM 处置不同。

**Q：-XX:MetaspaceSize 是元空间初始大小吗？MaxMetaspaceSize 要不要设？**
A：**`-XX:MetaspaceSize` 不是初始容量**，这是常见误区：无论配置什么值，64 位 JVM 的元空间初始容量通常是一个固定的较小值（Oracle 文档称默认 MetaspaceSize 在 **12MB 到约 20MB** 之间，实际观察约 20.8MB）。它的真实作用是**首次触发元数据 GC 的高水位阈值**：当 Metaspace 已提交空间达到该阈值时，JVM 会触发一次垃圾回收以尝试卸载类、释放类元数据，之后根据释放效果动态调高或调低下次触发阈值（内部用 `_capacity_until_GC` 判断，初始化时被设为 `MaxMetaspaceSize`）；具体采用哪类回收周期取决于收集器和 JDK 版本，**不能一概称为 Full GC**。`-XX:MaxMetaspaceSize` 设置上限：**不显式设置时元空间默认没有固定上限**，持续增长的类元数据可能消耗大量本地内存；但上限过小会增加元数据 GC 频率、甚至提前抛 `OutOfMemoryError: Metaspace`，因此没有通用推荐值。JDK 8 之前是 `-XX:PermSize`/`-XX:MaxPermSize`，超限抛 `OutOfMemoryError: PermGen`。
**追问：** Metaspace 泄漏的典型原因是什么？
**追问解答：** 通常不是单个 Class 自己“泄漏”，而是定义它的类加载器长期可达：频繁热部署/动态代理产生新 loader，却被线程上下文加载器、ThreadLocal、静态集合、JDBC 驱动等引用。证据是已加载类和类加载器数量持续增长、卸载量偏低，进一步通过 dump 找 loader 的 GC Roots 引用链。

**Q：GC 日志和 OOM 相关参数该怎么配？JDK 8 和 JDK 9+ 有什么区别？**
A：**务必在生产开启 GC 日志**，它是分析 GC 问题的关键依据。JDK 8 使用 `-XX:+PrintGCDetails`、`-XX:+PrintGCTimeStamps`/`-XX:+PrintGCDateStamps`、`-Xloggc:<path>`，还有对象年龄分布、GC 前后堆信息、引用处理、应用暂停时间以及日志滚动（`-XX:+UseGCLogFileRotation`、`-XX:NumberOfGCLogFiles`、`-XX:GCLogFileSize`）。JDK 9 及之后统一为 `-Xlog`，例如 `-Xlog:gc*,safepoint:file=gc.log:time,uptime,level,tags:filecount=5,filesize=20M`。OOM 相关：`-XX:+HeapDumpOnOutOfMemoryError` 在堆耗尽抛 OOME 时生成转储，`-XX:HeapDumpPath=/data/dumps/` 指定文件或目录（指定目录时用默认名 `java_pid<pid>.hprof`），可选 `-XX:OnOutOfMemoryError="sh /path/to/notify.sh"` 执行告警脚本（需谨慎），`-XX:+UseGCOverheadLimit` 在 GC 时间占比超默认 98% 且回收效果低于堆 2% 时提前抛 OOM，避免应用卡死在 GC 中。注意提前确认转储目录的**磁盘空间**与权限。
**追问：** 为什么 OOM 自动转储最好提前配置而不是故障时手动执行？
**追问解答：** OOM 后进程可能迅速退出、被容器杀死或内存不足以响应 Attach；提前配置 `-XX:+HeapDumpOnOutOfMemoryError` 和安全可写的路径更容易留下现场。仍需保证磁盘配额、文件权限和敏感数据处理；对于 native OOM/OOMKilled 该选项不一定触发，还需日志、NMT 或平台级监控。

**Q：JDK 17 的 ZGC 有哪些常用参数？有哪些常见误区？**
A：JDK 17 的 ZGC 是**非分代**收集器，用 `-XX:+UseZGC` 启用（**JDK 17 不支持 `-XX:+ZGenerational`**）。常用参数：`-Xmx`/`-Xms`（堆要容纳存活对象并为并发回收期间的分配预留空间，且 `-Xmx` **不是整个 Java 进程的内存上限**）；`-XX:ConcGCThreads` 并发 GC 线程数（过少回收不及时、过多与业务抢 CPU，先用 JVM 自适应）；`-XX:ZAllocationSpikeTolerance` 分配速率突增容忍系数，JDK 17 默认 `2.0`，**不是堆扩容比例**；`-XX:ZCollectionInterval` GC 周期最大间隔（秒），**默认 0 表示不通过该时间间隔触发 GC，不是禁用 GC**；`-XX:+ZUncommit`/`-XX:ZUncommitDelay` 归还未使用堆内存，JDK 17 默认开启、默认延迟 `300` 秒，**归还不会使堆低于 `-Xms`**，所以 `-Xms == -Xmx` 时该机制实际上不起作用。若日志出现 Allocation Stall，要结合分配速率、存活量、可用堆和并发 GC 的 CPU 资源定位，单纯缩短定时回收间隔不一定有效还多耗 CPU。容器内存预算还要覆盖元空间、线程栈、直接内存和 JVM 本地开销。
**追问：** 为什么「ZGC 默认分代」不等于「JVM 默认用 ZGC」？
**追问解答：** 这是两个独立默认值：一个是选定 ZGC 时采用哪种 ZGC 模式，另一个是未指定收集器时 JVM 选哪款 GC。即便新版本仅保留分代 ZGC，也不会自动覆盖 HotSpot 的默认收集器选择。检查启动参数、`-Xlog:gc` 和运行时 flags，比凭文章年份推断可靠。

