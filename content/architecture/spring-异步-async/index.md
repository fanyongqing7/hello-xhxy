### Spring 异步（@Async）

**Q：@Async 的原理是什么？**
A：`@EnableAsync` 通过 `@Import(AsyncConfigurationSelector)` 注册 `AsyncAnnotationBeanPostProcessor`，它在 Bean 初始化后为带 `@Async` 的 Bean 生成代理，方法调用被 `AsyncExecutionInterceptor` 拦截并提交到 `TaskExecutor` 执行，实现调用方立即返回。因此它与 `@Transactional` 一样，受代理机制约束，自调用会失效。
**追问：** `@Async` 与 `@Transactional` 同时标注时，哪个先执行？
**追问解答：** 不能只靠注解排列顺序推断，取决于代理/Advisor 顺序；典型期望是异步拦截先切到工作线程，再在工作线程开启事务。事务上下文按线程绑定，调用方事务不会自动跨过去。用测试打印线程与事务状态验证，必要时拆为两个 Bean 显式控制边界。

**Q：默认执行器有什么问题，为什么要自定义？**
A：不指定 Executor 时使用 `SimpleAsyncTaskExecutor`，它每次调用都新建线程且不复用、无队列上限，高并发下会疯狂创建线程直至 OOM，官方文档明确不建议生产使用。应自定义 `ThreadPoolTaskExecutor`（核心/最大线程数、队列容量、线程名前缀、拒绝策略）或 `ThreadPoolTaskScheduler`，并在 `AsyncConfigurer` 中指定；拒绝策略推荐 `CallerRunsPolicy` 以形成背压。
**追问：** 队列容量设置过大或过小分别有什么后果？
**追问解答：** 过大使任务长期排队、超时和内存上涨，并使 maximumPoolSize 难生效；过小则更早扩线程或拒绝，可能压垮下游/误伤短突发。按到达率、服务时间、可接受等待与下游容量估算，再压测 p99、队列年龄和拒绝率，配明确背压策略。

**Q：@Async 有哪些失效场景和返回值限制？**
A：失效场景：未加 `@EnableAsync`、同类自调用、方法非 public（private/final/static）、对象非 Spring 管理、切面顺序导致代理未生效。返回值只能是 `void`、`Future`/`CompletableFuture`；返回普通对象会得到 `null`（因为方法已提前返回）；返回 `void` 时异常无法被调用方捕获，需实现 `AsyncUncaughtExceptionHandler` 记录。
**追问：** 如何让 `@Async` 方法抛出异常时被感知？
**追问解答：** 返回 `CompletableFuture`/Future，让调用方组合、超时并读取异常；void 异步方法配置 AsyncUncaughtExceptionHandler 或在方法内记录/上报异常。不能期待调用线程的 try/catch 捕获工作线程异常；同时要为线程池拒绝和任务取消设处理路径。

**Q：异步执行会丢失哪些上下文？怎么处理？**
A：`ThreadLocal` 绑定的上下文全部丢失：`SecurityContextHolder`、MDC 日志追踪号、`RequestContextHolder` 请求信息、以及事务上下文（异步方法默认不在原事务内）。处理方式：用 `TaskDecorator` 在任务提交前抓取 MDC/上下文并在线程内恢复、`DelegatingSecurityContextExecutor` 传递安全上下文、链路追踪号显式作为参数传递。
**追问：** 异步方法内新开的事务与调用方事务是什么关系？
**追问解答：** Spring 事务通常绑定当前线程；`@Async` 切换线程后不会继承调用方事务，异步方法上的 `@Transactional` 会在工作线程开独立事务。若调用方随后回滚，异步事务可能已提交，导致不一致。跨边界应传业务 ID、在提交后投递事件并保证幂等。

