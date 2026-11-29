---
id: "5de0c0c75fc80d1d"
title: "做派对游戏，为什么把应用后端收敛到 Colyseus"
description: "Kipka 从 Vercel、Supabase 和自建 Node.js 服务一路比较到 Colyseus。关键不是谁能写接口，而是谁对一局谁是卧底或狼人杀的状态与结果负责。"
date: "2026-11-30"
topic: "architecture"
tags: ["Kipka", "Colyseus", "游戏后端", "Vercel", "Supabase"]
cover: "/media/kipka-colyseus-backend-cover.webp"
---

给 Kipka 选后端时，我最初问的是：网站放哪里，账号交给谁，数据库选什么。直到把“谁是卧底”的一局游戏从进房走到结算，问题才变得准确：**谁是这局游戏的唯一裁判？**

这篇记录的是一次尚未完成上线验证的技术选择。Kipka 首发只做谁是卧底和狼人杀；客户端采用 Unity，语音采用 Agora RTC。这里讨论的“后端”是账号会话、普通接口和游戏房间的应用服务，不是传输声音的 RTC 服务。

## 先把一局游戏摊开

六个人进入谁是卧底房间。服务端要确认座位和准备状态，秘密分配词语，依次推进发言与投票，处理平票、退出、超时和重连，最后宣布结果。狼人杀还会增加夜晚行动、私密身份、技能顺序、白天讨论与淘汰。

这些动作不能由某个客户端最终裁决。客户端可以断线、重放请求，甚至被修改；语音通道只负责让人听见彼此。我们需要一个持续持有房间状态、校验每个动作是否合法、按同一规则推进回合的权威服务。账号、结算和举报等需要长期保留的数据，再落到持久化存储。

这个房间模型成了选型标尺，而不是厂商功能清单。

## Vercel 和 Supabase 都能做后端

早期方案偏向 Node.js 游戏服务、Supabase 数据与身份服务，再视需要用 Vercel 放网站和普通接口。追问之后，必须先纠正两个过于简单的判断。

**Vercel 不是“只有前端”。** [Vercel Functions](https://vercel.com/docs/functions) 能运行服务端接口，也可以通过 Marketplace 连接 [Postgres 数据库服务](https://vercel.com/docs/postgres)，包括 [Supabase 集成](https://supabase.com/docs/guides/integrations/vercel-marketplace)。Vercel 的 [WebSocket 支持已在 2026 年 10 月宣布 GA](https://vercel.com/changelog/websocket-support-is-now-generally-available)。但 WebSocket 连接被固定在某个函数实例上，函数仍受执行时长约束；跨连接、跨实例的房间状态需要另行设计。[Vercel 的 WebSocket 说明](https://vercel.com/kb/guide/do-vercel-serverless-functions-support-websocket-connections) 也明确讨论了这个边界。因此，对 Kipka 来说，问题不是“能不能接 WebSocket”，而是要为权威房间状态额外承担多少编排与恢复工作。

**Supabase 也不是“只有数据库”。** 它提供 [Auth](https://supabase.com/docs/guides/auth)、自动生成的 [Data API](https://supabase.com/docs/guides/api) 和可写业务逻辑的 [Edge Functions](https://supabase.com/docs/guides/functions)。如果只做登录、资料、战绩与运营接口，这套能力很有吸引力。但把高频房间消息、回合计时和裁决也放进去，仍要自行组织一个权威的房间状态机。反过来，如果房间服已经负责登录会话、权限和业务接口，再引入 Supabase Auth/Functions，就会形成两套服务端边界：令牌由谁签发、权限由谁校验、结算由谁写入，都要多一次协调。

两者不是错选项。官网、运营后台和独立的普通 API 以后仍可以放 Vercel；需要开箱即用的 Auth、数据 API 或管理能力时，也可以重新评估 Supabase。这次不选它们做首期应用后端，是为了收紧职责，不是断言它们没有后端能力。

## 为什么最后选 Colyseus

Colyseus 把多人房间作为核心抽象：玩家加入房间，向房间发消息；房间维护状态并广播变化。它同时提供服务端 [HTTP 路由](https://docs.colyseus.io/server)、[认证能力](https://docs.colyseus.io/auth) 和[数据库集成](https://docs.colyseus.io/database)。这让我们可以把首期应用服务收敛到同一个 Node.js/TypeScript 进程边界：

| 职责 | 首期归属 |
| --- | --- |
| 登录会话、权限、普通业务接口 | Colyseus 应用服务；外部登录提供商仍负责 OAuth 身份证明 |
| 匹配、座位、回合、计时、投票与结算裁决 | Colyseus 权威房间 |
| 战绩、账号关系、举报等持久数据 | 由应用服务访问 PostgreSQL；托管商尚未决定 |
| 实时语音与设备状态 | Agora RTC；不参与游戏裁决 |
| 画面、输入、麦克风控制 | Unity 客户端；不保存最终裁决权 |

这里的“all in Colyseus”指**应用后端的统一入口和规则归属**，不是只运行一个进程就能替代数据库、OAuth 提供商、RTC 或服务器部署。Colyseus 也不是装上即可得到狼人杀规则：身份保密、技能优先级、平票、弃票、掉线恢复和作弊边界仍要自己实现与测试。

这个选择有代价。把功能集中到一套应用服务，降低了首期跨服务协调，却让我们自己负责数据库迁移、备份、监控、部署和故障恢复。单进程起步可以快，但若扩成多个房间服务进程，还要按 [Colyseus 的扩展文档](https://docs.colyseus.io/scalability) 处理共享 presence、房间发现和驱动，不能把单机行为当成天然高可用。

## 现在决定了什么，还没证明什么

截至 2026 年 11 月 30 日，选择已经收敛：**Unity + Agora RTC + Colyseus 应用后端 + PostgreSQL 持久化**。首期不把 Supabase 或 Vercel Functions 放进应用的必经链路。Colyseus Cloud 还是自部署、PostgreSQL 由谁托管，仍待验证。

真正的验收不在架构图上，而在连续的多人测试中：两种游戏都要能从创建房间走到结算；重复投票、抢答、超时和技能冲突必须由服务端拒绝或裁决；玩家断线重连后只能看到自己有权看的身份信息；房间进程重启时要有明确的恢复或终止策略；语音断开不能悄悄改写游戏结果。这些尚不能写成已完成的线上能力。

这次选型留下的可复用判断是：**先找出一次完整业务过程里不能分裂的责任，再决定服务放在哪里。** 对内容网站，这个责任可能是发布与读取，Vercel 加托管数据库很顺；对派对游戏，它是一局游戏从开始到结算的唯一状态与裁决。平台的功能可以重叠，责任边界却必须清楚。

> 本文使用 [joyally-writing](https://github.com/youngjunning/joyally-skills/tree/main/skills/writing/joyally-writing) 辅助写作，配图使用 [joyally-image](https://github.com/youngjunning/joyally-skills/tree/main/skills/design/joyally-image) 生成。项目已开源，欢迎在 GitHub 点个 Star。
