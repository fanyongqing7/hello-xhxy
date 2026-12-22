### ThreadLocal 进阶（并发面试题·下）

**Q：ThreadLocal 的值到底存在哪里？**
A：存在**当前线程自己的 `ThreadLocalMap`** 里，而不是存在 `ThreadLocal` 对象上。`Thread` 类有两个字段 `threadLocals` 和 `inheritableThreadLocals`（都是 `ThreadLocalMap` 类型），默认 null，只有调用 `set()`/`get()` 时才创建。`ThreadLocal` 只是 `ThreadLocalMap` 的封装：`set(T value)` 里先 `Thread t = Thread.currentThread()`，再 `map.set(this, value)`，即用 `ThreadLocal` 实例自身作为 key、值为 value。因此同一个线程里多个 `ThreadLocal` 共用同一个 `ThreadLocalMap`。
**追问：** 同一个 ThreadLocal 在不同线程里会互相覆盖吗？
**追问解答：** 不会：`ThreadLocal` 实例是访问键，值存在各线程自己的 `ThreadLocalMap` 中，同一键在不同线程映射到不同值。危险在于**线程复用**：同一工作线程先后处理不同请求，若上次未 `remove()`，后一个请求可能读到前一个请求的用户信息。应在请求边界 `try/finally` 清理，并检查异步切换线程时上下文是否需要显式传递。

**Q：ThreadLocal 内存泄漏是怎么产生的？key 为什么设计成弱引用？**
A：引用链路是：栈/静态变量 --强--> ThreadLocal 实例；Thread --强--> ThreadLocalMap --强--> Entry，Entry 的 key 是**弱引用**指向 ThreadLocal，value 是强引用指向真实对象。若 key 用强引用，业务把 ThreadLocal 引用置 null 后，只要线程不终止，ThreadLocal 和 value 都无法回收。改成弱引用后，业务引用消失，ThreadLocal 在下一次 GC 被回收、key 变 null，`ThreadLocalMap` 在 `get()/set()/remove()` 时会顺带探测并清理这些 stale entry，从而释放 value。所以弱引用只是「兜底」，**自清理是被动触发的**，不保证及时，手动 `remove()` 仍是必须的。
**追问：** 为什么 ThreadLocalMap 的 value 不也做成弱引用？
**追问解答：** 若 value 也弱引用，只要业务代码未另持强引用，GC 就可在仍需要该线程局部值时提前回收它，违背“本线程存入后可读取”的语义。弱 key 是为了在 `ThreadLocal` 实例不再被外界引用时允许回收键；但 value 仍可能被线程的 Map 强引用，直到访问触发清理或线程结束。长寿命线程池里必须主动 `remove()`，不能把弱 key 当自动资源管理。

**Q：线程池场景下 ThreadLocal 有什么特殊风险？该怎么写才规范？**
A：线程池的核心线程默认不销毁、被反复复用，会放大两个问题：① **内存泄漏累积**——失去强引用的 key 被回收后，value 残留在复用线程的 map 中；② **数据污染**——上一个任务设置的值没清理，同一线程执行的下一个任务会读到残留值（美团就记录过据此导致的用户数据串号事故）。《阿里巴巴 Java 开发手册》对此是**强制**级别：必须回收自定义 ThreadLocal 的值，尤其在线程池场景。规范写法是声明 `private static final ThreadLocal<...>`，在 `try` 中 `set`、在 `finally` 中 `remove()`，用完立即清理而不是等下次覆盖。
**追问：** 不用 static final 会有什么问题？
**追问解答：** 对长期存在且每个线程都需要独立值的 `ThreadLocal`，若每次调用都 `new ThreadLocal`，会创建许多不同键；旧键失去强引用后虽可被 GC 回收，旧 value 却可能在长寿命线程的 Map 中滞留。把共享键保存在合适作用域的 `static final` 字段能避免反复创建，但不是普遍规定：应用重载/类加载器卸载、请求级动态键仍需考虑生命周期。无论是否 static，都应在使用后 `remove()`。

**Q：如何跨线程传递 ThreadLocal 的值？TTL 解决了什么问题？**
A：`ThreadLocal` 的值存在每个 `Thread` 对象自己的 map 里，父子线程是两个对象，所以默认无法传递。JDK 的 `InheritableThreadLocal` 用 `inheritableThreadLocals` 字段，在 `Thread.init()` 中把父线程的 map 复制给子线程，但**只在创建线程时复制一次**，线程池复用线程时会拿到上一个任务的脏数据、同时丢掉当前任务的上下文。阿里的 `TransmittableThreadLocal`（TTL）把传递粒度从「线程」改成「任务」：提交任务时**捕获**父线程的值并绑定到任务上，线程池执行该任务时再把捕获的值设置到执行线程，任务结束清理。一句话：InheritableThreadLocal 跟线程绑定只在创建时有效，TTL 跟任务绑定，支持线程池。
**追问：** TTL 上线需要怎样接入（agent 还是装饰器）？
**追问解答：** 若指 TransmittableThreadLocal，关键是在线程池**任务提交时捕获**上下文、执行前恢复、执行后恢复工作线程原上下文；可选受支持的 Executor 装饰器或字节码 agent，但要防止重复包装、版本不兼容与跨请求污染。先梳理所有任务入口（`execute`、`submit`、`CompletableFuture`、定时任务）并写隔离测试；敏感用户身份更建议显式传参，TTL 只是过渡工具，不能替代清理与授权校验。

