### CAS 详解（cas）

**Q：Java 中 CAS 是如何实现的？**
A：关键类是 `sun.misc.Unsafe`，它提供 `compareAndSwapObject`、`compareAndSwapInt`、`compareAndSwapLong`，参数为对象、字段内存偏移量 offset、期望值和新值，返回是否更新成功。原子类（如 `AtomicInteger`）内部正是持有 `Unsafe` 实例与字段偏移量并调用这些方法；不过在 JDK 9+ 之后，官方更推荐用 `VarHandle` 来表达 CAS。JVM 会把这类操作映射为目标平台的原子指令或等价机制，具体实现取决于 JVM 与 CPU 架构，并不由 Java 规范限定为 JNI 或某种汇编写法。
**追问：** 为什么 CAS 需要字段的内存偏移量？
**追问解答：** Unsafe 的对象字段 CAS 接收对象地址和字段偏移，通过偏移定位待更新槽位，再由底层原子指令完成比较与交换；偏移量通常由反射字段一次性求得，不是每次遍历对象。现代 VarHandle 把这种定位封装在句柄内。偏移与对象布局相关，不能硬编码或跨 JVM 复用。

**Q：ABA 问题是什么？怎么解决？**
A：如果变量 V 初次读到的是 A，赋值前再检查仍然是 A，**并不能说明它没被改过**——中间可能被改成 B 又改回 A，CAS 会误以为从未修改。解决思路是在变量前附加**版本号或时间戳**：JDK 1.5 的 `AtomicStampedReference` 的 `compareAndSet(expectedReference, newReference, expectedStamp, newStamp)` 会同时校验「当前引用等于预期引用」且「当前标志等于预期标志」，两者都相等才原子更新引用和标志；`AtomicMarkableReference` 是它的布尔标记简化版。业务代码里更常见的做法是让数据模型自带 version 字段。
**追问：** `AtomicStampedReference` 有什么使用陷阱？
**追问解答：** 它把引用和版本戳作为一对来 CAS，能检测版本改变，却要求调用方正确维护戳。戳回绕、复用或人为重置仍可能误判；每次更新可能创建 Pair 对象，成本高于普通 AtomicReference。它只保护该引用及戳，不会自动保证引用所指对象内部字段的一致性。

**Q：CAS 循环开销大怎么缓解？只能保证一个共享变量怎么办？**
A：CAS 常用自旋重试，长时间不成功会给 CPU 带来很大开销；如果处理器支持 `pause` 指令，JVM 会借助它提升自旋效率——`pause` 有两个作用：**延迟流水线执行指令**以减少 CPU 资源消耗（具体延迟取决于处理器，某些处理器上可能为零），以及**避免内存顺序冲突**、防止退出循环时因内存顺序冲突而清空 CPU 流水线。CAS 只对单个共享变量有效，多变量场景可以用 `AtomicReference` 把多个变量封装进一个对象再做 CAS，或者直接加锁。
**追问：** 高并发计数场景为什么用 `LongAdder` 而不是 `AtomicLong`？
**追问解答：** AtomicLong 的所有更新竞争同一 CAS 槽位，失败自旋在高并发下变多；LongAdder 把更新分散到多个 Cell，读取时求和，通常提高吞吐。但 sum() 与并发更新不是原子快照，不适合精确余额、序列号或读后决策；低竞争时它还会多占内存。

