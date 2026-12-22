### Spring 中的设计模式

**Q：Spring 中工厂模式体现在哪里？**
A：`BeanFactory`/`ApplicationContext` 是容器级工厂，用 `getBean` 屏蔽对象创建细节；`FactoryBean<T>` 是用户扩展点，`getObject()` 返回目标对象，`&name` 可取回工厂本身（如 `SqlSessionFactoryBean`、`ProxyFactoryBean`）；`ObjectFactory`/`Supplier` 用于延迟获取与解决循环依赖（三级缓存存的就是 `ObjectFactory`）。
**追问：** `FactoryBean` 和 `@Bean` 方法返回对象的场景如何区分？
**追问解答：** `@Bean` 是配置类中的工厂方法，适合直接声明少量对象及依赖；FactoryBean 把复杂创建过程封装为可复用 Bean，容器默认暴露其产品，`&name` 可取工厂本身。若只需构造一个普通对象，优先 `@Bean`；FactoryBean 还需正确声明产品类型与单例语义。

**Q：Spring 如何体现单例模式？**
A：容器内的单例 Bean 由 `DefaultSingletonBeanRegistry.singletonObjects`（`ConcurrentHashMap`）缓存，`getBean` 先查缓存再创建，保证一个 BeanName 一个实例。这与 GoF 单例不同：作用域由容器保证而非类自身静态字段，且可随时改成 `prototype`，更利于测试。真正的并发安全还要靠 Bean 自身无状态。
**追问：** 容器级单例和静态单例混用会有什么问题？
**追问解答：** Spring singleton 是每个 ApplicationContext 对某 Bean 名一份；静态单例是每个 ClassLoader 一份。多容器测试、热部署或不同配置时静态实例可能跨容器泄漏状态，容器无法管理其生命周期/代理。除真正无状态的进程级工具外，依赖统一交给容器管理。

**Q：Spring 的事务和 AOP 用了哪种设计模式？**
A：代理模式是核心：`JdkDynamicAopProxy`（`InvocationHandler`）与 `CglibAopProxy`（`MethodInterceptor`）在调用链上织入通知；事务在此基础上由 `TransactionInterceptor` 实现，包装为环绕通知。装饰器模式用于 `BeanWrapper`、`HttpServletRequestWrapper` 与缓存装饰；策略模式用于 `InstantiationStrategy`、`Resource` 加载、`PlatformTransactionManager` 的多实现。
**追问：** 事务的 `PlatformTransactionManager` 为什么设计成策略接口？
**追问解答：** 业务的 begin/commit/rollback 边界可一致表达，底层可接 JDBC、JPA 或其他事务资源；Spring 声明式事务代理依该接口选择实现。不同管理器的保存点、传播、超时和多资源能力不完全相同，换实现不等于自动拥有分布式原子事务。

**Q：模板方法和适配器在 Spring 里怎么体现？**
A：模板方法：`AbstractApplicationContext.refresh()`、`JdbcTemplate`、`RestTemplate`、`AbstractRoutingDataSource`、`TransactionTemplate` 都固定了骨架步骤，只把可变部分做成回调；适配器：Spring MVC 的 `HandlerAdapter` 把 `@Controller`、`HttpRequestHandler`、`Controller` 接口等不同处理器统一成 `handle()` 调用；观察者：`ApplicationEventPublisher` + `ApplicationListener`。
**追问：** 为什么 Spring MVC 需要 HandlerAdapter 而不是直接调用 Handler？
**追问解答：** Handler 可能是 `@RequestMapping` 方法、传统 Controller 或其他扩展类型；HandlerAdapter 把不同 Handler 的参数解析、调用与返回值处理统一给 DispatcherServlet。这样前端控制器无需知道每类处理器细节，新类型可加适配器。调用链还涉及拦截器、异常解析和消息转换。

