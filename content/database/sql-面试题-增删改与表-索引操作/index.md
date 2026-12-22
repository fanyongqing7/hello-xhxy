### SQL 面试题：增删改与表/索引操作

**Q：INSERT 有哪几种写法？从另一张表导入数据怎么写？**
A：常见写法有：全字段插入 `INSERT INTO table_name VALUES (...)`；限定字段插入 `INSERT INTO table_name (col1, col2) VALUES (...)`，未列出的列取默认值或 NULL；多行一次性插入，在 VALUES 后跟多组括号，减少网络往返与语句解析开销；从另一张表导入 `INSERT INTO table_name SELECT * FROM table_name2 [WHERE key=value]`。此外还有带更新的插入 `REPLACE INTO`。真题要求"不管该 ID 试卷是否存在都要插入成功"时，用 `REPLACE INTO examination_info VALUES (NULL, 9003, 'SQL', 'hard', 90, '2021-01-01 00:00:00')`——REPLACE 的原理是检测到主键或唯一索引键重复就**先删除原记录再重新插入**。
**追问：** REPLACE INTO 相比 INSERT ... ON DUPLICATE KEY UPDATE 有什么副作用？
**追问解答：** REPLACE 冲突时通常删除旧行再插新行，可能触发删除/插入触发器、外键级联、未提供列回到默认值、自增 ID 改变及额外写放大。ON DUPLICATE KEY UPDATE 保留行并按指定列更新，但仍有唯一键/自增细节需测试。不能把 REPLACE 当成普通 UPDATE。

**Q：删除表中数据并重置自增主键该用什么语句？为什么？**
A：应使用 `TRUNCATE exam_record`。三种删除方式对比：`DROP` 清空表并删除表结构、不可逆；`TRUNCATE` 只格式化表不删除表结构、不可逆，但会**清空所有行同时保留表结构、约束、索引**，会**重置自增值**，并使表和索引占用空间恢复到初始大小；`DELETE` 删除数据可回滚但不重置自增。所以要求重置主键时 TRUNCATE 最合适；若坚持用 DELETE，还需要手动 `ALTER` 表结构设置主键初始值；用 DROP 则要删表后重建。另注意 MySQL 中删除多张表可以写一条语句（表名逗号分隔），更推荐脚本化。
**追问：** 生产环境对大表执行 TRUNCATE 有什么风险？
**追问解答：** TRUNCATE 是 DDL、隐式提交且不可用普通事务回滚，可能获取元数据锁、阻塞其他查询/DDL，清空整表并重置自增；复制链路和依赖应用会受影响。执行前确认目标、备份/恢复点、外键限制、窗口和会话权限，必要时用分批 DELETE 或切表方案。

**Q：TIMEDIFF 和 TIMESTAMPDIFF 有什么区别？计算分钟差的正确姿势是什么？**
A：两者都用于计算时间差：`TIMEDIFF(expr1, expr2)` 返回时间差，`TIMESTAMPDIFF(unit, datetime_expr1, datetime_expr2)` 更灵活可以指定单位，返回 `datetime_expr2 - datetime_expr1`（即后面的减前面的），两个参数可以是 DATE 也可以是 DATETIME。真题"删除作答时间少于 5 分钟且不及格的记录"有两种等价写法：`DELETE FROM exam_record WHERE MINUTE(TIMEDIFF(submit_time, start_time)) < 5 AND score < 60`，或 `TIMESTAMPDIFF(MINUTE, start_time, submit_time) < 5`。注意官方文档建议 TIMESTAMPDIFF 更灵活，但要自己保证参数顺序方向。处理未交卷记录（`submit_time` 为空）时还要用 `IS NULL` 显式判断，不能写成 `= NULL`。
**追问：** 为什么 `WHERE submit_time = NULL` 永远查不到数据？
**追问解答：** SQL 三值逻辑中任何值与 NULL 用 `=` 比较都得到 UNKNOWN，WHERE 只保留 TRUE 行；即使该字段本身是 NULL 也不匹配。用 `IS NULL` 或 `IS NOT NULL`，并检查 ORM 生成 SQL 是否把 null 参数错误绑定到等号。

**Q：ALTER TABLE 修改表结构的主要语法有哪些？**
A：添加列 `ALTER TABLE 表名 ADD COLUMN 列名 类型 [FIRST | AFTER 字段名]`；修改列的类型或约束 `ALTER TABLE 表名 MODIFY COLUMN 列名 新类型 [新约束]`；修改列名 `ALTER TABLE 表名 CHANGE COLUMN 旧列名 新列名 类型`；删除列 `ALTER TABLE 表名 DROP COLUMN 列名`；修改表名 `ALTER TABLE 表名 RENAME [TO] 新表名`；把某列挪到第一列 `ALTER TABLE 表名 MODIFY COLUMN 列名 类型 FIRST`。建新表常用 `CREATE TABLE IF NOT EXISTS 新表(...)`，需要复制已有表结构与数据时可用"根据已有表创建新表"的 `CREATE TABLE ... AS SELECT` 写法（但只复制列定义与数据，不会带走全部索引定义）。
**追问：** 大表 ALTER 加列在 MySQL 8.0 是 instant 还是需要重建表？
**追问解答：** 取决于 8.0 小版本、列位置、表格式、索引和累计 instant row version 限制等；部分 ADD COLUMN 可 `ALGORITHM=INSTANT` 仅改元数据，其他情形需 INPLACE/COPY 或被拒绝。上线时显式指定 ALGORITHM/LOCK 并在同版本影子表验证，监控元数据锁；不能说“8.0 一律 instant”。

**Q：四种索引分别怎么创建？ALTER TABLE 和 CREATE INDEX 有何取舍？**
A：普通 B-Tree 索引（默认类型，支持等值、范围、排序）用 `CREATE INDEX idx_name ON 表名(字段名)`；唯一索引用 `CREATE UNIQUE INDEX idx_name ON 表名(字段名)`，插入/更新时会校验唯一性；主键索引用 `ALTER TABLE 表名 ADD PRIMARY KEY (字段名)`，一张表只能有一个且用于唯一标识行；全文索引用 `ALTER TABLE 表名 ADD FULLTEXT INDEX idx_name (字段名)`，用于文本关键字搜索而不仅是等值/范围查找。真题中一张表要建普通索引 `idx_duration`、唯一索引 `uniq_idx_exam_id`、全文索引 `full_idx_tag`，一条 `ALTER TABLE ... ADD INDEX ..., ADD UNIQUE INDEX ..., ADD FULLTEXT INDEX ...` 即可，`CREATE` 与 `ALTER` 都能加索引。
**追问：** 全文索引和 B-Tree 索引在 `LIKE '%词%'` 场景的性能差别有多大？
**追问解答：** 普通 B-Tree 无法按前置通配符定位起始范围，常需扫描；全文倒排索引可按词定位候选文档，数据大且选择性高时差距巨大。但全文的分词、停用词、最短词长与相关性语义不等于任意子串 LIKE。要按查询语义与实际数据量压测，必要时用 n-gram。

**Q：删除索引有哪些注意事项？**
A：两种写法：`DROP INDEX idx_name ON 表名` 或 `ALTER TABLE 表名 DROP INDEX idx_name`。关键限制是**MySQL 一次只能删除一个索引**，不支持一条语句删除多个索引；题目要求删除唯一索引 `uniq_idx_exam_id` 和全文索引 `full_idx_tag` 时必须拆成两条语句。同时 DROP 命令需要慎用，删除前应确认索引是否还被查询依赖，避免误删导致线上慢查询。
**追问：** 如何确认一个索引是否还在被使用？
**追问解答：** 结合 performance_schema/sys 的索引使用统计、慢 SQL、EXPLAIN ANALYZE 与业务全时间窗观察；计数只覆盖采集启用后的窗口，月末报表等低频查询容易被漏掉。可在支持的版本把索引设为 invisible 做灰度验证，观察计划与延迟，再考虑删除；唯一约束索引不能只按查询命中率判断。

