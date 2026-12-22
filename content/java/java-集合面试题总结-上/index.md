### Java 集合面试题总结（上）

#### 集合体系与选型

**Q：`List`、`Set`、`Queue`、`Map` 四者有什么区别？**
A：`List` 存储的元素有序且可重复，是"对付顺序的好帮手"；`Set` 注重独一无二，元素不可重复；`Queue` 按特定排队规则确定先后顺序，元素有序且可重复，是"实现排队功能的叫号机"；`Map` 用键值对存储，类似 y=f(x)，key 无序不可重复、value 无序可重复，每个键最多映射一个值。要注意"无序"是针对 `HashMap` 这类实现（键值对之间没有显式关联顺序）而言的，`LinkedHashMap`（双向链表）和 `TreeMap`（红黑树）通过额外数据结构维护键值对顺序，是有序的。
**追问：** `HashSet` 和 `HashMap` 的关系是什么，为什么说 `HashSet` 底层就是 `HashMap`？
**追问解答：** `HashSet` 在常见 JDK 实现中把元素存为底层 `HashMap` 的 key，value 是同一个哨兵对象；`add(e)` 本质上看 `put(e, PRESENT)` 是否已有旧值。因此去重依赖 key 的 `hashCode` 与 `equals`，时间复杂度和碰撞风险也与 `HashMap` 相近。它只暴露集合语义，不允许调用者通过 Set 读取那个占位 value；序列化与克隆等细节仍由 `HashSet` 自己处理。

**Q：常见集合的底层数据结构分别是什么？怎么选型？**
A：`List` 中 `ArrayList`/`Vector` 用 `Object[]` 数组、`LinkedList` 用双向链表（JDK 1.6 前是循环链表，1.7 取消循环）；`Set` 中 `HashSet` 基于 `HashMap`、`LinkedHashSet` 内部是 `LinkedHashMap`、`TreeSet` 是红黑树；`Queue` 中 `PriorityQueue` 用 `Object[]` 实现小顶堆、`DelayQueue` 基于 `PriorityQueue`、`ArrayDeque` 是可扩容的动态双向数组；`Map` 中 `HashMap` 是数组+链表/红黑树、`LinkedHashMap` 在其上增加双向链表维护插入/访问顺序、`Hashtable` 是数组+链表、`TreeMap` 是红黑树。选型思路：需要按键取值就用 `Map`（要排序选 `TreeMap`、不需要用 `HashMap`、要线程安全用 `ConcurrentHashMap`）；只存元素值就用 `Collection`（要唯一用 `Set`，否则用 `List`，再比较各实现的特点）。
**追问：** 相比数组，集合的优势体现在哪三点？
**追问解答：** 第一是容量管理：多数集合可按需增长，而数组长度固定；第二是更丰富的语义与操作，例如去重、按键查找、排序视图和队列；第三是可通过接口按场景替换实现，如 `List` 换不同存储结构。不过集合也有对象头、装箱、指针追踪等额外成本；大规模基本类型或固定长度、强调连续内存时，数组可能更合适。选型应看访问模式与实际基准，而非“集合总比数组高级”。

#### List

**Q：`ArrayList` 和数组（`Array`）有什么区别？**
A：`ArrayList` 内部基于动态数组，比静态数组更灵活：它按实际元素动态扩容，也可用 `trimToSize()` 主动缩小底层数组，而数组创建后长度不可变；`ArrayList` 可用泛型保证类型安全，数组不行；`ArrayList` 只能存对象（基本类型需用包装类），数组可以直接存基本类型；`ArrayList` 提供 `add()`、`remove()` 等丰富 API，数组只能按下标访问、不具备动态增删能力；`ArrayList` 创建时无需指定大小，数组必须指定。
**追问：** `ArrayList` 为什么不能像数组那样直接存 `int`？
**追问解答：** `ArrayList<E>` 的泛型参数必须是引用类型，不能写 `ArrayList<int>`，所以常用 `ArrayList<Integer>`；元素需要装箱成 `Integer`，还可能发生拆箱与额外分配。`int[]` 可以直接存原始值，内存连续、开销更低。若需要动态长度又有大量原始类型数据，可评估专用 primitive collection 库或自行维护 `int[]`，但先用内存/性能数据证明有必要。

**Q：`ArrayList` 与 `LinkedList` 有什么区别？**
A：两者都不保证线程安全。底层数据结构上 `ArrayList` 用 `Object[]` 数组、`LinkedList` 用双向链表。增删是否受位置影响：`ArrayList` 尾部 `add(E e)` 是 O(1)（但触发扩容时需一次 O(n) 复制），`add(int index, E)` 需要移动平均 n/2 个元素为 O(n)；`LinkedList` 头尾增删（`addFirst`/`addLast`/`removeFirst`/`removeLast`）只需改指针为 O(1)，但指定位置增删要先遍历定位（有头尾指针可从较近一端出发，平均遍历 n/4 个元素）为 O(n)。随机访问上 `ArrayList` 实现了 `RandomAccess`（`get(int index)` O(1)），`LinkedList` 不支持；内存上 `ArrayList` 在结尾预留容量造成浪费，`LinkedList` 每个元素都要额外存前驱后继指针。实践结论是项目中几乎不用 `LinkedList`，其作者 Josh Bloch 自己都说从不使用它，且不要下意识认为链表最适合增删。
**追问：** `RandomAccess` 是空接口，它到底如何影响 `Collections.binarySearch` 的行为？
**追问解答：** 它是标记接口，不提供方法，但 JDK 算法可用 `instanceof RandomAccess` 选择策略：支持高效按索引访问的列表走索引式二分；不支持的列表（如 `LinkedList`）可能使用迭代器式遍历，避免每次 `get(mid)` 都从头或尾走链。即便算法仍返回同样的插入点/命中结果，时间成本可能不同；二分查找还要求列表已按同一比较器排序。

**Q：`ArrayList` 插入和删除元素的时间复杂度分别是多少？**
A：插入：头部插入需要所有元素依次后移，O(n)；尾部插入在容量未达极限时是 O(1)，容量已满需要扩容时先做一次 O(n) 的数组复制再添加；指定位置插入要移动目标位置之后的元素，平均 n/2 个，O(n)。删除：头部删除所有元素前移，O(n)；尾部删除 O(1)；指定位置删除需要把目标元素之后的元素整体前移填补空位，平均移动 n/2 个，O(n)。
**追问：** 为什么说"尾部追加均摊是 O(1)"，均摊分析怎么算？
**追问解答：** 大多数 `ArrayList.add` 只写入一个数组槽位，成本 O(1)；偶尔扩容会复制已有 n 个元素，单次 O(n)。若容量按常数倍增长，n 次追加触发的复制量形成几何级数，总计 O(n)，再加 n 次常规写入仍是 O(n)，所以平均到每次为 O(1)。这不是说每次追加都恒定时间；延迟敏感场景应预估容量，降低偶发大复制和 GC 压力。

#### fail-fast 与 fail-safe

**Q：集合中的 fail-fast 和 fail-safe 是什么？举例说明。**
A：两者是集合框架处理并发修改的两种设计哲学：fail-fast（快速失败）思想是遇到非预期情况立即停止运行，尽早暴露错误、降低故障级联风险；fail-safe（安全失败）则即使面对意外也尝试恢复并继续运行，适合不确定或不稳定的环境。`java.util` 下大部分集合（`ArrayList`、`HashMap`）线程不安全，通过维护 `modCount` 记录修改次数，迭代期间比对 `expectedModCount` 与 `modCount` 是否一致来提前发现并发操作：`ArrayList` 迭代器每次 `next()` 都会执行 `checkForComodification`，一旦发现集合在迭代器不知情时被修改就立刻抛 `ConcurrentModificationException`。`fail-safe` 的经典实现是 `CopyOnWriteArrayList`：写时复制，`getArray` 拿到引用后 `Arrays.copyOf` 出快照，在快照上完成增删再把底层 `array` 指向新数组，因此迭代不会被并发修改干扰，代价是遍历时拿不到实时结果。
**追问：** 为什么 `CopyOnWriteArrayList` 的迭代器不会抛 `ConcurrentModificationException`，它对应的是哪个版本的数组？
**追问解答：** 创建迭代器时会捕获当时的底层数组引用；写操作复制出新数组并原子发布，旧数组不被原地修改，所以迭代器稳定遍历创建时的快照，不需要 fail-fast。代价是它看不到后续新增/删除，且旧数组在迭代器存活期间仍占内存。需要“立刻看到刚发生的写”或强一致遍历的业务不能仅凭它线程安全就选用它。

#### Set、Queue 与阻塞队列

**Q：`Comparable` 和 `Comparator` 有什么区别？**
A：`Comparable` 出自 `java.lang`，只有一个 `compareTo(Object obj)` 方法，由元素自身实现（自然排序）；`Comparator` 出自 `java.util`，有 `compare(Object o1, Object o2)` 方法，由外部比较器实现（定制排序）。需要对集合自定义排序时就重写 `compareTo()` 或 `compare()`；若同一个对象需要两种排序方式（例如 song 按歌名、按歌手各排一次），可以重写 `compareTo()` 再配合自制 `Comparator`，或者直接用两个 `Comparator` 加两参数版 `Collections.sort()`。
**追问：** `TreeSet` 判断元素重复用的是 `compareTo()` 还是 `equals()`？
**追问解答：** `TreeSet` 基于 `TreeMap` 的排序关系判断键是否等价：比较结果为 0 就视为同一个位置，即使 `equals` 返回 false 也不能同时放入。若排序与 `equals` 不一致，会出现“按 Set 的直觉不相等，却被去重”的现象；例如只按年龄比较两个不同用户。比较器应与业务上的相等语义一致，或明确采用业务键排序，并用相同排序规则构造和查询。

**Q：无序性和不可重复性的含义是什么？`HashSet`、`LinkedHashSet`、`TreeSet` 怎么选？**
A：无序性不等于随机性，是指元素在底层数组中并非按数组索引顺序添加，而是根据哈希值决定位置；不可重复性是指添加元素时按 `equals()` 判断，返回 false 才算重复，因此需要同时重写 `equals()` 和 `hashCode()`（实际流程是先比 `hashCode` 定位桶、再在桶内用 `equals` 精确比较）。三者都实现 `Set`、都能保证唯一、都不是线程安全，区别在底层结构：`HashSet` 是哈希表（基于 `HashMap`），不保证插入与取出顺序；`LinkedHashSet` 是链表+哈希表，插入与取出满足 FIFO；`TreeSet` 是红黑树，元素有序，支持自然排序和定制排序。所以不关心顺序用 `HashSet`，要 FIFO 用 `LinkedHashSet`，要自定义排序规则用 `TreeSet`。
**追问：** 只重写 `equals()` 不重写 `hashCode()` 时，`HashSet` 会出现什么现象？
**追问解答：** 两个按业务字段 `equals` 为真的不同对象，若继承 `Object.hashCode` 得到不同哈希值，可能被分配到不同桶，`HashSet` 甚至不会比较它们的 `equals`，结果同时保留两者或 `contains` 失败。这违反“相等对象哈希必须相等”的契约。修复时应从相同且稳定的身份字段同时生成两者，并避免入 Set 后修改参与计算的字段。

**Q：`Queue` 和 `Deque` 有什么区别？`ArrayDeque` 与 `LinkedList` 怎么选？**
A：`Queue` 是单端队列，只能一端插入另一端删除，一般遵循 FIFO；它按"因容量问题导致操作失败后的处理方式"分为两类方法：抛异常的是 `add(E e)`、`remove()`、`element()`，返回特殊值的是 `offer(E e)`、`poll()`、`peek()`。`Deque` 是双端队列，两端都能插入删除，并扩展出 `addFirst`/`offerFirst`、`addLast`/`offerLast`、`removeFirst`/`pollFirst`、`removeLast`/`pollLast`、`getFirst`/`peekFirst`、`getLast`/`peekLast` 两套方法，还提供 `push()`/`pop()` 可模拟栈。`ArrayDeque` 与 `LinkedList` 都实现 `Deque`：前者基于可变长数组和双指针、不支持存 `null`、JDK 1.6 引入，插入时可能扩容但均摊仍是 O(1)；后者基于链表、支持 `null`、JDK 1.2 就有，每次插入都要申请新堆空间、均摊性能更慢。因此实现队列/栈优先用 `ArrayDeque`。
**追问：** 为什么 `ArrayDeque` 不允许存 `null`，这对 `poll()` 判空有什么意义？
**追问解答：** `poll()` 在队列为空时以 `null` 表示“没有元素”；若允许把 `null` 当作有效元素，就无法区分空队列与取出了一个 null。`ArrayDeque` 因而拒绝 null，保持这个返回值约定无歧义。需要表达“存在但值为空”时用显式包装/状态对象；不要把 `null` 当队列任务，否则消费端很难定义完成、丢弃与重试语义。

**Q：`PriorityQueue` 的要点是什么？`BlockingQueue` 有哪四种操作处理方式？**
A：`PriorityQueue` 在 JDK 1.5 引入，出队顺序与优先级相关、总是优先级最高的元素先出队：底层用可变长数组实现二叉堆，通过堆元素的上浮和下沉在 O(logn) 内完成插入与删除堆顶；非线程安全且不支持存 `null`；不提供 `Comparator` 时元素需实现 `Comparable`，提供时元素需能被该比较器比较；默认是小顶堆，可传入 `Comparator` 自定义优先级。`BlockingQueue` 继承 `Queue`，对插入和移除分别提供四种处理方式：抛出异常、返回特殊值、持续阻塞、超时等待，其中 `take()` 在队列为空时阻塞、`put()` 在容量受限的队列已满时阻塞，常用于生产者-消费者模型。
**追问：** 用 `PriorityQueue` 求第 K 大元素，应该建大顶堆还是小顶堆，为什么？
**追问解答：** 维护容量为 K 的**小顶堆**：堆顶是当前 K 个最大值里最小的那个，也就是候选第 K 大。遍历新元素时，堆未满直接入；满后仅当新值大于堆顶才弹顶并入堆。时间 O(n log K)、额外空间 O(K)；若用大顶堆存全部 n 个元素，可连续弹出 K 次，但空间 O(n)，且不适合数据流场景。K=0、K>n 和重复值的定义要先说清。

**Q：常用的 `BlockingQueue` 实现类有哪些？`ArrayBlockingQueue` 和 `LinkedBlockingQueue` 有什么区别？**
A：常见实现有：`ArrayBlockingQueue`（数组实现的有界队列，创建时必须指定容量，支持公平与非公平两种锁访问机制）、`LinkedBlockingQueue`（单向链表实现的可选有界队列，不指定容量则默认 `Integer.MAX_VALUE`，仅支持非公平）、`PriorityBlockingQueue`（支持优先级排序的无界队列，元素须实现 `Comparable` 或传入 `Comparator`，不能插入 null）、`SynchronousQueue`（不存储元素的同步队列，每个插入必须等待对应删除，用于线程间直接传递数据）、`DelayQueue`（延迟队列，元素到达指定延迟时间才能出队）。两者对比：底层结构是数组 vs 链表；有界性上 `ArrayBlockingQueue` 必须有界而 `LinkedBlockingQueue` 默认"无界"（实为 `Integer.MAX_VALUE`）；锁是否分离是关键差异——`ArrayBlockingQueue` 生产消费共用同一把锁，`LinkedBlockingQueue` 用 `putLock` 和 `takeLock` 分离，可减少生产者与消费者的锁争夺；内存上前者创建即分配数组（往往比实际需要更大），后者随元素增加动态分配节点。
**追问：** `LinkedBlockingQueue` 默认容量为 `Integer.MAX_VALUE` 有什么实际风险？
**追问解答：** 它并非真的能存到这个数量：若生产速度长期大于消费速度，队列会持续分配节点，先耗尽堆或让 GC、排队延迟飙升。线程池使用这种近似无界队列时，任务更倾向排队而非扩到 `maximumPoolSize`，拒绝策略也可能直到内存接近耗尽才触发。应按峰值持续时间、可接受等待和下游吞吐设置显式容量，并监控队列长度、最老任务年龄及拒绝率。

