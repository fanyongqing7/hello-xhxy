### 7. Redis 锁过期后，旧持锁者还能写吗？

**Q：线程 A 拿到 Redis 锁后暂停超过 TTL；线程 B 获得新锁并完成写入；A 恢复后继续写。如何保证资源不被旧持锁者覆盖？**

A：“解锁时校验 owner”只能防止 A 删除 B 的锁，阻止不了 A 对数据库或外部系统的迟到写入。若同一资源必须严格排他，给每次有效锁授予单调递增的 **fencing token**，让被保护资源只接受比已处理 token 更新的写入；资源端不支持 token 时，需要把并发控制下沉到数据库条件更新/版本号或业务状态机，并承认 Redis 锁只能降低冲突，不能单独给出强排他保证。**验证**：注入长时间暂停、锁过期、续期失败和网络分区，确认迟到的 A 写入被拒绝且 B 的结果保留。参考：[JavaGuide 分布式锁](https://github.com/Snailclimb/JavaGuide/blob/main/docs/distributed-system/distributed-lock.md)、[Redis 官方分布式锁文档](https://redis.io/docs/latest/develop/clients/patterns/distributed-locks/)。

