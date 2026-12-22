### 2. 堆没有打满，进程为什么仍被杀？

**Q：容器内 Java 进程 RSS 持续上升，`-Xmx` 固定且堆使用稳定，最后容器 OOMKilled。你会怎样验证原因？**

A：先确认容器内存限制、RSS、进程退出原因与堆使用趋势，避免把“容器被杀”直接说成 Java 堆 OOM。非堆内存包括线程栈、元空间、代码缓存、DirectBuffer、JNI/本地库分配，以及映射文件等；`-Xmx` 只限制堆。按时间线对齐线程数、类加载数、直接缓冲区池、GC、NMT（若已开启）和容器指标；必要时在测试环境复现分配增长。堆 dump 适合查堆对象，无法单独证明本地内存分配方。**处置**取决于证据：线程泄漏就收敛线程池与生命周期，直接缓冲区泄漏要检查释放路径；留足容器内存给堆外与本地开销。**验证**：相同负载下观察 RSS 与各内存分项是否稳定，并验证故障场景下容器不会再次触顶。参考：[JavaGuide 内存区域](https://github.com/Snailclimb/JavaGuide/blob/main/docs/java/jvm/memory-area.md)、[JVM 规范的堆与栈定义](https://docs.oracle.com/javase/specs/jvms/se21/html/jvms-2.html)。

