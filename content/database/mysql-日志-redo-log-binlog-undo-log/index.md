### MySQL 日志：redo log / binlog / undo log

**Q：redo log 有什么作用？它在哪些时机刷盘？**
A：redo log（重做日志）是 **InnoDB 独有的物理日志**，让 MySQL 拥有崩溃恢复能力：实例挂了或宕机后重启时，InnoDB 用它恢复数据，保证持久性与完整性。数据以页为单位在 Buffer Pool 中操作，修改先写内存数据页、同时写 redo log buffer，刷盘时机主要有六种：**事务提交时（最核心）**、redo log buffer 空间不足时（已用超过总容量 **50%** 时后台线程主动刷，避免用户线程阻塞）、后台线程每秒轮询刷盘、以及 checkpoint、正常关闭等其他时机。修改后的数据页本身也会在合适时机刷盘（页合并）。
**追问：** redo log buffer 超过一半就主动刷，为什么不等到写满？
**追问解答：** 写满时前台事务可能被迫同步刷盘，造成集中抖动；后台提前写出可留空间给突发写入。具体触发阈值与刷盘策略随 MySQL 版本和参数变化，不能把“一半”当固定规范。区分从 log buffer 写到 OS 缓存与 fsync 到持久介质，二者耐久性不同。

**Q：`innodb_flush_log_at_trx_commit` 三个取值分别代表什么？**
A：`0`：事务提交时不刷盘，由后台线程每秒刷一次，MySQL 挂了或宕机可能丢失 **1 秒**数据；`1`：事务提交成功时 redo log 一定已经落盘，**不会有任何数据丢失**，是默认值，也是金融级场景必须的配置（事务执行期间宕机丢的是未提交日志，无损失）；`2`：提交成功时只写入操作系统的文件系统缓存（page cache），**MySQL 进程挂了不丢数据，但机器宕机可能丢 1 秒**。三者的取舍就是持久性与吞吐量的权衡，常见折中是主库用 1、从库用 2。
**追问：** 既然 1 最安全，为什么还有团队用 0 或 2？
**追问解答：** `innodb_flush_log_at_trx_commit=1` 尽量每事务提交写并 fsync redo，延迟较高；2 通常每提交写 OS 缓存、周期 fsync，0 连写出也周期化，可提高吞吐但在进程/OS 崩溃时丢最近事务。实际风险还受磁盘缓存与 `sync_binlog` 影响。必须按明确 RPO 选择，不能只看性能。

**Q：redo log 为什么用"日志文件组"？write pos 和 checkpoint 是什么？**
A：硬盘上的 redo log 不是一个文件而是**一组大小相同的文件**（例如 4 个 1GB 文件可记录 4G 内容），采用**环形数组**方式从头写到尾再回到头循环写。组内有两个关键属性：`write pos` 是当前记录位置，边写边后移；`checkpoint` 是当前要擦除的位置，也往后推移。两者之间空着的部分可写入新记录；恢复数据时会清空已加载的 redo log 并推进 checkpoint；**如果 write pos 追上 checkpoint 说明文件组满了**，此时不能再写新日志，MySQL 必须停下来推进 checkpoint。注意版本变化：MySQL 8.0.30 起 `innodb_log_files_in_group` 与 `innodb_log_file_size` 已废弃，改用 `innodb_redo_log_capacity`，文件数固定为 **32**、单文件大小为容量的 1/32。
**追问：** write pos 追上 checkpoint 时线上会表现出什么现象？
**追问解答：** redo 循环日志剩余可复用空间不足，InnoDB 必须推进脏页刷盘和 checkpoint，前台写事务可能被限速/阻塞，提交延迟和 p99 突升，磁盘写 IO 上涨。查 checkpoint age、脏页、刷盘速率和写负载，适当调日志容量/IO 能力并排查突发事务。

**Q：既然数据页最终也要刷盘，为什么还需要 redo log？**
A：核心差异是**写放大与写入方式**：数据页大小是 16KB，而一次修改可能只改了几 Byte，把整个数据页刷盘代价很高；更关键的是数据页在硬盘文件中的位置是随机的，属于**随机写**，性能很差。redo log 一行记录可能只有几十 Byte，只包含表空间号、数据页号、磁盘文件偏移量、更新值等必要信息，而且是**顺序写**，因此刷盘速度极快。用 redo log 记录增量修改的性能远优于刷数据页，也让数据库的并发能力更强；数据页本身则在合适时机批量刷盘（页合并）。
**追问：** redo log 顺序写带来的性能优势在机械盘和 SSD 上差别大吗？
**追问解答：** 机械盘随机寻道成本高，顺序追加相对随机数据页写的优势特别明显；SSD 没有机械寻道，但顺序写仍利于批量、写合并和降低写放大。实际事务延迟还受 fsync、设备缓存与组提交影响，不能说 SSD 让 WAL/redo 失去意义；其崩溃恢复价值仍在。

**Q：binlog 是什么？和 redo log 有什么区别？三种格式怎么选？**
A：binlog 是 **MySQL Server 层**的**逻辑日志**，记录语句的原始逻辑（类似"给 ID=2 这行的 c 字段加 1"），只要发生表数据更新就会产生，与存储引擎无关；redo log 是 InnoDB 的物理日志，记录"在某个数据页上做了什么修改"。binlog 有三种格式由 `binlog_format` 指定：`statement`（记录原始 SQL，日志量小但某些函数/非确定语句会导致主从不一致）、`row`（记录每行的前后值，最安全但日志量大）、`mixed`（自动在两者间切换）。写入机制上，事务执行过程中先写到每个线程独立的 **binlog cache**，参数 `binlog_cache_size` 控制大小，超过则暂存到磁盘，**事务提交时才一次性把 binlog cache 写入 binlog 文件**——因为一个事务的 binlog 不能被拆开。
**追问：** 生产环境为什么大多选 row 格式？
**追问解答：** MySQL binlog ROW 记录实际变更行，避免非确定函数、执行环境差异或复杂 SQL 在副本重放时产生不同结果，也便于 CDC 精确捕获行变化。代价是大批量更新日志可能更大，且需关注主键、binlog_row_image 和敏感数据。具体选择还要看版本与复制需求。

**Q：为什么需要两阶段提交？redo log 的 prepare/commit 是如何保证一致性的？**
A：因为 redo log 与 binlog 的**写入时机不同**（redo log 在事务执行过程中不断写入，binlog 只在提交时才写），两份日志逻辑可能不一致，从而破坏集群数据一致性。以 `update T set c=1 where id=2` 为例，如果写完 redo log、binlog 写一半时异常，则 binlog 缺少这次修改，用 binlog 恢复出来的数据是 c=0，而原库靠 redo log 恢复是 c=1，出现不一致。解决方案是把 redo log 的写入拆成 **prepare** 和 **commit** 两个步骤：若写 binlog 时异常，崩溃恢复发现 redo log 处于 prepare 且**没有对应的 binlog**，就**回滚**该事务；若 redo log commit 阶段异常，恢复时虽处于 prepare，但**能通过事务 id 找到对应的 binlog**，则认为事务完整、**提交**该事务恢复数据。
**追问：** 两阶段提交是阻塞的吗，会不会影响提交延迟？
**追问解答：** 若指 MySQL InnoDB redo 与 binlog 的内部两阶段提交，提交路径涉及 prepare、写 binlog、commit 及相应刷盘/组提交，确实增加同步步骤与延迟；组提交可摊薄 fsync。它不同于跨服务分布式 2PC 的协调者长期阻塞问题。看 `sync_binlog`、redo 刷盘、磁盘延迟和组提交批量。

**Q：undo log 有什么作用？它和 redo log 的分工是怎样的？**
A：每个事务对数据的修改都会记录到 undo log，出错或回滚时用它把数据恢复到事务开始前的状态。undo log 是**逻辑日志**，记录的是 SQL 语句（如执行 DELETE，undo log 记录一条对应的 INSERT）；同时也承担 MVCC 职责——读取记录时若当前版本不可见，就通过 undo log 读之前的版本实现非锁定读；undo log 自身也要持久化，所以它的信息也会被记录到 redo log 中。清理方面：INSERT 的 undo log 在事务提交后即可清除，UPDATE/DELETE 在提交后不会立即删除，而是加入 **history list**，由后台 **purge** 线程清理。存储结构上按 segment 组织，每个 undo 操作占用一个 undo log segment，包含在 rollback segment 中，事务开始时要分配一个回滚段，每个回滚段有 **1024 个** undo log segment。总体分工：**redo log 保证持久性，undo log 保证原子性，binlog 支撑备份与主从复制**。
**追问：** 长事务为什么会撑大 undo log 并影响 purge？
**追问解答：** 事务持续更新会产生 undo 版本，且旧 ReadView 可能仍需这些版本；purge 无法回收比最老活跃视图更新的历史记录，history list 增长，磁盘与一致性读回溯成本增加。监控长事务、`history list length` 和慢查询，缩短事务边界；只增加 undo 空间不解决源头。

