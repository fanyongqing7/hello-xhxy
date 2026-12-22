### 执行计划 EXPLAIN 分析

**Q：什么是执行计划？EXPLAIN 会真正执行 SQL 吗？**
A：执行计划是指一条 SQL 经过 MySQL **查询优化器**优化后的具体执行方式，通过它可以了解表的查询顺序、操作类型、可能命中的索引、实际命中的索引、每张表被查询的行数等，主要用于 SQL 性能分析与优化。标准 `EXPLAIN` **并不会真正执行语句**，而是由优化器分析语句、找出最优方案并显示信息，适用于 SELECT、DELETE、INSERT、REPLACE、UPDATE（分析 SELECT 最多）。MySQL 8.0.18 引入了 `EXPLAIN ANALYZE`，它会**真正执行**查询并输出每一步的实际耗时与行数，比标准 EXPLAIN 的估算值更可靠，适合在测试环境深挖慢查询；`EXPLAIN FORMAT=JSON` 则输出优化器成本模型数据（如 `query_cost`），在多表 JOIN/子查询调优时更有用。
**追问：** 为什么 EXPLAIN 的估算行数有时和真实行数差很多？
**追问解答：** 优化器依赖采样统计、直方图和独立性假设；数据倾斜、列相关、统计过期或参数值差异会导致 rows 估错，进而选错 JOIN 顺序/索引。用 EXPLAIN ANALYZE 比较估计与实际，更新统计、建直方图或调整索引，并用真实业务参数复测。

**Q：EXPLAIN 的 id 和 select_type 怎么读？**
A：`id` 是 SELECT 标识符，用于标识每个 SELECT 的执行顺序：**id 相同**表示从上往下依次执行（常见于多表 JOIN）；**id 不同**表示 id 值越大执行优先级越高（子查询先于外层查询执行）。`select_type` 表示查询类型，用于区分普通查询、联合查询、子查询：`SIMPLE` 是不含 UNION 或子查询的简单查询；`PRIMARY` 是包含子查询或其他部分时被标记的外层 SELECT；`SUBQUERY` 是子查询中的第一个 SELECT。`table` 列除了真实表名，还可能出现 `<unionM,N>`（引用 id 为 M、N 的 UNION 结果）、`<derivedN>`（引用 id 为 N 的派生表，可能来自 FROM 子查询）、`<subqueryN>`（物化子查询结果）。
**追问：** 出现 `<derived2>` 通常意味着什么性能问题？
**追问解答：** 表示执行计划涉及派生表/子查询，可能被物化成临时结果，若结果大、无法下推过滤或缺少合适索引，会有内存/磁盘和重复扫描成本。但 MySQL 可做派生表合并、条件下推与临时索引，出现标签不等于必慢。看 actual rows、materialize 次数和耗时。

**Q：type 列的优劣顺序是怎样的？各值含义是什么？**
A：从最优到最差为：`system > const > eq_ref > ref > fulltext > ref_or_null > index_merge > unique_subquery > index_subquery > range > index > ALL`；经验法则是至少达到 `system`/`const`/`eq_ref`/`ref`/`range` 算优秀，`index_merge`/`index` 需关注，`ALL` 需优化。含义上：`const` 表示最多只有一行匹配（用主键或唯一索引的全部字段做等值条件）；`eq_ref` 表示连表时前一张表的行在当前表中只有一行对应，常用于主键或唯一非空索引的全字段连接；`ref` 表示使用普通索引、可能匹配多行；`range` 是索引范围查询；`index` 是 Full Index Scan（遍历整棵索引树）；`ALL` 是全表扫描。注意该排序只反映**单表访问效率**，`type=ref` 配合大量回表可能比 `type=index` 的覆盖索引更慢。`index_merge` 会在 Extra 显示 `Using union/sort_union/intersection`。
**追问：** 为什么 `type=index` 也不一定安全？
**追问解答：** 它可能是全索引扫描，行数仍接近全表；若索引不覆盖，还可能大量回表，成本更高。`index` 只说明访问路径，不表示高选择性。结合 rows、filtered、Extra 和 EXPLAIN ANALYZE，尤其检查慢查询在数据量增长时是否线性恶化。

**Q：possible_keys、key、key_len、rows 该怎么看？**
A：`possible_keys` 是可能用到的索引，为 NULL 说明没有候选索引，需要检查 WHERE 中的列考虑加索引；`key` 是**实际使用**的索引，为 NULL 表示未用到索引；`key_len` 是实际使用的索引最大长度，用联合索引时可能是多个列长度之和，在满足需求的前提下越短越好（key 为 NULL 时它也为 NULL）。`rows` 是根据统计信息与索引选用情况**估算**的需读取行数，越小越好，但它是估算值而非精确值：InnoDB 的统计信息基于对索引页的随机采样，采样页数由 `innodb_stats_persistent_sample_pages` 控制（默认 **20 页**），在数据频繁变动或批量导入后，估算值与真实行数的偏差可能达到 **10%~50% 甚至更大**。
**追问：** 发现 rows 估算严重失真时怎么处理？
**追问解答：** 先用 EXPLAIN ANALYZE 确认实际行数和瓶颈，再检查统计采样/更新时间、数据分布、列相关与参数类型；可 ANALYZE TABLE、维护直方图、改复合索引或改写谓词。强制索引只适合作为验证/短期兜底，需监控数据分布变化后的反效果。

**Q：filtered 和 Extra 里的关键信息怎么解读？**
A：`filtered` 表示存储引擎返回的数据在 Server 层经 WHERE 条件过滤后**估算**留存的占比（0~100），计算公式为 `过滤后行数 / 存储引擎返回行数 × 100`：等于 100 表示引擎返回的行都满足条件（理想），小于 100 表示部分行被 Server 层过滤掉，说明**索引未能覆盖全部查询条件**。`Extra` 的常见值：`Using filesort` 表示无法用索引完成 ORDER BY/GROUP BY，需要额外排序（结果集在 `sort_buffer_size` 以内时内存排序，超出则用临时磁盘文件；它只是历史名称，不代表一定产生磁盘 I/O）；`Using temporary` 表示需要创建临时表，常见于 ORDER BY 与 GROUP BY；`Using index` 表示使用了**覆盖索引**、不用回表、效率非常高。
**追问：** `Using index` 与 `Using index condition` 分别代表什么？
**追问解答：** `Using index` 通常表示覆盖索引：引擎从索引即可返回所需列；`Using index condition` 是 ICP：先在索引上判断部分条件，减少不必要的回表，但仍可能回表取列。两者不是同一层级“用了索引”的同义词，应结合 key、SELECT 列与实际回表次数判断。

