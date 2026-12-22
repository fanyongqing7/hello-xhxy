### Spring 事务

**Q：编程式事务和声明式事务怎么选？**
A：声明式（`@Transactional`）基于 AOP，配置简单、代码侵入小，适合绝大多数业务方法；编程式（`TransactionTemplate` 或 `PlatformTransactionManager`）把事务边界写在代码里，粒度可控，适合需要在一个方法内多次分段提交、或事务范围小于方法范围的场景（如批处理分批提交、长循环中每 N 条提交一次）。
**追问：** 为什么声明式事务不适合包裹远程调用？
**追问解答：** 数据库事务持锁和连接期间等待不可控网络，容易产生长事务、锁等待、undo 增长和连接池耗尽；远程服务也不参与本地回滚。可先提交本地状态/outbox，再异步调用并用幂等、重试和补偿保证最终一致；若必须同步，设置严格超时且缩小持锁区间。

**Q：七种传播行为分别是什么？**
A：`REQUIRED`（默认，有则加入、无则新建）、`REQUIRES_NEW`（总是新建并挂起当前事务）、`SUPPORTS`（有则加入、无则非事务运行）、`NOT_SUPPORTED`（挂起当前事务、非事务运行）、`MANDATORY`（必须已有事务，否则抛异常）、`NEVER`（必须无事务，否则抛异常）、`NESTED`（有则建保存点，可局部回滚）。重点是 `REQUIRES_NEW` 完全独立、新事务提交后即使外层回滚也不回滚；`NESTED` 依赖保存点，外层回滚会连带回滚嵌套部分。
**追问：** 记流水日志这类"主业务失败也要留痕"的操作该用哪种传播行为？
**追问解答：** 若审计流水必须独立提交，可放到独立 Bean 的 `REQUIRES_NEW` 事务，使外层失败回滚不撤销流水；但它会额外占连接，外层持锁等待内层时池容量要足。若要求“即使数据库不可用仍留痕”，仅新事务不够，应送可靠日志/消息并设计降级。

**Q：事务隔离级别怎么选？**
A：`READ_UNCOMMITTED`（脏读）、`READ_COMMITTED`（避免脏读，Oracle/PG 默认，可能不可重复读）、`REPEATABLE_READ`（MySQL 默认，配合间隙锁基本避免幻读）、`SERIALIZABLE`（最严格、并发最差）。Spring 的 `isolation = Isolation.DEFAULT` 表示沿用数据库默认。选择依据是业务对一致性的要求与并发压力，不要盲目使用最高级别。
**追问：** MySQL 的 RR 是如何基本避免幻读的？
**追问解答：** 一致性读复用事务 ReadView，普通 SELECT 不会看到后来提交的新行；当前读/范围更新则借助 next-key/间隙锁阻止相关范围插入。两套机制适用语句不同，同一事务混用快照读和当前读仍可能观察到不同集合；“RR 完全没有任何幻读表现”过于绝对。

**Q：@Transactional 默认回滚哪些异常？**
A：默认对 `RuntimeException` 及其子类和 `Error` 回滚，受检异常（如 `IOException`、自定义 `BusinessException extends Exception`）默认不回滚。需要让特定受检异常触发回滚时，可显式配置 `rollbackFor`；`rollbackFor = Exception.class` 会扩大回滚范围，须与业务异常语义一致，而不是机械地在所有方法上统一添加。`noRollbackFor` 可排除明确允许提交的异常。异常若在事务方法内部被捕获且未重新抛出、也未显式标记 rollback-only，事务拦截器通常不会因该异常回滚。
**追问：** 如果业务异常继承了 RuntimeException，还需要写 rollbackFor 吗？
**追问解答：** 默认 Spring 声明式事务对 RuntimeException 和 Error 回滚，因此自定义业务异常若继承 RuntimeException，通常无需额外 `rollbackFor`；受全局规则、事务属性和异常被捕获吞掉等情况影响。检查代理是否生效、异常是否穿过事务边界，别用注解代替实际测试。

**Q：为什么多个事务方法内部调用会导致事务不受控？**
A：`@Transactional` 生效依赖代理对象，同类内部 `this.methodB()` 调用走的是原始对象，不经过代理，因此 methodB 上的传播行为、隔离级别全部失效，实际并入 methodA 的事务。解法：注入自身代理、`AopContext.currentProxy()`（需 `exposeProxy=true`）、把 methodB 抽到另一个 Bean、或改用 `TransactionTemplate` 显式控制。
**追问：** `AopContext.currentProxy()` 的实现依赖什么？
**追问解答：** 需启用 `exposeProxy`，Spring AOP 在代理调用期间把当前代理放到线程局部上下文，方法内才能取回并通过代理调用；没有代理上下文会抛异常。异步线程不会自动共享这个 ThreadLocal，且业务代码耦合 AOP，通常更建议拆到另一个 Bean。

**Q：只读事务、超时和事务同步有什么用？**
A：`readOnly=true` 会让 Hibernate 跳过脏检查、部分数据库可走只读优化，属于性能提示而非强制约束；`timeout` 设置事务超时秒数，超时抛 `TransactionTimedOutException` 并回滚，用于防止长事务持锁；`TransactionSynchronizationManager.registerSynchronization` 可在事务提交后执行回调（如发消息、清缓存），解决"消息先发但事务回滚"的不一致。
**追问：** 事务提交后发消息仍可能失败，如何保证最终一致？
**追问解答：** 在同一数据库事务内写业务数据和 outbox 事件，提交后后台/CDC 可靠投递到 MQ；消息可能重复，消费者按业务 ID 幂等处理，投递失败可重试/告警。直接在 commit 后调用 MQ 存在“数据库成功、消息失败”的空窗；只加重试而无持久记录无法保证最终送达。

