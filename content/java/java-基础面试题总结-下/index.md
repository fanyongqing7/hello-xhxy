### Java 基础面试题总结（下）

#### 异常体系与使用

**Q：`Exception` 和 `Error` 有什么区别？**
A：所有异常的祖先是 `java.lang.Throwable`，它有两个重要子类：`Exception` 是程序本身可以处理、可通过 `catch` 捕获的异常，又分为 Checked 与 Unchecked 两类；`Error` 是程序无法处理的错误，不建议用 `catch` 捕获，例如 `VirtualMachineError`、`OutOfMemoryError`、`NoClassDefFoundError`，发生时 JVM 一般会选择终止线程。
**追问：** `ClassNotFoundException` 和 `NoClassDefFoundError` 分别出现在什么场景？
**追问解答：** 前者通常由显式按类名加载（如 `Class.forName`）时找不到目标类而抛出的受检异常；后者常出现在编译时存在的类在运行时缺失，或类初始化失败后再次使用时 JVM 无法完成该类定义。两者都可能与依赖和类加载器有关，但排查路径不同：先看异常链和缺失类名，再检查运行时 classpath、模块边界、版本冲突及首次初始化失败的原始异常。

**Q：`ClassNotFoundException` 和 `NoClassDefFoundError` 有什么区别？**
A：`ClassNotFoundException` 属于 Exception，发生在使用反射等动态加载方式时找不到类，是可预期的、可以捕获处理；`NoClassDefFoundError` 属于 Error，表示 JVM 或类加载器尝试加载类定义时找不到该定义，除了运行时缺少 JAR，还可能由类初始化失败后再次使用该类等情况触发。它通常会终止当前线程，但不等于整个 JVM 必然无法继续运行。
**追问：** 静态代码块抛异常导致类初始化失败，后续访问该类会得到什么？
**追问解答：** 首次主动使用该类时，静态初始化失败通常会表现为 `ExceptionInInitializerError`（若直接抛出的是 `Error`，传播形式另有细节）；JVM 将该类标记为初始化失败。之后由同一类加载器再次主动使用时通常抛 `NoClassDefFoundError: Could not initialize class ...`。因此线上看到后者要追溯进程中更早的初始化异常，不能只按“jar 包缺失”处理；另一个类加载器加载的同名类有独立的初始化状态。

**Q：Checked Exception 和 Unchecked Exception 有什么区别？你更倾向用哪种？**
A：Checked Exception（受检查异常）必须被 `catch` 或 `throws` 处理，否则编译不过；除 `RuntimeException` 及其子类外的 `Exception` 及子类都属于受检查异常，常见的有 IO 相关异常、`ClassNotFoundException`、`SQLException`。Unchecked Exception（不受检查异常）不处理也能通过编译，`RuntimeException` 及其子类（如 `NullPointerException`、`IllegalArgumentException`、`NumberFormatException`、`ArrayIndexOutOfBoundsException`、`ClassCastException`、`ArithmeticException`）以及 `Error` 及其子类都属于此类。实践中默认用 Unchecked Exception，只在"异常是业务逻辑的一部分、调用方必须处理"时才用 Checked Exception（如余额不足需要提示用户充值），而把 `NullPointerException` 这类看作代码 Bug，应让它暴露而不是用 `try-catch` 掩盖。
**追问：** 为什么 Scala、Kotlin 等语言倾向取消受检查异常？
**追问解答：** 受检查异常能迫使调用链显式处理或声明失败，但在回调、函数式组合与高层 API 中，异常类型层层传递会增加签名噪声，开发者也可能用空 `catch` 敷衍编译器。取消编译期强制不代表错误可忽略：仍需在接口文档中说明失败语义，并在合适边界转换、记录或恢复。选择应按可恢复性和调用者能力，而非把所有失败一律包装成运行时异常。

**Q：`Throwable` 有哪些常用方法？**
A：`getMessage()` 返回异常发生时的详细信息；`toString()` 返回异常的简要描述；`getLocalizedMessage()` 返回本地化信息，子类覆盖它才能生成本地化描述，否则结果与 `getMessage()` 相同；`printStackTrace()` 把封装的异常信息打印到控制台（生产环境应改用日志框架输出）。
**追问：** 为什么生产代码里不推荐直接 `printStackTrace()`？
**追问解答：** 它直接写到标准错误流，缺少请求 ID、业务键和结构化字段，日志系统可能无法统一采集、限流或脱敏；在高并发错误下还可能产生海量噪声。应在真正处理异常的边界用项目日志设施记录异常对象和必要上下文，保留完整因果链，但不要记录 token、密码等敏感参数。重复层层打印同一异常也会淹没首次故障位置。

**Q：`try-catch-finally` 的执行顺序是什么？为什么不要在 `finally` 里写 `return`？**
A：`try` 捕获异常，其后可接零个或多个 `catch`，没有 `catch` 时则必须跟一个 `finally`；`finally` 无论是否捕获或处理异常都会执行，且当 `try`/`catch` 中遇到 `return` 时，`finally` 会在方法返回之前执行。不要在 `finally` 里 `return`：`try` 里的 `return` 返回值会先被暂存在一个本地变量中，当执行到 `finally` 的 `return` 时该本地变量被覆盖，于是 `try` 中的 `return` 被忽略，方法最终返回 `finally` 的值，这会吞掉异常和返回值，非常危险。
**追问：** `try` 中 `return` 一个对象引用、`finally` 中修改该对象字段，返回值会变吗？
**追问解答：** `return` 表达式先求值并暂存引用，然后执行 `finally`；若 `finally` 修改的是该引用指向对象的字段，调用者拿到同一个对象，通常能看到修改后的字段。若 `finally` 仅把局部变量重新指向另一个对象，已暂存的返回引用不会随之改变。若 `finally` 自己抛异常或 `return`，又会覆盖原本的返回或异常，这也是避免在 `finally` 中改变控制流的原因。

**Q：`finally` 中的代码一定会执行吗？**
A：不一定。如果 `finally` 之前虚拟机被终止运行（例如 `System.exit()`），`finally` 就不会执行；如果 JVM 进程被强制终止，例如调用 `Runtime.halt()`、操作系统直接结束进程或机器掉电，`finally` 也可能来不及执行。普通的未捕获异常即使最终导致当前线程结束，在线程结束前仍会按语言规则执行 `finally`。
**追问：** 守护线程里的 `finally` 在 JVM 退出时为什么可能不执行？
**追问解答：** JVM 在只剩守护线程时可以退出，不保证等待守护线程完成栈展开，因此它的 `finally`、资源关闭与缓冲区刷新都不能作为可靠收尾机制。`finally` 也无法处理进程被强杀等情况。需要可靠完成的任务应由非守护线程承担，并在关闭钩子或显式生命周期里停止接单、等待有界时间、持久化未完成工作；外部资源还应有超时与恢复机制。

**Q：`try-with-resources` 相比 `try-catch-finally` 有什么优势？**
A：适用范围是任何实现了 `java.lang.AutoCloseable` 或 `java.io.Closeable` 的对象；执行顺序上，任何 `catch` 或 `finally` 块都在声明的资源关闭之后才运行，多个资源用分号分隔声明、按声明的逆序关闭。《Effective Java》明确指出：面对必须关闭的资源应优先使用 `try-with-resources` 而不是 `try-finally`，因为代码更简短清晰、产生的异常信息更有用（能保留被抑制异常），而 `try-finally` 手动关闭时极易丢失原始异常。
**追问：** 资源关闭抛出的异常与 `try` 块抛出的异常同时出现时，谁被保留、谁成为 suppressed？
**追问解答：** 在 `try-with-resources` 中，`try` 主体先抛出的异常保留为主异常，自动关闭资源时抛出的异常附加到它的 `getSuppressed()` 列表；这避免关闭失败掩盖最初的业务失败。多个资源按声明的逆序关闭，每个关闭失败都可能成为 suppressed。日志排查时既看主异常也看 suppressed；若只有关闭失败，则关闭异常本身会传播。

**Q：使用异常有哪些需要注意的地方？**
A：不要把异常定义为静态变量，否则会导致异常栈信息错乱，每次抛出都应手动 `new` 一个异常对象；抛出的异常信息一定要有意义；应抛出更具体的异常，例如字符串转数字失败抛 `NumberFormatException` 而不是其父类 `IllegalArgumentException`；避免重复记录日志——如果捕获处已经记录了异常类型、错误信息和堆栈，再次抛出时就不应重复记录，否则日志膨胀且会掩盖问题的真实原因。
**追问：** `catch (Exception e)` 一把抓会带来什么问题？
**追问解答：** 它容易把可恢复的业务失败、编程错误和依赖故障混成一种处理策略，造成错误响应码、错误重试或异常被吞掉；在事务方法中吞异常还可能让事务意外提交。边界层可以集中捕获并转换为稳定 API 错误，但内部应捕获可明确处理的异常类型，保留 cause 和上下文，未知异常继续向上抛。特别注意不要把 `InterruptedException` 处理后丢失中断信号。

#### 注解

**Q：什么是注解？注解的解析方式有哪几种？**
A：注解（`Annotation`）是 Java 5 引入的特性，可看作一种特殊的注释，用于修饰类、方法或变量，提供信息供程序在编译期或运行期使用；它本质是一个继承了 `Annotation` 的特殊接口。JDK 内置了 `@Override`、`@Deprecated` 等，也可以自定义。解析方式主要有两种：编译期直接扫描（编译器扫描并处理，如 `@Override` 会被用来校验是否真的重写了父类方法）和运行期通过反射处理（Spring 的 `@Value`、`@Component` 等框架注解都是这样生效的）。
**追问：** 自定义注解的 `@Retention` 取 `SOURCE`、`CLASS`、`RUNTIME` 分别意味着什么？
**追问解答：** `SOURCE` 只在源码阶段可见，编译后不写入 class，适合编译器/静态检查；`CLASS` 写入 class 文件但运行时反射默认不可见，适合字节码工具；`RUNTIME` 写入 class 并允许反射读取，Spring 等运行时框架常需要它。保留策略只决定存活阶段，不决定注解能标在哪里，那由 `@Target` 控制；还需注意框架也可能直接读取 class 字节码而非使用反射。

#### I/O 与语法糖

**Q：Java IO 流分为哪几类？为什么最小单位是字节却还要区分字符流？**
A：IO 流按方向分为输入流与输出流，按数据处理方式分为字节流与字符流；40 多个 IO 类都派生于 `InputStream`/`Reader`（输入，前为字节后为字符）和 `OutputStream`/`Writer`（输出）四个抽象基类。区分字符流的原因有二：字符流是 JVM 把字节转换得到的、过程比较耗时；而在不知道编码类型时直接用字节流处理文本很容易出现乱码，字符流把编码转换这件事收敛到了 JVM 一侧。
**追问：** `InputStreamReader`/`OutputStreamWriter` 在字节流与字符流之间扮演什么角色？
**追问解答：** 它们是字符编码的桥梁：`InputStreamReader` 按指定 `Charset` 把字节解码成字符，`OutputStreamWriter` 把字符编码成字节。若依赖平台默认编码，同一文件在不同机器可能乱码或损坏；应在协议/文件边界明确 UTF-8 等编码，并考虑 BOM、非法字节处理与分块读取时多字节字符跨缓冲区的情况。它们不负责业务消息分帧，网络读取仍要处理长度或分隔符。

**Q：什么是语法糖？Java 中的语法糖由谁"解糖"？**
A：语法糖是编程语言为方便开发设计的特殊语法，对语言功能没有影响，只是让代码更简洁易读，例如 `for-each` 的原理就是普通 for 循环加迭代器。JVM 并不能识别语法糖，语法糖必须在编译阶段被"解糖"（desugar）转换成 JVM 认识的基本语法，这也说明真正支持语法糖的是 Java 编译器而不是 JVM——`com.sun.tools.javac.main.JavaCompiler#compile()` 中就有调用 `desugar()` 的步骤。Java 常见语法糖包括泛型、自动拆装箱、变长参数、枚举、内部类、增强 for 循环、try-with-resources、Lambda 表达式等。
**追问：** 泛型擦除是不是"解糖"的一种表现？擦除后 `List<String>` 变成了什么？
**追问解答：** 泛型主要在编译期进行类型检查；擦除后 `List<String>` 与 `List<Integer>` 的运行时原始类同为 `List`，类型参数不参与创建不同的运行时类。编译器会在必要处插入强制类型转换和桥方法，同时在 class 的 `Signature` 等元数据中保留部分泛型声明供反射读取。因此“擦除”不等于所有泛型信息完全消失，也不意味着可绕过编译器后绝对安全。

