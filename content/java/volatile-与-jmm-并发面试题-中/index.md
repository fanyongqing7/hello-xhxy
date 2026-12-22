### volatile 与 JMM（并发面试题·中）

**Q：volatile 如何保证可见性？**
A：JMM 规定对某个 `volatile` 变量的写入 happens-before 于后续对同一变量的读取，因此读线程能看到该写入以及通过 happens-before 传递过来的之前结果。要注意这是 JMM 的语义约定，**不等同于**要求每次访问都绕过 CPU 缓存直接读写物理内存；底层是配合内存屏障与缓存一致性协议来满足这一语义。
**追问：** 那 volatile 变量的读会不会强制刷新缓存行？
**追问解答：** 不宜用“强制从主内存刷新缓存行”解释 Java 语义。`volatile` 读具备获取语义，与之前的 volatile 写可建立 happens-before，使读取线程看到发布前相关写入；具体 CPU 缓存一致性和屏障指令由 JVM/硬件实现，可能利用已有缓存行而不直接访问 DRAM。面试应说明可见性与有序性保证，而不是假定每次 volatile 读都清空或刷新整个 CPU 缓存。

**Q：volatile 如何禁止指令重排序？四种内存屏障是什么？**
A：对 volatile 变量读写时会插入特定**内存屏障**来约束重排序。四类屏障：`LoadLoad`（Load1 先于 Load2 完成）、`StoreStore`（Store1 的效果不晚于 Store2 对其他处理器可见）、`LoadStore`（Load1 先于 Store2 刷出完成）、`StoreLoad`（Store1 对其他处理器可见先于 Load2，开销最大，兼具其余三种效果，又称全能屏障）。这是一套便于理解的实现层模型，JVM 会按目标处理器内存模型选择、合并或省略具体屏障，只要行为满足 JMM 即可。
**追问：** volatile 写前后分别插入什么屏障？
**追问解答：** 从 Java 内存模型看，volatile 写要阻止此前普通写被重排到其后，并提供发布语义；volatile 读要提供获取语义，限制其后普通读写越过它。HotSpot 在不同 CPU 架构会选择不同指令与屏障组合，经典的 StoreStore/StoreLoad、LoadLoad/LoadStore 是解释模型，不宜把某套固定汇编序列当跨平台规范。验证代码正确性应推导 happens-before，而非背具体屏障数量。

**Q：为什么 DCL 单例必须用 volatile 修饰实例字段？**
A：`uniqueInstance = new Singleton()` 分三步：分配内存、初始化对象、把引用赋给变量；没有 volatile 时步骤 2 和 3 可能重排为 1→3→2。这样线程 T1 执行到 1、3 后，T2 在 `getUniqueInstance()` 中看到 `uniqueInstance != null` 就直接返回，拿到一个**尚未初始化完成**的对象。加 volatile 后，volatile 写之前插入 `StoreStore` 禁止 2 和 3 重排，之后插入 `StoreLoad` 配合 volatile 读建立可见性，T2 一旦读到非 null 就一定能看到完全初始化的对象。
**追问：** 除了 volatile，DCL 还有哪些写法能避免这个问题？
**追问解答：** 最简单是静态内部类持有者模式，利用类初始化的一次性与安全发布；枚举单例也可避免重复创建与反序列化破坏。若确实用双重检查锁，实例字段需 `volatile`（或使用相应发布机制），否则可能把未完成初始化的引用暴露给另一线程。直接对整个获取方法加 `synchronized` 也正确但每次获取都竞争锁；选择应看初始化时机、序列化需求和复杂度。

**Q：volatile 能保证原子性吗？**
A：不能。volatile 只保证可见性和有序性，`inc++` 这种「读-改-写」复合操作依然会丢更新：5 个线程各加 500 次，最终结果往往小于 2500。要保证原子性需要用 `synchronized`/`Lock`，或用 `AtomicInteger`、`LongAdder` 这类基于 CAS 的原子类。
**追问：** `volatile int` 的写入本身是原子的，为什么复合操作不是？
**追问解答：** 单次对 volatile int 的读写按 JMM 具有原子与可见语义，但 `count++` 实际是读旧值、计算新值、写回三步；两个线程都可能读到同一旧值并各自写同一新值，产生丢失更新。需要计数正确性时用 `AtomicInteger.incrementAndGet()`、锁或数据库原子更新；若只是监控统计且允许近似，可按吞吐选择 `LongAdder`。

**Q：volatile 与 happens-before 是什么关系？**
A：happens-before 是判断数据竞争与线程安全的依据，与 volatile 直接相关的是**volatile 变量规则**：对一个 volatile 变量的写，happens-before 于后续对同一变量的读。由此还派生出传递性：写线程在 volatile 写之前的普通写，也会对读到该 volatile 值的线程可见。这也是 `volatile` 能充当「发布/订阅」信号的基础。
**追问：** happens-before 的常见规则还有哪些？
**追问解答：** 除程序顺序、监视器解锁—后续加锁、volatile 写—后续读外，还有线程 `start` 前的操作对新线程可见、线程内操作对成功 `join` 的线程可见，以及传递性。`final` 字段有特殊初始化安全语义，但需避免构造期间 `this` 逸出。规则描述的是可观察结果上的顺序约束，不要求 CPU 指令真的逐条按源码顺序执行；推导时要画出具体读写和同步边。

