### 并发容器（java-concurrent-collections）

**Q：ConcurrentHashMap 在 JDK 7 和 JDK 8 中的实现有什么不同？**
A：JDK 7 对整个桶数组做**分段（Segment）**，即分段锁，每把锁只锁容器的一部分数据，多线程访问不同数据段不会锁竞争。JDK 8 取消了 `Segment`，改用 **Node + CAS + synchronized**：结构与 HashMap 1.8 类似（数组+链表/红黑树），链表长度超过阈值 **8** 时把链表（O(N)）转成红黑树（O(log N)）；锁粒度更细——需要加锁时 `synchronized` 锁的是**对应桶的首节点**，不同桶的更新通常可并发，读操作一般不加锁、也能与更新并发。对比 `Collections.synchronizedMap()` 的全局锁方案，`ConcurrentHashMap` 在高并发下没有严重性能瓶颈。
**追问：** 为什么 JDK 8 要用 synchronized 锁首节点而不是继续分段？
**追问解答：** ConcurrentHashMap 改为数组槽位的 CAS、链表/树桶级同步，避免固定 Segment 数限制更新并发度，也便于动态扩容协作。冲突桶更新时 synchronized 锁当前首节点，进锁后需复核它仍是槽位首节点；空桶可 CAS 插入。树桶、扩容和读路径另有规则，不能概括成整表都无锁。

**Q：CopyOnWriteArrayList 为什么适合读多写少？有什么代价？**
A：它采用**写时复制（Copy-On-Write）**：`add`/`set`/`remove` 时不直接改原数组，而是先复制底层数组的副本、在副本上修改、再把新数组赋值回去，因此读操作**完全无需加锁**，写操作也不会阻塞读，只有**写写互斥**——比读写锁（读读不互斥、读写互斥、写写互斥）更进一步。代价是每次写都要复制整个数组，内存开销和写延迟随元素数量线性增长，且迭代器基于快照、遍历期间看不到新写入。它是 JUC 中唯一的线程安全 `List` 实现（`Vector` 是每个方法都 `synchronized`，复合操作仍需额外同步）。
**追问：** 为什么说 CopyOnWriteArrayList 的迭代不会抛 ConcurrentModificationException？
**追问解答：** 迭代器创建时持有当时底层数组快照；写操作在锁保护下复制新数组并发布引用，不修改旧数组。因此迭代不会看到结构变化，也不会因 fail-fast 检测抛 CME。代价是迭代看不到后续写入、写入有 O(n) 拷贝及额外内存，适合读多写少。

**Q：ConcurrentLinkedQueue 和 BlockingQueue 该怎么选？**
A：Java 的线程安全 Queue 分两类：**阻塞队列**（典型是 `BlockingQueue`，通过加锁实现：队列满时生产者阻塞、队列空时消费者阻塞，广泛用于生产者-消费者模型）和**非阻塞队列**（典型是 `ConcurrentLinkedQueue`，用 CAS 非阻塞算法实现，内部是链表）。`ConcurrentLinkedQueue` 在高并发、读写同时进行、加锁成本高的场景性能最好；如果需要「满了就等、空了就等」的协调语义就必须用 `BlockingQueue`。选择依据是业务是否需要阻塞协调，而不是单纯比性能。
**追问：** `ConcurrentLinkedQueue` 的 `size()` 为什么可能不准？
**追问解答：** 它通过遍历链表计数，过程中并发入队和出队仍可发生，因此返回的是非原子观察结果，且复杂度 O(n)。用于容量判断或限流会产生竞态；需要严格边界时用有界 BlockingQueue 或独立的原子许可计数，并考虑计数与队列操作的组合原子性。

**Q：ArrayBlockingQueue、LinkedBlockingQueue、PriorityBlockingQueue 有什么区别？**
A：`ArrayBlockingQueue` 是**有界**队列（底层数组，创建后容量不可变），并发控制用一把 `ReentrantLock`，插入和读取都要获取锁；默认不保证等待线程的公平性，可传 `fair=true` 启用 FIFO 公平策略，但公平会降低吞吐量。`LinkedBlockingQueue` 底层是**单向链表**，可当有界也可当无界用（不指定 capacity 时等于 `Integer.MAX_VALUE`），FIFO，吞吐量通常比 `ArrayBlockingQueue` 高（入队出队用两把锁），官方也建议显式指定大小以防水位失控。`PriorityBlockingQueue` 是**支持优先级的无界**阻塞队列，默认自然顺序，可用 `compareTo` 或构造时传 `Comparator` 指定顺序，空间不足会自动扩容，不允许插入 null，插入元素必须可比较（否则 `ClassCastException`），由于无界所以 `put` 不阻塞、只有 `take` 在空队列时阻塞。
**追问：** `PriorityBlockingQueue` 无界会带来什么风险？
**追问解答：** 它按优先级取任务，内部数组可持续扩容；生产速度超过消费时可能耗尽堆内存。低优先级任务还可能长期饥饿，等优先级元素顺序也不保证 FIFO。若用于线程池，队列通常总能入队，使 maximumPoolSize 难起作用；要额外设置容量和公平性策略。

**Q：ConcurrentSkipListMap 是什么？为什么 JDK 用它实现并发有序 Map？**
A：它基于**跳表**：本质是同时维护多个分层链表，最底层链表包含所有元素，每一层都是下层的子集，所有链表元素有序；查找从顶层开始，发现目标小于当前节点的后继就下探一层，属于跳跃式搜索，平均/最坏时间复杂度都是 **O(log N)**。与平衡树的关键区别是：平衡树的插入/删除可能触发**全局调整**，并发下需要全局锁；跳表的插入/删除只影响局部，只需**部分锁**，因此高并发下性能更好。另一个区别是哈希 Map 不保存顺序，而跳表元素有序、遍历可得到有序结果，所以需要有序性时选 `ConcurrentSkipListMap`（空间换时间）。
**追问：** 跳表的层高是怎么决定的？
**追问解答：** 插入时用随机化规则决定新节点提升到哪些索引层，较高层节点概率递减，形成稀疏的“快车道”。查找从最高层向右、向下推进，期望 O(log n)，最坏仍可能 O(n)。具体随机位算法依 JDK 实现版本而异，不应把某个实现细节当作接口保证。

