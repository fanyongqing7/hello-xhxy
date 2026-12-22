### 6. Kafka 开启事务后，为什么数据库仍可能重复扣款？

**Q：消费者处理 Kafka 消息，更新 MySQL 并提交消费位点。进程在数据库提交后、位点提交前崩溃，会发生什么？**

A：重启后消息可能再次投递；Kafka 内部的事务语义不能自动把外部 MySQL 更新纳入同一个原子提交。资金操作应以稳定业务流水号或消息业务键建立数据库唯一约束，在同一数据库事务中完成“去重记录 + 状态校验 + 业务更新”；重复消息返回既有结果，不能再次扣款。位点只在业务事务成功后推进，失败按错误类型重试或送死信并告警，避免无限重试；跨系统发送消息可用 outbox 加投递重试与对账。**验证**：在“数据库提交后、位点提交前”注入进程崩溃，重复消费多次，检查唯一流水、余额、订单状态与最终位点；同时测试去重记录写入后业务回滚。参考：[JavaGuide Kafka 面试题](https://github.com/Snailclimb/JavaGuide/blob/main/docs/high-performance/message-queue/kafka-questions-01.md)、[Kafka 设计文档](https://kafka.apache.org/28/design/design/)。

