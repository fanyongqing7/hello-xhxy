### Spring 常用注解

**Q：@Component、@Service、@Repository、@Controller 有什么区别？**
A：四者本质都是 `@Component` 的派生注解，都会被组件扫描注册为 Bean，区别在语义分层与附加能力：`@Repository` 额外提供 `PersistenceExceptionTranslationPostProcessor` 的异常转换（把厂商异常转成 Spring 的 `DataAccessException`）；`@Controller` 标识 Web 层，配合 `@ResponseBody` 组成 `@RestController`；`@Service` 仅表达业务层语义。分层使用是为了可读性与切面定位。
**追问：** 自定义注解能否也具备相同效果？
**追问解答：** 若承接 Spring 组合注解，可用元注解把已有注解组合到自定义注解上，框架解析时可识别；但具体效果取决于目标注解的 `@Target`、`@Retention(RUNTIME)`、属性别名和扫描机制。仅创建同名自定义注解不会自动获得 `@Transactional`/`@Component` 的行为，应写上下文测试。

**Q：依赖注入相关注解怎么选？**
A：`@Autowired`（按类型，`required=false` 可空）、`@Qualifier("beanName")`（按名消歧）、`@Primary`（候选中的默认优先）、`@Resource`（JSR-250，按名优先）、`@Value("${key:default}")`（注入配置，支持 SpEL）。集合注入可一次拿到同类型全部实现：`Map<String, Handler>` 的 key 是 Bean 名，`List<Handler>` 按 `@Order` 排序。推荐构造器注入 + `@Qualifier`。
**追问：** `@Value` 与 `@ConfigurationProperties` 分别适合什么场景？
**追问解答：** `@Value` 适合少量独立属性或表达式注入；`@ConfigurationProperties` 适合一组有层级的配置，支持类型转换、校验、元数据和集中管理。无论哪种都需处理缺失/非法值；敏感配置不要打印，动态刷新语义还要看具体配置体系。

**Q：Web 层常用注解有哪些？**
A：`@RestController` = `@Controller` + `@ResponseBody`；`@RequestMapping` 及派生 `@GetMapping`/`@PostMapping`；参数绑定：`@PathVariable`（路径变量）、`@RequestParam`（查询参数）、`@RequestBody`（JSON 反序列化）、`@RequestHeader`、`@CookieValue`、`@ModelAttribute`（表单）；校验用 `@Valid`/`@Validated`；异常统一处理用 `@RestControllerAdvice` + `@ExceptionHandler`；跨域用 `@CrossOrigin` 或全局 `WebMvcConfigurer`。
**追问：** `@RequestBody` 与 `@RequestParam` 能同时用于一个方法吗？
**追问解答：** 可以用于不同参数，例如 JSON body 放业务对象、query 参数放分页或过滤选项；前提是内容类型、HTTP 方法与框架消息转换器匹配。不能把同一请求体无约束地读多次，也不要把 GET body 当跨代理可靠契约；参数校验和冲突优先级应在 API 文档明确。

**Q：@Configuration 和 @Bean 的工作机制？**
A：`@Configuration` 类由 CGLIB 增强（`proxyBeanMethods=true`，默认），保证类内部直接调用 `@Bean` 方法也返回容器中的同一个单例，而不是新对象；设为 `false` 可关闭增强提升启动性能，但此时内部调用会创建新实例。`@Bean` 适合注册第三方类，`@Component` 适合自己的类；`@Import` 可导入配置类、`ImportSelector` 或 `ImportBeanDefinitionRegistrar` 实现动态注册。
**追问：** `@Configuration(proxyBeanMethods=false)` 下内部调 `@Bean` 方法会有什么后果？
**追问解答：** 配置类不再用 CGLIB 代理拦截方法调用，内部直接调用另一个 `@Bean` 方法会执行普通 Java 方法，可能新建不受容器管理的对象，而不是返回已有单例。应通过方法参数注入所需 Bean，或在确需互相调用时保留代理；该选项适合独立 `@Bean` 方法。

