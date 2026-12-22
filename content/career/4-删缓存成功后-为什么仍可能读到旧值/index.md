### 4. 删缓存成功后，为什么仍可能读到旧值？

**Q：业务采用“更新数据库后删除 Redis 缓存”，却偶发读到旧数据。请给出一个并发时序与验证办法。**

A：时序示例：读请求 R 缓存未命中，先从数据库读出旧值；写请求 W 提交新值并删除缓存；R 随后把旧值回填，旧值会持续到 TTL 或下一次失效。另一个故障是数据库已提交但删缓存失败。先明确允许陈旧时间和出错损失，再按需选版本号校验回填、变更事件重试/对账、关键读绕过缓存等方案；异步 binlog 失效和延迟双删均有延迟或失败窗口，不能宣称强一致。**验证**：用屏障精确控制 R/W 的执行顺序并注入 Redis 超时，断言缓存最终收敛时间与关键读结果；记录版本号、缓存命中、删除失败和修复次数。参考：[JavaGuide 缓存读写策略](https://github.com/Snailclimb/JavaGuide/blob/main/docs/database/redis/3-commonly-used-cache-read-and-write-strategies.md)、[JavaGuide Redis 问题](https://github.com/Snailclimb/JavaGuide/blob/main/docs/database/redis/redis-questions-02.md)。

