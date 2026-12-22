### 集合使用注意事项与 ArrayList / HashMap / ConcurrentHashMap / CopyOnWriteArrayList 源码

#### 集合使用注意事项

**Q：为什么集合判空要用 `isEmpty()` 而不是 `size() == 0`？**
A：`isEmpty()` 可读性更好，且时间复杂度为 O(1)。虽然我们常用集合的 `size()` 大多也是 O(1)，但并非全都如此：`java.util.concurrent` 下的 `ConcurrentLinkedQueue` 的 `isEmpty()` 通过 `first()` 判断（返回队列中第一个值不为 null 的节点，节点值为 null 是迭代器的逻辑删除所致），由于插入删除都会执行 `updateHead(h, p)`，其复杂度近似 O(1)，而 `size()` 需要遍历整个链表，复杂度为 O(n)。`ConcurrentHashMap` 也有类似的演进：1.7 中元素数量存储在每个 `Segment` 中，`size()` 要统计每个 `Segment`，`isEmpty()` 只需找到第一个不为空的 `Segment`；1.8 中两者都要调用 `sumCount()`，汇总 `baseCount` 与 `CounterCell[]` 中的计数。
**追问：** `ConcurrentLinkedQueue#size()` 为什么不能像 `ConcurrentHashMap` 那样维护一个计数器？
**追问解答：** 无锁链表队列的入队、出队会在不同指针上用 CAS 协作；维护一个全局精确计数会引入额外写热点与复杂的“指针更新成功但计数未更新”中间状态。JDK 实现的 `size()` 通常遍历节点，代价 O(n)，并发修改时结果只是观察值。需要监控队列长度可用独立近似指标；需要严格容量约束应选有界 `BlockingQueue`，不能用 `size()` 先判断再入队。

**Q：用 `Collectors.toMap()` 把集合转 Map 时有什么坑？**
A：要特别注意 value 为 null 时会抛 NPE。原因是 `toMap()` 内部调用了 `Map` 接口的默认方法 `merge()`，而 `merge()` 会先执行 `Objects.requireNonNull()` 判空。另外，`Collectors` 提供了无需 `mergeFunction` 的 `toMap()` 重载，但那种写法遇到 key 冲突会抛 `duplicateKeyException`，因此强烈建议使用带 `mergeFunction` 的 `toMap()`。
**追问：** key 冲突时 `mergeFunction` 返回 null 会发生什么？
**追问解答：** `Collectors.toMap(keyMapper, valueMapper, mergeFunction)` 遇到重复 key 时调用合并函数；按 `Map.merge` 语义，若函数返回 `null`，对应 key 会被移除，而不是存入一个 null 值。后续同 key 元素可能再把键加回来，所以结果对元素顺序敏感。若业务是“保留第一个/最后一个”，要显式返回旧值/新值；若重复代表数据错误，更应抛带 key 上下文的异常。

**Q：为什么不要在 `foreach` 循环里对元素做 `remove`/`add`？**
A：foreach 语法底层依赖 `Iterator`，但循环体内的 `remove`/`add` 直接调用的是集合自己的方法而不是 `Iterator` 的方法，于是 `Iterator` 会"莫名其妙地发现自己有元素被修改"，抛出 `ConcurrentModificationException`——这就是单线程下也会出现的 fail-fast 机制。删除元素应该用 `Iterator` 的方式；Java 8 起可以用 `Collection#removeIf()` 删除满足条件的元素；此外还可以用普通 for 循环，或按场景选择支持快照迭代/弱一致性迭代的集合类（`CopyOnWriteArrayList` 的迭代器基于快照，`ConcurrentHashMap` 的迭代器是弱一致的）。注意：仅对 `Iterator` 对象加锁并不能阻止其他线程修改集合，以 `Collections.synchronizedXxx()` 返回的同步包装器为例，遍历时应同步包装后的集合对象，并确保所有访问都通过该包装器完成。
**追问：** 为什么 fail-fast 只保证"尽力检测"，而不能保证一定抛异常？
**追问解答：** 典型迭代器通过修改计数 `modCount` 与预期值比较来发现结构性修改，但检查时机有限，也没有为并发竞争建立完整同步协议；另一个线程的修改可能未被及时观察，或在某些路径没触发检查。因此 `ConcurrentModificationException` 是调试信号，不能作为并发控制机制。需要并发遍历时选并发容器、快照或显式锁，并用业务断言验证结果。

**Q：集合去重为什么优先用 `Set` 而不是 `List.contains()`？**
A：核心差别在 `contains()` 的实现复杂度：`HashSet` 的 `contains()` 底层依赖 `HashMap#containsKey()`，没有哈希冲突时时间复杂度接近 O(1)，因此向 Set 中插入 N 个元素的总复杂度接近 O(n)；而 `ArrayList` 的 `contains()` 是遍历所有元素，复杂度接近 O(n)，用它对 N 个元素去重就是 O(n²)。所以应利用 `Set` 元素唯一的特性做去重，避免用 `List#contains()` 遍历去重或判断包含。
**追问：** 既要去重又要保持插入顺序，应该用哪个集合？
**追问解答：** 通常用 `LinkedHashSet`，它兼有 Set 的唯一性与按插入顺序遍历。它的“保持顺序”指首次成功插入的顺序，重复插入既不会增加元素也通常不会把元素挪到末尾；若要按最近访问排序，应考虑 `LinkedHashMap` 的访问顺序模式。还要保持 `equals`/`hashCode` 稳定，否则去重和查找会失效。

**Q：集合转数组为什么推荐传 `new String[0]`？**
A：集合转数组必须用 `toArray(T[] array)` 并传入"类型完全一致、长度为 0"的空数组；如果 `toArray` 不传任何参数，返回的是 `Object[]`，后续使用时还要强转、容易出问题。传 `new String[0]` 的作用是模板——指定返回数组的类型，长度为 0 是为了节省空间。由于 JVM 优化，`new String[0]` 作为参数现在甚至比预分配长度的写法更好。
**追问：** 为什么预分配 `new String[list.size()]` 的"优化写法"现在反而可能更慢？
**追问解答：** `toArray(new String[0])` 让集合实现按实际元素数分配恰好大小的数组，现代 JDK 对这一模式可能有专门优化；先取 `size()` 再手动分配不一定省一次分配，反而可能增加读取、边界处理或在并发变化时产生多余空间。两者性能依赖 JDK、列表类型和规模，不能凭旧经验一概而论。应先选择清晰写法，若热点明显再用目标 JDK 的 JMH 基准测试比较。

**Q：`Arrays.asList()` 有哪些坑？怎么正确把数组转成 `ArrayList`？**
A：两个主要坑：一是它不会把基本类型数组自动装箱并展开成列表元素——传入原生类型数组时，真正得到的参数是数组对象本身，`List` 的唯一元素就是这个数组（改用包装类型数组即可）；二是返回的不是 `java.util.ArrayList`，而是 `java.util.Arrays` 的一个内部类，它没有实现（重写）`add`/`remove`/`clear` 等方法，调用这些修改方法会走 `AbstractList` 的默认实现并抛 `UnsupportedOperationException`。正确转换方式有：手动实现工具类、`new ArrayList<>(Arrays.asList(array))`、Java 8 的 `Stream`（推荐）、Guava 的 `ImmutableList.of()/copyOf()`（不可变）与 `Lists.newArrayList()`（可变）、Apache Commons Collections，以及 Java 9 的 `List.of()`（不可变）。
**追问：** `Arrays.asList()` 返回的 List 与原数组是否共享底层存储，改其中一个会怎样？
**追问解答：** 返回的是由传入数组支持的定长列表视图：`set(index,value)` 会改原数组，对原数组对应位置赋值也会反映到列表。它不支持改变长度的 `add`/`remove`，会抛 `UnsupportedOperationException`。若传入的是基本类型数组如 `int[]`，泛型推断会把整个数组当成一个元素；需要独立可增删列表时可写 `new ArrayList<>(Arrays.asList(array))`，但其中元素对象仍是浅共享。

#### ArrayList 源码

**Q：`ArrayList` 的类继承关系说明了什么？**
A：`ArrayList` 继承 `AbstractList`，实现了 `List`、`RandomAccess`、`Cloneable`、`java.io.Serializable`：`List` 表明它是列表、支持增删查改和下标访问；`RandomAccess` 是标志接口，表明支持快速随机访问（通过序号快速获取元素）；`Cloneable` 表明支持 `clone()` 拷贝，且 `ArrayList#clone()` 返回的是浅拷贝；`Serializable` 表明可序列化为字节流以便持久化或网络传输。
**追问：** `ArrayList` 的序列化为什么要用 `writeObject`/`readObject` 自定义，而不是直接序列化 `elementData`？
**追问解答：** `elementData` 可能大于实际 `size`，尾部是未使用的容量槽；直接序列化会把内部容量与空位一起带走，浪费空间并暴露实现细节。自定义序列化只写逻辑元素及必要元数据，反序列化后再分配合适数组。还要注意 JDK 原生序列化存在反序列化安全和版本兼容问题，新业务协议通常优先用明确 schema，而非把 ArrayList 的内部机制当通用对象序列化方案。

**Q：`ArrayList` 的容量是什么时候分配的？扩容到多少？**
A：以无参构造方法创建 `ArrayList` 时实际初始化的是一个空数组，只有真正执行添加元素操作时才分配容量——添加第一个元素时容量扩为 10（JDK 6 的无参构造则直接创建长度 10 的 `Object[]`）。此后 `grow()` 中的关键语句是 `int newCapacity = oldCapacity + (oldCapacity >> 1)`，即每次扩容后容量变为原来的 1.5 倍左右（oldCapacity 为偶数时正好 1.5 倍，奇数时丢掉小数，例如 10 → 15、33 → 49），右移 1 位等价于除以 2 且位运算效率更高。容量判断逻辑是 `minCapacity - elementData.length > 0` 才进入 `grow`，所以添加第 2 到第 10 个元素都不会触发扩容，直到添加第 11 个元素（minCapacity=11 > 容量 10）才扩容到 15。
**追问：** 为什么 `ArrayList` 选 1.5 倍而不是 2 倍扩容？
**追问解答：** 扩容倍数在复制成本与空闲容量之间取舍：倍数更大可减少扩容次数，但峰值和长期未使用空间也更大；约 1.5 倍是 JDK 实现中的经验平衡，不是数学上对所有负载最优。无论选固定大于 1 的倍数，尾部追加的摊还复杂度仍为 O(1)。大量已知规模数据应使用 `ensureCapacity` 或合适构造器以减少中途复制，而不是手动依赖扩容倍数。

**Q：`ArrayList` 的 `hugeCapacity()` 是做什么的？**
A：当 `grow()` 算出的新容量大于 `MAX_ARRAY_SIZE` 时会进入 `hugeCapacity()`，比较 `minCapacity` 与 `MAX_ARRAY_SIZE`：如果 `minCapacity` 大于最大容量，新容量取 `Integer.MAX_VALUE`，否则取 `MAX_ARRAY_SIZE`，即 `Integer.MAX_VALUE - 8`。减 8 是为了给部分虚拟机实现保留数组头部信息所需要的空间。
**追问：** 如果 `minCapacity` 本身溢出成负数会怎样，`ArrayList` 如何防御？
**追问解答：** 极大集合增长时，`size+1` 等整数计算可能越过 `int` 上限变为负数；若不检测，可能出现负数组长度或错误容量。JDK 源码在计算新容量时有溢出检查，并受最大数组容量/虚拟机限制约束，最终可能抛 `OutOfMemoryError` 或相关容量异常；具体路径随 JDK 实现变化。业务不应以“理论可容纳近 21 亿元素”规划单个列表，应关注堆内存、对象引用大小和分片处理。

**Q：`System.arraycopy()` 和 `Arrays.copyOf()` 有什么联系和区别？**
A：联系是 `copyOf()` 内部实际调用了 `System.arraycopy()`。区别在于：`arraycopy()` 需要目标数组，把原数组拷贝到你自己定义的数组里（或原数组），并且可以选择拷贝的起点、长度以及放入新数组中的位置；`copyOf()` 则由系统自动在内部新建一个数组并返回该数组，因此更适合做"给原数组扩容"这类操作。`ArrayList` 的扩容、`add(int index, E element)`、`toArray()` 等方法都大量使用了它们。
**追问：** `arraycopy()` 在源数组和目标数组是同一个数组且区间重叠时，为什么仍然安全？
**追问解答：** `System.arraycopy` 的规范要求结果等价于先把源区间复制到一个临时数组，再写入目标区间，因此不会因前面元素先覆盖后面尚未读取的源值而损坏结果；实现可根据重叠方向选择前向或后向复制，不一定真的分配临时数组。它仍会检查数组类型、范围和长度，非法参数会抛异常；复杂度通常与复制元素数成正比，不能把它当 O(1) 的“指针挪动”。

**Q：`ensureCapacity()` 有什么用？**
A：`ensureCapacity()` 在 `ArrayList` 内部没有被调用，是提供给用户调用的方法，理论上最好在向 `ArrayList` 添加大量元素之前用它一次性扩大容量，以减少增量重新分配的次数。实测显示它确实能提升性能，但差距几乎可以忽略不计，而且实际项目基本不可能往 `ArrayList` 里添加那么多元素。
**追问：** `trimToSize()` 与 `ensureCapacity()` 分别对应什么场景？
**追问解答：** `ensureCapacity(n)` 在已知将批量追加时提前保证容量，减少反复扩容和复制；`trimToSize()` 在列表完成大量删除且长期保存时，把容量收缩到当前大小以释放空槽。两者都可能触发数组重分配与复制，不宜在每次小改动后调用；在某些 JDK 实现中还会影响迭代器的结构修改计数。关注峰值内存和吞吐时应在目标 JDK 上测量，而不是机械调用。

#### HashMap 源码（JDK 1.8）

**Q：`HashMap` 的负载因子和阈值是什么关系？为什么默认 0.75？**
A：`loadFactor` 负载因子控制数组存放数据的疏密程度：越趋近 1，数组里存放的元素（entry）越多越密，链表长度容易增加；越趋近 0，元素越少越稀疏、数组利用率越低。`threshold = capacity * loadFactor` 是衡量数组是否需要扩增的标准，当 `size > threshold` 就考虑扩容。默认容量 16、负载因子 0.75，即元素数超过 `16 * 0.75 = 12` 就要扩容；扩容需要创建新数组并迁移节点，非常消耗性能，因此 0.75 是官方给出的在时间与空间之间比较好的临界值。
**追问：** 如果业务明确知道要存 100 个元素，初始容量应该设多少？
**追问解答：** 若确定最多约 100 个元素，可用 `new ArrayList<>(100)` 避免增长过程中的扩容；若指的是 `HashMap` 要装 100 个键，在默认 0.75 负载因子下需数组容量至少 134，向上取 2 的幂为 256，可用合适初始容量让首次分配落到该档。两者不能混答：`ArrayList` 的参数近似就是元素槽位数，`HashMap` 还受负载因子和 2 的幂取整影响；也应考虑实际峰值与内存浪费。

**Q：构造 `HashMap` 时传入的 `initialCapacity` 是最终的数组容量吗？**
A：不是。`HashMap` 会调用 `tableSizeFor()` 把它向上取整为"大于或等于该值的最小 2 的幂"，并暂时保存到 `threshold` 字段；真正的 `table` 数组要到第一次扩容（`resize()`）时才初始化为这个大小。例如 `initialCapacity = 9` → `threshold = 16` → `table` 长度最终为 16。
**追问：** 既然 `threshold` 被临时用来存容量，扩容后它又是怎么恢复成 `capacity * loadFactor` 的？
**追问解答：** JDK 8 `HashMap` 在表尚未分配时可能把构造参数取整后的目标容量暂存到 `threshold`；首次 `resize()` 根据它建立数组，再计算真正的触发阈值，通常为容量乘负载因子。后续扩容时容量翻倍、阈值在未达上限时也相应调整。`threshold` 是内部复用字段，不能在业务代码里假定构造后已分配出同样大小的数组。

**Q：`HashMap` 的 `put` 流程是怎样的？JDK 1.7 和 1.8 有什么区别？**
A：`HashMap` 只对外提供 `put`，实际逻辑在 `putVal`（非公开）。流程是：定位到的数组位置没有元素就直接插入；有元素则与要插入的 key 比较，key 相同就直接覆盖；key 不同时判断该节点是否为树节点，是则调用 `TreeNode#putTreeVal` 添加到红黑树，否则遍历链表插入，JDK 1.8 插入的是链表尾部。JDK 1.7 的 `put` 逻辑类似（位置为空直接插入；有元素则遍历以该元素为头结点的链表，key 相同覆盖、不同则头插法插入），关键差别就是 1.7 用头插法、1.8 改为尾插法（这也正是 1.8 能避免并发扩容成环的原因）。
**追问：** 1.8 中链表插入后判断 `binCount >= TREEIFY_THRESHOLD - 1` 才调用 `treeifyBin`，为什么是减 1？
**追问解答：** `binCount` 从旧链头节点对应的 0 开始计数，判断发生在**准备挂入新节点**时；旧链已有 8 个节点，走到第 8 个旧节点时 `binCount` 为 7，新节点成为第 9 个，满足 `TREEIFY_THRESHOLD-1` 才调用 `treeifyBin`。旧链只有 7 个节点时计数为 6，本次插入第 8 个不会触发。`treeifyBin` 还会检查表容量，低于 `MIN_TREEIFY_CAPACITY` 时优先扩容而非直接树化。分析阈值必须同时数清“检查前已有几个”和“本次新增一个”。

**Q：`HashMap` 的 `resize()` 为什么被认为很耗时？**
A：`resize()` 既负责 table 初始化、也负责 table 扩容，底层行为都是给 table 赋一个新的数组；扩容时会遍历哈希表中的元素，并利用节点已有的 hash 值和旧容量判断节点在新数组中的位置（要么不变，要么移动到"原索引 + 旧容量"），这个过程非常耗时。因此编写程序时要尽量避免 `resize`，例如在创建时就给出合理的初始容量。
**追问：** 为什么 1.8 的扩容不需要像 1.7 那样重新计算每个节点的 hash？
**追问解答：** 容量从 `oldCap` 翻倍到 `2*oldCap` 且始终为 2 的幂，新索引相对旧索引只取决于原 hash 在 `oldCap` 对应的那一位：该位为 0 留在原桶，为 1 移到 `oldIndex+oldCap`。节点里已有计算好的 hash，因此可按 `(hash & oldCap)` 把旧桶拆成低位链和高位链，保持相对顺序。仍需要遍历并重新链接节点，并非扩容“零成本”；并发使用普通 `HashMap` 依然不安全。

#### ConcurrentHashMap 源码

**Q：JDK 1.7 的 `ConcurrentHashMap` 存储结构是怎样的？初始化时有哪些关键参数？**
A：1.7 的 `ConcurrentHashMap` 由多个 `Segment` 组成，每个 `Segment` 是一个类似 `HashMap` 的结构、内部可以扩容，但 `Segment` 个数一旦初始化就不能改变，默认 16 个，因此默认最多 16 个分段同时执行更新操作。初始化逻辑：先做必要参数校验；校验并发级别 `concurrencyLevel`，超过最大值就重置（无参构造默认 16）；取 `concurrencyLevel` 之上最近的 2 的幂作为 `segments` 数组长度（默认 16）；记录 `segmentShift = 32 - sshift`（默认 28）用于 put 时计算位置；记录 `segmentMask = ssize - 1`（默认 15）；最后初始化 `segments[0]`，默认大小为 2、负载因子 0.75、扩容阈值 2*0.75=1.5，也就是插入第二个值时就会扩容。
**追问：** `Segment` 数组为什么要"向上取最近的 2 的幂"？
**追问解答：** JDK 7 `ConcurrentHashMap` 按 hash 的高位映射到 `Segment`，段数取 2 的幂可用位移和掩码快速定位，并让并发级别至少达到请求值。段数确定后通常不再增加，因此过小会限制同时更新的锁粒度，过大则增加管理开销；`concurrencyLevel` 是估算提示，不等于实际线程数。这个解释只适用于 JDK 7 分段锁实现，JDK 8 已不以 Segment 数量控制更新并发度。

**Q：JDK 1.7 的 `ConcurrentHashMap` put 一个元素要经过哪些步骤？**
A：先计算 key 的位置并取到对应的 `Segment`；如果该 `Segment` 为空就初始化它——检查是否为 null、用 `Segment[0]` 的容量和负载因子创建 `HashEntry` 数组、再次检查是否为 null、用该数组初始化 `Segment`、再自旋判断并用 CAS 在该位置赋值 `Segment`。随后执行 `Segment#put`：由于 `Segment` 继承 `ReentrantLock`，先用 `tryLock()` 获取锁，获取不到就用 `scanAndLockForPut` 继续获取（不断自旋 `tryLock`，自旋次数超过指定次数后改用 `lock()` 阻塞获取，自旋期间顺带获取 hash 位置的 `HashEntry`）；接着计算下标并取该位置的 `HashEntry`，遍历判断是空位还是已有链表：`HashEntry` 不存在时若容量大于扩容阈值且小于最大容量则先扩容，然后头插法插入；已存在时比较 key 和 hash，一致就替换值，否则找下一个节点，走到链表末尾仍无相同节点时同样判断扩容并头插。如果插入位置原本已存在，替换后返回旧值，否则返回 null。
**追问：** `scanAndLockForPut` 在自旋时"顺带"做什么，为什么这样设计？
**追问解答：** JDK 7 的分段实现尝试获取 `Segment` 锁时，会预先扫描目标桶，判断 key 是否已存在；若不存在，可提前准备待插入节点，降低真正拿到锁后的工作量。若竞争持续或桶结构变化，仍需在锁内重新校验，预处理不能替代互斥保护。该设计是用等待时间做部分可重用计算，但其收益依赖冲突、分配与竞争程度，不能据此推断整个 put 是无锁的。

**Q：JDK 1.7 的 `ConcurrentHashMap` 扩容（rehash）有什么细节？**
A：扩容只会扩到原来的两倍；老数组里的数据移动到新数组时位置要么不变，要么变为 `index + oldSize`，节点用链表头插法插入到指定位置。实现上用第一个 for 循环寻找 `lastRun` 节点——该节点及其后面所有 next 节点的新位置都相同，可整段搬到新位置；第二个 for 循环把剩余元素头插到目标位置链表。第二个循环中使用 `new HashEntry<>(h, p.key, v, n)` 创建新节点而不是复用旧节点，是为了避免正在遍历（例如执行 `get`）的线程因指针被修改而无法遍历下去，被替换的节点在其不再被任何并发遍历的读线程引用后即可被 GC 回收。查找 `lastRun` 的意义是减少对象创建次数：统计上默认阈值下，表容量翻倍时只有约六分之一的节点需要被克隆。
**追问：** 1.7 的 `get` 为什么可以完全不加锁？
**追问解答：** JDK 7 `ConcurrentHashMap` 的读取路径依靠安全发布、`volatile` 可见性及不可随意原地破坏的链表节点结构，先定位 Segment 和桶，再遍历节点；它不需要抢对应 Segment 的写锁。读到的可能是并发写前或写后的某个状态，不保证多键一致快照。讨论“完全不加锁”只针对 `get` 这个单次读取，不可推广到 `containsValue`、批量遍历或业务的“读后再写”复合操作。

**Q：JDK 1.8 的 `ConcurrentHashMap` 是怎么初始化和 put 的？`sizeCtl` 有哪些含义？**
A：1.8 的结构从"Segment 数组 + HashEntry 数组 + 链表"变为"Node 数组 + 链表/红黑树"，冲突链表长度达到 `TREEIFY_THRESHOLD = 8` 时转红黑树，小于 `UNTREEIFY_THRESHOLD = 6` 时退回链表，初始化通过自旋 + CAS 完成。`sizeCtl` 是控制状态的关键字段，取值含义为：-1 表示正在初始化（其他线程需自旋等待）；-N 表示 table 正在扩容（高 16 位是扩容标识戳，低 16 位减 1 为参与扩容的线程数）；0 表示 table 尚未初始化、初始化时使用默认容量；大于 0 表示 table 已初始化时的扩容阈值。put 流程是：根据 key 计算 hashcode、判断是否需要初始化、定位到的 Node 为空时用 CAS 尝试写入（失败就重新进入循环判断最新状态）、若头节点 `hash == MOVED == -1` 说明正在扩容则协助扩容、都不满足时用 `synchronized` 锁住桶写入、最后数量超过阈值时执行 `treeifyBin`（其中先判断数组长度是否 ≥ 64 才真正转红黑树）。`synchronized` 在引入锁升级策略后性能已不再是问题。
**追问：** `get` 时头节点 hash 值小于 0 代表什么，`get` 为什么可以不加锁？
**追问解答：** JDK 8 实现中负 hash 值标识特殊节点，例如扩容迁移用的 `ForwardingNode`、树桶的 `TreeBin` 或计算占位节点；读取遇到它会走对应 `find`/迁移后的表查询，而非把它当普通 key。读路径利用节点和表字段的可见性语义及安全发布，不获取桶首写锁。它允许与扩容并发，但不提供跨多个 `get` 的同一时刻快照；内部标志值应以目标 JDK 源码为准。

**Q：JDK 1.8 的 `ConcurrentHashMap` 是怎么统计元素个数的？`size()` 准确吗？**
A：它用"分散热点"思想避免所有线程争抢同一个计数器：内部维护 `baseCount`（基础计数器，无竞争时直接 CAS 更新，可看作主计数器）与 `counterCells`（计数器数组，竞争 `baseCount` 失败时把增量分散到不同槽位）。每个线程根据自己的 Probe 值（类似线程 ID 生成的哈希码）映射到某个槽位优先累加，但该槽位并非严格线程私有，哈希冲突时多个线程仍可能落到同一格并发更新。`putVal` 最后调用 `addCount(1L, binCount)`：先尝试 CAS 更新 `baseCount`，成功即返回；失败或 `counterCells` 已存在时转向 `counterCells`，按 probe 定位槽位做 CAS 累加，槽位为空或仍冲突时进入更重的 `fullAddCount`，它在轻量自旋锁 `cellsBusy` 保护下初始化（长度 2）或按 2 倍扩容 `counterCells`（通常不超过 CPU 核数），把线程进一步打散。`size()` 最终调用 `sumCount()`：读 `baseCount` 再累加所有非空 `counterCells`，全程不加锁，因此并发期间得到的是近似值（弱一致性）；另外 `size()` 返回 `int`，超过 `Integer.MAX_VALUE` 只会返回 `Integer.MAX_VALUE`，需要更大计数可用 1.8 新增的返回 `long` 的 `mappingCount()`，但并发更新期间它同样是估计值。
**追问：** 为什么说"精确的瞬时总数"在高并发下代价过大且意义有限？
**追问解答：** 若更新持续发生，要得到全局某一瞬间的精确总数，通常需要冻结或协调所有并发写入，并汇总分散计数，会增加锁竞争和吞吐损失。即使读到了精确值，下一纳秒也可能变化，拿它执行 `if(size()<limit) put(...)` 仍不安全。统计/监控可接受近似或某次汇总值；业务配额应在同一原子边界内做判断与更新，例如数据库约束、信号量或专门计数器。

#### CopyOnWriteArrayList 源码

**Q：为什么需要 `CopyOnWriteArrayList`？它的并发特性与读写锁有何异同？**
A：JDK 1.5 之前要并发安全的 `List` 只能用 `Vector` 或 `Collections.synchronizedList()`，而 `Vector` 对增删改查方法基本都加 `synchronized`，相当于给整个 `Vector` 上一把大锁，每次方法执行都要抢锁，性能非常低下（`Vector` 已被淘汰）。JDK 1.5 的 JUC 包中，`CopyOnWriteArrayList` 是唯一的线程安全 `List` 实现。其思路与 `ReentrantReadWriteLock` 类似（读读不互斥、读写互斥、写写互斥），但更进一步：`CopyOnWriteArrayList` 的读取操作完全无需加锁，写入操作也不会阻塞读取操作，只有写写才互斥，因此读操作性能大幅提升，非常适合读多写少的业务场景。
**追问：** 读多写少但要求强一致的场景，`CopyOnWriteArrayList` 合适吗？
**追问解答：** 要先定义“强一致”：单次 `get` 看到某个已发布数组是线程安全的，但先 `size` 后 `get`、或一次迭代与同时写入之间，不保证看到同一时刻的最新状态；迭代器固定在创建时快照。若业务要求“写成功后随后的新读取能见到该写”，还要建立调用顺序与发布关系；若要求遍历期间不能漏掉任何并发写，应使用外部锁、版本校验重试或不可变快照按业务批次发布。

**Q：写时复制（COW）的思想是什么？`CopyOnWriteArrayList#add()` 是怎么实现的？**
A：COW 的核心思想是：多个调用者同时请求相同资源时先共同获取指向同一资源的指针，直到某个调用者试图修改内容时，系统才真正复制一份专用副本给它，其他调用者看到的最初资源保持不变，且这一过程对其他调用者透明；好处是只要没有修改就不会创建副本，纯读取时可以共享同一份资源。在 `CopyOnWriteArrayList` 中，`add`、`set`、`remove` 等操作不会直接修改原数组，而是先创建底层数组的副本、在副本上修改，修改完再把新数组赋值回底层引用，从而保证写操作不影响读操作。以 `add(E e)` 为例：内部用 `ReentrantLock` 加锁保证同一时刻只有一个写操作（锁字段被 `final` 修饰、释放在 `finally` 中），通过 `Arrays.copyOf` 复制出新数组、在新数组中写入、再用 `setArray` 把底层数组引用指向新数组；每次写都要 O(n) 复制并占用额外内存，因此只适合读多写少、内存充足的场景，它也没有类似 `ArrayList` 的 `grow()` 扩容操作。
**追问：** 为什么 `CopyOnWriteArrayList` 不需要预留容量、也不需要 `grow()`？
**追问解答：** 它每次修改都复制当前数组到一个刚好容纳新元素的新数组，然后发布该数组，不在旧数组上原地追加，因此没有 `ArrayList` 那种可复用的空闲容量与扩容阈值。代价是每次单元素写入通常要复制 O(n) 个引用；批量 `addAll` 能减少反复复制。若写频繁或列表很大，这种模式会带来显著分配和 GC 压力，不能因为读路径简单就忽略写成本。

**Q：`CopyOnWriteArrayList` 的 `get()` 为什么是弱一致的？`size()` 又是怎么实现的？**
A：`get(int index)` 分两步：先通过 `getArray()` 获取当前数组引用，再从该数组中取下标为 index 的元素，整个过程不加锁，因此并发下可能读到旧值——例如线程 1 调 `get` 已经拿到 `array` 引用，线程 2 通过 `setArray` 修改了 `array` 属性，线程 1 仍然从旧数组取值。`size()` 之所以简单，是因为 `CopyOnWriteArrayList` 每次复制出的数组刚好容纳所有元素、不像 `ArrayList` 那样预留空间，它没有 `size` 属性，底层数组的长度就是元素个数，直接返回数组长度即可。
**追问：** 弱一致性迭代器在哪些业务场景下是可以接受的？
**追问解答：** 例如配置观察列表、监听器列表或读多写少的规则列表，允许本轮遍历使用创建迭代器时的版本，新加入项下一轮才生效；这种“快照一致”甚至能避免遍历中结构突变。若用于资金账户、库存和权限撤销等要求立刻反映变更的决策，则要额外定义生效时点和同步机制。选择前应写出允许的陈旧窗口与是否可漏处理，而不是笼统说“最终一致就行”。

**Q：`CopyOnWriteArrayList` 有哪些缺点？**
A：主要有三点：内存占用——每次写操作都要复制一份原始数据，会占用额外内存，数据量大时可能导致内存不足；写操作开销——每次写都要复制、修改、替换，写入频繁时性能会明显受影响；快照一致性——迭代器保留创建时底层数组的快照，后续修改不会反映到该迭代器中，因此遍历时看不到实时结果。此外它基于 `Arrays.copyOf` 复制，底层虽调用系统级拷贝指令、实测性能不错，但仍需控制复制的数据量。
**追问：** 如果写操作很频繁又需要线程安全，应该换用什么？
**追问解答：** 先看操作语义：按键查找/更新用 `ConcurrentHashMap`，生产者消费者任务用有界 `BlockingQueue`，频繁随机索引写可能需要读写锁保护普通列表或将数据按分片隔离。没有“线程安全且所有写法都高效”的列表替代品；若需要保持全局顺序和强一致遍历，锁竞争可能无法避免。用真实读写比例、列表规模、P99 和内存分配量比较方案。

#### `Collections` 与集合工具类补充

**Q：`ArrayList#clone()` 和 `CopyOnWriteArrayList#clone()` 是深拷贝吗？**
A：两者都返回浅拷贝：拷贝出的新列表与原列表是不同的对象，但列表中的元素引用是共享的，修改元素对象自身会同时影响两边。需要完全独立的副本时，要自行对元素逐个深拷贝（或走序列化/拷贝构造）。
**追问：** 为什么 `Java` 集合的 `clone()` 通常只做浅拷贝？
**追问解答：** 集合的复制通常只重建容器结构，元素引用仍指向原有对象；深拷贝要求知道每个元素如何复制、如何处理循环引用和外部资源，通用集合无法替业务定义。对 `ArrayList` 做 `clone` 后给副本增删元素不影响原列表，但修改共享元素的可变字段会同时反映。需要深拷贝时应由领域对象定义显式拷贝规则，并测试嵌套集合、共享子对象和不应复制的资源。

**Q：`ArrayList` 的 `RandomAccess` 与 `LinkedList` 的差异如何影响算法选择？**
A：`RandomAccess` 只是标志接口、内部没有任何方法，但它会被算法用来选择实现路径：例如 `Collections.binarySearch` 会先判断传入的 list 是否 `RandomAccess` 的实例，是则调用 `indexedBinarySearch()`（按下标随机访问），否则调用 `iteratorBinarySearch()`（用迭代器顺序遍历）。`ArrayList` 底层是数组、天然支持 O(1) 随机访问，所以实现该接口；`LinkedList` 底层是链表、必须遍历到特定位置才能访问，因此不实现。因此大量随机访问的算法应避免用 `LinkedList`。
**追问：** 遍历 `LinkedList` 时用索引 `for` 循环和迭代器，性能差多少？
**追问解答：** `get(i)` 每次都要从头或尾沿节点走到第 i 个位置，遍历所有 n 个元素的总成本为 O(n²)；迭代器保存当前位置并沿 `next` 前进，整轮为 O(n)。这说明链表“插入 O(1)”只适用于已经拿到目标节点/迭代器位置，不能把按索引查找成本忽略。现代 CPU 下节点分散还会带来缓存未命中，很多场景即使频繁增删，`ArrayList` 仍可能更快，应以目标负载测试。

