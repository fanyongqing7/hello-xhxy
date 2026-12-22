## 九、开发工具与面试准备

### Maven 核心概念

**Q：Maven 的坐标（GAV）与依赖调解规则是什么？出现版本冲突怎么定位和强制统一？**
A：Maven 用 `groupId:artifactId:version` 唯一定位构件（`packaging` 决定打包类型，`classifier` 区分同版本的不同产物）。传递依赖的版本冲突按两条规则调解：**路径最近者优先**（依赖树深度最小）；深度相同时，**在 POM 中先声明者优先**。所以"就近原则"优先于"声明顺序"。定位用 `mvn dependency:tree -Dverbose`（会打印 omitted 的冲突边），统一版本用 `<dependencyManagement>` 显式声明，或对不需要的分支加 `<exclusions>` 剪掉。
**追问：** 如果冲突的两条路径深度相同，仅靠调解规则拿不到想要的版本，你会用哪三种手段中的哪一种？
**追问解答：** 若指 Maven 依赖冲突，最近路径深度相同时声明顺序会影响胜出版本；若想明确可控，优先在当前项目的 dependencyManagement 锁定目标版本，必要时在直接依赖上显式声明并对另一引入路径 exclusions。修改后看 `mvn dependency:tree` 的实际解析，不能只看 POM 文本。

**Q：`scope` 有哪几种，`compile`、`provided`、`runtime`、`test` 的区别是什么？**
A：`scope` 决定依赖参与哪几个 classpath（编译、测试、运行）以及是否向下传递。`compile`（默认）三态都参与且传递；`provided` 编译与测试可用、运行时由容器提供（如 `servlet-api`），**不传递**；`runtime` 编译期不可见、测试与运行可用（如 JDBC 驱动）；`test` 仅测试期可用、不传递；`system` 要写死 `systemPath`，可移植性差、官方不推荐。scope 写错最典型的后果是本地能跑、打包后 `ClassNotFoundException` 或 `NoClassDefFoundError`。

**Q：Maven 的三套生命周期是怎么执行的？`mvn package` 到底跑了什么？**
A：Maven 有 `clean`、`default`（build）、`site` 三条**相互独立**的生命周期。执行某条生命周期里的某个 phase 时，会**先按顺序执行该 phase 之前的全部 phase**。default 的关键顺序是 `validate → compile → test → package → verify → install → deploy`。因此 `mvn package` 实际会先跑 `validate`、`compile`、`test`，再打包；测试不想跑要显式 `-DskipTests`（编译测试代码）或 `-Dmaven.test.skip=true`（连编译都跳过）。插件 goal 通过 `<executions>` 绑定到 phase 才会被触发。

**Q：私有仓库/镜像的查找顺序是什么，`mirrorOf` 配错会怎样？**
A：查找顺序是本地仓库 `~/.m2/repository` → `settings.xml` 里配置的 mirror/私服 → 远程仓库（默认中央仓库）。私服（Nexus/Artifactory）的作用是缓存中央仓库、托管内部构件、代理多个远程仓库、支持离线构建与审计。`<mirrorOf>*</mirrorOf>` 会**劫持所有仓库请求**（包括你在 POM 里自建的内部仓库），一旦私服不代理上游就会大面积拉取失败；正确的做法是 `<mirrorOf>*</mirrorOf>` 配一个能代理全部的私服，或精确列出 `central` 而不是 `*`。`-U` 强制刷新快照/元数据，`-o` 走离线。

**Q：多模块里"聚合"和"继承"是一回事吗？**
A：不是。`<modules>` 是**聚合**关系，父 POM 执行 `mvn install` 时按模块间依赖顺序统一构建；`<parent>` 是**继承**关系，子模块复用父 POM 的 `properties`、`dependencyManagement`、`pluginManagement` 和插件配置。二者可以只有其一：父 POM 只列 `modules` 不写 `packaging=pom` 用于继承就无法被引用（继承要求父 POM 的 `packaging` 为 `pom`）。实践套路是父 POM 用 `dependencyManagement` 声明版本，子模块只写 `groupId` + `artifactId`，从根上避免多模块版本漂移。

**Q：`dependencyManagement` 和 `dependencies` 的区别，为什么它能解决多模块版本统一？**
A：`<dependencies>` 会**真正引入**依赖并参与构建；`<dependencyManagement>` 只声明版本、scope、exclusions 的"默认值"，**本身不引入任何 jar**，子模块或当前 POM 再次引用时可省略 `version`。它是多模块版本中心化的标准手段。注意它**不是强制覆盖**：对传递依赖的版本仍受依赖调解规则影响，想让 `dependencyManagement` 生效，该依赖必须在当前 POM 的直接依赖里被引用（或被显式添加）。

**Q：Maven 怎么保证构建可复现？为什么要把 `mvnw` 提交到仓库？**
A：可复现依赖三件事同时固定：**Maven 版本、JDK 版本、依赖版本**。`mvnw` + `.mvn/wrapper/maven-wrapper.properties` 把 Maven 版本固化进仓库，避免"换台机器、换个人构建结果不同"（CI 与本地一致）。依赖层用 `dependencyManagement` 统一版本、用 `dependency:tree` 核对，必要时锁定全部传递依赖版本。`SNAPSHOT` 依赖会随时间变化，会直接破坏可复现性，所以正式发布不应依赖 SNAPSHOT。
**追问：** 只锁了 `dependencyManagement` 的一级版本，为什么传递依赖仍可能悄悄升级？
**追问解答：** BOM/管理项只约束被管理坐标；未覆盖的传递依赖仍按最近路径/声明顺序和上游 POM 解析，插件依赖还可能有独立管理。检查完整 dependency tree、有效 POM 与锁定/依赖收敛规则，在升级评审中关注二级及更深依赖，不要自动批量升级。

