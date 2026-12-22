### NIO 核心组件（nio-basis）

**Q：Buffer 的四个核心属性是什么？flip/clear/compact 分别做什么？**
A：NIO 中所有数据都用缓冲区处理，读写都通过 Buffer 操作（这是与 BIO 面向流的重要区别）。`Buffer` 有四个成员变量并遵守不变量 **mark ≤ position ≤ limit ≤ capacity**：**capacity** 是最大数据量、创建时确定不可改变；**limit** 是可读写数据的边界（写模式下一般等于 capacity，可用 `limit(int)` 设置；读模式下等于实际写入的数据大小）；**position** 是下一个可读写的位置；**mark** 是备忘位置。模式切换靠方法：**flip()** 把写模式切成读模式（position 归零、limit 置为写入量），**clear()** 清空缓冲区切回写模式（position 置 0、limit 置为 capacity），**compact()**（ByteBuffer）则把未读完的数据移到头部再切回写模式。例如 `CharBuffer.allocate(8)` 写入 3 个字符后 `flip()`，limit 变为 3、position 归 0。
**追问：** 为什么没有 flip 就直接读会读出问题？
**追问解答：** 往 ByteBuffer 写入后 position 在已写数据末尾、limit 通常是容量；直接读会从末尾开始，可能读到未写区域。flip 把 limit 设为当前 position 并把 position 归零，切换到读模式。读完想继续写可 clear 丢弃已读状态，或 compact 保留未读字节；两者语义不同。

**Q：Selector 是怎么工作的？能监听哪四种事件？**
A：Selector（选择器）允许**一个线程处理多个 Channel**，是基于事件驱动的 I/O 多路复用模型：把通道及关注的事件注册到 Selector，Selector 不断轮询注册其上的 Channel，当事件发生（新 TCP 连接接入、读、写等）Channel 处于就绪状态，就被轮询出来加入就绪集合，应用通过 `SelectionKey` 拿到就绪 Channel 集合再执行相应 I/O。四种事件：`OP_ACCEPT`（接受连接，通常用于 `ServerSocketChannel`）、`OP_CONNECT`（完成连接，通常用于 `SocketChannel`）、`OP_READ`（有数据可读）、`OP_WRITE`（可以写入）。Selector 是抽象类，通过静态 `open()` 创建，内部有三个 `SelectionKey` 集合：全部注册的 key（`keys()`）、被选择的 key（`selectedKeys()`）、被取消的 key（`select()` 时被彻底删除，程序无需访问）。相关方法：`select()`（阻塞直到有就绪、返回值是本次就绪集合被更新的 key 数量）、`select(long timeout)`、`selectNow()`（不阻塞立即返回）、`wakeup()`（让未返回的 `select()` 立刻返回）。**Selector 底层实现由平台 `SelectorProvider` 决定**，Linux 上可以是 epoll，其他平台各有实现；连接数仍受文件描述符、内存和系统配置限制。
**追问：** 遍历 `selectedKeys()` 时为什么每次都要 `remove()`？
**追问解答：** selectedKeys 是已就绪 key 的集合，处理后若不移除，该 key 下一轮 select 后仍可能留在集合中并被重复处理，造成忙循环或错误事件计数。用迭代器 remove 避免遍历时结构修改异常；同时检查 key 是否仍 valid，并按实际完成情况更新 interestOps。

**Q：Channel 和流有什么区别？NIO 有哪些常用 Channel？**
A：Channel（通道）是 NIO 的核心组件之一，与流最大的区别是**通道是双向的**：流只能读或只能写，而 Channel 既能读也能写，并且可以异步/非阻塞地配合 Buffer 或 Selector 使用。常用实现包括 `FileChannel`（文件通道）、`SocketChannel`（客户端 TCP 通道）、`ServerSocketChannel`（服务端 TCP 通道，用于监听接受连接）、`DatagramChannel`（UDP 通道），其中可选择的通道继承 `SelectableChannel`、可以配置为非阻塞模式。数据总是先读写到 `Buffer`，再由 Channel 与目标之间传输。
**追问：** `FileChannel` 能配置成非阻塞吗？
**追问解答：** 标准 FileChannel 不继承 SelectableChannel，不能调用 configureBlocking(false) 或注册到 Selector；普通磁盘文件在很多系统上也不具备 socket 式就绪通知语义。需要异步文件 IO 可用 AsynchronousFileChannel，但其底层实现可能是线程池，不能保证真正内核异步。

**Q：零拷贝是什么？有哪几种实现技术？Java 怎么支持？**
A：零拷贝指执行 IO 操作时 **CPU 不需要把数据从一个存储区域复制到另一个存储区域**，从而减少上下文切换与 CPU 拷贝时间——它解决的是操作系统处理 I/O 时频繁复制数据的问题；ActiveMQ、Kafka、RocketMQ、Netty 等都用到它。常见技术有 `mmap + write`、`sendfile`、`sendfile + DMA gather copy`。对比（CPU 拷贝 / DMA 拷贝 / 系统调用 / 上下文切换）：传统 `read+write` 是 2/2/2 次系统调用/4 次切换；`mmap+write` 是 1/2/2/4；`sendfile` 是 1/2/1/2；`sendfile + DMA gather copy` 是 **0**/2/1/2。可以看出**两次 DMA 拷贝无论如何都省不掉**（依赖硬件完成），零拷贝主要减少的是 CPU 拷贝和上下文切换。Java 的支持：`MappedByteBuffer` 是 NIO 的内存映射文件实现（底层取决于操作系统，Linux 上通常基于 `mmap`），`FileChannel` 的 `transferTo()/transferFrom()` 可在通道间直接传输字节（Linux 上可能使用 `sendfile`，具体取决于 JDK 与操作系统）。生产上不建议直接用原生 NIO 构建网络程序，推荐 Netty 这类成熟框架。
**追问：** `mmap` 相比 `sendfile` 的适用场景差在哪？
**追问解答：** mmap 把文件页映射到进程地址空间，适合随机访问或需要在应用中解析/修改内容；仍会有缺页、页缓存和生命周期管理。sendfile 适合把文件内容直接送往 socket 等目标，减少用户态拷贝和系统调用；若必须逐字节改写/加密就不适用。还要考虑文件大小变化、内存映射资源与平台差异。

