### AQS 原理（aqs）

**Q：AQS 是什么？它解决了什么问题？**
A：AQS（`AbstractQueuedSynchronizer`）是一个抽象类，为同步器提供通用的**执行框架**：它定义了资源**获取和释放的通用流程**，而具体的资源获取逻辑由子类通过重写**模板方法**实现，因此可以把它看作同步器的「底座」，`ReentrantLock`、`Semaphore`、`CountDownLatch` 则是基于它的具体「应用」。它封装了底层的线程同步机制（排队、阻塞、唤醒、中断处理），把复杂的线程管理逻辑隐藏起来，让开发者只关注具体的同步语义（怎样算获取成功、怎样算释放）。核心是 `volatile int state` 同步状态 + CLH 变体的双向等待队列，`state` 的读写通过 `getState()`/`setState()`/`compareAndSetState()` 三个 final 方法操作，子类无法重写。
**追问：** 继承 AQS 后必须实现哪些方法？
**追问解答：** 按同步器模式覆写 protected 的 tryAcquire/tryRelease（独占）或 tryAcquireShared/tryReleaseShared（共享）；默认实现抛 UnsupportedOperationException。AQS 负责排队、阻塞和唤醒，子类负责 state 含义及获取释放规则。还应正确实现 isHeldExclusively，供 ConditionObject 检查独占所有权。

**Q：AQS 为什么使用 CLH 锁队列的变体？做了哪些改进？**
A：CLH 锁是基于**自旋锁**的优化实现。自旋锁的问题是：多个线程对同一原子变量不断 `compareAndSet`，高并发下某个线程的 CAS 可能长时间失败，造成**饥饿**；CLH 引入队列，每个线程作为节点入队并**自旋监控前驱节点的状态**，按序排队从而避免饥饿。AQS 在此基础上做了两点改进：① **自旋 + 阻塞**——获取失败先短暂自旋，仍失败则阻塞等待被唤醒，避免纯自旋浪费 CPU；② **单向队列改为双向队列**——新增 `next` 指针，节点不仅能知道前驱，还能直接唤醒后继，简化队列操作、提高唤醒效率。AQS 内部还用 CAS 控制队列初始化和节点入队这两处并发安全（性能好但编码复杂度高）。
**追问：** 双向队列相比单向队列具体省掉了什么操作？
**追问解答：** AQS 等待队列的 prev 让节点能快速判断前驱是否为 head，并在取消节点时找到有效前驱、重接链；只有 next 的单向链表通常需从 head 扫描才能找前驱。next 仍用于后继唤醒，但并发入队/取消时可能暂不可靠，必要时还会从 tail 反向搜索。

**Q：Node 的 waitStatus 有哪几种状态？各自什么含义？**
A：`waitStatus` 类似状态机，`0` 是新节点入队的初始状态；`CANCELLED`（1）表示线程已取消获取锁（等待中被中断或超时会更新为该状态）；`SIGNAL`（-1）表示**后继节点需要当前节点唤醒**，当前节点释放锁后要唤醒后继；`CONDITION`（-2）表示节点在等待 Condition，被 `signal()` 后会从等待队列转移到同步队列；`PROPAGATE`（-3）用于共享模式，解决并发下线程节点无法被唤醒的问题。源码常用 `> 0` / `< 0` 判断：`> 0` 表示已取消等待，`< 0` 表示处于正常状态。状态流转典型有三条：新节点入队时其**前驱**由 `0` 变为 `SIGNAL`；唤醒后继时 `head` 由 `SIGNAL` 清回 `0`；共享模式下 `0 -> PROPAGATE`。其中 `SIGNAL` 最重要。
**追问：** 为什么判断取消用的是 `> 0` 而不是等于 `CANCELLED`？
**追问解答：** 在经典 AQS waitStatus 编码里 CANCELLED 是唯一正值 1，其他状态非正；用 >0 表示“已取消”的分类语义，便于代码按正负号区分。不要把数值常量当公共 API：不同 JDK 的 AQS 内部节点状态实现已变化，面试解释须注明所讨论源码版本。

**Q：state 在不同同步器里代表什么？**
A：`state` 是 AQS 的通用同步状态变量，由具体同步器赋予语义：`ReentrantLock`（独占）中表示**锁的重入次数**，`state == 0` 表示锁空闲、`state > 0` 表示被持有且值为重入次数；`ReentrantReadWriteLock`（独占+共享）用**高 16 位表示读锁持有数量、低 16 位表示写锁重入次数**；`Semaphore`（共享）表示**可用许可证数量**，`acquire()` 减少、`release()` 增加；`CountDownLatch`（共享）表示**需要等待的计数**，每次 `countDown()` 减 1，减到 0 时唤醒所有等待线程。所以同一个 `state` 字段在独占模式下是「资源是否被占」，在共享模式下是「还剩多少资源」。
**追问：** ReentrantReadWriteLock 为什么要按位拆分 state？
**追问解答：** AQS 只有一个 int state；读写锁需同时记录共享读持有次数和独占写重入次数，因此常将高 16 位作读计数、低 16 位作写计数，一次 CAS 可协调二者。还需单独跟踪首读线程及各线程读重入次数；单个总读数不足以判断某线程可否正确释放读锁。

**Q：独占模式下 acquire 的完整流程是怎样的？CANCELLED 什么时候产生？**
A：入口是 `public final void acquire(int arg)`：先 `tryAcquire(arg)`（子类实现），失败则 `addWaiter(Node.EXCLUSIVE)` 入队，再 `acquireQueued(node, arg)`，若期间被中断则在返回后 `selfInterrupt()` 补上中断标记。`acquireQueued` 是一个 `for(;;)` 自旋：① 取前驱 `p = node.predecessor()`，只有 `p == head` 时才 `tryAcquire` 尝试获取锁，成功则 `setHead(node)`、把旧 head 的 `next` 置 null 帮助 GC，返回中断标记；② 否则用 `shouldParkAfterFailedAcquire(p, node)` 判断能否阻塞（一般是把前驱状态置为 `SIGNAL`），可以就 `parkAndCheckInterrupt()` 挂起；③ `finally` 中若失败（`failed` 为 true）则 `cancelAcquire(node)`，把节点状态更新为 **CANCELLED**。CANCELLED 的两个典型来源就是等待中被中断和超时。
**追问：** 为什么只有前驱是 head 时才尝试获取锁？
**追问解答：** 在 AQS 独占队列中，head 代表已成功获取并出队的边界；只有其直接后继参与竞争，能减少后来节点插队、无效 CAS 和唤醒风暴，并维持公平排队意图。非公平锁的外部快速获取路径仍可能插队；取消节点还需先跳过，确保“前驱”是有效节点。

**Q：独占模式下 release 做了什么？**
A：`release(int arg)` 只做两件事：先调模板方法 `tryRelease(arg)` 尝试释放，成功后再判断 `Node h = head; if (h != null && h.waitStatus != 0) unparkSuccessor(h);` 唤醒后继节点。以 `ReentrantLock` 的 `tryRelease` 为例：`int c = getState() - releases` 减少重入次数，若当前线程不是持有锁的线程（`Thread.currentThread() != getExclusiveOwnerThread()`）直接抛 `IllegalMonitorStateException`；计算后为 0 说明锁完全释放，需要把 `exclusiveOwnerThread` 置 null 并 `setState(0)`；否则只是重入次数递减，仍返回 false（不唤醒后继）。
**追问：** 为什么 `unparkSuccessor` 还要判断 `waitStatus != 0`？
**追问解答：** 经典 AQS 实现先把节点上表示需通知的负状态清零，避免重复保留“待唤醒”标记，再寻找有效后继并 unpark。即使状态为 0，也可能因并发条件需要检查后继；关键是对状态与队列链接的并发变化做容错。具体方法和状态常量属于旧版源码细节，不应套到所有 JDK。

**Q：共享模式下为什么需要 PROPAGATE 状态？**
A：`PROPAGATE` 只在 `doReleaseShared()` 中用一次，目的是解决共享模式下并发时**节点无法被唤醒**的问题。典型场景：4 个线程抢 2 个资源，T3、T4 拿到资源，T1、T2 在队列中（`head(-1) -> T1(-1) -> T2(0)`）。时刻 2：T3 释放，`doReleaseShared()` 把 head 由 `SIGNAL` 改成 `0` 并唤醒 T1；T1 被唤醒后 `tryAcquireShared()` 成功，但还**没来得及**执行 `setHeadAndPropagate()` 把自己设为 head，此时队列是 `head(0) -> T1(-1) -> T2(0)`。时刻 3：T4 释放，若 `ws == 0` 时**什么都不做**，T4 就无法唤醒 head 的后继节点，T2 将永远等不到唤醒。因此发现 head 状态为 `0` 时要把 head 置为 `PROPAGATE`，让后续释放者仍能继续传播唤醒。
**追问：** 共享模式获取成功后 `setHeadAndPropagate` 的判断条件是什么？
**追问解答：** 经典 AQS 共享传播参考 tryAcquireShared 的返回值：大于 0 表示可能允许后继继续获取；还会检查原 head 或新 head 的通知状态，以防并发释放与入队之间漏唤醒。返回 0 代表当前线程成功但暂无额外共享余量，负值代表失败。具体判断分支随 JDK 版本变化。

**Q：AQS 内部有几种队列？Condition 的 await/signal 是怎么工作的？**
A：AQS 维护**两种队列**：① **同步队列**（CLH 变体双向队列），存放获取资源失败而等待的线程节点；② **条件队列**，是**单向链表**（用 `Node.nextWaiter` 串联，头 `firstWaiter`、尾 `lastWaiter`），每个 `Condition` 实例各自维护一个，存放调用 `Condition.await()` 的线程节点。`await()` 流程：把当前线程封装为 `waitStatus = CONDITION` 的节点加入条件队列尾部 → **完全释放当前线程持有的锁**（state 置 0）并保存释放前的 state → 阻塞等待 `signal()` 唤醒或被中断 → 被唤醒后通过 `acquireQueued()` 重新进入**同步队列**竞争锁，并恢复之前保存的 state（重入次数）。相比 `Object.wait/notify`，`Condition` 的优势是**支持多个等待队列**（一个 Lock 可建多个 Condition，实现选择性通知）、支持 `awaitUninterruptibly()` 不响应中断的等待、支持 `awaitNanos`/`await(time, unit)` 超时等待。
**追问：** `signal()` 之后线程会立刻拿到锁吗？
**追问解答：** 不会。Condition.signal 将一个等待节点转移到同步队列，使其有资格竞争锁；发信号的线程仍持有锁，须解锁后被唤醒线程才能尝试获取。await 返回前会重新拿到锁，且可能因中断或虚假唤醒变化，因此应在 while 循环中反复检查条件。

**Q：公平锁和非公平锁在源码和性能上有什么差异？**
A：差异集中在 `tryAcquire`：公平锁在 `c == 0` 时要求 `!hasQueuedPredecessors()`（队列中无前驱）才会 `compareAndSetState(0, acquires)` 并 `setExclusiveOwnerThread(current)`；非公平锁的 `nonfairTryAcquire` 在 `c == 0` 时直接 CAS 抢锁，不检查队列——这就是「插队」。代价上，非公平锁减少了线程挂起/唤醒次数（刚释放锁时新来的线程可以直接拿到，避免了唤醒等待线程的开销），因此**吞吐量通常更高**，但可能导致队列中的线程饥饿；公平锁按 FIFO 授权等待者，公平性更好但吞吐量较低，而且这只是队列中的等待顺序，不等于操作系统严格按墙上时间调度线程。注意 `ReentrantLock` 无参 `tryLock()` 不遵守公平设置，`unlock()` 流程则公平/非公平完全一致。
**追问：** 为什么说非公平锁「减少唤醒」反而更快？
**追问解答：** 非公平 ReentrantLock 新线程可直接 CAS 获取刚释放的锁，避免已排队线程被唤醒后的调度延迟，可能提高吞吐。它并非保证唤醒次数总更少，也可能让队列中的线程长期等待；在高竞争和有尾延迟要求时要测吞吐与等待分位数，不能只凭平均速度选锁。

**Q：怎么基于 AQS 自定义一个同步工具？**
A：继承 `AbstractQueuedSynchronizer`，用 `state` 表达资源、用 `compareAndSetState` 修改状态，对外暴露的方法只调用 AQS 的模板方法。一个排他锁示例：内部 `Sync extends AbstractQueuedSynchronizer`，`tryAcquire(arg)` 用 `compareAndSetState(0, 1)` 抢锁并 `setExclusiveOwnerThread(Thread.currentThread())`；`tryRelease(arg)` 校验 `getState() == 0 || getExclusiveOwnerThread() != Thread.currentThread()` 时抛 `IllegalMonitorStateException`，然后清持有者并 `setState(0)`；`isHeldExclusively()` 返回 `getState() == 1 && getExclusiveOwnerThread() == Thread.currentThread()`。外部 `lock()` 调 `sync.acquire(1)`、`unlock()` 调 `sync.release(1)`。要点是：子类只需定义「怎样算成功」，排队、阻塞、唤醒、中断交给 AQS。
**追问：** 这样实现的锁是可重入的吗？
**追问解答：** 取决于 tryAcquire 是否识别当前 owner：若 state>0 且 owner 是当前线程，可增加持有次数，则可重入；只在 state==0 时 CAS 获取的最小锁不可重入，同线程再次 lock 会自我阻塞。释放时也应由 owner 递减，只有次数归零才清除 owner 并真正唤醒后继。

