### Spring 核心知识

**Q：Spring 解决了什么问题，核心是什么？**
A：核心是 IoC（控制反转）与 AOP（面向切面）。IoC 把对象创建与依赖装配交给容器，用 DI 注入依赖，实现解耦与可测试性；AOP 把日志、事务、权限、缓存等横切关注点从业务代码中抽离，通过代理在方法前后织入。在此之上还有声明式事务、MVC、数据访问抽象和完整生态，是 Java 后端事实标准。
**追问：** 没有 Spring 时这些问题通常怎么解决？
**追问解答：** 若指对象创建、依赖管理、事务与横切逻辑，可手动工厂/构造器注入、显式事务边界、装饰器/过滤器与配置装配；这些机制并非 Spring 独有。Spring 的价值在统一生命周期、依赖解析、声明式集成与生态，但也增加容器隐式行为，仍需理解底层边界。

**Q：Bean 的完整生命周期是什么？**
A：①实例化（构造器）→②属性填充（依赖注入）→③Aware 回调（BeanNameAware/BeanFactoryAware/ApplicationContextAware）→④`BeanPostProcessor.postProcessBeforeInitialization`→⑤初始化（`@PostConstruct` → `InitializingBean.afterPropertiesSet()` → `init-method`）→⑥`postProcessAfterInitialization`（AOP 代理通常在此生成）→⑦使用→⑧销毁（`@PreDestroy` → `DisposableBean.destroy()` → `destroy-method`）。面试高频是把 AOP 代理生成时机答错。
**追问：** 为什么 AOP 代理在 postProcessAfterInitialization 生成更合理？
**追问解答：** 目标 Bean 属性注入和初始化回调完成后，再包装代理，拦截器能面对可用对象；若过早代理，依赖未就绪或初始化顺序易混乱。Spring 实际还可能在循环依赖中提前暴露代理引用，需保证最终注入与对外实例一致；不能把所有代理创建都简化为唯一一个阶段。

**Q：Bean 有哪些作用域？**
A：`singleton`（默认，容器内单实例）、`prototype`（每次 getBean 新建，容器不负责销毁）、Web 环境下的 `request`、`session`、`application`、`websocket`。单例 Bean 必须无状态才能保证线程安全，有状态就不要放实例字段，改用方法局部变量、`ThreadLocal` 或把 Bean 声明为 prototype。
**追问：** 单例 Bean 中注入 prototype Bean 为什么每次拿到的是同一个？
**追问解答：** 依赖注入在创建单例时执行一次，注入的 prototype 实例之后被该单例字段长期持有，不会每次方法调用自动重建。若需每次获取新实例，用 ObjectProvider、Provider 或方法注入；prototype 的销毁回调也通常由调用方管理。

**Q：Spring 如何解决循环依赖？**
A：用三级缓存：`singletonObjects`（成品）、`earlySingletonObjects`（半成品）、`singletonFactories`（ObjectFactory）。A 实例化后先把工厂放入三级缓存，填充属性遇到 B、B 再依赖 A 时提前拿到 A 的早期引用（必要时生成代理），从而打破循环。构造器循环依赖无法解决（对象还没实例化），只能抛 `BeanCurrentlyInCreationException` 或改字段注入。
**追问：** 为什么要第三级缓存，二级缓存不够吗？
**追问解答：** Spring 经典三级缓存中，三级保存 ObjectFactory，可在循环依赖提前暴露对象时调用 getEarlyBeanReference，把 AOP 代理而非原始对象提供给其他 Bean；二级缓存保存已创建的早期引用，避免重复生成。若无代理需求两级思想也可工作。构造器循环依赖仍无法靠提前暴露未构造对象解决。

**Q：@Autowired 和 @Resource 有什么区别？**
A：`@Autowired` 是 Spring 注解，默认按类型注入，多个同类型候选时需 `@Qualifier` 指定 Bean 名或配合 `@Primary`；`@Resource` 是 JSR-250 标准注解，默认按名称注入，找不到名称再退回类型匹配。字段注入不推荐用于必需依赖，因为它掩盖了依赖过多的问题且不利于单元测试，优先构造器注入（Spring 官方推荐，可配合 `@RequiredArgsConstructor`）。
**追问：** 构造器注入和字段注入对循环依赖的影响有何不同？
**追问解答：** 构造器注入要求先得到完整依赖才能构造对象，A↔B 无法创建任何一方，Spring 通常报循环依赖；字段/setter 注入可先实例化再注入，单例在特定配置下可提前暴露引用。能解不代表设计合理，优先拆职责、引入中介或延迟依赖，而非依赖容器缓存。

**Q：BeanFactory 和 ApplicationContext 的区别？**
A：`BeanFactory` 是最基础的容器接口，懒加载，getBean 时才实例化，功能最小；`ApplicationContext` 继承它并扩展了国际化、事件发布、资源加载、AOP 自动代理等企业能力，启动时预实例化单例 Bean（`refresh()` 中 `finishBeanFactoryInitialization`），因此启动即可发现配置错误。`FactoryBean` 则是用户自定义创建 Bean 逻辑的工厂 Bean，`&beanName` 取工厂本身。
**追问：** `&xxx` 前缀在 getBean 时代表什么？
**追问解答：** 若 xxx 是 FactoryBean 的 Bean 名，`getBean("xxx")` 默认返回它创建的产品对象，`getBean("&xxx")` 返回 FactoryBean 工厂实例本身。前缀只影响容器查找，不是 Bean 名里真实存了 `&`；普通 Bean 使用该前缀通常不适用。

**Q：Spring 提供了哪些扩展点？**
A：容器级：`BeanFactoryPostProcessor`（修改 BeanDefinition，如 `PropertySourcesPlaceholderConfigurer`）、`BeanDefinitionRegistryPostProcessor`（动态注册 Bean，Mapper 扫描靠它）。Bean 级：`BeanPostProcessor`（包装/代理每个 Bean，AOP 的根基）。应用级：`ApplicationListener`/`@EventListener`、`ApplicationContextInitializer`、`ImportSelector`/`ImportBeanDefinitionRegistrar`、`SmartInitializingSingleton`。Spring Boot 自动配置正是建立在 `ImportSelector` + 条件注解之上。
**追问：** 自定义 BeanPostProcessor 时最容易踩的坑是什么？
**追问解答：** 它在容器早期创建，自己及依赖的 Bean 可能过早实例化，错过部分其他后处理器/AOP，导致代理缺失；还可能在 postProcessBefore/After 中返回 null 或错误替换对象。应尽量减少其依赖，明确顺序、线程安全与幂等性，并在上下文启动测试中验证目标 Bean。

**Q：Spring 事务失效的常见场景有哪些？**
A：①方法非 public（CGLIB 也无法代理 private）；②同类内部自调用（不走代理对象，可用 `AopContext.currentProxy()` 或注入自身）；③异常被 catch 未抛出；④抛出受检异常但未配 `rollbackFor = Exception.class`（默认只回滚 RuntimeException 和 Error）；⑤方法非 Spring 管理；⑥多线程内调用事务方法（事务绑定 ThreadLocal）；⑦数据库引擎不支持事务（MyISAM）；⑧传播行为设置不当。
**追问：** 自调用失效除了注入自身还有哪些更优雅的解法？
**追问解答：** 把需事务/异步/AOP 的方法提取到独立 Bean，由容器代理跨 Bean 调用；或用编程式 TransactionTemplate 显式划分边界。AspectJ 编织可拦截自调用但引入工具/运行复杂度。`AopContext.currentProxy()` 耦合框架且需暴露代理，通常不是首选。

