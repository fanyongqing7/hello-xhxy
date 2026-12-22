### 3. 一条 UPDATE 为什么“锁住全表”？

**Q：`UPDATE orders SET status='PAID' WHERE merchant_id=? AND order_no=?` 偶发等待数秒，其他订单更新也受影响。你怎样证明是锁范围问题？**

A：先在相同 MySQL 版本、隔离级别和数据分布下取实际执行计划，确认是否命中适合这两个条件的索引；再查等待事务、持锁 SQL、`performance_schema.data_locks` / `data_lock_waits`，不要凭“WHERE 不是主键”就断言使用表锁。InnoDB 的记录锁作用于**索引记录**；扫描路径不理想时可能锁住大量记录，RR 下范围查询还可能涉及间隙/临键锁。处置通常先缩短事务、消除事务中的慢外部调用，再根据查询模式评估联合索引及字段顺序；唯一业务键还可同时承担幂等约束。**验证**：用两会话复现冲突，比较改动前后的扫描行数、持锁数量、等待时间和写入吞吐；确认新增索引的写放大与空间代价。参考：[JavaGuide MySQL 索引](https://github.com/Snailclimb/JavaGuide/blob/main/docs/database/mysql/mysql-index.md)、[MySQL InnoDB Locking](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking.html)。

