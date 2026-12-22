### LinkedHashMap / ArrayBlockingQueue / PriorityQueue / DelayQueue 源码

#### LinkedHashMap 源码

**Q：`LinkedHashMap` 与 `HashMap` 有什么区别？它有哪些特性？**
A：`LinkedHashMap` 继承自 `HashMap`，在 `HashMap`（数组+链表/红黑树）基础上额外维护一条双向链表，因此有三个特性：遍历时按插入顺序有序迭代；支持按元素访问顺序排序，可用于封装 LRU 缓存工具；因为按双向链表遍历节点，迭代效率与元素个数成正比，而 `HashMap` 的迭代与容量成正比，所以 `LinkedHashMap` 的迭代效率高很多。代价是维护双向链表使插入元素比 `HashMap` 更耗时，功能更多但插入性能略低。它继承了 `HashMap` 的所有属性与方法，并重写了 `afterNodeRemoval`、`afterNodeInsertion`、`afterNodeAccess` 三个回调方法，另外 `get` 是它唯一重写的增删改查方法。
**追问：** 为什么 `LinkedHashMap` 的迭代效率"与元素个数成正比"能比 `HashMap` 更高？
**追问解答：** `LinkedHashMap` 维护贯穿实际条目的双向链表，遍历主要沿链表走 O(size)；`HashMap` 迭代器还需扫描桶数组中的空槽，总成本与容量加元素数相关。当 Map 预留很大容量但只存少量元素时，差异更明显。代价是每个条目额外维护前后指针，插入、删除和访问顺序更新也有成本；不能仅凭迭代一项就决定选型。

**Q：`LinkedHashMap` 的 `accessOrder` 有什么作用？`afterNodeAccess` 做了什么？**
A：`LinkedHashMap` 定义了排序模式 `accessOrder`（boolean，默认 false）：false 表示按插入顺序，true 表示按访问顺序。构造时将 `accessOrder` 设为 true 后，`get` 方法在查询完成后会把当前访问的元素移动到链表末尾：先调用父类 `HashMap#getNode` 获取键值对（为空直接返回），再判断 `accessOrder` 是否为 true，是则调用重写的 `afterNodeAccess` 把元素移到链表末尾。`afterNodeAccess` 的过程是：若 `accessOrder` 为 true 且链表尾部不是当前节点 p，则取 p 及其前驱 b、后继 a，先把 p 的后继置 null 使其与后继断开，再让前驱指向后继（若前驱为空说明 p 是首节点，则把后继设为首节点），再让后继指向前驱，最后把 p 追加到链表末端（末端为空则说明链表只有 p，head 直接指 p），并把 tail 指向 p。因此链表首元素就是"最近最少被访问"的元素。
**追问：** 访问顺序模式下，`put` 一个已存在的 key 会不会也算一次"访问"？
**追问解答：** 在 `LinkedHashMap(accessOrder=true)` 中，成功访问已有条目的 `get`、`put`、部分 `compute`/`merge` 等操作通常会使条目移到双向链表尾部，表示最近使用；具体操作清单以 JDK API 文档为准。把已有 key 的 value 改成相同值也可能改变迭代顺序，因此迭代时并发或同线程执行这类操作可能触发 fail-fast。做 LRU 时要测试真实的访问路径，而非只盯 `get`。

**Q：`LinkedHashMap` 是怎么保证插入有序的？为什么 `TreeNode` 要继承 `LinkedHashMap.Entry`？**
A：插入有序的核心机制是 `LinkedHashMap` 重写了 `HashMap` 的 `newNode`/`newTreeNode`：创建 `Entry` 节点后额外调用 `linkNodeLast` 把它追加到双向链表尾部，于是遍历时从 head 沿 `after` 指针走就能按插入顺序取出所有元素。节点设计上，`LinkedHashMap` 的 `Entry` 继承 `HashMap.Node` 并增加 `before`、`after` 两个引用以具备双向链表特性，而 `HashMap` 的树节点 `TreeNode` 又继承 `LinkedHashMap.Entry`。之所以不让 `HashMap.Node` 直接带前驱后继引用，是为了避免 `HashMap` 的每个普通节点都多两个用不上的引用、浪费内存；而为什么 `TreeNode` 多两个引用可以接受？作者认为在良好 `hashCode` 算法下 `HashMap` 转红黑树概率不大，且树节点还可能因移除或扩容退化成 `Node`，这种空间浪费可以接受。另外要修正一个常见错误说法：链表树化阈值是 8 而不是 7，源码从下标 0 开始遍历、判断条件是 `8-1=7`，实际是迭代到尾部元素时判断链表长度是否 ≥ 8 才树化。
**追问：** `LinkedHashMap` 的 `remove` 为什么不用重写？删除后链表怎么同步？
**追问解答：** 它继承 `HashMap` 的删除主流程；父类在节点真正移除后调用 `afterNodeRemoval` 钩子，`LinkedHashMap` 重写该钩子，把被删节点的前后链表邻居重新连接并清理指针。这样哈希表与顺序链表保持一致，而不必复制整个删除算法。若子类只重写 `remove` 而忽略 `remove(key,value)`、迭代器删除等路径，反而容易漏掉维护链表的入口。

**Q：怎么用 `LinkedHashMap` 实现一个 LRU 缓存？**
A：三步：继承 `LinkedHashMap`；在构造方法中把 `accessOrder` 设为 true，这样每次访问元素都会把它移到链表尾部，链表首元素就是最近最少被访问的元素；重写 `removeEldestEntry` 方法，返回 boolean 告知是否需要移除链表首元素（即缓存是否已满）。运行时由 `afterNodeInsertion` 兜底：当 `removeEldestEntry` 返回 true 且链表不为空时，取首元素的 key 并调用 `HashMap#removeNode`，该方法既把节点从 bucket 中移除，又触发 `LinkedHashMap` 重写的 `afterNodeRemoval` 把节点从双向链表中摘除、等待 GC。以容量 3 为例，添加第 4 个元素时第 1 个元素被删除，添加第 5 个时第 2 个被删除。
**追问：** 为什么"访问顺序"能实现 LRU 而不是 LFU？两者在链表操作上差在哪？
**追问解答：** 访问顺序模式每次命中把条目移到尾部，头部就是最久未访问的条目；容量超限时移除头部即 LRU。LFU 需要按访问**次数**排序，还要在同频次内处理时间顺序与计数老化，单纯“移到尾部”无法表达频率。一次热点突然访问会立刻改变 LRU 位置，但其 LFU 频次可能仍低；选算法应看访问分布和缓存污染风险。

**Q：`LinkedHashMap` 的 `afterNodeRemoval` 做了什么？和 `HashMap` 的悬空回调有什么关系？**
A：`LinkedHashMap` 没有重写 `remove`，直接继承 `HashMap` 的 `remove`，但 `HashMap#removeNode` 把节点从 bucket 删除后会调用 `afterNodeRemoval`——在 `HashMap` 中是空实现，正是留给子类扩展的钩子。`LinkedHashMap#afterNodeRemoval` 的操作是：取当前节点 p 及其前驱 b、后继 a，让 p 与前驱后继断开联系；让前驱指向后继（b 为空说明 p 是首节点，直接把 head 指向 a）；让后继指向前驱（a 为空说明 p 是末节点，直接把 tail 指向 b），最后等待 GC。`afterNodeInsertion` 则负责在 `removeEldestEntry` 返回 true 时移除链表首节点。
**追问：** 这种"父类留空钩子、子类重写"的设计模式叫什么，还有哪些集合用到？
**追问解答：** 这是模板方法/钩子方法的一种用法：父类固定主流程，在关键位置调用可覆盖的扩展点；`HashMap` 的 `afterNodeAccess`、`afterNodeInsertion`、`afterNodeRemoval` 使 `LinkedHashMap` 能维护访问顺序和淘汰策略。它减少了重复流程代码，但也让子类依赖父类调用时机，升级实现时需回归测试。不要把每个空方法都泛化成“观察者模式”，这里没有订阅者注册与事件广播。

#### ArrayBlockingQueue 源码

**Q：阻塞队列的核心思想是什么？为什么线程池里到处是它？**
A：阻塞队列是典型的生产者-消费者模型，基于"非空"和"非满"两个条件实现交互：队列为空时所有消费者线程被阻塞，等待队列非空；生产者填充数据后通知消费者队列非空，消费者可以消费；队列被填满（消费者过慢或生产者过快）容纳不下新元素时生产者被阻塞，等待队列非满；消费者取走一个元素后通知生产者队列非满，生产者可继续生产。虽然等待通知机制很复杂，但 Doug Lea 已把细节屏蔽，调用 `put`、`take`、`offer`、`poll` 等 API 即可。最常见的应用就是线程池：核心线程无法及时处理任务时，任务会被扔进 `workQueue`。JDK 1.5 引入了 `ArrayBlockingQueue`、`LinkedBlockingQueue`、`SynchronousQueue`、`DelayQueue`，JDK 1.7 又增加了支持传输操作的 `TransferQueue` 接口。
**追问：** 线程池用有界队列还是无界队列，对拒绝策略有什么影响？
**追问解答：** 有界队列容量满且线程数到上限时，任务会进入拒绝处理，可把过载显式暴露为快速失败、降级或由提交线程回压；近似无界队列则长期堆积，可能直到内存/延迟失控才拒绝，而且 `maximumPoolSize` 往往不起预期作用。队列长度应由到达速率、处理速率与最大允许等待推导，拒绝策略要和接口语义一致。不能用“永不拒绝”掩盖下游处理能力不足。

**Q：`ArrayBlockingQueue` 的 `put`/`take` 是怎么实现的？为什么用两个 `Condition`？**
A：`ArrayBlockingQueue` 是 `BlockingQueue` 的有界队列实现，底层是定长数组，容量一旦创建不能改变，并发控制用 `ReentrantLock`（支持公平与非公平，默认非公平），构造时的核心成员变量是 `notEmpty`（非空）与 `notFull`（非满）两个 `Condition`。`put(E e)` 在队列满时一直阻塞直到有空间或线程被中断，内部调用 `enqueue` 入队：取底层数组 `items`、把元素存到 `putIndex` 位置、把 `putIndex` 更新到下一位置（等于队列长度时回到 0，即循环队列思想复用一个数组）、`count` 加 1、最后调用 `notEmpty.signal()` 通知消费者可以取值。`take()` 逻辑相反：队列为空时一直阻塞，内部 `dequeue` 从 `takeIndex` 取出并推进下标、`count` 减 1，并调用 `notFull.signal()` 唤醒等待的生产者。两个条件构成环路：消费者取出元素后通知非满唤醒生产者，生产者存入元素后通知非空唤醒消费者。用两个 `Condition` 而不是 `synchronized` 的一个监视器，是因为 `Condition` 能实现"选择性通知"：`signalAll()` 只唤醒注册在该条件实例上的等待线程，而 `notifyAll()` 会通知所有等待线程、效率更低。
**追问：** `ArrayBlockingQueue` 的 `put`/`take` 为什么要用 `while` 而不是 `if` 包裹 `await`？
**追问解答：** `Condition.await` 可能虚假唤醒；即使确实被 signal 唤醒，重新拿到锁之前其他线程也可能已经取走元素或塞满队列，原先的条件不再成立。因此生产者要在 `while (count==capacity)` 中等待，消费者要在 `while (count==0)` 中等待。条件检查、修改计数和入队/出队必须在同一锁保护下；`if` 只检查一次会造成越界或从空队列取值。

**Q：`ArrayBlockingQueue` 的非阻塞、超时方法分别有哪些行为？**
A：非阻塞新增：`offer(E e)` 队列满时直接返回 false 不阻塞；`add(E e)` 队列满时抛 `IllegalStateException`，底层就是对 `offer(E e)` 的封装（`offer` 失败即抛异常）。非阻塞获取：`poll()` 队列空时返回 null 不阻塞；`remove()` 队列空时抛 `NoSuchElementException`，底层基于 `poll()`；`peek()` 只取不移除，队列空时返回 null。在非阻塞方法基础上还有带超时的重载：`offer(E e, long timeout, TimeUnit unit)` 在队列满时等待指定时间，还不能存放则返回 false；`poll(long timeout, TimeUnit unit)` 在队列为空时等待指定时间，时间到了还是空则返回 null。此外 `drainTo` 可以一次性把队列元素转移到列表并返回转移的元素数（队列为空返回 0），`contains(Object o)` 用于判断元素是否存在。
**追问：** 为什么 `add`/`remove` 要设计成"基于 offer/poll 封装并抛异常"，而不是自己实现一套？
**追问解答：** 队列接口提供不同失败语义：`offer`/`poll` 用返回值表示满/空，`add`/`remove` 则在相同情形抛异常。复用同一核心入队/出队逻辑，能避免维护两套状态变更代码导致行为不一致；但调用方要按预期负载选 API，正常过载不宜靠频繁抛异常控制流。`put`/`take` 则是阻塞语义，不能简单等同于这些立即返回方法。

**Q：`ArrayBlockingQueue` 和 `LinkedBlockingQueue`、`ConcurrentLinkedQueue` 有什么区别？**
A：与 `LinkedBlockingQueue` 的差异有四点：底层是数组 vs 链表；`ArrayBlockingQueue` 必须有界而 `LinkedBlockingQueue` 默认容量 `Integer.MAX_VALUE`（注意这里的"无界"不是能加任意多元素，而是近乎无限大）也可指定为有界；锁是否分离——`ArrayBlockingQueue` 生产消费共用同一个锁，`LinkedBlockingQueue` 用 `putLock`/`takeLock` 分离以减少生产者与消费者的锁争夺；内存占用上前者创建即分配数组（往往比实际需要更大），后者随元素增加动态分配节点。与 `ConcurrentLinkedQueue` 的差异：底层数组 vs 链表；有界 vs 无界（可动态增加容量）；`ArrayBlockingQueue` 支持阻塞与非阻塞两种获取/新增方式（一般只用阻塞式），而 `ConcurrentLinkedQueue` 是无界的、仅支持非阻塞式获取和新增。
**追问：** 生产者-消费者数量悬殊时，锁分离的收益体现在哪？
**追问解答：** `LinkedBlockingQueue` 的入队和出队使用不同锁，队列既非空也未满时，生产者与消费者可以在队列两端并行，减少单锁竞争；`ArrayBlockingQueue` 的经典实现使用一把锁，结构更紧凑、内存局部性较好。锁分离并非一定更快：节点分配、GC、容量和批量行为也影响吞吐。可用生产/消费比、任务大小和线程数接近真实场景做基准，观察吞吐及 P99。

#### PriorityQueue（本地文档为付费占位）

本地缓存文件 `priorityqueue-source-code.md` 为付费专栏占位（仅 899 字节），正文只有 front-matter 与图片，以下依据其 description 指向的知识点与通用实现整理。

**Q：`PriorityQueue` 的底层结构是什么？插入和删除的时间复杂度是多少？**
A：`PriorityQueue` 基于二叉堆（默认小顶堆）实现，底层用可变长数组存储，通过堆元素的上浮（siftUp）和下沉（siftDown）维护堆序：插入时把新元素放到数组末尾再上浮，删除堆顶时把末尾元素移到堆顶再下沉，因此插入和删除堆顶的时间复杂度都是 O(log n)，取堆顶是 O(1)。
**追问：** 建堆时从最后一个非叶子节点开始下沉，整体建堆复杂度为什么是 O(n) 而不是 O(n log n)？
**追问解答：** 虽然单个下沉最坏 O(log n)，但大多数节点靠近叶子，只需下沉很少层。高度为 h 的节点数量约为 n/2^(h+1)，总工作量近似 `n * Σ(h/2^(h+1))`，该级数收敛为常数，所以整体 O(n)。把每个节点都按最坏高度 `log n` 估算会过度计数；逐个把 n 个元素插入空堆才是 O(n log n) 的常见构建方式。

**Q：`PriorityQueue` 支持自定义排序吗？使用时有哪些限制？**
A：可以：默认是小顶堆，也可以在构造方法中传入 `Comparator` 来自定义元素优先级。限制是：非线程安全、不支持存储 `null`；不提供 `Comparator` 时元素必须实现 `Comparable`，提供 `Comparator` 时元素必须能被该比较器互相比较。它常出现在手撕算法中，典型题包括堆排序、求第 K 大的数、带权图遍历等。
**追问：** 求第 K 大元素时如何用容量为 K 的堆把复杂度控制在 O(n log K)？
**追问解答：** 遍历元素并维护大小不超过 K 的小顶堆：前 K 个入堆，此后只在新元素大于堆顶时替换堆顶；最终堆顶是第 K 大。每个元素最多触发一次 O(log K) 调整，总 O(n log K)、空间 O(K)。若题目要求“第 K 个**不同**的值”，需先定义去重或在入堆时维护集合；K 不合法要明确返回错误还是空值。

**Q：`PriorityQueue` 的扩容机制一般是怎样的？它和 `DelayQueue` 是什么关系？**
A：通用实现中，当元素个数达到数组容量时会触发扩容：新容量一般为旧容量加旧容量的一半左右，若新容量仍不足（例如首次或小容量场景）则取所需容量，并用 `Arrays.copyOf` 完成元素迁移；容量还受最大数组长度限制。`DelayQueue` 底层正是一个基于 `PriorityQueue` 实现的无界队列，元素按到期时间升序排列，因此 `PriorityQueue` 的堆化与比较器机制是 `DelayQueue` 的基础。
**追问：** `PriorityQueue` 的迭代器为什么不保证按优先级顺序输出元素？
**追问解答：** 二叉堆只保证每个父节点优先级不低于/不高于子节点，以及堆顶是全局极值；底层数组的其他位置不是完整排序，因此按数组顺序迭代并不会按优先级输出。要依序消费应不断 `poll()`，但会修改队列；想保留原队列可先复制再弹出。若同时需要频繁有序遍历和范围查询，树结构可能更合适。

#### DelayQueue 源码

**Q：`DelayQueue` 的实现原理是什么？`Delayed` 接口起什么作用？**
A：`DelayQueue` 是 JUC 提供的延迟队列（Java 5 引入，线程安全的无界阻塞队列），底层用 `PriorityQueue` 存储元素，借助二叉小顶堆保证值小的元素排在最前，从而方便管理延迟任务优先级；同时用可重入锁 `ReentrantLock` 保证同一时刻只有一个线程操作队列，并用 `Condition` 的 `await`/`signal` 完成线程间等待唤醒。存放的元素必须实现 `Delayed` 接口：该接口继承 `Comparable`，定义了剩余延迟时间 `getDelay()` 与元素之间的比较规则，不实现这两个方法 `DelayQueue` 就无法知道任务剩余时长和优先级比较。默认按到期时间升序编排任务，只有当元素过期（`getDelay()` 返回值 ≤ 0）时才能从队列取出；典型场景是订单下单 15 分钟未支付自动取消、缓存过期删除、定时任务调度。
**追问：** 为什么 `Delayed#getDelay` 返回的是"剩余时间"而不是绝对时间戳，实现时要注意什么？
**追问解答：** `DelayQueue` 需要判断元素此刻是否到期并计算还要等待多久，因此接口返回相对于当前时刻的剩余时长，并按调用者要求的 `TimeUnit` 转换；绝对墙钟时间不能直接表达这个等待量。实现时宜用单调时钟计算持续时间，避免系统时间调整影响等待；还要防止单位换算和加法溢出，并保证 `compareTo` 与 `getDelay` 的到期顺序一致。

**Q：`DelayQueue` 的四个核心成员变量分别起什么作用？**
A：`lock` 是基于 `ReentrantLock` 的独占锁，保证存取元素时的线程安全；`q` 是底层优先队列 `PriorityQueue`，负责按到期时间升序管理元素；`leader` 用于管理延迟任务——只有 `leader` 指向的线程才具备"定时等待任务到期执行"的权限，其他优先级更低的任务只能无限期等待，直到 `leader` 线程取走手头的延迟任务后唤醒它们，这样能确保优先级最高的任务到期后立刻被执行；`available` 是等待唤醒交互所依赖的条件，例如线程在空的 `DelayQueue` 上尝试获取任务时会被 `available` 放入等待队列，直到有线程添加了延迟任务并通过 `signal` 唤醒它。构造方法很简单：默认构造什么都不做（成员变量在类加载时已初始化），另一个接收 `Collection` 的构造会调用 `addAll()` 把集合元素放入 `q`。
**追问：** 为什么 `leader` 只允许一个线程做"定时等待"，多个线程都定时等待会怎样？
**追问解答：** 队首元素决定最早到期时间，只需要一个 leader 精确等待这段时间；其他消费者无限期等待，等 leader 取走队首或新更早元素入队时再唤醒合适线程。若所有消费者都按同一截止时间定时等待，到点会同时醒来争锁、重复检查，形成无谓的竞争。该优化不改变正确性前提：新队首提前时必须取消旧 leader 角色并发信号。

**Q：`DelayQueue` 的 `offer` 和 `take` 流程分别是怎样的？**
A：添加元素的方法 `add`、`put`、`offer` 本质都调用 `offer`：先获取 `lock`；加锁成功后调用 `q.offer` 把元素放入优先队列；再 `peek` 判断队首元素是否就是本次入队的元素，如果是说明它是即将到期、优先级最高的任务，于是把 `leader` 置空，并通知那些因队列为空而阻塞在 `take` 上的线程来争抢；最后释放锁返回 true。`take`（阻塞式获取）的流程是：多线程争抢 `lock`（未抢到的进入等待队列）；拿到锁的线程先看队首是否为空，为空则调用 `await` 转入 `conditionWaiter` 等待（`await` 会释放锁，因此持续为空时其他线程也会陆续进入该等待队列）；队首不为空则判断是否到期，到期直接返回；未到期则看 `leader` 是否为空——不为空说明当前 `leader` 正在等待一个优先级更高的元素到期，本线程只能无限期等待，等 `leader` 取到元素后被唤醒；`leader` 为空则把当前线程设为 `leader` 并做有限期等待，到期后取出元素返回。
**追问：** `take` 中把 `leader` 置 null 之后，为什么必须用 `finally` 保证把 `leader` 复位？
**追问解答：** 定时等待可能正常到期，也可能被中断或异常退出；若 leader 标记未清理，其他线程会误以为仍有人负责等待队首，可能迟迟得不到唤醒。用 `finally` 释放领导权，并在队列仍有元素且无人担任 leader 时发信号，让另一个消费者接手。要区分“复位为 null”与“重新指定同一个 leader”：后者并不总是正确。

**Q：`DelayQueue` 的 `poll` 和 `peek` 是怎么实现的？它和 `Timer/TimerTask` 有什么区别？**
A：非阻塞 `poll()` 的步骤是：获取可重入锁、查看队列第一个元素、若为空或未到期直接返回 null、若不为空且已到期则调用底层优先队列的 `poll` 取出并返回、最后释放锁。`peek()` 只有四步：上锁、调用 `q.peek()` 查看索引 0 位置的元素、释放锁、返回该元素。与 `Timer/TimerTask` 的区别：两者都能做定时任务调度，但 `DelayQueue` 基于优先级队列，只负责保存延迟元素并在到期后允许取出（任务何时真正执行还取决于消费线程的调度），而 `Timer/TimerTask` 由单个后台线程按顺序执行任务，某个任务执行时间过长会影响其他任务；两者都支持运行期间新增任务，但 `DelayQueue` 还可以直接移除其中的延迟元素。
**追问：** 用 `DelayQueue` 做订单超时取消时，如何保证任务被重复消费或漏消费？
**追问解答：** 先把题目理解为“如何处理重复与遗漏”：`DelayQueue` 只在单进程内存中调度，不提供持久化、跨实例唯一消费或进程崩溃恢复。订单超时状态应以数据库中的截止时间和状态为准，消费时用条件更新 `WHERE status='UNPAID' AND expire_at<=now` 保证幂等，定期扫描/持久化消息做补偿；支付与取消并发时还要通过状态机防止已支付订单被关闭。测试重启、重复入队、时钟偏差及消费失败。

---

