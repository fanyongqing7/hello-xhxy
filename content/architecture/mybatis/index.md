### MyBatis

**Q：MyBatis 和 JPA/Hibernate 有什么区别？**
A：MyBatis 是半自动映射，SQL 由开发者编写并写在 XML/注解中，只负责参数映射与结果映射，可控性高、便于优化慢 SQL，代价是样板代码多、SQL 与数据库方言耦合；Hibernate/JPA 是全自动 ORM，面向对象模型自动生成 SQL，开发快、可移植性好，但复杂查询性能难以精确控制、学习曲线陡。国内互联网业务多用 MyBatis/MyBatis-Plus，领域模型复杂的系统倾向 JPA。
**追问：** MyBatis 中如何兼顾 SQL 复用与动态条件？
**追问解答：** 把稳定列清单/公共过滤用 `<sql>` 片段复用，动态条件用 `<where>`、`<if>`、`<trim>` 控制空格和 AND，值参数一律 `#{}` 绑定；复杂查询不要过度拼成难读的万能 XML。按真实 SQL 和执行计划做测试，防空条件变全表更新/删除。

**Q：#{} 和 ${} 有什么区别？**
A：`#{}` 是预编译占位符，生成 `?` 并由 `PreparedStatement` 绑定参数，能防止 SQL 注入且可复用执行计划；`${}` 是字符串直接拼接，存在注入风险，仅在动态表名、动态排序字段（`ORDER BY ${column}`）等 SQL 结构本身需要变化的场景使用，且必须用白名单校验取值。永远不要把用户输入直接放进 `${}`。
**追问：** 动态排序字段用 `${}` 时怎么做安全校验？
**追问解答：** `${}` 是直接文本替换，不能把用户输入原样放入 ORDER BY；把外部排序 key 映射到服务端硬编码的列名白名单，方向只允许 ASC/DESC 两值。值条件仍用 `#{}`。拒绝未知字段并记录安全审计，避免注入和任意表达式导致慢查询。

**Q：MyBatis 的一级缓存和二级缓存有什么区别？**
A：一级缓存是 `SqlSession` 级别，默认开启且无法关闭，同一 SqlSession 内相同 `statement + 参数` 会命中缓存；执行 update/insert/delete 或 commit 后自动清空。二级缓存是 `namespace` 级别，需在映射文件声明 `<cache/>` 或在接口加 `@CacheNamespace`，跨 SqlSession 共享，默认用 `PerpetualCache`，多表关联时容易脏读，且与事务提交时机强相关，生产上通常关闭（`mybatis.configuration.cache-enabled=false`）改用 Redis。
**追问：** 一级缓存在 Spring 集成环境下为什么常常"看起来没用"？
**追问解答：** MyBatis 一级缓存属于 SqlSession；在没有事务时，Spring 的 SqlSessionTemplate 往往每次 Mapper 调用获取/关闭会话，无法跨调用复用。事务内同一会话且相同语句/参数才可能命中；更新会清缓存，还受 localCacheScope 配置影响。不要依赖它替代业务缓存。

**Q：Mapper 接口没有实现类，为什么能直接注入使用？**
A：启动时 `MapperScannerConfigurer`（或 `@MapperScan`）扫描接口并注册 `MapperFactoryBean`，该工厂用 JDK 动态代理生成实现类，代理的 `InvocationHandler` 是 `MapperProxy`：它根据"接口全限定名 + 方法名"定位到 `MappedStatement`，再委托 `SqlSession` 执行。所以接口方法与 XML 的 `namespace`、`id` 必须对应，否则报 `Invalid bound statement`。
**追问：** 报 `Invalid bound statement (not found)` 通常排查哪几处？
**追问解答：** 核对 Mapper 接口全限定名与 XML namespace、方法名与 SQL id、mapper-locations 是否扫描到资源、XML 是否打进 jar、注解/XML 重复或大小写差异。再看多数据源 SqlSessionFactory 是否加载了对应 XML；仅检查 SQL 语法无法解决绑定缺失。

**Q：MyBatis 的四大对象和插件机制是怎样的？**
A：四大核心对象：`Executor`（执行器，负责缓存与事务，`SimpleExecutor`/`ReuseExecutor`/`BatchExecutor`）、`StatementHandler`（语句处理，含 `ParameterHandler` 与 `ResultSetHandler`）。插件实现 `Interceptor`，用 `@Intercepts`/`@Signature` 声明拦截点，`Plugin.wrap()` 用动态代理包裹目标对象，多个插件形成责任链，代理顺序与配置顺序相反。分页插件 PageHelper 正是拦截 `Executor.query` 改写 SQL 并统计总数。
**追问：** 多个插件同时拦截同一方法，执行顺序是怎样的？
**追问解答：** MyBatis InterceptorChain 按注册顺序逐层 `plugin` 包装目标，后包装的代理通常在调用入口最外层，返回时反向退出；具体还受插件配置/框架整合顺序影响。若顺序影响分页、SQL 改写或审计，显式配置并用集成测试记录进入/退出顺序。

**Q：动态 SQL 和关联映射怎么用？**
A：动态 SQL 标签：`<if test="...">` 条件拼接、`<where>` 自动去除开头 AND/OR、`<set>` 处理更新尾部逗号、`<trim>` 自定义前后缀、`<choose>/<when>/<otherwise>` 分支、`<foreach>` 拼 `IN` 集合与批量插入。关联映射用 `<resultMap>` + `<association>`（一对一，`javaType`）与 `<collection>`（一对多，`ofType`），一次 join 映射可避免 N+1，需注意 `<id>` 标签以正确去重。
**追问：** 一对多 join 查询时结果行数膨胀如何正确映射？
**追问解答：** 父表一行对应多个子行，JOIN 结果中父列重复；MyBatis resultMap 应给父/子分别配置 `<id>`，用 `<collection>` 去重归并，避免创建重复父对象。分页若直接对 JOIN 结果 LIMIT 会截断某父的子集合，需先分页父 ID，再批量查子或分步查询。

**Q：N+1 问题在 MyBatis 中如何产生与解决？**
A：当查询主表后按每行再去查关联表（延迟加载或嵌套 select），会形成 1 + N 次查询。解法：用 join + `<collection>` 一次查出、批量查询（`IN` + 内存分组，避免 `foreach` 过大拆批）、开启 `lazyLoadingEnabled` 并按需触发、或用 `fetchType="eager"` 在必要时立即加载。判断标准是看 SQL 日志条数与结果行数是否成正比。
**追问：** 开启延迟加载后为什么有时仍然触发全量查询？
**追问解答：** `toString`、序列化、日志输出、equals/hashCode 或调试器访问代理属性可触发 lazy load；配置如 aggressiveLazyLoading 也可能使一次属性访问加载全部延迟属性。跨事务/会话访问还可能失败。记录 SQL、检查触发方法与序列化路径，避免将 ORM 对象直接返回接口。

**Q：MyBatis 分页与 Spring 集成的关键点？**
A：物理分页（`LIMIT`/`ROWNUM`）由数据库执行，效率高；逻辑分页（`RowBounds`）把全部结果取回内存再截取，数据量大时是灾难，禁止在线上使用。PageHelper 通过拦截器把分页参数写入 ThreadLocal，在 `Executor.query` 时改写 SQL 并另发一条 count 查询，用完必须清理 ThreadLocal。`SqlSessionTemplate` 是线程安全的，内部通过 `SqlSessionInterceptor` 为每次调用获取事务绑定的 SqlSession。
**追问：** PageHelper 的 ThreadLocal 没清理会有什么后果？
**追问解答：** 分页参数可能留在复用的业务线程里，下一条无关 SQL 被错误加 LIMIT/COUNT，造成缺数据或性能异常。PageHelper 正常拦截流程会清理，但若 `startPage` 后没执行查询或异常路径绕过，应在受控边界 finally 清理；测试同线程连续执行分页与非分页查询。

