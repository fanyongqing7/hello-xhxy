### 类加载器与双亲委派（classloader）

**Q：类加载器是什么？JDK 8 的层级是怎样的？**
A：类加载器是负责加载类的对象，`ClassLoader` 是抽象类；给定类的二进制名称，它尝试定位或生成构成类定义的数据（典型策略是把名称转成文件名再从文件系统读 class 文件）。主要作用是**动态加载字节码到 JVM，在内存中生成代表该类的 `Class` 对象**（字节码可来自编译、工具动态生成或网络下载），此外还能加载文本、图片、配置文件等资源。JDK 8 中三个重要加载器：**BootstrapClassLoader**（启动类加载器，虚拟机内置，Java API 中通常表示为 `null`，没有父加载器，主要加载 `rt.jar` 等核心类库及 `-Xbootclasspath` 路径）、**ExtensionClassLoader**（扩展类加载器，加载 `%JRE_HOME%/lib/ext` 目录及 `java.ext.dirs` 指定路径）、**AppClassLoader**（应用程序类加载器，加载当前应用 classpath 下的 jar 和类）。JDK 9 引入模块系统后不再使用 `rt.jar` 和扩展目录，扩展类加载器由**平台类加载器**取代。
**追问：** `getParent()` 返回 null 意味着什么？
**追问解答：** 只说明该 ClassLoader 对象没有 Java 层可见的父加载器；在 HotSpot 中引导类加载器通常由 JVM 本地实现，常以 null 表示。不能据此断言类无需加载器或一定由 bootstrap 加载，也不能把 parent=null 与系统类加载器等同。类的定义加载器应看 `Class.getClassLoader()`。

**Q：数组类的类加载器是什么？**
A：数组类**不是由 `ClassLoader` 创建的**（数组类没有对应的二进制字节流），而是 JVM 在需要时自动创建。其 `Class.getClassLoader()` 的行为是：**引用类型数组的类加载器与它的组件类型（元素类型）一致**；如果元素类型是基本类型，那么该数组类**没有类加载器，返回 `null`**。另外每个非数组类或接口都记录定义它的 `ClassLoader`（`Class` 内部的 `classLoader` 字段），这一点是理解「同一个类被不同加载器加载后不相等」的基础。
**追问：** `int[].class.getClassLoader()` 返回什么？
**追问解答：** 数组类由 JVM 创建，其加载器通常与元素类型的定义加载器一致；`int` 是原始类型，不由普通类加载器定义，因此 `int[].class.getClassLoader()` 返回 null。若元素是用户类，数组类一般报告该用户类的加载器；数组维度增加不改变这个原则。

**Q：双亲委派模型的流程是怎样的？**
A：逻辑集中在 `ClassLoader.loadClass(String, boolean)`：先 `findLoadedClass(name)` 检查是否已加载；若为 null 且 `parent != null` 就调用 `c = parent.loadClass(name, false)` 委托父加载器；父加载器无法完成时（抛 `ClassNotFoundException`），才调用 `findClass(name)` 自己查找（默认实现抛异常，因此自定义加载器通常重写 `findClass`）。一句话：**加载请求先逐级向上委派到启动类加载器，父加载器无法完成时才由子加载器自己尝试**。虚拟机内置的 bootstrap class loader 没有父加载器，但可以作为其他 `ClassLoader` 实例的父加载器。
**追问：** 重写 `findClass` 和重写 `loadClass` 有什么区别？
**追问解答：** 默认 loadClass 负责已加载检查和双亲委派，找不到时调用 findClass；自定义类加载器一般只重写 findClass 读取字节并 defineClass，保留标准委派。重写 loadClass 可改变委派顺序，需处理并发加载锁、父加载器、包密封与安全边界，容易出现重复定义或类型分裂。

**Q：双亲委派模型有什么好处？只靠它能保证核心类安全吗？**
A：好处是：父加载器优先有助于让同一委派链中的代码**复用父加载器已经定义的类型**，避免重复加载，并**降低应用代码冒充平台 API 的风险**；JVM 区分运行时类型的依据是**类的二进制名称 + 定义它的类加载器**，所以委派顺序直接决定了同名类由谁定义。但它**并不能阻止相互独立的类加载器分别定义同名类**，而且并非所有核心/平台 API 都由启动类加载器加载——JDK 9 以后平台类加载器也负责定义平台类。真正的安全底线在 `ClassLoader#preDefineClass`：定义阶段会校验类名，**任何以 `java.` 开头的类名都会被拒绝（`SecurityException`）**，因此即使绕过双亲委派也无法伪造核心类。
**追问：** 为什么「同一个 class 文件被两个加载器加载」得到的 Class 不相等？
**追问解答：** JVM 中类的运行时身份由二进制类名和定义它的 ClassLoader 共同决定；两个加载器各自 defineClass 会形成两个类型，哪怕字节完全一样。它们的静态字段也各有一份，强制转换可能抛 ClassCastException。若两者最终都委派给同一个父加载器定义，则是同一个 Class。

**Q：哪些机制打破了双亲委派模型？Tomcat 是怎么做类隔离的？**
A：打破方式的关键是**重写 `loadClass()`**（想保持双亲委派则只需重写 `findClass()`）：重写后可改变流程，例如委派父类之前先自己尝试加载，或在父类返回后再从其他地方加载。典型三例：① **SPI/线程上下文类加载器**——`java.sql.Driver` 等接口由核心库（JDK 8 的 BootstrapClassLoader，JDK 9+ 的 PlatformClassLoader）加载，而 MySQL 驱动实现由应用类加载器加载，父加载器无法委派给子加载器，于是通过线程上下文类加载器反向委派；② **Tomcat WebAppClassLoader**——为了优先加载 Web 应用目录下的类、实现应用间隔离，自定义加载器打破委派，现代 Tomcat 默认层次是 `Bootstrap → System → Common → WebappX`：`Common` 的搜索位置由 `catalina.properties` 中 `common.loader` 配置（默认含 `$CATALINA_BASE/lib`、`$CATALINA_HOME/lib`），每个 `WebappX` 负责本应用的 `/WEB-INF/classes` 与 `/WEB-INF/lib/*.jar`，`Server`/`Shared` 默认未定义、仅在配置 `server.loader`/`shared.loader` 后才出现，每个 Web 应用创建独立的 `WebAppClassLoader` 并把启动线程的上下文类加载器设为它，由此实现应用间类隔离；③ **OSGi/热部署**——用自定义加载器实现模块级隔离与动态替换。
**追问：** 为什么 SPI 必须依赖线程上下文类加载器？
**追问解答：** “必须”过强。标准 SPI 的服务接口常由父加载器加载，实现类却在应用子加载器中；父加载器按委派关系看不到子加载器，因此 ServiceLoader 默认可借用线程上下文类加载器发现实现。也可显式传入加载器；TCCL 配错会找不到实现或跨部署保留旧加载器引用。

