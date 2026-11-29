---
id: "e43a7c9d2b6810f5"
title: "Vercel 与 Neon：部署应用之后，数据库怎么接"
description: "解释 Vercel Postgres 与 Neon 的关系、Marketplace 接入和预览数据库分支，并用一个小产品说明服务端、数据库、迁移与恢复各由谁负责。"
date: "2026-11-29"
topic: "engineering"
tags: ["Vercel", "Neon", "PostgreSQL", "数据库", "Serverless"]
cover: "/media/vercel-indie-toolkit.webp"
---

Next.js 应用部署到 Vercel 后，用户、订单或文章需要保存在哪里？如果数据之间有关系，还需要事务和 SQL，托管 PostgreSQL 是一个直接的选择。Neon 提供数据库，Vercel 负责部署应用；两者通过 Marketplace 连接。

这个组合减少了创建和配置数据库的步骤，但不会替应用设计表、管理迁移或验证恢复。要决定是否采用它，先分清各自负责的部分。

## Vercel Postgres 现在指向什么

旧教程里常见的「Vercel Postgres」曾由 Neon 提供底层数据库。Vercel 后来转向 Marketplace 集成。按 [Vercel 当前文档](https://vercel.com/docs/postgres)，Vercel Postgres 已不再提供；既有数据库于 2024 年 12 月迁移至 Neon。新项目要从 Marketplace 选择 PostgreSQL 服务商。

因此，今天说「在 Vercel 上用 Neon」，指的是应用运行在 Vercel，业务数据保存在 Neon 的 PostgreSQL 中。Vercel Marketplace 也列有其他 PostgreSQL 服务商，Neon 并非唯一选项。[Vercel Marketplace 存储文档](https://vercel.com/docs/marketplace-storage)

以一个文章后台为例，请求经过下面的链路：

```text
浏览器 → Vercel 上的页面与服务端接口 → Neon PostgreSQL
```

Vercel 构建并运行应用，管理项目环境变量；Neon 执行 SQL 并持久化数据；应用代码负责身份验证、权限、查询和业务规则。图片等文件可以另选对象存储，数据库保存其地址与业务关系。

## 接入后，应用拿到的是什么

在 [Neon 的 Vercel Marketplace 页面](https://vercel.com/marketplace/neon)安装集成后，可以创建数据库资源并连接 Vercel 项目。Marketplace 会向项目注入连接所需的环境变量。代码仍应只在服务端读取数据库凭证，不能把连接字符串放进浏览器代码或提交到仓库。

应用可以使用 PostgreSQL 驱动或 ORM。下面只展示查询形状，`DATABASE_URL` 是示例变量名；实际名称以集成创建的变量为准：

```ts
import { neon } from '@neondatabase/serverless';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('Missing database URL');

const sql = neon(databaseUrl);
const posts = await sql`
  SELECT id, title FROM posts
  WHERE published = true
  ORDER BY id DESC
`;
```

这个例子使用 [Neon serverless driver](https://neon.com/docs/serverless/serverless-driver) 的 HTTP 查询方式。若业务需要会话、交互式事务或特定 PostgreSQL 客户端能力，要按驱动文档选择适合的连接方式，不能把一次查询的写法直接推广到所有操作。

## 预览部署需要隔离数据

Vercel 能为功能分支生成预览部署。如果预览应用仍连接生产数据库，页面虽然独立，测试写入却会进入生产数据。Neon 的数据库分支提供另一条路径：让预览应用连接独立分支，在其中测试表结构和功能。Marketplace 页面区分了创建新 Neon 账户的原生集成与连接已有账户的预览集成，安装时应按现有账户和预览需求选择。[Neon 集成说明](https://vercel.com/marketplace/neon)

数据库分支也可能带有从源分支继承的数据。生产数据含个人信息时，预览访问权限、脱敏方案和分支清理都需要单独核对。预览迁移通过，仅说明它在预览环境可执行；上线前仍要检查生产迁移和新旧代码的兼容窗口。

## 上线前要完成的四件事

1. **管理表结构。** 用版本化迁移记录变更，并在部署流程中明确何时执行。破坏性字段修改应考虑旧版本代码仍在运行的时间窗口。
2. **控制连接与延迟。** 根据驱动和运行方式选择连接池，将数据库区域放在接近应用函数的位置，并用真实请求观察查询耗时。[Vercel 存储最佳实践](https://vercel.com/docs/marketplace-storage)
3. **演练恢复。** 核对当前方案的恢复能力与保留期限，在隔离环境验证数据能否恢复，不能只凭控制台显示了备份就认定业务可恢复。
4. **分别观察用量。** 应用运行与数据库计算、存储有不同的资源维度。价格和额度会变化，预算应以当期 [Vercel](https://vercel.com/pricing) 与 [Neon](https://neon.com/pricing) 页面及实际用量为准。

如果产品以常规关系型读写为主，团队希望尽快交付，又不打算自行维护 PostgreSQL 服务器，Vercel 加 Neon 是值得从一个真实业务流程试起的组合。先跑通创建数据、预览隔离、迁移和恢复，再判断它是否适合下一阶段的负载。仅有静态页面的项目可以暂缓数据库；已有 PostgreSQL 基础设施或特殊网络、合规要求的项目，应先按这些约束比较服务商。
