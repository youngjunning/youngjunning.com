---
id: 000066bca0898d49
title: 删除后，同名能再建吗？Prisma + PostgreSQL 软删除实践
date: '2026-12-18'
authors:
  - 俊宁
description: 从文档删除、同名重建和恢复冲突出发，设计 Prisma 7 与 PostgreSQL 的通用字段、集中式访问层、部分唯一索引和真实数据库验收。
topic: engineering
tags:
  - Prisma
  - PostgreSQL
  - 软删除
  - 数据库设计
cover: /media/000066bca0898d49/cover.webp
---

假设用户删除了一篇名为「季度计划」的文档，又新建了一篇同名文档。后来他想恢复旧文档，系统该拒绝恢复、要求改名，还是允许两篇并存？

这个选择会影响 PostgreSQL 的唯一索引，也决定 Prisma 的恢复操作该怎么处理冲突。本文用一个文档模型讨论软删除的完整设计，从字段定义一直到查询、权限和数据库验收。示例以 Prisma ORM 7 和 PostgreSQL 为基础。

## 一、先确定记录的生命周期

一般可编辑业务表默认有主键、创建时间和更新时间。用户管理的记录补充创建人和更新人，提供常规删除操作时，默认采用可恢复的软删除。

追加式审计记录要保留历史事实，临时缓存有自己的过期清理策略，需要依法擦除的数据也有独立的保留要求。这些表的字段由各自的生命周期决定。

以用户文档为例，通用字段设计如下。

| PostgreSQL 字段 | 类型 | 约束或默认值 | 含义 |
| --- | --- | --- | --- |
| `id` | uuid | PRIMARY KEY，gen_random_uuid() | 稳定的记录标识 |
| `created_at` | timestamptz(3) | NOT NULL，now() | 创建时刻 |
| `updated_at` | timestamptz(3) | NOT NULL，now() | 最近一次受更新策略覆盖的写入时刻 |
| `created_by` | varchar(64) | NOT NULL | 创建者的稳定身份 ID |
| `updated_by` | varchar(64) | NOT NULL | 最近一次写入的操作者 ID |
| `deleted_at` | timestamptz(3) | NULL | 软删除时刻，为空时记录有效 |
| `deleted_by` | varchar(64) | NULL | 当前删除状态的操作者 ID |

创建时初始化 `updated_at` 和 `updated_by`。身份来自服务端已验证的上下文，自动任务也应使用明确的系统身份。这里的 varchar 长度假设外部身份 ID 最大为 64 个字符，实际建表要依据身份系统的契约。

新表与物理字段使用 snake_case，Prisma Model 使用 PascalCase，属性使用 camelCase，通过 `@map`、`@@map` 映射。过期时间 `expires_at` 按业务期限和清理机制选用。

## 二、把字段的语义写进 Model

以下为文档示例模型。文档归属由 `owner_id` 决定，操作者由三个审计字段记录。

```prisma
model Document {
  /// 文档的稳定主键。
  id        String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  /// 文档所有者的稳定身份 ID。
  ownerId   String    @map("owner_id") @db.VarChar(64)
  /// 文档标题，同一所有者的有效文档标题唯一。
  title     String    @db.VarChar(200)
  /// 文档创建时刻。
  createdAt DateTime  @default(now()) @map("created_at") @db.Timestamptz(3)
  /// 最近一次业务写入的时刻。
  updatedAt DateTime  @default(now()) @updatedAt @map("updated_at") @db.Timestamptz(3)
  /// 创建文档的操作者 ID。
  createdBy String    @map("created_by") @db.VarChar(64)
  /// 最近一次业务写入的操作者 ID。
  updatedBy String    @map("updated_by") @db.VarChar(64)
  /// 软删除时刻，NULL 表示有效。
  deletedAt DateTime? @map("deleted_at") @db.Timestamptz(3)
  /// 当次软删除的操作者 ID，恢复时清空。
  deletedBy String?   @map("deleted_by") @db.VarChar(64)

  @@map("documents")
}
```

UUID 和时间默认值由数据库初始化，Prisma 的 `@updatedAt` 负责非空的 Prisma 更新操作。其他 SQL 写入方也应按同一约定推进时间及操作者字段，或选择所有写入方共享的数据库维护机制。DDL 中同步为每一个字段添加 PostgreSQL `COMMENT ON COLUMN`，与 Prisma 的 `///` 保持一致。

`deleted_at` 已经表达是否删除，通常无需再增加一个布尔字段。由于这个例子规定每一次删除都有操作者，可以用数据库 CHECK 保护两个删除字段的完整性。

```sql
ALTER TABLE public.documents
ADD CONSTRAINT documents_deletion_pair_check
CHECK ((deleted_at IS NULL) = (deleted_by IS NULL));
```

另有一项业务选择。恢复后这两个字段将被清空，如果必须保留每次删除、恢复的历史，就另写审计事件，并与状态更新放在同一个事务中。

## 三、把软删除集中到数据访问层

Prisma 7 支持在唯一查询的主键之外增加非唯一过滤条件，因此可以同时检查文档 ID、授权范围及是否有效。创建、查询、更新、软删除、恢复都经过同一个访问层。在这个例子里，只允许所有者管理自己的文档，服务端从认证上下文取得 actorId，以该身份约束访问。

```ts
function documentsFor(actorId: string) {
  const scope = { ownerId: actorId };
  const active = { ...scope, deletedAt: null };

  return {
    create(title: string) {
      return prisma.document.create({
        data: {
          ...scope,
          title,
          createdBy: actorId,
          updatedBy: actorId,
        },
      });
    },

    find(id: string) {
      return prisma.document.findUnique({
        where: { id, ...active },
      });
    },

    list() {
      return prisma.document.findMany({ where: active });
    },

    count() {
      return prisma.document.count({ where: active });
    },

    update(id: string, title: string) {
      return prisma.document.updateMany({
        where: { id, ...active },
        data: { title, updatedBy: actorId },
      });
    },

    trash() {
      return prisma.document.findMany({
        where: { ...scope, deletedAt: { not: null } },
      });
    },

    async softDelete(id: string) {
      const { count } = await prisma.document.updateMany({
        where: { id, ...active },
        data: {
          deletedAt: new Date(),
          deletedBy: actorId,
          updatedBy: actorId,
        },
      });
      return count === 1;
    },

    async restore(id: string) {
      const { count } = await prisma.document.updateMany({
        where: { id, ...scope, deletedAt: { not: null } },
        data: {
          deletedAt: null,
          deletedBy: null,
          updatedBy: actorId,
        },
      });
      return count === 1;
    },
  };
}
```

这里的条件更新在一次数据库操作内检查权限及原删除状态。重复删除不会覆盖第一次删除人的信息，重复恢复也不会再次更新。自然并发下，两个同时发出的删除请求至多有一个从有效状态成功转换。恢复与再次删除交错时，最终状态由成功执行的状态转换顺序决定。若产品还要拒绝过期页面发来的请求，需额外传入并校验预期版本或状态标记。

返回 false 只表示没有符合条件的记录，不向调用者透露越权记录是否存在。真实系统有委托管理、租户和管理员等权限时，将授权规则落实到对应查询，不能沿用示例的所有者等于操作者假设。

Prisma Client 的 query extension 可以复用顶层操作的过滤逻辑，但 Prisma 7 并不支持借它统一拦截嵌套读写。父记录软删除后，子记录仍然可能被独立查询。对 `include`、关系过滤、聚合、嵌套修改及 raw SQL 要逐条检查。关联业务先约定父记录删除后子记录是否隐藏、禁止访问或仍独立可用。若要同步修改多个记录，考虑事务与并发约束。

物理删除由具有单独权限的清理流程执行，按实际保留期限和外键处理依赖。清理与恢复同时发生时同样需要明确条件，例如只清理超过保留期且仍处于删除状态的记录。

## 四、数据库如何保证同名重建与恢复

文档的标题要求在同一个所有者的有效文档里唯一。普通的 `UNIQUE(owner_id, title)` 会阻止删除后重用标题。把 nullable 的 `deleted_at` 放入普通联合唯一键时，PostgreSQL 默认允许多个 NULL 值，因此也无法保证有效标题唯一。

部分唯一索引（Partial Unique Index）可以精确表达这条规则。

```sql
CREATE UNIQUE INDEX documents_active_owner_title_key
ON public.documents (owner_id, title)
WHERE deleted_at IS NULL;
```

删除旧版本之后，新文档能够取得相同标题。此时恢复旧文档会触发唯一冲突，服务层应把对应的 Prisma P2002 转换成业务提示，例如要求先给旧文档改名。数据库拒绝整个失败的更新，因此旧记录的删除时间与删除人仍保留。仅靠恢复前查询是否重名会留下竞争窗口，最终一致性必须由索引保证。

Prisma 7 的部分索引建模可以通过 `partialIndexes` Preview feature 表达，是否启用依项目版本与维护策略决定。如果使用受控 SQL 迁移，保留索引定义及对应迁移记录，确认后续 schema diff 不会误删。上线时先检查有效数据重复与现有状态字段的完整性，再提交 DDL，执行后回读索引谓词、有效性、约束和列注释。通过变更平台管理数据库时，按目标环境的审批流程实施，必要的数据回填和 DDL 分阶段处理。

## 五、首个业务模型如何证明软删除真的可靠

只测试两个时间字段的写入远远不够。通过真实 PostgreSQL 执行实际服务的读写路径，至少验证下表。

| 场景 | 期望结果 |
| --- | --- |
| 创建 | 创建、更新时间和操作者均初始化，删除字段为空 |
| 删除 | 两个删除字段原子写入，普通详情、列表、计数、搜索及关系查询隐藏记录 |
| 普通修改 | 已删除记录不可被修改 |
| 越权访问 | 其他用户无法查看回收站记录、删除或恢复 |
| 重复与并发 | 相同状态转换仅成功一次，删除人与时间保持一致 |
| 同名重建 | 删除旧记录后可创建同名有效文档 |
| 恢复冲突 | 拒绝恢复旧文档，两个记录保持原状态 |
| 正常恢复 | 删除字段同时清空，记录重新出现在普通查询中 |
| 关系与 SQL | nested operations、原生 SQL 和关联访问遵守同一生命周期策略 |
| 物理清理 | 在保留期结束后按授权与依赖策略清理，与恢复并发时结果明确 |

这些是接入首个业务模型的验收条件。当前设计以文档为示例，真实业务通过上述用例后，才能确认整个机制可以复用。

软删除的价值在于可靠地撤销删除，同时保持业务约束。Prisma 负责模型与访问语义，PostgreSQL 负责原子更新和唯一性，应用访问层负责授权与生命周期。三处职责对齐，才能让“删除”真的成为可恢复的操作。

## 参考资料

- [Prisma 7 Schema API：@updatedAt](https://www.prisma.io/docs/orm/v7/reference/prisma-schema-reference#updatedat)
- [Prisma 7 Client API：Soft deletes](https://www.prisma.io/docs/orm/v7/reference/prisma-client-reference#soft-deletes)
- [Prisma 7 Client Extensions：Nested operations 限制](https://www.prisma.io/docs/orm/v7/prisma-client/client-extensions#usage-with-nested-operations)
- [Prisma 7：部分索引](https://www.prisma.io/docs/orm/v7/prisma-schema/data-model/indexes#partial-indexes)
- [Prisma 7 错误码参考](https://www.prisma.io/docs/orm/v7/reference/error-reference)
- [PostgreSQL 18：部分索引](https://www.postgresql.org/docs/18/indexes-partial.html)
