### Class 文件结构（class-file-structure）

**Q：Class 文件的整体结构是怎样的？**
A：按 `ClassFile` 定义，依次为：`u4 magic`（魔数，值固定为 `0xCAFEBABE`）、`u2 minor_version`、`u2 major_version`、`u2 constant_pool_count`、`cp_info constant_pool[constant_pool_count-1]`、`u2 access_flags`、`u2 this_class`、`u2 super_class`、`u2 interfaces_count` + `interfaces[]`、`u2 fields_count` + `field_info fields[]`、`u2 methods_count` + `method_info methods[]`、`u2 attributes_count` + `attribute_info attributes[]`。字段表和方法表都用「计数 + 表数组」的方式描述，属性表承载 `Code`、`ConstantValue` 等扩展信息，可用 IDEA 的 `jclasslib` 插件或 `javap -v` 直观查看。
**追问：** 属性表为什么设计成可扩展的？
**追问解答：** class 文件的字段、方法和类可携带不同 attribute，格式用名称索引和长度编码；不认识某些可忽略属性的工具可按长度跳过，便于增加注解、调试信息、模块等新能力。并非任何未知属性都能安全忽略：某些属性会影响验证或运行语义，具体取决于 class 文件规范与消费者。

**Q：Class 文件的版本号有什么规则？**
A：魔数占 4 字节，紧接着的 4 个字节是版本号——**第 5、6 字节是次版本号，第 7、8 字节是主版本号**。Java 每发布一个大版本（如 Java 8、Java 9）主版本号加 1。兼容性规则是：**高版本 JVM 可以执行低版本编译器生成的 Class 文件，低版本 JVM 不能执行高版本编译器生成的 Class 文件**，所以开发 JDK 版本和生产环境 JDK 版本应保持一致，否则会出现 `UnsupportedClassVersionError`。用 `javap -v` 可快速查看版本号。
**追问：** `UnsupportedClassVersionError` 说明了什么？
**追问解答：** 运行时读取到的 class 文件主版本高于该 JVM 支持的版本，典型为用较新 JDK 编译、用较旧 JRE 运行。先用 `javap -verbose` 或构建配置核对 major version、release/target 和实际启动 JDK；不要只修改 target 而忽略依赖也可能带有更高版本 class。

**Q：常量池的结构和内容是什么？为什么计数器从 1 开始？**
A：常量池由 `constant_pool_count` 加 `cp_info constant_pool[constant_pool_count-1]` 描述，**常量池计数器从 1 开始计数，第 0 项被空出来**，因为索引值 0 有特殊含义——代表「不引用任何一个常量池项」。内容主要有两大类：**字面量**（文本字符串、声明为 final 的常量值等）和**符号引用**（类和接口的全限定名、字段的名称与描述符、方法的名称与描述符三类）。常量池结束后的两个字节是**访问标志**，用于识别类或接口层次的信息：是类还是接口、是否 `public`/`abstract`、若是类是否声明为 `final` 等。
**追问：** 常量池里的符号引用在什么时候变成直接引用？
**追问解答：** 在链接的解析阶段，JVM 可将类、字段、方法等符号引用解析为运行时可直接定位的引用；JVM 规范允许在首次实际使用前延迟解析，具体时机不统一。解析可能触发加载及访问检查，失败表现为 NoClassDefFoundError、NoSuchMethodError 等链接错误。

