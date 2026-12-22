### 线程池参数与生命周期（java-thread-pool-summary）

**Q：ThreadPoolExecutor 的 7 个构造参数分别是什么？哪三个最重要？**
A：参数依次为：`corePoolSize`（优先维持的工作线程数，默认按需创建，达到该值后新任务一般先入队）、`maximumPoolSize`（队列容量满时可同时运行的最大线程数）、`workQueue`（等待执行的任务队列）、`keepAliveTime`（线程数大于 core 后，多余空闲线程存活的最长时间）、`unit`（时间单位）、`threadFactory`（创建线程用）、`handler`（拒绝策略，默认 `AbortPolicy`）。构造时会对参数做校验：core<0、max<=0、max<core、keepAliveTime<0 抛 `IllegalArgumentException`，队列/工厂/策略为 null 抛 `NullPointerException`。最重要的是 `corePoolSize`、`maximumPoolSize`、`workQueue`，它们基本决定了任务处理策略。
**追问：** 为什么说改了 `workQueue` 容量就等价于改了处理策略？
**追问解答：** ThreadPoolExecutor 先扩到 core，再入队，队满才向 maximum 扩线程。大队列使任务较早排队、降低扩容频率但增加等待与内存占用；小队列更早扩线程或触发拒绝，可能提高响应也可能压垮下游。要结合到达率、服务时间、队列等待分位数及拒绝率定容量。

**Q：线程池有哪几种生命周期状态？ctl 是怎么设计的？**
A：用 `AtomicInteger` 类型的 `ctl` 一个变量同时管理运行状态和工作线程数量（高位存状态、低位存线程数）。5 种状态：`RUNNING`（接受新任务并处理队列任务，初始态）、`SHUTDOWN`（不再接受新任务，但继续处理队列中已有任务，`shutdown()` 后进入）、`STOP`（不接受也不处理队列任务，并尝试中断正在执行的任务，`shutdownNow()` 后进入）、`TIDYING`（所有任务已终止且工作线程数为 0，即将执行 `terminated()` 钩子）、`TERMINATED`（`terminated()` 执行完毕）。状态单向流转：RUNNING→SHUTDOWN→TIDYING→TERMINATED 或 RUNNING→STOP→TIDYING→TERMINATED；SHUTDOWN 状态下再调 `shutdownNow()` 也会转 STOP。
**追问：** 为什么要用一个 int 而不是两个字段分别表示状态和线程数？
**追问解答：** ThreadPoolExecutor 的 ctl 把运行状态和工作线程数编码在同一原子整数里，可用一次 CAS 同时检查并推进状态与计数，避免两个独立字段之间的竞态。例如 shutdown 与新增 worker 并发时，单个 ctl 快照能支撑一致的重检。位数划分也限制了理论最大 worker 数。

**Q：Worker 为什么继承 AQS？它的生命周期是怎样的？**
A：`ThreadPoolExecutor` 把每个工作线程封装为内部类 `Worker`，它**继承 AQS 并实现 Runnable**，内部是一个**不可重入的独占锁**。锁的作用是配合 `shutdown()` 判断线程忙闲：正在执行任务的 Worker 持有锁，`shutdown()` 对每个 Worker 尝试 `tryLock()`，失败说明正在工作、不会被中断。生命周期三步：①**创建**——`execute()` 判断需要新建时调用 `addWorker()`，内部通过 `ThreadFactory` 建线程；②**运行**——线程启动后进入 `runWorker()` 的 while 循环，通过 `getTask()` 不断取任务；只有允许核心线程超时或当前线程数大于 core 时，`getTask()` 才用 `poll(keepAliveTime)`，否则用 `take()` 阻塞；③**退出**——`getTask()` 返回 null 时退出（STOP 状态、SHUTDOWN 且队列为空、非核心线程等待超时、缩小了 maximumPoolSize），若退出后线程数低于核心数会自动补一个。
**追问：** `tryLock()` 失败为什么能代表「正在执行任务」？
**追问解答：** 若讨论的是 Worker 自身的 AQS 非重入锁，worker 执行任务前持锁，线程池扫描时 tryLock 失败通常说明它正在执行任务，因而不会把空闲 worker 当作活跃任务中断。它只是瞬时状态，不保证下一时刻仍在运行；不要把它推广为任意业务锁的通用判定。

**Q：线程池四种拒绝策略各自适合什么生产场景？**
A：① `AbortPolicy`（默认）——抛 `RejectedExecutionException`，适合对任务丢失零容忍的核心业务（支付、转账），调用方必须捕获并做重试或持久化补偿；② `CallerRunsPolicy`——在提交线程中执行，提交变慢形成天然**反压**，适合不允许丢弃且可接受降低提交速度的场景（美团线上较常用），但若提交线程是 Tomcat 请求线程会显著拉高该请求响应时间；③ `DiscardPolicy`——完全静默丢弃（空实现），适合日志异步写入、监控上报等允许丢的非关键路径，隐患是丢失无痕、难排查；④ `DiscardOldestPolicy`——丢最早的未处理任务，适合只关心最新数据的场景（行情推送、传感器采集），但配 `PriorityBlockingQueue` 时 `poll()` 弹出的是优先级最高的任务而非最旧的，可能误丢重要任务。
**追问：** 内置策略不满足需求时，常见的自定义做法有哪些？
**追问解答：** 拒绝回调可按任务类型做限时阻塞入队、降级、持久化重试或明确返回过载错误；关键是不能静默丢失。若用 CallerRuns，须评估调用线程是否允许阻塞，且线程池关闭时它可能直接丢弃任务。自定义策略要记录拒绝原因、任务标识与重试幂等性，并避免在锁内阻塞。

**Q：内置线程池各用什么阻塞队列？为什么不推荐直接用 Executors？**
A：`FixedThreadPool` 和 `SingleThreadExecutor` 用容量 `Integer.MAX_VALUE` 的 `LinkedBlockingQueue`（无界），实际几乎不会满，因此 `maximumPoolSize` 和 `keepAliveTime` 都是无效参数，任务多时会一直堆积直到 OOM。`CachedThreadPool` 用 `SynchronousQueue`（不存储元素、无容量）：有空闲线程就复用，否则新建，最大线程数为 `Integer.MAX_VALUE`，提交长期快于处理时会创建大量线程导致 OOM。`ScheduledThreadPool`/`SingleThreadScheduledExecutor` 用 `DelayedWorkQueue`，按延迟长短排序（堆结构），满了会自动扩容原容量的 1/2，因此也永不阻塞、最多只创建核心线程数个线程。结论：业务线程池应直接用 `ThreadPoolExecutor` 显式指定容量、线程名和拒绝策略。
**追问：** `SynchronousQueue` 为什么能实现「优先复用空闲线程」？
**追问解答：** 它没有存储容量，提交者必须与正在等待 take 的 worker 直接配对；有空闲 worker 就立即交付，否则 offer 失败，线程池尝试在 maximum 以内新建 worker，再不行才拒绝。因此没有队列缓冲，突发请求可迅速增加线程，也更容易因过载造成线程膨胀。

**Q：Runnable 和 Callable 有什么区别？shutdown 与 shutdownNow 呢？**
A：`Runnable` 从 Java 1.0 就有，`run()` 无返回值且不能抛检查异常；`Callable` 是 1.5 引入，`call()` 可返回结果、可抛异常，因此需要返回值或要抛异常时用 `Callable`，否则用 `Runnable` 更简洁（`Executors.callable(Runnable)` 可把 Runnable 适配成 Callable）。`shutdown()` 是温和关闭：状态转 SHUTDOWN，不再接受新任务但队列里的任务会执行完；`shutdownNow()` 是强制关闭：状态转 STOP，尝试中断正在执行的任务、停止处理排队任务并返回未开始执行的任务列表，任务不响应中断时并不能保证立即终止。判断上：`isShutdown()` 在调用 shutdown 后即为 true，`isTerminated()` 要在所有提交任务完成后才为 true。
**追问：** 关闭线程池为什么推荐 `shutdown()` + `awaitTermination()` 组合？
**追问解答：** shutdown 拒绝新任务并让已提交任务继续执行；awaitTermination 给这些任务一个明确完成窗口，调用方可处理超时和中断。超时后可按业务决定 shutdownNow、补偿或持久化未完成任务；shutdownNow 只尝试中断并返回未开始的队列任务，不能保证正在运行任务立刻终止。

