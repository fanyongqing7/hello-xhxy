### 5. `REQUIRES_NEW` 为什么会把连接池耗尽？

**Q：并发请求的外层事务都要调用一个 `REQUIRES_NEW` 的日志方法，数据库连接池大小与并发数相同。系统可能出现什么等待链？**

A：外层事务持有连接，内层独立事务通常还需取得另一条连接。若所有请求各占一条外层连接，同时等待内层连接，连接池就没有空闲连接可分配，最终超时；加大事务超时并不能解决根因。先看连接池 active/pending、线程栈、事务时长和 SQL；再检查是否真的需要“主业务失败仍保留日志”。若需要，明确独立事务边界并按最坏并发规划连接池，或使用事务外的可靠事件/审计通道；不要把普通业务日志都包成独立事务。**验证**：用与池大小相等的并发量复现，确认修复后等待连接数和超时率下降，外层回滚时内层提交语义仍符合业务要求。参考：[JavaGuide Spring 事务](https://github.com/Snailclimb/JavaGuide/blob/main/docs/system-design/framework/spring/spring-transaction.md)、[Spring 事务传播官方文档](https://docs.spring.io/spring-framework/reference/data-access/transaction/declarative/tx-propagation.html)。

