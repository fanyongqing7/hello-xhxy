### IoC 与 AOP

**Q：IoC 和 DI 是同一个概念吗？**
A：IoC 是设计思想——对象创建和依赖管理的控制权从代码转移到容器；DI 是实现 IoC 的手段——容器把依赖"注入"给对象。IoC 也可以靠依赖查找（如 `getBean`）实现，但 Spring 主推 DI。收益是解耦（面向接口编程）、可测试（可注入 Mock）、统一生命周期管理与配置外部化。
**追问：** 依赖查找和依赖注入各有什么优缺点？
**追问解答：** 依赖注入在构造时显式声明依赖，易测试、生命周期清楚；依赖查找通过容器按需获取，可处理动态选择或懒加载，但隐藏依赖并耦合容器。固定依赖优先构造器注入，动态多实现可注入 Map/Provider，避免在业务代码到处 `getBean()`。

**Q：ApplicationContext 的启动流程是怎样的？**
A：核心是 `AbstractApplicationContext.refresh()` 的十二步：`prepareRefresh` → `obtainFreshBeanFactory` → `prepareBeanFactory` → `postProcessBeanFactory` → `invokeBeanFactoryPostProcessors`（解析配置类、注册 BeanDefinition）→ `registerBeanPostProcessors` → `initMessageSource` → `initApplicationEventMulticaster` → `onRefresh`（Spring Boot 在此创建内嵌 Tomcat）→ `registerListeners` → `finishBeanFactoryInitialization`（实例化所有非懒加载单例）→ `finishRefresh`（发布刷新完成事件、启动 lifecycle 组件）。
**追问：** 内嵌容器为什么放在 onRefresh 而不是 refresh 之后？
**追问解答：** Spring Web 应用上下文在 refresh 生命周期内创建并准备 WebServer，使后续生命周期和事件能与容器状态协调；但实际启动监听时机还与 finishRefresh 等阶段协作。过早启动会让请求打到未初始化 Bean，过晚会让应用已宣告可用却无监听端口。以具体 Spring Boot 版本源码核对细节。

**Q：AOP 的核心术语有哪些？**
A：连接点 JoinPoint（可被拦截的方法执行点）、切点 Pointcut（匹配连接点的表达式，如 `execution(* com.x.service..*(..))`）、通知 Advice（`@Before`/`@AfterReturning`/`@AfterThrowing`/`@After`/`@Around`）、切面 Aspect（切点+通知）、织入 Weaving（把通知插入目标的过程）、目标对象与代理对象。`@Around` 最灵活，需接收 `ProceedingJoinPoint` 并显式 `proceed()`，忘记调用会导致目标方法不执行。
**追问：** `@Around` 中 `proceed()` 调用两次会发生什么？
**追问解答：** 通常会把目标方法及后续切面链执行两次，可能重复写库、发消息或扣款；返回值/异常还可能只反映其中一次。`proceed()` 是执行边界，不是单纯“取结果”函数。除非明确实现重试切面并保证幂等与事务语义，否则只调用一次，并在 finally 做清理。

**Q：JDK 动态代理和 CGLIB 代理怎么选？**
A：JDK 代理要求目标实现接口，生成实现同一接口的代理对象，因此在 Controller 中注入时必须按接口类型注入，否则会因类型不匹配或生成额外代理而踩坑；CGLIB 通过生成子类覆盖方法，无需接口但不能代理 final 类、final/private 方法。Spring Boot 默认 `spring.aop.proxy-target-class=true` 使用 CGLIB，事务方法为非 public 时同样失效。
**追问：** 为什么按实现类注入在有 JDK 代理时会报错？
**追问解答：** JDK 动态代理只实现接口，代理对象并不是原实现类的子类；若注入点声明为实现类，容器中可用代理无法赋值，可能报类型不匹配。按接口注入更稳；若必须按类注入可用类代理，但需注意 final/private 方法和类型暴露。

**Q：AOP 失效的常见原因？**
A：①同类内部方法自调用，绕过代理对象；②方法为 private/final/static，代理无法覆盖；③对象不是 Spring Bean（自己 new 出来的）；④切点表达式写错未匹配（可用 `@EnableAspectJAutoProxy(exposeProxy=true)` + `AopContext.currentProxy()` 处理自调用）；⑤被代理类未实现接口时注入类型错误；⑥final 类整体无法被 CGLIB 代理。排查顺序是先确认是否走代理（看类名是否含 `$$`）。
**追问：** 如何在运行时快速确认是否走了代理？
**追问解答：** 打印/检查 `AopUtils.isAopProxy(bean)`、代理类与目标类，确认从容器取出的对象类型，并在切面入口加可观测日志/测试断言。只看注解存在不够，自调用、非 public 方法或 Bean 未被容器管理都可能绕过代理。日志不要输出敏感参数。

**Q：AOP 的典型应用有哪些？**
A：声明式事务（`@Transactional`）、统一日志与链路埋点（打印入参、耗时至 MDC）、权限校验（自定义 `@RequiresPermission`）、缓存（`@Cacheable`）、分布式锁（注解 + SpEL 拼 key）、接口限流与幂等、审计记录。注意切面应保持轻量并避免在切面内做重 IO，多个切面共存时用 `@Order` 明确顺序（事务通常要在最内层或最外层按语义确定）。
**追问：** 多个切面的执行顺序由什么决定？
**追问解答：** Spring 可用 `@Order`/Ordered 控制切面优先级，数值小通常在进入时先执行、退出时后执行，形成嵌套；同优先级顺序不应依赖偶然扫描顺序。事务、异常、审计切面组合时要明确各自包裹范围，写测试验证实际前后顺序。

