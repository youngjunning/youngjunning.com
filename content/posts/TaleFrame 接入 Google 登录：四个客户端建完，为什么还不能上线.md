---
id: "8915218f4be2dd9c"
title: "TaleFrame 接入 Google 登录：四个客户端建完，为什么还不能上线"
description: "以 TaleFrame 的 Android 与 Web 接入过程为例，拆开 Play 应用签名、Web client ID、服务端验签、旧账号绑定和发布验收，说明 OAuth 客户端创建完成与用户真正能登录之间的距离。"
date: "2026-11-29"
topic: "engineering"
tags: ["TaleFrame", "Google 登录", "Android", "Web", "OAuth", "Google Play"]
draft: true
cover: "/media/taleframe-architecture.webp"
---

TaleFrame 的 Android 和 Web 阅读器原本已有邮箱密码账号。给两端增加 Google 登录时，最容易误判的进度是：Google Cloud 里已经出现四个 OAuth 客户端，于是觉得功能可以发布。这个判断在配置完成时并不成立；后来 Web 测试账号跑通了线上首次登录，Android 内测版也已上传，但两端的完整验收和正式版发布仍是独立步骤。

这次实践给出的判断很简单：**OAuth 客户端只是身份配置，登录是否可用还取决于安装包签名、网页来源、服务端账号规则和真实发布版本。** 这些边界需要分别验证，不能用一张 Cloud 配置截图代替端到端结果。

## 为什么是三个 Android 客户端加一个 Web 客户端

TaleFrame 的 Play 版本使用 `dev.digiorbt.taleframe`。Google Play 的应用签名页提供了三份需要登记给 API 服务商的应用签名证书指纹：传统密钥、量子就绪混合签名中的新密钥，以及给旧设备使用的先前传统密钥。于是同一包名对应三个 Android OAuth 客户端，每个客户端登记一份 SHA-1。[Google Play 的签名文档](https://support.google.com/googleplay/android-developer/answer/9842756)明确要求混合签名应用登记三组指纹。

上传 AAB 时使用的上传密钥不等于用户从 Play 安装时看到的应用签名密钥。若把上传证书 SHA-1 填进 OAuth 客户端，配置看似完整，却不能证明 Play 安装版会匹配。Debug 包和官网直装 APK 如果使用其他证书，也需要各自登记指纹；这四个已建客户端没有覆盖它们。

第四个客户端是 Web 应用类型。它的 client ID 同时承担两项职责：Android Credential Manager 请求以它作为 server client ID，Web 的 Google Identity Services 按钮也用它初始化；TaleFrame 服务端再用它校验 ID Token 的 audience。[Android 官方实现指南](https://developer.android.com/identity/sign-in/credential-manager-siwg-implementation)与 [Web 配置指南](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)分别说明了这两处用法。Cloud 项目的管理员与 Play 上传账号可以不同，关键是所用项目、客户端和包签名要对应。

## ID Token 到达服务端后，谁算同一个读者

两端前台负责让用户选择 Google 账号，得到短时 ID Token；TaleFrame 的 API 负责验证签名、有效期和 audience，然后创建自己的读者会话。Android 使用 Credential Manager，Web 使用 Google 官方渲染的按钮和 JavaScript 回调。这里没有让客户端拿 Web client secret，也没有把 Google 密码交给 TaleFrame。

账号映射使用 Google ID Token 中稳定的 `sub`。邮箱用于联系与旧账号冲突检查，不作为 Google 身份主键；Google [服务端验签指南](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)也要求以 `sub` 识别用户。TaleFrame 因此没有把“Google 返回的邮箱与现有邮箱相同”直接视为同一账号：已有邮箱密码读者先用原密码登录，再主动绑定同邮箱的 Google 身份。这个步骤避免单靠邮箱字符串完成账号合并。

在本地源码中，服务端新增了 Google 身份关联表与登录、绑定接口。Android 和 Web 都把得到的 ID Token 交给同一套服务端验证，之后继续使用原有的 TaleFrame 同步会话。这样 Google 负责证明其账号身份，TaleFrame 仍负责读者状态、禁用、退出和阅读数据同步。

## Web 按钮显示了，还不能说明授权走通

Web OAuth 客户端已登记 `https://taleframe.digiorbt.dev` 为“已获授权的 JavaScript 来源”。来源由协议、域名和端口组成；本地真实授权测试还需另行登记 localhost 来源。[Google 的 Web 设置文档](https://developers.google.com/identity/gsi/web/guides/get-google-api-clientid)对此有明确要求。生产网页部署后，指定测试账号完成授权，读者面板显示该账号邮箱，并在同步结束后显示 `Synced`。刷新后会话仍在；退出再以同一 Google 账号登录，仍回到原读者账号并显示 `Synced`。这覆盖了该测试账号的登录、会话保持和退出再登录，但没有覆盖旧密码账号绑定与注销。

Web 接入中还出现了两个与登录结果有关的状态问题。其一，Google 弹窗打开期间，读者可能又用密码登录或退出；如果等回调到达才判断当前状态，“登录”可能被错误地解释成“绑定”。现在按钮点击时固定操作意图和会话标识，回调发现状态已改变就要求重试。其二，Google Identity Services 是页面级客户端，账号面板每次重开都初始化一次会产生重复初始化警告。现在页面只初始化一次，重开面板只重新绘制按钮。窄屏下按钮宽度也改为按容器实际宽度计算。

这些修正先经过本地类型检查、关联测试和构建，再由生产网页上的真实账号选择验证登录结果。一次成功会话仍不足以证明所有账号状态和设备组合都可用。

## 这次工作停在什么位置

截至 2026 年 11 月 29 日，四个 OAuth 客户端已创建，TaleFrame 品牌资料与授权网域已保存，Android 和 Web 的登录代码已接好。OAuth 应用仍处于测试状态，已加入指定测试账号和生产 Web JavaScript 来源；Vercel Production 环境已设置 Web client ID，生产 Google 身份表已完成幂等迁移并读回验证。新版服务端已部署，测试账号在线上完成首次 Google 授权、登录和读者同步。Android 0.25.0（25）的签名 AAB 已核对上传证书并发布到 Play 内部测试轨道；控制台显示轨道有效、版本已面向内部测试人员发布，但仍尚未审核。商店正式版尚未开放。Play 另外提示尚未上传原生调试符号；这不会阻止内测，却会降低原生崩溃与 ANR 的诊断能力。

接下来需要在 Android 测试设备上安装 Play 内测包，核对账号选择、登录、同步与退出；两端还要验证已有密码账号绑定和注销。只有这些运行环境给出结果，才讨论公开 OAuth 应用和向所有用户宣布 Google 登录可用。创建客户端是必要的一步，但它不是发布完成的证据。
