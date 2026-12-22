### ThreadLocal 原理与源码（threadlocal）

**Q：ThreadLocalMap 的数据结构是什么样的？为什么能实现线程隔离？**
A：每个 `Thread` 有一个 `ThreadLocal.ThreadLocalMap` 实例变量 `threadLocals`（还有 `inheritableThreadLocals`），所以数据实际存在**线程自己**的 map 里，实现天然隔离。`ThreadLocalMap` 类似 `HashMap`，但底层是**纯数组**：`Entry` 的 `key` 是 `ThreadLocal<?>` 的**弱引用**（`Entry` 继承 `WeakReference`），value 是强引用，**没有链表结构**。同一个线程里多个 `ThreadLocal` 存放在同一个 map 中，以 `ThreadLocal` 实例为 key 区分。
**追问：** 一个线程里放两个不同 ThreadLocal 会不会互相覆盖？
**追问解答：** 不会。Thread 内部的 ThreadLocalMap 以每个 ThreadLocal 实例为弱引用 key，两个不同实例对应不同条目，虽哈希冲突可能落在相邻槽位，查找仍按 key 身份匹配。若把同一个 ThreadLocal 用于不同语义或跨请求忘记清理，才会发生覆盖或串值。

**Q：GC 之后 ThreadLocal 的 key 一定是 null 吗？**
A：不一定。`ThreadLocal` 引用本身是强引用（栈或静态字段）时，GC 不会回收它，key 自然不为 null；只有当该 `ThreadLocal` 实例已不存在强引用或软引用、成为弱可达对象后，垃圾收集器决定处理时才清除弱引用，key 才变成 null。所以**一次特定的垃圾回收并不保证立刻处理所有候选对象**，`System.gc()` 也只是建议，用它做的演示只能说明原理、不能作为每次运行必然出现的行为。四种引用要分清：强引用只要存在就永不回收；软引用在内存将溢出时回收；弱引用在只剩弱可达时被处理；虚引用主要用于接收对象即将被回收的通知。
**追问：** key 变成 null 之后，value 会怎么被清理？
**追问解答：** 弱引用 key 在无其他强引用时可被 GC 清掉，但 Entry 中 value 仍被线程的 ThreadLocalMap 强引用。后续 get/set/remove 探测到陈旧条目时才会机会性清理；长寿命线程若不再访问相关位置，value 可能长期滞留。请求作用域应在 finally 中 remove，不能依赖 GC 自动及时释放。

**Q：ThreadLocalMap 的 hash 算法和冲突解决方式是什么？**
A：下标计算为 `int i = key.threadLocalHashCode & (len - 1)`，即用哈希码对数组长度（2 的幂）取低位。哈希码由 `nextHashCode` 每次累加 `HASH_INCREMENT = 0x61c88647` 生成：这个常量不是斐波那契数，而是由**黄金分割比例**推导出的 32 位散列增量，配合 2 的幂长度取低位能让槽位分布更均匀，但仍会有冲突。与 `HashMap` 用「数组+链表（长链表转红黑树）」不同，`ThreadLocalMap` **没有链表**，冲突时采用**线性探测**：从冲突位置向后找，直到遇到 `Entry == null` 的槽位才停下并放入；探测途中若遇到 `key` 相等的 Entry 或 key 为 null 的过期 Entry，会走不同分支处理。
**追问：** 线性探测在高冲突时有什么性能问题？
**追问解答：** 冲突元素形成连续槽位簇，查找、插入和删除要扫描更长距离；簇越长越容易吸引新冲突，最坏可退化到 O(n)。ThreadLocalMap 用斐波那契式哈希增量分散连续创建的 key，并在陈旧条目清理与 rehash 时控制负载；它不是通用高并发 Map。

**Q：ThreadLocalMap 的探测式清理和启发式清理有什么区别？**
A：两者都用于清理 key 为 null 的过期 Entry。**探测式清理**（`expungeStaleEntry`）从当前位置向后遍历数组，把过期 Entry 置 null；途中遇到未过期的数据则对其 `rehash` 重新定位——若目标位置已被占，就放到离正确位置最近的 `Entry == null` 桶中，使数据更接近 `i = hash & (len-1)` 的理想位置，从而提升整体查询性能；它遇到 `Entry == null` 就结束，属于**线性探测清理**。**启发式清理**（`cleanSomeSlots`）是「启发式地扫描部分槽位」（作者原话 Heuristically scan some cells），用 `n >>>= 1` 每次折半控制扫描范围，发现过期 Entry 就调用 `expungeStaleEntry` 并把 `n` 重置为数组长度，返回是否有清理发生；它是采样式的，不保证清理完所有过期槽位。
**追问：** 为什么清理时要做 rehash 重定位而不是直接删掉？
**追问解答：** 开放寻址的线性探测依赖连续探测链。若直接把中间槽位清空，后续碰撞元素的查找可能提前遇到空槽而误判不存在。清理陈旧条目时须向后扫描并重新放置仍有效的条目，恢复可查找性；链式哈希表删除节点则不受这一约束。

**Q：ThreadLocalMap 的扩容机制是怎样的？**
A：触发点有两级。`set()` 最后判断 `if (!cleanSomeSlots(i, sz) && sz >= threshold) rehash();`——仅当**启发式清理没清掉任何数据**且 `size >= threshold`（阈值 `threshold = len * 2 / 3`）时才进入 `rehash()`。`rehash()` 先做一次全表探测式清理 `expungeStaleEntries()`，清理后重新判断 `if (size >= threshold - threshold / 4)`（即 `size >= threshold * 3/4`）才真正 `resize()`。`resize()` 把数组扩为 `oldLen * 2`，遍历旧表重新计算 hash 位置放入新表（冲突则向后找空的槽位），`key` 为 null 的 Entry 直接把 value 置 null 丢弃，最后 `setThreshold(newLen)`、更新 size。面试时要把「先清理再看 3/4 阈值」这两步说清楚。
**追问：** 为什么 rehash 后要按 3/4 而不是原阈值判断扩容？
**追问解答：** ThreadLocalMap 的常规阈值约为容量的 2/3；rehash 会先清理陈旧条目。若清理后条目数仍达到阈值的 3/4，即约容量的一半，就提前扩容，为后续插入保留空间，避免线性探测簇快速变长。这里的 3/4 是乘在 threshold 上，不能误读为整个表的 75% 负载。

**Q：ThreadLocal 在项目里怎么用？跨线程传递怎么解决？**
A：典型场景是**上下文传递**与**流量标记**：分布式链路追踪中把 Trace ID/用户上下文放进 ThreadLocal 供本线程内各层读取；压测时用 ThreadLocal 存压测标记区分压测流量与真实流量（标记丢失会导致压测流量被当成线上流量处理）；Feign 远程调用需要在请求头透传认证信息与 requestId；线程池异步调用需要用 TTL 把 requestId 传递下去；MQ 发消息给第三方系统同理。核心要求是：声明为 `private static final`、在 `try` 中 `set`、在 `finally` 中 `remove`，并且在包装器里统一做上下文的捕获与清理，避免线程复用导致脏数据与内存泄漏。
**追问：** 读取方拿不到值怎么判断是「没 set」还是「被清理了」？
**追问解答：** 普通 ThreadLocal.get() 在当前线程没有条目时会调用 initialValue 或 Supplier，并建立新条目；接口本身不暴露“从未设置”与“已 remove/陈旧清理”的区别。若业务必须区分，应存显式状态对象或哨兵值；注意 null 也可能是合法设置值，不能仅凭返回 null 推断。

