### Spring Boot 源码

**Q：SpringApplication.run 的主流程是什么？**
A：构造 `SpringApplication`：`deduceFromClasspath()` 推断 Web 类型（SERVLET/REACTIVE/NONE）、加载 `ApplicationContextInitializer` 与 `ApplicationListener`（从 `spring.factories`）。`run()`：启动 `StopWatch` → 发布 `ApplicationStartingEvent` → `prepareEnvironment`（加载配置文件、绑定 profiles）→ 打印 Banner → `createApplicationContext`（按 Web 类型选 `AnnotationConfigServletWebServerApplicationContext` 等）→ `prepareContext`（注册 Bean、执行 Initializer、发布 `ApplicationPreparedEvent`）→ `refreshContext`（触发 `refresh()`）→ `afterRefresh` → 停止计时并发布 `ApplicationStartedEvent`/`ApplicationReadyEvent` → 调用 `ApplicationRunner`/`CommandLineRunner`。
**追问：** `ApplicationRunner` 和 `CommandLineRunner` 的差别是什么？
**追问解答：** 两者都在 SpringApplication 启动后运行；CommandLineRunner 接收原始 `String... args`，ApplicationRunner 接收解析后的 `ApplicationArguments`，便于取 option/non-option 参数。都可能阻塞应用就绪，耗时初始化应考虑异步/就绪门槛，多个 Runner 用 Ordered 明确顺序。

**Q：内嵌 Tomcat 是什么时候启动的？**
A：在 `refresh()` 的 `onRefresh()` 阶段：`ServletWebServerApplicationContext.onRefresh()` → `createWebServer()` → 从容器取 `ServletWebServerFactory`（`TomcatServletWebServerFactory`）→ `getWebServer()` 中创建并配置 `Tomcat` 实例、设置 Connector 端口、把 `DispatcherServlet` 等注册为 Servlet → `webServer.start()` 完成端口绑定。所以端口占用异常发生在 Spring 容器刷新过程中，而非容器启动之后。
**追问：** 如何在容器启动前动态修改端口？
**追问解答：** 在 Spring Boot 初始化 WebServer 前修改 Environment 属性，例如通过启动参数/环境变量设 `server.port`，或使用早期 EnvironmentPostProcessor；需保证优先级高于默认配置。容器创建后再改配置不会自动重绑端口。测试随机端口可用 `server.port=0` 并从运行时环境读取实际端口。

**Q：Spring Boot 的事件体系有哪些关键节点？**
A：按发生顺序：`ApplicationStartingEvent`（Environment 就绪前）→ `ApplicationEnvironmentPreparedEvent`（可改 Environment，配置中心常用）→ `ApplicationContextInitializedEvent` → `ApplicationPreparedEvent` → `ContextRefreshedEvent`（容器刷新完成）→ `ApplicationStartedEvent` → `ApplicationReadyEvent`（可对外服务，做预热）→ `ApplicationFailedEvent`。自定义监听器可用 `@EventListener` 或 `spring.factories` 注册（后者才能收到早期事件）。
**追问：** 想监听早期事件为什么不能只用 `@EventListener`？
**追问解答：** 某些 SpringApplication 早期事件在 ApplicationContext 创建或 Bean 扫描完成前已发布，此时 `@EventListener` Bean 尚不存在。可通过 SpringApplication.addListeners、spring.factories/对应注册机制或环境处理器预先注册监听器；具体事件时序随 Boot 版本变化。

**Q：配置类解析的入口是什么？**
A：`ConfigurationClassPostProcessor`（一个 `BeanDefinitionRegistryPostProcessor`）在 `invokeBeanFactoryPostProcessors` 阶段执行，用 `ConfigurationClassParser` 解析 `@Configuration`/`@Component`/`@Import`/`@ImportResource`/`@Bean`/`@PropertySource` 等，递归处理 `@ComponentScan` 与 `@Import`（`ImportSelector`/`ImportBeanDefinitionRegistrar`），再由 `ConfigurationClassBeanDefinitionReader` 把解析结果注册成 BeanDefinition。这是所有注解驱动配置的总入口。
**追问：** 为什么配置类解析必须早于普通 Bean 实例化？
**追问解答：** 配置解析会发现 `@Bean`、组件扫描、导入和条件配置，形成完整 BeanDefinition 集合；若普通 Bean 先实例化，可能找不到依赖或条件判断不完整。Spring refresh 通过 BeanFactoryPostProcessor 等阶段先扩展定义，再创建非懒加载单例。

