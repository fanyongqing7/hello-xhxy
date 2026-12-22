### Spring Boot 自动装配原理

**Q：自动配置类的清单是怎么被加载的？**
A：`@EnableAutoConfiguration` → `@Import(AutoConfigurationImportSelector)` → `getAutoConfigurationEntry()` 调用 `ImportCandidates.load()`/`SpringFactoriesLoader` 读取类路径下所有 `META-INF/spring/org.springframework.boot.autoconfigure.AutoConfiguration.imports` 文件（Spring Boot 2.7 之前是 `META-INF/spring.factories` 中的 `EnableAutoConfiguration` 键，按 `@AutoConfigureOrder`/`@AutoConfigureBefore`/`@AutoConfigureAfter` 排序）→ 去重去环 → 逐个做条件评估，通过的才注册 BeanDefinition。
**追问：** 自动配置类之间的先后顺序如何保证依赖可用？
**追问解答：** 用 `@AutoConfigureAfter/Before` 或 `@AutoConfiguration(after=...)` 控制 Bean 定义评估顺序，Bean 创建依赖再通过构造器/方法参数显式声明。`@ConditionalOnBean` 应在用户 Bean 注册后评估，避免顺序误判。配置顺序不是运行时服务就绪保证，外部连接仍需健康检查。

**Q：条件装配是如何保证"按需生效"的？**
A：每个自动配置类都带 `@ConditionalOnClass` 判定相关类是否在类路径（starter 引入了才生效），方法级用 `@ConditionalOnMissingBean` 判定用户是否已自定义 Bean，`@ConditionalOnProperty` 做开关，`@ConditionalOnWebApplication` 区分 Web 类型。这样既避免了类路径缺失导致的 `NoClassDefFoundError`，又保证用户配置优先于默认配置。
**追问：** `@ConditionalOnClass` 在自动配置类上为什么会特殊处理（ASM 解析）？
**追问解答：** Spring Boot 读取注解元数据而不必加载被检查的类，即使第三方依赖不存在，也能安全判定自动配置不匹配；若直接在 `@Bean` 方法签名引用缺失类，类加载可能先失败。组合注解时常需用类名字符串形式，按官方文档的元数据处理规则设计。

**Q：如何排查"自动配置没生效"的问题？**
A：三种手段：①启动加 `--debug` 或设 `debug=true`，控制台打印 `CONDITIONS EVALUATION REPORT`，分 Positive/Negative matches，每个类都给出不匹配原因；②引入 Actuator 后访问 `/actuator/conditions`（或 `/autoconfig`）获取结构化报告；③直接打断点/日志跟踪 `AutoConfigurationImportSelector`。常见原因是缺依赖（`@ConditionalOnClass` 不满足）、已有同类 Bean（`@ConditionalOnMissingBean` 不满足）或配置项写错前缀。
**追问：** 想看某个 Bean 到底由哪个配置类注册，用什么手段最快？
**追问解答：** 先查看 Actuator beans/conditions 或启动的 Condition Evaluation Report，再查 BeanDefinition 的 resourceDescription、factoryBeanName、factoryMethodName；IDE 也可追踪 `@Bean`/扫描来源。不要只按 Bean 类名判断，因为代理、FactoryBean 和条件配置会改变实例来源。

**Q：如何排除或覆盖某个自动配置？**
A：排除：`@SpringBootApplication(exclude = DataSourceAutoConfiguration.class)`，或配置 `spring.autoconfigure.exclude=...`（适用于无法改注解的第三方场景）。覆盖：在 `@Configuration` 中自己定义同类型 Bean，`@ConditionalOnMissingBean` 会让默认配置退让；也可用 `@Primary` 指定优先者。注意排除后若其他自动配置依赖该 Bean，会连锁出现条件不满足。
**追问：** 自己定义同类型 Bean 覆盖一定安全吗？有什么坑？
**追问解答：** `@ConditionalOnMissingBean` 只在特定类型/名称条件下退让，用户 Bean 的泛型、qualifier 或注册时机可能不符合预期；多个同类型 Bean 还会造成注入歧义。先看自动配置条件报告和测试上下文中的实际 Bean 列表，避免靠开启 BeanDefinition 覆盖掩盖冲突。

