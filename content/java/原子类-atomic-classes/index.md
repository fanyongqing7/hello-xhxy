### 原子类（atomic-classes）

**Q：JUC 原子类分哪几类？它们靠什么保证原子性？**
A：`java.util.concurrent.atomic` 包提供对**单个变量**的线程安全操作，依赖 **CAS 乐观锁**而不是 `synchronized`/`ReentrantLock` 这类锁。按操作的数据类型分 4 类：① **基本类型**——`AtomicInteger`、`AtomicLong`、`AtomicBoolean`；② **数组类型**——`AtomicIntegerArray`、`AtomicLongArray`、`AtomicReferenceArray`，原子更新数组中的某个元素；③ **引用类型**——`AtomicReference`、`AtomicStampedReference`（整数版本号，可解决 ABA）、`AtomicMarkableReference`（boolean 标记，只能表达业务约定的两种状态，无法记录任意次数的版本变化）；④ **对象属性修改类型**——`AtomicIntegerFieldUpdater`、`AtomicLongFieldUpdater`、`AtomicReferenceFieldUpdater`。所谓原子性即操作不可分割、不可中断，多线程下要么全部完成要么不执行，不会被看到部分完成的状态。
**追问：** 原子类的 CAS 自旋失败时会重试吗？
**追问解答：** 像 incrementAndGet、getAndUpdate 这类读改写 API 通常在循环中重读并重试，直到成功；compareAndSet 单次调用只返回成功或失败，由调用者决定是否再试。高竞争下无限自旋会耗 CPU，可做退避、分片或改锁；更新函数可能被执行多次，必须避免不可重复副作用。

**Q：为什么需要引用类型原子类？AtomicStampedReference 和 AtomicMarkableReference 怎么选？**
A：基本类型原子类只能原子更新**一个变量**，要原子更新多个变量就需要引用类型原子类：把多个字段封装进一个对象，用 `AtomicReference` 对该引用做 CAS，例如 `AtomicReference<Person>` 可用 `compareAndSet(ar.get(), updatePerson)` 原子替换整个对象。`AtomicStampedReference` 把**整数值版本号**与引用关联，能检测引用在两次读取之间是否经历过多次变化，因此适合解决 ABA 问题；`AtomicMarkableReference` 只关联一个 **boolean 标记**，只能检测业务约定的两种状态之间的变化，一个比特无法记录任意次数的版本变化，因此严格说它不适用于通用 ABA 场景。
**追问：** `AtomicReference` 做 CAS 时比较的是什么？
**追问解答：** 比较的是引用身份，即当前槽位是否仍指向 expected 对象，而非 expected.equals(current) 的业务相等。两个值相等但不同实例的对象不能互换；同一引用从 A 变 B 又变 A 会有 ABA 风险。若还要约束对象内部状态，应把不可变状态整体替换或增加版本号。

**Q：对象的属性修改类型原子类有什么使用条件？**
A：它们用于原子更新**某个类里的某个字段**（而不是整个对象），三个类分别是 `AtomicIntegerFieldUpdater`、`AtomicLongFieldUpdater`、`AtomicReferenceFieldUpdater`。使用需两步：① 因为都是抽象类，必须通过静态方法 `newUpdater(Class, "fieldName")` 创建更新器并指定类与属性名（基于**反射**定位字段）；② 目标字段必须满足约束——用 **`volatile`** 修饰、类型与更新器匹配（分别为 `int`、`long` 或引用类型），且**不能是 `static` 或 `final`**。它的价值是在不改变对象内存布局、不额外封装原子对象的前提下复用现有类。
**追问：** 字段不加 volatile 会有什么问题？
**追问解答：** 若指 AtomicIntegerFieldUpdater 等字段更新器，目标字段必须声明 volatile，且类型、可见性等也须符合 API 要求，否则创建或访问会失败。volatile 让普通读取与更新器 CAS 的可见性一致；若自行通过 Unsafe 对非 volatile 字段 CAS，其他普通访问可能缺少所需同步语义。

**Q：数组类型原子类有什么特点？**
A：`AtomicIntegerArray`、`AtomicLongArray`、`AtomicReferenceArray` 用于**原子地更新数组里的某个元素**，三个类提供的方法几乎相同（以 `AtomicIntegerArray` 为代表：`get`、`set`、`getAndSet`、`compareAndSet`、`getAndIncrement`、`addAndGet` 等）。它保证的是「对指定下标的读-改-写」原子性，不能把「数组整体」变成原子的，也不能保证多个下标之间的复合操作原子；数组长度固定、元素类型固定，比把每个元素都替换成原子对象更省内存。
**追问：** 对同一数组的不同下标并发更新会不会互相影响？
**追问解答：** AtomicIntegerArray 等对每个下标分别进行原子操作，逻辑上更新不同元素不会互相覆盖，但仍共享数组对象、缓存行和内存带宽；相邻元素可能产生伪共享，降低吞吐。若业务需要跨多个下标一起保持不变量，单元素 CAS 不够，须加锁或采用整体状态版本化。

