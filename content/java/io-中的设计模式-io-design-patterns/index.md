### IO 中的设计模式（io-design-patterns）

**Q：装饰器模式在 IO 中怎么体现？为什么不用继承？**
A：装饰器模式**在不改变原有对象的情况下拓展其功能**，通过**组合替代继承**，在继承关系复杂的场景（IO 的类层次就是典型）更实用。字节流中 `FilterInputStream`（输入）和 `FilterOutputStream`（输出）是装饰器核心，分别用于增强 `InputStream`/`OutputStream` 子类：`BufferedInputStream`、`DataInputStream` 都是 `FilterInputStream` 的子类，`BufferedOutputStream`、`DataOutputStream` 都是 `FilterOutputStream` 的子类。典型用法 `new BufferedInputStream(new FileInputStream("input.txt"))`——`BufferedInputStream` 构造函数接收一个 `InputStream`，即被装饰对象。不用继承（如直接造 `BufferedFileInputStream`）的原因是：功能组合会爆炸（缓冲 + 数据转换 + 字符编码等组合），而装饰器可以在运行时按需叠加、任意组合。
**追问：** 装饰器和代理模式的区别是什么？
**追问解答：** 两者都可包装相同接口，区别主要在意图：装饰器按层叠方式增强已有对象能力，如 BufferedInputStream 加缓冲；代理控制对对象的访问或生命周期，如远程代理、权限代理。实现形态可能相同，不能仅靠是否持有委托对象区分；关注对象创建、调用转发与新增行为的责任。

**Q：适配器模式在 IO 中怎么体现？**
A：适配器模式主要用于**接口互不兼容的类之间的协调工作**，其中被适配对象称为 Adaptee，作用于它的对象称为 Adapter；分对象适配器（组合）和类适配器（继承）两种。IO 中字节流与字符流接口不同，能协调工作靠的就是**对象适配器**：**`InputStreamReader` 和 `OutputStreamWriter` 是两个适配器，也是字节流与字符流之间的桥梁**。`InputStreamReader` 内部使用 `StreamDecoder`（流解码器）对字节解码，把字节流转换成字符流；`OutputStreamWriter` 用 `StreamEncoder` 编码，把字符流转换成字节流。`InputStream`/`OutputStream` 的子类是 Adaptee。典型组合：`new BufferedReader(new InputStreamReader(new FileInputStream(fileName), "UTF-8"))`——`InputStreamReader` 做适配、`BufferedReader` 再做装饰增强。
**追问：** 为什么 `InputStreamReader` 构建时要显式指定编码？
**追问解答：** 不指定会使用 JVM 默认 charset，部署机器、启动参数或 JDK 版本变化可能让相同字节解码成不同文本。明确 UTF-8 或协议规定编码可使读取可复现；还要为错误字节序列选择报告或替换策略，并处理 BOM 等文件格式细节。只指定读取编码而写入编码不同仍会乱码。

**Q：工厂模式和观察者模式在 NIO 中怎么体现？**
A：**工厂模式**在 NIO 中大量使用：`Files.newInputStream(...)` 用于创建 `InputStream`（静态工厂）、`Paths.get(...)` 创建 `Path`（静态工厂）、`sun.nio` 下 `ZipFileSystem` 的 `getPath` 创建 `Path`（简单工厂）。**观察者模式**用于 NIO 的**文件目录监听服务**：基于 `WatchService`（观察者）和 `Watchable`（被观察者）两个接口，`Watchable` 定义了 `register(WatchService watcher, WatchEvent.Kind<?>[] events, WatchEvent.Modifier... modifiers)`，用于把对象注册到监控服务并绑定监听事件；`Path` 接口就 `extends ... Watchable`。使用步骤：`FileSystems.getDefault().newWatchService()` 创建 `WatchService`，把 `Paths.get("workingDirectory")` 注册进去得到 `WatchKey`（`register` 的第二个参数是可变长参数，所以可同时监听多种事件），同一个 `WatchService` 能监听多个目录。
**追问：** `WatchService` 的监听是阻塞还是轮询？
**追问解答：** API 的 take() 会阻塞直到有 WatchKey，poll() 可立即返回，poll(timeout) 限时等待；底层可使用操作系统文件事件机制，具体实现依平台而异。事件可能合并或溢出，OVERFLOW 后需重扫目录；目录新建、递归监听和文件写完判定都要业务额外处理，不能把收到 MODIFY 当成完整文件可读。

---

