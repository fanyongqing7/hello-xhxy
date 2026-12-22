### Future 与异步编排（并发面试题·下）

**Q：Future 有什么用？有什么局限？CompletableFuture 补了什么？**
A：`Future` 是异步思想的典型应用：把耗时任务交给子线程执行，主线程继续做别的事，之后通过 `Future` 取结果，避免原地等待（取消任务、判断是否完成/取消、`get()` 获取结果、`get(timeout)` 超时）。局限是**不支持异步任务的编排组合**，且 `get()` 是阻塞调用；JDK 19 起还增加了 `resultNow()`、`exceptionNow()`、`state()` 三个默认查询方法。Java 8 的 `CompletableFuture` 在 `Future` 之上提供了函数式编程与链式异步编排能力，可以串联多个异步阶段。
**追问：** `get()` 和 `join()` 的区别？
**追问解答：** 在 `CompletableFuture` 上，`get()` 来自 `Future`，声明抛受检的 `InterruptedException`、`ExecutionException`，也有超时重载；`join()` 把失败包装成未受检的 `CompletionException`，调用处更便于组合，但它没有同名的带超时参数重载。二者都会等待结果，不能当作“不阻塞”；异常链的 cause 与中断处理应在调用边界统一约定。

**Q：T3 必须在 T1、T2 都完成后执行，怎么设计？**
A：用 `CompletableFuture.allOf(futureT1, futureT2)` 组合两个阶段的完成状态，再链上 `thenRunAsync(...)` 执行 T3。要点：`allOf` 只负责「都完成后」触发下一步，**并不保证 T1/T2 内部彼此并行**，是否并行取决于任务是 `runAsync` 还是 `supplyAsync`、以及是否传了执行器。如果 T3 需要 T1/T2 的结果，就用 `thenCombine` 或在 allOf 之后调用各 future 的 `join()` 获取值。若只要任一完成就继续，用 `anyOf`。
**追问：** `allOf` 返回的 future 能拿到各子任务的结果吗？
**追问解答：** `CompletableFuture.allOf(f1,f2,...)` 返回 `CompletableFuture<Void>`，只表示所有输入任务都完成；结果仍要从各个 `f1`、`f2` 读取并组装。若某个任务异常，聚合任务也会异常，不能只在 `allOf` 后无条件 `join` 所有任务而忽略失败策略。需要部分成功时应为每个子任务单独转成结果/错误对象，再在聚合完成后收集，避免一个失败抹掉所有可用结果。

**Q：CompletableFuture 中一个任务失败，怎么处理异常？为什么要自定义线程池？**
A：三种回调语义不同：`whenComplete` 在正常或异常完成时都执行，适合观察与记录，默认保留原结果或异常；`exceptionally` 只在异常完成时执行，用回调返回值把结果恢复为正常值（要继续传播就在回调里显式抛出）；`handle` 无论正常/异常都执行，并根据结果和异常生成新结果。`allOf` 只要其中一个阶段异常完成，返回的 future 也异常完成，但仍需分别检查各阶段才能得到每个任务的结果或异常。默认情况下，未显式传 `Executor` 的异步方法使用全局共享的 `ForkJoinPool.commonPool()`，大量任务同时提交会互相争抢、造成资源竞争和线程饥饿；自定义线程池能带来隔离性、资源控制和更好的异常处理（配合自定义 `ThreadFactory`）。
**追问：** `commonPool` 的默认并行度是多少？
**追问解答：** `ForkJoinPool.commonPool()` 的默认目标并行度通常基于可用处理器数减一，并至少取一；可受系统属性、JDK 版本和容器可见 CPU 数影响，不能把“CPU 核数减一”写成跨环境固定值。`CompletableFuture` 无显式 Executor 的异步方法通常使用 commonPool（特定低并行度情形有实现细节），阻塞 I/O 若占满它会拖累同 JVM 其他任务。上线应读取实际 `getParallelism()` 并为重要业务传专用执行器。

