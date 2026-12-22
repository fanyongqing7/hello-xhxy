### Maven 最佳实践

**Q：POM 该继承 `spring-boot-starter-parent` 还是用 `dependencyManagement` 导入 BOM？**
A：继承 parent 会一次性获得依赖版本管理、`spring-boot-maven-plugin` 的 repackage 配置、资源过滤与 `application.yml` 的占位符替换等默认行为，最省事。若项目已有自己的企业父 POM（Maven 只允许单继承），就用 `<dependencyManagement><scope>import</scope>` 导入 `spring-boot-dependencies` BOM，同样统一版本，代价是要自己声明插件和资源过滤。**只能单继承**是这个选择的核心约束。

**Q：为什么要在 POM 里显式声明插件版本？**
A：Maven 3 对未指定版本的插件会给出警告并使用一个按 Maven 版本固定的默认版本，一旦升级 Maven 或构建机版本不同，插件行为就可能变化——`maven-compiler-plugin`、`maven-jar-plugin`、`maven-surefire-plugin` 尤其敏感（如 JDK 8 编译目标、测试并发策略）。实践：在父 POM 的 `pluginManagement` 里统一声明核心插件版本，子模块只引用 `groupId` + `artifactId`。

**Q：`maven-compiler-plugin` 与 `source/target` 有哪些坑？**
A：`<source>/<target>` 只影响语法与字节码版本，**不会**阻止链接到新版 JDK 的 API（例如用 JDK 17 编译 `target=8` 仍可能调用 JDK 17 新增方法，运行在 JDK 8 上就 `NoSuchMethodError`）。严格做法是配 `<release>8</release>`（JDK 9+ 支持，同时约束语法、字节码和 API），或者真的用 JDK 8 编译。多 JDK 环境应在 `~/.m2/toolchains.xml` 或构建脚本里显式指定 `JAVA_HOME`。

**Q：什么时候该用 `optional` 和 `exclusions`？**
A：`<optional>true</optional>` 表示"我需要这个依赖，但使用者不自动获得它"，适用于框架对某类功能的适配（如 Redisson 对 Netty 的强绑定会让使用方自己决定版本）。`<exclusions>` 用于剪掉传递依赖里的冲突项或体积项，典型如排除 `commons-logging` 以配合 `jcl-over-slf4j` 统一日志、排除旧版 `jackson` 以对齐 BOM 版本。两者都是**收敛依赖面**的手段，但排除前必须确认被排除方没有真正用到的类。

**Q：构建速度怎么优化？**
A：按收益排序：`-T 1C` 开启多线程构建（模块无环时最有效）；用私服或本地仓库镜像避免每次走外网；配置 `maven-build-cache`/增量编译，或直接跳到目标模块（`-pl module -am`）；把经常变更的测试拆到 profile、非必要不跑；`-o` 离线构建。镜像构建（`-DskipTests` 只跳过执行，测试代码仍编译）与测试分层也要区分清楚，否则会误判时间去哪了。

**Q：怎么处理"本地能构建、流水线失败"的差异？**
A：三类常见原因：**依赖**（本地仓库有脏缓存、私服缺构件、SNAPSHOT 时间差）→ 用 `-U`、`dependency:tree` 对比；**环境**（JDK 版本、时区/locale、行尾符、环境变量）→ 用 wrapper + toolchains 固定，配置 `file.encoding`、`project.build.sourceEncoding`；**顺序**（本地残留 `target`、聚合模块构建顺序）→ 流水线每次 `mvn clean`。排查时先在 CI 上执行 `mvn -X` 或至少 `-e`，拿到真实报错再动手。

