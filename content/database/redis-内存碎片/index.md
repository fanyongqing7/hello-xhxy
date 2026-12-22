### Redis 内存碎片

**Q：Redis 内存碎片是什么？为什么会产生？**
A：内存碎片可以简单理解为**那些不可用的空闲内存**：例如操作系统分配了 32 字节连续空间，而实际只需 24 字节，多余 8 字节若后续无法再被分配存储其他数据就是碎片。它不会影响 Redis 性能，但会增加内存消耗。常见两个原因：一是**申请的内存大于实际需要**——Redis 用自己实现的 `zmalloc` 分配内存时，除 `size` 外还会多分配 `PREFIX_SIZE` 大小；同时 Redis 可用多种内存分配器（libc、jemalloc、tcmalloc），**默认 jemalloc**，它按一系列固定大小（8、16、32 字节……）分配，程序申请 17 字节会直接给 32 字节，浪费 15 字节（jemalloc 针对碎片做过优化，一般不会过度碎片化）；二是**频繁修改数据**也会产生碎片——当某个数据被删除时，Redis 通常不会轻易把内存释放给操作系统。
**追问：** 为什么 Redis 不把删除后的内存立刻归还操作系统？
**追问解答：** 内存分配器通常保留空闲 arena/page 以便后续快速复用，碎片或同页仍有活对象也使整页无法归还；RSS 可能保持高位而 `used_memory` 下降。active defrag、MEMORY PURGE 等能力与效果依分配器/版本而异，不能把 RSS 不降直接判泄漏。

**Q：怎么查看 Redis 内存碎片率？有个常见误区是什么？**
A：用 `info memory` 查看内存相关信息。碎片率公式是 `mem_fragmentation_ratio = used_memory_rss / used_memory`：`used_memory_rss` 是**操作系统实际分配给 Redis 的物理内存大小**，`used_memory` 是 **Redis 内存分配器为了存储数据实际申请使用的内存大小**；比值越大代表碎片越严重。常见误区是把它误算成"碎片大小"：**`used_memory_rss` 减 `used_memory` 并不等于内存碎片大小**，其中还包括其他进程开销、共享库、堆栈等开销。
**追问：** `mem_fragmentation_ratio` 小于 1 意味着什么？
**追问解答：** 该比值常以 RSS 与 Redis 报告的使用内存比较，低于 1 可能因部分分配页被换出、统计口径或进程内存状态变化；不表示“负碎片”可优化。结合 used_memory_rss、allocator 指标、swap、容器 RSS 和操作系统 smaps 判断，避免单个比值下结论。

**Q：怎么清理 Redis 内存碎片？**
A：Redis **4.0-RC3** 之后自带内存整理，执行 `config set activedefrag yes` 即可开启。清理时机由两个参数控制：`active-defrag-ignore-bytes`（如 500mb，内存碎片占用空间达到该值才开始清理）与 `active-defrag-threshold-lower`（文档示例值 50，对应"内存碎片率较大时才开始清理"）；为避免整理影响性能，还有 `active-defrag-cycle-min`（如 20）与 `active-defrag-cycle-max`（如 50）控制内存碎片清理所占用 CPU 时间比例的下限与上限。另外，**重启节点**可以做到内存碎片重新整理；如果是高可用架构的 Redis 集群，可以把碎片率过高的主节点转换为从节点，以便安全重启。
**追问：** 主从切换来"重启整理碎片"有什么业务风险？
**追问解答：** 故障切换可能丢失尚未复制的写入、引起短暂不可用、客户端连接重建与缓存热点冲击；旧主重启同步还会带来网络/内存峰值。若只是降低 RSS，应先量化碎片影响和内存压力，评估 active defrag/PURGE，切换前验证复制偏移、哨兵/集群健康与回滚。

