### Netty

**Q：为什么高性能网络编程选 Netty 而不是原生 NIO？**
A：原生 NIO 的 API 复杂（Selector 空轮询 bug、半包处理、ByteBuffer 翻转易错），Netty 做了三层封装：易用的 Channel/Pipeline/Handler 模型把事件处理解耦；内置粘包拆包解码器、心跳、编解码框架；性能上提供内存池化 ByteBuf、零拷贝、FastThreadLocal、无锁串行化设计。同时社区成熟、生态丰富（Dubbo、RocketMQ、gRPC-Java、Spring WebFlux 底层都用它）。
**追问：** Netty 如何规避 JDK Selector 的空轮询 bug？
**追问解答：** 某些 JDK/平台版本 Selector 可能反复立即返回 0、导致 event loop CPU 空转；Netty 检测异常高频的连续空轮询后重建 Selector，并把 Channel 注册迁移到新 Selector。具体阈值/行为依 Netty 版本。排查时先确认真是空轮询而不是定时任务或用户 handler 忙循环。

**Q：Netty 的线程模型是怎样的？**
A：主从 Reactor 多线程模型：`bossGroup`（通常 1 个线程）只负责 `accept` 新连接并注册到 worker，`workerGroup`（默认 `2 × CPU 核心数`）每个 `NioEventLoop` 持有一个线程 + 一个 Selector，负责多个 Channel 的读写与事件分发。一个 Channel 从建立到销毁只绑定同一个 EventLoop，因此 ChannelHandler 的处理是串行的，无需加锁——这是"无锁串行化"设计的核心。
**追问：** 为什么在 handler 中执行耗时业务会拖垮整个 workerGroup？
**追问解答：** 一个 EventLoop 通常负责多个 Channel；若 handler 同步查库、调用远程服务或大计算，EventLoop 无法及时处理其他 Channel 的读写和定时任务，延迟与心跳超时会扩散。把阻塞任务转到有界业务线程池并明确背压，回写时保持 Channel 线程安全和顺序要求。

**Q：ByteBuf 比 ByteBuffer 好在哪？**
A：①读写索引分离（`readerIndex`/`writerIndex`），无需 `flip()`，避免状态错乱；②自动扩容（默认上限 `Integer.MAX_VALUE`，可设 `maxCapacity` 防 OOM）；③支持池化（`PooledByteBufAllocator` 默认，减少 GC）与零拷贝视图 `slice()`/`duplicate()`/`CompositeByteBuf`；④引用计数管理（`retain()`/`release()`）支持堆外内存复用；⑤提供 `readableBytes()`、`getXxx/setXxx` 等便利 API。代价是必须正确释放，否则内存泄漏。
**追问：** 堆内 ByteBuf 和堆外 DirectByteBuf 各自的适用场景？
**追问解答：** 堆内缓冲易被 GC 管理、访问 byte[] 和小对象处理方便，但网络 IO 可能多一次复制；直接缓冲适合高吞吐 socket IO、减少某些拷贝，却有 native 内存与引用计数生命周期风险。Netty pooled allocator 会改变分配成本；选型看 payload 处理方式、CPU/GC/RSS 和泄漏监控。

**Q：TCP 粘包/拆包的原因和解决方案？**
A：TCP 是字节流协议，没有消息边界，发送方的多次 write 可能被合并（Nagle 算法）或拆分（MSS/缓冲区），接收方一次 read 可能拿到半条或多条消息。三种定界方案：①固定长度 `FixedLengthFrameDecoder`；②特殊分隔符 `DelimiterBasedFrameDecoder`（如 `\r\n`）；③长度字段 `LengthFieldBasedFrameDecoder`（工业界最常用，需协商 `lengthFieldOffset`、`lengthFieldLength`、`initialBytesToStrip`）。自定义协议一般还带魔数用于快速识别非法包。
**追问：** 为什么大多数自定义协议推荐用长度字段而不是分隔符？
**追问解答：** 长度前缀明确消息边界，适合二进制内容且无需逐字节扫描转义；分隔符可能出现在 payload 中，需 escape 规则，恶意客户端也可无限发送不含分隔符的数据。长度字段仍须校验最大帧长、整数溢出和剩余字节，防止恶意预分配和慢读攻击。

**Q：ChannelPipeline 和 ChannelHandler 的工作机制？**
A：每个 Channel 有独立的 Pipeline，`addLast` 串联多个 Handler；Inbound 事件（`channelRead`、`channelActive`）从 head 向 tail 传播，Outbound 事件（`write`、`flush`）反向从 tail 向 head 传播，因此编码器通常放最后、解码器放最前。`ChannelInboundHandlerAdapter` 需手动 `release`，而 `SimpleChannelInboundHandler` 会自动释放消息；无状态 Handler 加 `@Sharable` 才能被多个 Channel 共用一个实例。
**追问：** 在位 `@Sharable` 的 Handler 中保存了 Channel 引用会有什么问题？
**追问解答：** 共享同一 Handler 实例会服务多个 Channel，若把某个 Channel 存在实例字段，后续连接会覆盖它，导致消息发错客户端或竞态。无状态 Handler 可共享；连接状态应放 Channel 属性、ChannelHandlerContext 或 per-Channel Handler 中，并考虑并发可见性。

**Q：Netty 中的零拷贝体现在哪？**
A：①堆外直接内存 `DirectByteBuf`，避免 JVM 堆与内核缓冲区之间的拷贝；②`CompositeByteBuf` 把多个 Buffer 逻辑组合，避免合并时的数据拷贝；③`ByteBuf.slice()`/`duplicate()`/`wrap()` 产生共享底层内存的视图；④`FileRegion` 借助 `transferTo` 实现 sendfile 零拷贝发送文件；⑤支持 `ByteBufAllocator` 直接分配以复用内存。要注意零拷贝后引用计数共享，释放时机必须正确。
**追问：** `CompositeByteBuf` 与逐段拷贝拼接在性能上的差别有多大？
**追问解答：** CompositeByteBuf 用多个组件的索引视图组合，通常避免立即复制 payload，适合拼包/转发；代价是多段索引查找、更多引用计数和 scatter-gather 限制。逐段拷贝多占内存带宽但连续缓冲利于后续解析/加密。差异依消息大小、组件数与网络栈支持，需基准测试。

**Q：心跳、空闲检测和断线重连怎么做？**
A：服务端在 Pipeline 加 `IdleStateHandler(readerIdleTime, writerIdleTime, allIdleTime)` 触发 `userEventTriggered`，读空闲则关闭连接，写空闲则主动发 Ping；客户端定时发 Ping 并监听 `channelInactive` 触发重连。重连要用指数退避（如 1s、2s、4s……上限 30s）避免雪崩，重连成功后需要重新鉴权与重订阅。注意 `IdleStateHandler` 的时间单位与 TCP KeepAlive 的区别。
**追问：** TCP 自带 KeepAlive 为什么不能替代应用层心跳？
**追问解答：** TCP KeepAlive 只检测连接层是否仍可达，默认探测周期可能很长，也不知道业务线程是否卡死、认证是否过期或服务是否能处理请求。应用心跳可带序号、负载和业务超时；但要限制频率与避免把临时抖动误判为故障。二者可并用。

**Q：Netty 内存泄漏怎么排查？**
A：ByteBuf 基于引用计数，谁创建谁释放：出站消息由 Netty 在写出后释放，入站未 `SimpleChannelInboundHandler` 时要手动 `release()`，异常分支容易漏。排查手段：`-Dio.netty.leakDetection.level=paranoid` 打开 `ResourceLeakDetector`，日志会给出创建位置；结合 `ByteBufAllocator` 的 `-Dio.netty.allocator.type=unpooled` 对比验证；同时关注 `PlatformDependent` 的 maxDirectMemory 与 `-XX:MaxDirectMemorySize`，堆外溢出表现为 OOM 而不进入堆 dump。
**追问：** 堆外内存泄漏为什么在 jmap 里看不出来？
**追问解答：** jmap heap dump 主要看 Java 堆，DirectByteBuf 的实际字节存于 native 内存，dump 只可能看到少量包装对象；引用计数未释放时内存可长期占用。用 Netty ResourceLeakDetector、NMT、BufferPoolMXBean、RSS/smaps 和分配栈定位，并逐条检查 retain/release 对称性。

