### Spring Boot 知识

**Q：Spring Boot 和 Spring 的关系是什么？**
A：Spring Boot 不是替代 Spring，而是对 Spring 的自动化封装。它提供三件事：起步依赖（starter 聚合坐标，解决版本冲突）、自动配置（按类路径条件装配 Bean，约定优于配置）、内嵌容器（Tomcat/Jetty/Undertow 直接打可执行 Jar，无需外部容器部署）。再加 Actuator 提供健康检查与指标，极大降低工程脚手架成本。
**追问：** 起步依赖中如何控制传递依赖的版本？
**追问解答：** 用 Spring Boot BOM/dependency management 锁定兼容版本，必要时在 build 文件显式覆盖单个依赖并解释原因；排查依赖树和冲突版本。Starter 应声明最小必要依赖，不随意升级整个 BOM；安全修复需验证自动配置和运行时二进制兼容。

**Q：Spring Boot 自动装配的原理是什么？**
A：`@SpringBootApplication` 由 `@SpringBootConfiguration` + `@ComponentScan` + `@EnableAutoConfiguration` 组成；`@EnableAutoConfiguration` 通过 `@Import(AutoConfigurationImportSelector.class)` 导入配置类清单。清单来源：Spring Boot 2.7 之前读 `META-INF/spring.factories` 的 `EnableAutoConfiguration` 键；2.7 起改为 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports`（3.x 只认新格式）。导入后由 `@Conditional*` 系列注解过滤，只装配生效的部分。
**追问：** 自动配置类为什么必须能被条件注解控制？
**追问解答：** Starter 可能出现在多种应用中，若无条件创建 Bean，会因缺少第三方类/配置而启动失败，或覆盖用户自定义实现。用 `@ConditionalOnClass`、`@ConditionalOnMissingBean`、属性条件等按环境激活，并在用户自定义时退让；条件应有可诊断的匹配报告。

**Q：条件注解有哪些常用类型？**
A：`@ConditionalOnClass`/`@ConditionalOnMissingClass`（类路径判断）、`@ConditionalOnBean`/`@ConditionalOnMissingBean`（容器内是否已有 Bean）、`@ConditionalOnProperty`（配置开关）、`@ConditionalOnWebApplication`（Web 类型）、`@ConditionalOnResource`、`@ConditionalOnExpression`（SpEL 表达式）。`@ConditionalOnMissingBean` 是"用户配置优先"的实现机制，也是自定义 Starter 必须加的保护。
**追问：** 为什么自动配置类通常要求 `@ConditionalOnClass` 而不是 `@ConditionalOnBean` 打头？
**追问解答：** 类路径条件可在解析配置元数据阶段安全判断第三方类型是否存在，避免加载缺失类；Bean 条件依赖已注册 Bean 定义，过早判断可能受配置顺序影响。实际可在类级先判 Class、方法级再判 Bean/属性；条件排序需按自动配置依赖显式声明。

**Q：配置文件的加载优先级？**
A：优先级由高到低大致为：命令行参数（`--server.port=8081`）> `SPRING_APPLICATION_JSON` > ServletConfig/ServletContext 参数 > JNDI > Java 系统属性 `-D` > 操作系统环境变量 > `application-{profile}.properties/yml`（jar 外部优先于 jar 内部）> `application.properties/yml` > `@PropertySource` > 默认属性。同名配置后者被前者覆盖，`@ConfigurationProperties` 比零散 `@Value` 更适合批量绑定且支持松散绑定与校验。
**追问：** 为什么生产环境推荐环境变量而非打包在 jar 内？
**追问解答：** 配置外置让同一构建产物部署不同环境、轮换凭证而无需重打包，减少敏感配置进入源码/制品风险。环境变量也可能被进程/平台日志暴露，机密值更适合 Secret 管理与访问控制。仍需配置校验、默认值边界和变更审计。

**Q：自定义 Starter 需要哪些步骤？**
A：①建 `xxx-spring-boot-starter` 模块，引入 `spring-boot-autoconfigure` 与 `spring-boot-configuration-processor`；②写 `XxxAutoConfiguration` 配置类，用 `@ConfigurationProperties(prefix="xxx")` 绑定参数，用 `@ConditionalOnMissingBean` 给默认实现；③在 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 中登记全类名；④在 `spring-boot-starter` 的 pom 中聚合对方模块。命名上 starter 只管依赖聚合，autoconfigure 才放代码。
**追问：** 如何验证 Starter 的自动配置真的生效了？
**追问解答：** 用最小测试应用引入 Starter，在有/无目标依赖或属性、用户自定义 Bean 等场景启动 ApplicationContext，断言 Bean 类型与条件退让；看 Condition Evaluation Report 解释匹配原因。再跑一条真实功能集成路径，避免“Bean 存在但连接/序列化行为不对”。

**Q：Spring Boot 如何做到优雅停机？**
A：设置 `server.shutdown=graceful` 与 `spring.lifecycle.timeout-per-shutdown-phase=30s`，收到 SIGTERM 后内嵌容器先停止接收新请求，等待在途请求完成再销毁上下文；配合 K8s 的 `preStop` 钩子与 `terminationGracePeriodSeconds` 才能避免滚动发布时的 502。异步线程池要设 `setWaitForTasksToCompleteOnShutdown(true)`，定时任务要等在途任务结束。
**追问：** 为什么只加 preStop 不加 graceful 仍可能丢请求？
**追问解答：** preStop 只是容器终止前运行 hook；若应用一收到 SIGTERM 就立即停止，或 hook 时间不足以让负载均衡摘流和在途请求完成，仍会中断请求。需同时配置 readiness 摘流、服务器 graceful shutdown、terminationGracePeriodSeconds 与客户端重试幂等，并按最长请求耗时验证。

**Q：Spring Boot 2 和 3 有哪些关键差异？**
A：Spring Boot 3 要求 Java 17 起步（Java 21 亦支持）、Spring Framework 6、把 `javax.*` 全面迁移到 `jakarta.*`（Servlet、Validation、Persistence 均需换包名）、引入 AOT 编译与 GraalVM Native Image 支持、可观测性从 Micrometer + Sleuth 转向 Micrometer Observation + Micrometer Tracing、并调整了不少自动配置的开关默认值。升级最大工作量通常来自 jakarta 包名替换和第三方依赖适配。
**追问：** AOT 与 JIT 在启动时间和峰值吞吐上的取舍是什么？
**追问解答：** AOT/原生镜像预先编译通常启动更快、初始内存更低，适合冷启动；JIT 可根据运行时热点与实际负载持续优化，峰值吞吐可能更高。结果受框架、GC、反射配置和工作负载影响，需用冷启动、RSS、p99、吞吐和构建时间一起比较，不能只看启动毫秒数。

