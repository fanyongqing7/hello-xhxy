### CompletableFuture（completablefuture-intro）

**Q：Future 有哪些经典方法？它有什么局限？**
A：`Future<V>` 位于 `java.util.concurrent`，5 个经典抽象方法覆盖 4 类功能：取消任务（`cancel(boolean mayInterruptIfRunning)`）、判断是否被取消（`isCancelled()`）、判断是否执行完成（`isDone()`）、获取结果（`get()` 与带超时的 `get(long, TimeUnit)`，后者超时抛 `TimeoutException`）；JDK 19 起新增 `resultNow()`、`exceptionNow()`、`state()` 三个默认查询方法。局限是**不支持异步任务的编排组合**，且 `get()` 是阻塞调用——`isDone()` 只能说明任务以正常完成、异常或取消中的某种状态结束，要拿结果或异常必须调 `get()`。Java 8 的 `CompletableFuture` 在保留 Future 能力的基础上提供了函数式编程与链式异步编排。
**追问：** `cancel(true)` 和 `cancel(false)` 的区别？
**追问解答：** 两者都尝试将未完成 Future 标记为取消，使 get 抛 CancellationException；true 还会尝试中断正在运行的任务，false 不主动中断。取消成功不等于任务已经停止，任务是否退出取决于它对中断的响应；已完成任务取消失败。应在任务中检查中断并及时清理资源。

**Q：CompletableFuture 有哪几种创建方式？runAsync 和 supplyAsync 怎么选？**
A：一是用 `new` 关键字直接创建（相当于把它当 `Future` 用，可自行 `complete()`），二是用静态工厂方法 `runAsync(...)` 和 `supplyAsync(...)`。`runAsync` 接受 `Runnable`（无返回值），适合不关心结果的异步操作；`supplyAsync` 接受 `Supplier<U>`（有返回值，U 是结果类型），适合关心返回值。两者都有**带 Executor 的重载**且推荐使用，否则会落到全局共享的 `ForkJoinPool.commonPool()`。示例：`runAsync(() -> System.out.println("hello!"))` 用 `get()` 得到 null，`supplyAsync(() -> "hello!")` 用 `get()` 得到 `"hello!"`。
**追问：** `new CompletableFuture` 手动创建时怎么让等待者拿到结果？
**追问解答：** 生产者在结果可用时调用 complete(value)，失败时调用 completeExceptionally(cause)，等待者 get/join 及依赖阶段随之完成。complete 只允许第一个成功完成的结果生效，后续通常返回 false；务必覆盖超时、异常和取消路径，避免等待者永久挂起。

**Q：thenApply、thenCompose、thenCombine、allOf/anyOf 分别用在哪？**
A：`thenApply` 消费上一阶段的**结果**并返回新结果（同步转换，若返回的是 CompletionStage 会嵌套）；`thenCompose` 用于**按顺序链接两个 CompletableFuture**，把前一个任务的返回结果作为下一个任务的输入、形成依赖链，适合「task2 必须在 task1 完成后才开始且依赖其结果」的场景，并且能扁平化嵌套；`thenCombine` 用于**合并两个相互独立的异步任务的结果**；`allOf` 等待多个阶段**全部完成**（注意它只组合已有阶段的完成状态，不负责启动任务，是否并行取决于任务创建方式和执行器），`anyOf` 则是任一完成即可继续。异常处理另有 `handle`/`whenComplete`/`exceptionally`。
**追问：** `thenApply` 里返回 CompletableFuture 会得到什么类型？
**追问解答：** thenApply 只对返回值做映射；如果函数返回 CompletableFuture<U>，结果类型是 CompletableFuture<CompletableFuture<U>>，外层完成不表示内层已完成。需要把异步阶段扁平化时用 thenCompose；并行独立任务再汇合则用 thenCombine/allOf，并明确异常传播和执行器选择。

**Q：CompletableFuture 使用上有哪些必须遵守的建议？**
A：① **使用自定义线程池**：不显式传 `Executor` 的异步方法通常用全局共享的 `ForkJoinPool.commonPool()`（子类可重写 `defaultExecutor()` 改变默认执行器），大量提交会造成资源竞争和线程饥饿；自定义线程池带来隔离性、资源控制和更好的异常处理，是推荐写法。② **尽量避免 `get()`**：它是阻塞的，必须用时一定要加超时（`get(5, TimeUnit.SECONDS)`），超时后可以取消、重试或记录日志。③ **正确异常处理**：`whenComplete` 正常/异常都执行但保留原结果或异常（适合观察记录）、`exceptionally` 只在异常时执行并用返回值恢复为正常结果、`handle` 两者都执行并生成新结果；`allOf` 中任一阶段异常，返回的 future 也会异常完成，仍需分别检查各阶段才能取得每个任务的结果。④ **合理组合**：按业务用 `thenCompose`/`thenCombine`/`acceptEither`/`allOf`/`anyOf`，复杂编排可参考 asyncTool 这类框架。
**追问：** `whenComplete` 为什么不适合用来兜底异常？
**追问解答：** whenComplete 主要做观察、日志或清理，返回的新阶段保留原结果或原异常；回调本身抛异常还可能改变结果。需要把异常恢复成默认值用 exceptionally，或用 handle 同时处理成功与失败。日志不能吞掉异常；恢复前应判定错误是否可降级。

