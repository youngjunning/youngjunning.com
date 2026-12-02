---
id: "6dd3719ac381786c"
title: "Kipka 的语音派对游戏架构：谁画房间，谁传声音，谁判胜负"
description: "以谁是卧底和狼人杀为例，重新评估 Kotlin、Unity、Colyseus、Agora 与 PostgreSQL 的分工，比较全 Unity 和原生 3D 等替代路线，并给出决定架构是否成立的实测门槛。"
date: "2026-12-01"
updatedAt: "2026-12-02"
topic: "architecture"
tags: ["Kipka", "语音派对游戏", "Unity", "Colyseus", "Agora"]
cover: "/media/kipka-colyseus-backend-cover.webp"
---

Kipka 的本地开发构建已把 Android App 壳与 Unity 玩法原型放进同一个 APK：Compose 页面可以启动独立 `:Unity` 进程里的两款本地游戏，再返回 App。这个结果只证明本地切换路径可运行；要把它变成可联网、可开麦的谁是卧底或狼人杀房间，还得确定谁让玩家入座、掌握秘密身份、推进投票、传输声音，并在掉线后恢复对局。3D 角色只回答了其中的画面问题。

联网房间与多人语音尚未完成。Unity、Agora RTC 和 Colyseus 统一应用后端是已经确定的技术方向；Compose 宿主也已有本地实现。本文的两张图画的是**尚待接通并验证的目标架构**：Compose 管非游戏页面，Unity 管全屏 3D 游戏房，Colyseus 管房间和裁决，Agora 管声音，PostgreSQL 保存需要长期追溯的事实。跨进程会话如何落地、数据库由谁托管，仍待实测和选择。

## 先从一局游戏划分责任

六个人进入谁是卧底房间。玩家可以从大厅找房、受邀入房、坐下、开麦；开局后每人只能看到自己的词，随后轮流描述、投票、结算。狼人杀把同一条链路延长为身份分配、夜晚行动、白天发言和放逐。两款游戏可以共用房间、席位和语音，却不能共用一套含糊的“下一阶段”规则。

建议的目标架构把游戏状态和声音拆成两条链路：

[![Kipka 目标架构：Compose 和 Agora SDK 位于 Android 主进程，Unity 游戏房位于独立进程；游戏状态经会话层交给 Colyseus，语音交给 Agora，持久事实写入 PostgreSQL](/media/6dd3719ac381786c-kipka-architecture.svg)](/media/6dd3719ac381786c-kipka-architecture.svg)

图中同一个 APK 内的两个进程已经具备本地切换入口，其余方框之间的在线连接仍是待实现的设计。当前启动参数只有玩法 ID，还没有真实 `roomId`、房间快照或语音会话。目标是由 Android 主进程的会话协调层持有登录态、Colyseus WebSocket 和 Agora SDK；Unity 只接收与展示房间状态、提交玩家操作。因为 Unity Activity 被放在独立进程，两个进程不能直接共享内存对象。建议用 Android 的 [Bound Service 与 Messenger](https://developer.android.com/develop/background-work/services/bound-services)定义跨进程消息契约；若需要并行调用，再评估 AIDL。这一层目前尚未实现。

`PartyRoom` 持有成员、座位、准备、离开和断线宽限期；两套规则模块分别处理合法动作、阶段期限和胜负。Colyseus 的状态同步适合广播公开阶段与席位，但 [Room 的 Schema 状态默认会同步给房内客户端](https://docs.colyseus.io/state)。词语、身份和夜间目标因此不能随手放进公开状态：它们只保存在服务端，并在鉴权后发给对应玩家。客户端发来的投票要带动作 ID 和阶段 ID；服务端识别重试、拒绝过期动作。多人并行投票时，不能把“整间房版本号必须相同”当成唯一准入条件，否则第一票就会使其余合法票发生冲突。

[![一次投票从 Unity 经 Android 会话层发往 Colyseus，服务端裁决后把公开状态广播给全房，把秘密词语和身份只发给对应玩家](/media/6dd3719ac381786c-kipka-game-action.svg)](/media/6dd3719ac381786c-kipka-game-action.svg)

这张图也说明了本地 C# 规则原型与联网目标的分界：联网时只能由服务端决定投票是否有效、阶段是否结束以及谁获胜。Unity 不应把某位玩家的秘密身份放入全房同步数据，也不应自行宣布结算。

Agora 只运输音频，不替应用判断谁有麦位、谁被禁言或哪队获胜。生产环境的频道凭据应由自己的服务端签发，不能把签发密钥放进客户端；[Agora 的 Token 流程文档](https://docs.agora.io/en/realtime-media/rtc/build/authenticate-users/authentication-workflow)要求客户端向自己的 Token Server 取凭据再加入频道。在 Kipka 的目标设计中，这个签发入口属于 Colyseus 应用服务。狼人夜晚若要提供狼队私聊，应使用仅狼队可加入的独立频道；不能依赖界面上的“静音”按钮保护秘密。

## 为什么保留 Unity，却不让整个 App 都用 Unity

如果只有一张身份卡、一个倒计时和一排座位，原生 UI 足以实现两款玩法。Kipka 还希望提供可换装的 3D 玩家角色与派对房间，这使 Unity 有了明确工作：模型、动画、镜头和房内表现。登录、发现、邀请、消息等页面仍留在 Compose，避免为了一个游戏场景让整个 App 的导航和平台交互都依赖引擎。

这个混合方案的代价不小。[Unity 6.0 的 Unity as a Library Android 文档](https://docs.unity.com/en-us/engine/6000.0/manual/platform-specific/android/developing/unityasa-library)说明它支持嵌入原生 App，但只支持全屏渲染，也提示原生与托管插件可能需要调整。因此这里选择“进入完整游戏房时切换到 Unity”，不把 Unity 当作 Compose 页面里的一块随意嵌入的小视图。语音建议由 Android 主进程持有，[Agora 有 Android 纯语音 SDK](https://docs.agora.io/en/api-reference/sdks?platform=android&product=voice)；Unity 经跨进程桥接请求麦克风控制、接收说话状态。这样设计的目的，是让声音的生命周期不必跟随 Unity 场景销毁，**但是否真能无缝切换，必须在同包真机上验证**。

还有两条可信的客户端路线：

| 路线 | 更适合的条件 | 对 Kipka 的代价 |
| --- | --- | --- |
| 全 App Unity | 产品大部分时间都在 3D 空间内，社交页面也依附游戏场景 | 当前原生 App 壳需要重做，常规页面与平台交互都进入引擎生命周期 |
| Compose + 原生 3D 渲染 | 3D 只是一名展示角色，游戏主要是卡片和语音 | 可用 [Filament](https://github.com/google/filament) 渲染模型，但换装、动画、场景工具链要自行整合，现有 Unity 原型也需迁移 |
| Compose + 全屏 Unity 游戏房 | 3D 房间是产品体验的一部分，非游戏页面仍占重要比例 | 两套运行时的切换、内存、包体、音频和错误回传必须实测 |

选择第三条的依据是 Kipka 想做固定座位的 3D 派对房，同时保留原生社交页面。若实测表明 3D 只需一名低频展示角色，或同包切换的成本超过角色带来的体验价值，就应改选第二条；既有投入不是继续使用 Unity 的充分理由。

## Colyseus 和 Agora 也不是不可替换

Colyseus 适合持续存在的多人房：房间生命周期、消息、同步与[重连机制](https://docs.colyseus.io/room/reconnection)已有框架支持。它仍不会提供谁是卧底的词库、狼人杀的技能顺序或作弊裁决，这些必须作为应用规则写在 TypeScript 服务端。现有 C# 本地规则原型可以贡献行为样例和回放夹具，不应因为它先写在 Unity 中，就让联网客户端继续做裁判。账号能力也需单独核验；官方当前将 [`@colyseus/auth` 标为 beta](https://docs.colyseus.io/auth/module)，不能把“框架有模块”当成生产登录已经完成。

不用 Colyseus、改用普通 Node.js WebSocket 或 Socket.IO 也可行，尤其适合已拥有成熟房间基础设施的团队。Kipka 目前没有这套基础设施；重做匹配、席位占用和恢复，未必比使用 Colyseus 更简单。Vercel [已经支持 WebSocket](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections)，但连接绑定函数实例并受时长限制，跨连接的权威状态仍须另行安排。Supabase 可以提供数据库和认证，却不能替这两款游戏定义合法动作与唯一裁决。首期因而让 Colyseus 承担应用后端，PostgreSQL 作为独立的持久数据库；部署商与数据库托管商尚未确定，不预先加入 Redis 或第二套应用 API。

语音方面，LiveKit 提供 [Cloud 托管](https://docs.livekit.io/intro/cloud/)与[自部署路线](https://docs.livekit.io/transport/self-hosting/deployment/)。自部署意味着团队要处理 WebRTC 网络与媒体服务运维；在首发用量和目标地区尚未确定时，先用 Agora 验证真实设备的多人语音，再依据音质、稳定性、用户分钟和实际账单重比供应商，让选择由真实负载而非早期报价决定。

## 先验收什么，再决定要不要扩大

第一关已有一个局部结果：同包构建在 Android 模拟器上完成了“Compose → Unity 谁是卧底 → 返回 Compose → Unity 狼人杀 → 返回 Compose”的本地切换。尚未验证目标真机、断网重进、麦克风连续性，也没有测得可用于选型的启动、内存、包体、帧率和发热数据。下一步应先接通 `roomId` 与跨进程会话，再在目标设备记录这些指标；如果切换和音频生命周期无法满足游戏体验，就重新比较混合方案与原生 3D。

第二关是六人谁是卧底的联网整局。服务端秘密分词、逐阶段裁决，测试重复投票、平票、掉线恢复和其他玩家绝不能收到的私密数据。第三关是九人狼人杀：先明确多名狼人如何共同决定夜间目标，再测技能顺序、超时、白天讨论、投票和胜负。既然目标局制为九人，语音验证也必须覆盖九台设备；六到八人的测试不能替它背书。

公开匹配还需要举报、禁言、封禁与申诉；数据库要能保存结算和处置事实，房间进程重启则必须明确恢复或终止的结果。这些工作决定陌生人能否安全、持续地玩下去，不能由一次本地原型或一张架构图宣称完成。

这套选型依赖一个可推翻的判断：**只有当 3D 房间的体验收益足以覆盖双运行时的集成与运营成本，Unity 才应留在最终安装包。** 同包本地切换只是起点；跨进程会话与多人语音 POC 的实测结果，才足以决定这条边界能否成立。
