### MCP 协议

**Q：MCP 到底是什么？它和 Function Calling、Agent 是什么关系？**
A：MCP 全称 Model Context Protocol，但不要把它简单理解成“给模型加插件”，更准确的说法是 **MCP Client 和 MCP Server 之间的通信协议**：Host（Claude Desktop、Cursor、VS Code 里的 AI 插件或自建 Agent 平台）承载用户交互和模型调用，Client 位于 Host 内部负责与 Server 交换协议消息，Server 把文件读取、SQL 查询、GitHub Issue 查询、内部工单查询等能力暴露出来，Server 后面才是本地文件、数据库、GitHub 等真实数据源——数据源本身不属于 MCP 的协议角色。在同一条请求链路里三者各卡一个位置：Function Calling（Anthropic 叫 Tool Use）让模型输出“调用 `read_file`、参数是某路径”这类结构化调用意图；MCP 负责把这个意图接到外部系统，解决工具从哪个 Server 发现、请求如何传输、结果如何返回；Agent 关心任务的下一步，读取工具结果后决定继续调用、结束任务还是等人工确认。一句话概括：Function Calling 产生命令，MCP 传递命令并连接工具，Agent 决定这条链路何时继续、何时结束。
**追问：** MCP 暴露的能力只有 Tools 吗？Resources 和 Prompts 用来做什么？
**追问解答：** MCP 常见原语包括 Tools（模型可调用的动作/查询）、Resources（客户端可读取的上下文数据）和 Prompts（可复用的提示模板/工作流入口）。三者的控制方和权限不同；把只读文档都做成可写工具会扩大风险。具体版本还可有其他扩展能力。

**Q：stdio 和 Streamable HTTP 分别适合什么场景？各自的坑在哪？**
A：本地 Server 通常使用 stdio：Host 将它作为子进程启动，通过 stdin/stdout 交换消息，没有额外网络部署成本，但 Server 运行在本机，文件、Shell 和数据库权限要单独收紧；第三方 Server 最好不要裸跑，至少先看源码，或用 Docker、cgroups、namespace 做隔离。最容易踩的坑是 **stdio 模式下 stdout 是 JSON-RPC 消息通道，不能用来打印调试日志**——一行 `print()` 就可能破坏消息格式，导致 Host 解析失败或 Server 断连，日志必须写 stderr 或文件。远程 Server 更适合 Streamable HTTP：MCP 早期远程传输常见 HTTP + SSE，后来转向 Streamable HTTP，旧版 HTTP+SSE 已标记 deprecated；`2026-07-28` revision 继续使用 Streamable HTTP 但改为无状态请求，并要求请求携带 `Mcp-Method`（与 `params.name` 一致）和 `Mcp-Name`（与工具名一致）请求头，认证、负载均衡和网关接入可以沿用普通 HTTP 服务的运维方式。选择原则：本地工具、本地文件、个人使用优先 stdio；团队服务、远程 API、多用户访问优先 Streamable HTTP；涉及写操作和敏感数据时，两种传输都要额外做鉴权、限流和审计。
**追问：** MCP 底层为什么选 JSON-RPC 而不是 REST？
**追问解答：** JSON-RPC 的方法调用、请求 ID、错误对象和双向通知适合工具调用、能力协商与长连接/流式交互；REST 更强调资源与 HTTP 动词。MCP 在不同传输上承载协议消息，选 JSON-RPC 不意味着必须用 WebSocket，也不能因此忽视身份认证和超时。

**Q：一个 MCP Server 直接接进生产前，要补哪些治理项？**
A：Demo 里“装个 Server、问一句话、拿到结果”链路很短，生产环境要补齐接口约束、审计和运行治理。至少要覆盖：**Schema 与单位约定**（时间字段是 ISO-8601 还是时间戳、金额单位是元还是分、分页默认值是什么，都要写进 Schema、字段说明和示例，Server 据此校验参数，并返回模型能够据以修正请求的错误信息）；**可观测**（一条回答可能经过多个 Server 和工具，必须用 Trace ID、结构化日志和调用链记录调用参数、耗时、结果摘要与错误码，否则无法定位是哪一步影响了最终回答）；**权限与写操作**（文件目录、可查询的表、是否可写生产 API、是否允许发送邮件都要明确授权，删除、修改、发送和生产调用还需二次确认、审计与回滚预案）；**供应链与注入审查**（Server 的 `description`、Prompt 模板和返回内容都可能夹带提示词注入，引导模型读取更多文件或外传信息，Server 来源、依赖包、权限范围和更新记录都属于上线审查范围）；**成本归因**（模型 Token、向量检索、第三方 API 调用要能关联到用户、业务线和工具）；**版本管理**（字段、枚举或返回结构的不兼容变更会改变模型判断，需要工具级版本、灰度、旧版本保留和自动化兼容性测试）。
**追问：** 上线后模型一直看不到某个工具，你会按什么顺序排查？
**追问解答：** 先确认 MCP 连接/握手和权限是否成功，再查服务端 tools/list 是否列出该工具、客户端是否分页/过滤、当前任务是否动态隐藏；最后检查描述、名称和模型选择行为。若能看到但不调用，改描述与评测；若根本未暴露，改 prompt 无效。保存协议日志与版本。

