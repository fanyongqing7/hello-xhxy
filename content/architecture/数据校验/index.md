### 数据校验

**Q：为什么后端必须做数据校验？**
A：前端校验只是用户体验优化，请求可被任意工具构造（Postman、curl、脚本），因此所有进入系统的数据必须在服务端校验，这是安全底线。校验内容分三类：格式合法性（类型、长度、正则）、业务规则（唯一性、状态流转、余额充足）、安全约束（防注入、防越权、防超大 payload）。校验应集中在 Controller 层做基础校验，业务规则放 Service 层。
**追问：** 参数校验失败应该返回 400 还是 200 加业务码？
**追问解答：** 请求格式/字段校验失败属于客户端错误，通常返回 HTTP 400（语义校验也可约定 422）并附稳定业务错误码和字段说明。统一返回 200 会误导代理、监控、重试和客户端缓存；若遗留协议强制 200，应在文档明确并在观测层转换。

**Q：Bean Validation 怎么用？**
A：引入 `spring-boot-starter-validation`（Hibernate Validator 实现），在 DTO 字段加约束注解：`@NotNull`（非 null）、`@NotBlank`（字符串非空且去空格）、`@NotEmpty`（集合/字符串非空）、`@Size(min,max)`、`@Min/@Max`、`@Pattern(regexp)`、`@Email`、`@Positive`，Controller 参数加 `@Valid` 或类上加 `@Validated`。分组校验用 `groups` 区分新增与更新场景（新增 `@Null` id、更新 `@NotNull` id），嵌套对象需在字段上加 `@Valid` 才会级联校验。
**追问：** `@NotNull`/`@NotEmpty`/`@NotBlank` 分别适用于什么类型？
**追问解答：** `@NotNull` 只要求非 null，适用于任意引用类型；`@NotEmpty` 要求非 null 且集合/数组/字符串非空；`@NotBlank` 针对 CharSequence，要求去除空白意义后至少有非空白字符。数值范围、字符串长度还需配 `@Min/@Size`，校验组与嵌套对象需正确触发。

**Q：如何做统一校验异常处理与自定义校验？**
A：用 `@RestControllerAdvice` + `@ExceptionHandler(MethodArgumentNotValidException.class)` 捕获 `BindingResult`，把字段错误汇总成 `{code, message, errors:[{field, message}]}` 统一返回；`ConstraintViolationException` 处理 `@RequestParam` 上的校验。自定义校验：实现 `ConstraintValidator<MyAnno, String>` 并注册注解（`@Constraint(validatedBy = ...)`），如手机号、身份证、枚举值校验；复杂或跨字段校验用类级注解。
**追问：** 跨字段校验（如"开始时间早于结束时间"）怎么实现？
**追问解答：** 对 DTO 定义类级 Bean Validation 自定义约束，校验器同时读取 start/end，明确 null 由字段级约束处理，再返回字段级错误；简单内部代码也可在 service 边界显式校验。要统一时区、等号是否允许，以及更新接口只提交部分字段时如何取当前值。

