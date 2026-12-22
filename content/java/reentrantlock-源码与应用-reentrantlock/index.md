### ReentrantLock 源码与应用（reentrantlock）

**Q：ReentrantLock 有哪些特性？它和 synchronized 的使用方式有什么区别？**
A：`ReentrantLock` 是一个**可重入**且**独占式**的锁，底层由 AQS 实现，相比 `synchronized` 更灵活，增加了轮询、超时、可中断、公平/非公平选择等能力。使用差异很明显：`synchronized` 是关键字，加锁解锁由 JVM 自动完成；`ReentrantLock` 是 API，必须 `lock.lock()` 后放在 `try` 中、并在 `finally` 中 `lock.unlock()`，**每次成功加锁都要对应释放一次**（可重入意味着多次加锁要多层解锁）。初始化时可选择公平与非公平（`new ReentrantLock(true)`），并支持 `tryLock(100, TimeUnit.MILLISECONDS)` 这种带超时的尝试。
**追问：** 忘记 `unlock()` 会有什么后果？
**追问解答：** 独占锁会一直被占用，其他线程持续排队或超时；若持锁线程退出，ReentrantLock 不会自动释放，服务可能表现为线程堆积。使用 lock 后立即进入 try/finally，在 finally 解锁；加锁成功之前不能无条件解锁，Condition.await 还要处理中断和状态恢复。

**Q：ReentrantLock 的可重入是怎么实现的？**
A：靠 AQS 的 `state` 加「锁持有者」两个信息配合。公平与非公平的 `tryAcquire` 都有这样一段：若 `c == 0`（锁空闲）走正常抢锁；`else if (current == getExclusiveOwnerThread())` 说明**当前线程就是持有者**，于是 `int nextc = c + acquires` 累加重入次数并 `setState(nextc)`，返回 true；若 `nextc < 0` 抛 `Error("Maximum lock count exceeded")`。释放时 `tryRelease` 先 `int c = getState() - releases`：若当前线程不是持有者抛 `IllegalMonitorStateException`；计算为 0 才真正释放并把持有者置 null，否则只是递减重入次数、返回 false 不唤醒后继。这就是为什么可重入锁必须「加几次、解几次」。
**追问：** `getHoldCount()` 返回的是什么？
**追问解答：** 返回当前调用线程对这个 ReentrantLock 的重入持有次数；未持有时为 0，不是全局持锁线程数，也不包含排队线程数。可用于调试递归调用或断言锁状态，但业务逻辑不能依赖它做并发控制，因为读取后的状态会变化。

**Q：ReentrantLock 的公平锁和非公平锁实现差异体现在哪一行代码？**
A：在 `tryAcquire` 的 `c == 0` 分支。公平锁：`if (!hasQueuedPredecessors() && compareAndSetState(0, acquires)) { setExclusiveOwnerThread(current); return true; }`——**必须队列中没有前驱**（即自己是等待最久的）才去抢锁。非公平锁：`if (compareAndSetState(0, acquires)) { setExclusiveOwnerThread(current); return true; }`——不检查队列，直接 CAS 插队。因此非公平锁可能让刚释放锁瞬间到达的新线程先拿到锁，减少一次唤醒开销、吞吐更高但可能饿死队列中的线程；公平锁保证 FIFO，吞吐较低。要记住 `ReentrantLock` 默认是非公平的，且释放流程 `unlock() -> release(1) -> tryRelease + unparkSuccessor` 对两者完全相同。
**追问：** 把公平锁用在什么场景比较合适？
**追问解答：** 当较长等待或饥饿代价高，且吞吐损失可接受时考虑公平 ReentrantLock，例如需要尽量按等待次序服务的单资源调度。公平性只针对锁的排队获取，tryLock() 无超时版本仍可插队；线程调度也不保证绝对 FIFO。应以等待时延分位数和吞吐压测取舍。

**Q：lock()、lockInterruptibly()、tryLock() 该怎么选？**
A：`lock()` 不可中断，拿不到锁就一直阻塞等待，中断状态会被保留但不影响获取过程；`lockInterruptibly()` 在等待期间响应中断并抛 `InterruptedException`，适合需要取消能力的场景（如请求超时取消、任务被取消）；无参 `tryLock()` 立即返回布尔值、**不遵守公平设置**，适合「拿不到就去做别的事」；`tryLock(timeout, unit)` 最多等待指定时长，超时返回 false，避免无限等待。注意 `tryLock(timeout)` 在等待期间也可能抛 `InterruptedException`。工程上如果只是普通互斥，`synchronized` 更省心；一旦需要超时、可中断、公平或多条件队列，再转向 `ReentrantLock`。
**追问：** `tryLock()` 返回 false 之后正确的处理姿势是什么？
**追问解答：** 根据业务选择立即返回“忙”、降级、有限次数退避重试，或用 tryLock(timeout, unit) 等待并处理中断；不能在紧循环里无退避地自旋。只有获取成功才在 finally 中 unlock，且失败路径应保留幂等和资源释放逻辑，避免把竞争误当作系统异常。

**Q：AQS 在 JUC 中有哪些典型应用？**
A：AQS 是 JUC 同步工具的公共底座，典型应用包括：`ReentrantLock`（独占、state 为可重入次数）、`ReentrantReadWriteLock`（独占+共享，state 高低 16 位分别表示写重入与读持有数）、`Semaphore`（共享，state 为许可证数量，用 `acquireSharedInterruptibly`）、`CountDownLatch`（共享，state 为计数，`tryReleaseShared` 减到 0 唤醒全部等待者）、`CyclicBarrier`（基于 ReentrantLock + Condition 实现，可循环复用）。框架侧还有 `ThreadPoolExecutor.Worker` 用 AQS 做不可重入独占锁来区分线程忙闲。掌握 AQS 的价值在于：看 `state` 的语义 + 是独占还是共享 + 谁重写了 `tryAcquire/tryRelease`，就能推断出一个同步工具的行为。
**追问：** 为什么说 CyclicBarrier 和 CountDownLatch 的底层机制不同？
**追问解答：** CountDownLatch 基于 AQS 共享 state：countDown 递减到零后释放所有 await 者，一次性使用。CyclicBarrier 用 ReentrantLock + Condition 管理一代参与者，到齐后执行 barrier action、唤醒并重置下一代；超时/中断可能打破整代，使其他等待者收到 BrokenBarrierException。

