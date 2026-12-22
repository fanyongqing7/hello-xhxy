### Spring Boot 可执行 Jar

**Q：Spring Boot 可执行 Jar 的内部结构是怎样的？**
A：标准 Jar 无法嵌套依赖，Spring Boot 用自己的布局解决：根目录 `META-INF/MANIFEST.MF`（指定 `Main-Class: org.springframework.boot.loader.launch.JarLauncher`、`Start-Class` 业务主类、`Spring-Boot-Version`），`BOOT-INF/classes/` 放业务类与配置，`BOOT-INF/lib/` 放全部依赖 Jar，`org/springframework/boot/loader/` 放启动器类。由 `spring-boot-maven-plugin` 的 `repackage` 目标生成。
**追问：** `Start-Class` 和 `Main-Class` 为什么要分开？
**追问解答：** 可执行 Spring Boot Jar 的 manifest 中 Main-Class 指向 Boot Loader，它负责建立嵌套 jar 类加载器；Start-Class 指向业务应用入口，随后由 Loader 调用。若直接把业务 main 写成 Main-Class，标准类加载路径未必能读取嵌套依赖。具体 Loader 类名随 Boot 版本变化。

**Q：JarLauncher 是如何加载嵌套依赖的？**
A：`java -jar` 只启动 `JarLauncher`，它创建 `LaunchedURLClassLoader`，把 `BOOT-INF/classes/` 与 `BOOT-INF/lib/*.jar` 映射为可加载的 URL（Spring Boot 3.2 起改为 `org.springframework.boot.loader.launch` 包下的新实现），再用它加载并反射调用 `Start-Class` 的 `main` 方法，同时把 `java.class.path` 补上，从而使嵌套 Jar 中的类可被解析。这突破了 JVM 原生只认平坦类路径的限制。
**追问：** 为什么把依赖解压平铺的 uber-jar 方式反而不推荐？
**追问解答：** 解压合并可能覆盖同名资源、`META-INF/services`、签名文件与多版本 jar 内容，破坏依赖边界，也让许可证/版本追踪困难。嵌套依赖保留原 jar 结构，便于分层缓存；某些平台确需 shade/relocate 时要显式合并资源并做运行验证。

**Q：fat jar 与 war 部署怎么选？如何优化镜像体积？**
A：可执行 Jar + 内嵌容器是云原生默认选择：交付单文件、启动即用、与容器镜像天然契合；war 部署适合必须复用外部容器或多应用共享容器的传统环境。镜像优化用分层 Jar（Spring Boot 3.3+ 的 `layered` 模式或旧插件的 `layers` 配置），把 `dependencies`/`spring-boot-loader`/`snapshot-dependencies`/`application` 分成独立层，依赖层稳定可缓存，代码变更只重建最后一层。也可用 `-Dloader.path` 外置依赖或用 Buildpacks 构建。
**追问：** 分层 Jar 在 CI 中能带来多少构建时间收益，取决于什么？
**追问解答：** 收益主要来自容器镜像层缓存：应用代码常变而依赖层不变时，只重建/推送较小的应用层；若依赖频繁变、CI 无远端层缓存或构建本身主要耗编译时间，收益有限。比较冷/热构建、镜像传输量和部署拉取时间，不应承诺固定百分比。

