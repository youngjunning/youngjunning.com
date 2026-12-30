---
id: 9a3e75c42f61b8d0
title: BullMQ 漫画入门：照片冲印铺的六格任务单
date: '2026-12-30'
authors:
  - 俊宁
description: 跟着一张缩略图任务单走进冲印铺，读懂 BullMQ 的 Queue、Worker、Redis、失败重试和幂等，再用 Node.js 跑一遍。
topic: principles
tags:
  - BullMQ
  - Redis
  - Node.js
  - 任务队列
  - 漫画
cover: /media/9a3e75c42f61b8d0/cover.webp
---

小满的冲印铺接到一张照片，要做成缩略图。机器还在转，柜台又响了三次铃。她希望先给顾客一张取图凭证，让后面的人也能继续交照片。**BullMQ 就是 Node.js 里用来安排这类后台任务的库。** 在下面这个例子里，BullMQ 把任务和状态记在 Redis，由 Worker 领取并执行。

## 第一格 · 一张照片堵住柜台

![小满忙着同时照看冲印机和柜台，等候的顾客排到了店门外。小满说「一张一张等，队伍排到门外了！」](/media/9a3e75c42f61b8d0/panel-01.webp)

如果上传接口一定要等缩略图做好才返回，每个调用方都要跟着等。小满把这件事拆成「先收件」和「再做图」两步。机器做图的时间照旧，顾客等柜台确认的时间缩短了。代价是页面多了一项职责：告诉顾客进度，并在完成后提供取图入口。

## 第二格 · 柜台给回执，任务进队列

![小满把回执递给顾客，将橙色任务单插进绿色票架。小满说「小票收好了，照片稍后取。」](/media/9a3e75c42f61b8d0/panel-02.webp)

上传接口是任务的**生产者**。它先把原图存好，再调用 `queue.add('thumbnail', { photoId })`。一次 `add()` 创建一条 **Job**，也就是一份待办，里面有任务名、数据、ID 和重试设置。`Queue` 是程序用来操作这条队列的对象，Redis 则存着任务数据和状态，供前台和后台进程共同读取。

等 `add()` 成功，接口可以返回 `202 Accepted` 和 `job.id`。这个 ID 是取图凭证。页面此时显示「已受理」，之后可以带凭证查询状态。原图已有存放位置，任务单里传照片 ID 就够了。[BullMQ · Queues](https://docs.bullmq.io/guide/queues)

## 第三格 · 阿墨从票架领单

![阿墨从绿色票架抽出同一张橙色任务单。阿墨说「我领到这单了，开始做缩略图。」](/media/9a3e75c42f61b8d0/panel-03.webp)

阿墨就是 **Worker**。它连接同一个 Redis，监听同名队列。任务原先在 `waiting` 等待，Worker 领到后进入 `active`，再调用你写的处理函数。处理函数要自己读取原图、缩放并保存成品。

店里可以有多个 Worker。普通 FIFO 队列按入队顺序领取等待中的任务。如果两份任务同时处理，后领到的那份也可能先做完。店里暂时没有 Worker 时，已入队的普通任务会等人来领。[BullMQ · Workers](https://docs.bullmq.io/guide/workers) · [BullMQ · Concurrency](https://docs.bullmq.io/guide/workers/concurrency)

## 第四格 · 机器卡了一下

![冲印机亮起警示灯，橙色任务单被放在沙漏旁。阿墨说「机器卡了一下，等一秒再试。」](/media/9a3e75c42f61b8d0/panel-04.webp)

读取原图时碰到临时故障，处理函数可以抛出 `Error`。如果任务带了 `attempts: 3`，它最多正常尝试三次，第一次用掉一个名额。如果还设了固定 `backoff` 为 `1000` 毫秒，失败后会先进 `delayed`，到期后再有资格被 Worker 领取。全部尝试用完仍失败，状态就变成 `failed`。

原图暂时读不到，等一会儿也许就好了。原图已经确认损坏，重复三次也修不好。业务可以按错误类型决定是重试还是直接结束。[BullMQ · Retrying failing jobs](https://docs.bullmq.io/guide/retrying-failing-jobs)

## 第五格 · 成品已经在取货格里

![阿墨重新处理橙色任务单，发现取货格里已经有一张同样的山景照片。阿墨说「这里已经有一张，沿用原来的成品。」](/media/9a3e75c42f61b8d0/panel-05.webp)

换一种故障。假如成品已经写进存储，Worker 却在报告成功之前退出，只来得及留下照片。BullMQ 检测到 Worker 没有续上这份任务的锁时，可能把任务放回等待队列。另一名 Worker 拿到的还是原来那张票，而照片已经做好了。

这里需要**幂等**。用 `photoId`、原图版本和缩略图规格确定固定的成品键，成品已存在且完整就直接复用。涉及扣款或发货时，同样的思路要落在实际落账的地方，例如用业务唯一键和数据库唯一约束防止双写。两名 Worker 都先查到「没有」时，单靠这次查询挡不住接下来的并发写入。

`jobId` 可以让同一队列里仍保留着该 ID 的任务避免重复入队。旧任务被清理后，这个 ID 可以再次使用。同一条已入队任务遇到重试或 Worker 掉线也仍可能执行多次，因此业务侧还需要自己的幂等措施。[BullMQ · Stalled Jobs](https://docs.bullmq.io/guide/jobs/stalled) · [BullMQ · Job IDs](https://docs.bullmq.io/guide/jobs/job-ids) · [BullMQ · Idempotent Jobs](https://docs.bullmq.io/patterns/idempotent-jobs)

## 第六格 · 顾客拿到缩略图

![小满把山景缩略图递给等待的顾客，阿墨把橙色任务单归档。小满说「这次可以取图了！」](/media/9a3e75c42f61b8d0/panel-06.webp)

处理函数保存好成品并返回结果后，BullMQ 会将任务标为 `completed`，并记录返回值。示例里的页面可以由应用接口查询任务状态，拿到 `completed` 后显示取图链接。长久保存的原图和成品继续放在文件或对象存储里，Job 可以按应用的保留策略清理。[BullMQ · Workers](https://docs.bullmq.io/guide/workers)

## 动手跑一遍，看看第二次怎样成功

先启动一个只监听本机的 Redis 7 容器。

```bash
docker run --rm -p 127.0.0.1:16379:6379 redis:7.4-alpine
```

另开终端，在空目录中运行 `npm init -y` 和 `npm install bullmq@5`。把下面的代码保存为 `demo.mjs`，运行 `node demo.mjs`。示例用一个虚构的文件键模拟做图，第一次故意抛错，第二次返回结果。

```js
import { randomUUID } from 'node:crypto';
import { Queue, QueueEvents, Worker } from 'bullmq';

const name = `photo-lab-${randomUUID()}`;
const connection = { host: '127.0.0.1', port: 16379 };
const queue = new Queue(name, { connection });
const events = new QueueEvents(name, { connection });
let worker;

try {
  await events.waitUntilReady();
  const job = await queue.add('thumbnail', { photoId: 'mountain-7' }, {
    attempts: 2,
    backoff: { type: 'fixed', delay: 1000 },
  });
  console.log('已受理', job.id, await job.getState());

  worker = new Worker(name, async (task) => {
    console.log('开始处理', task.id, `第 ${task.attemptsMade + 1} 次`);
    if (task.attemptsMade === 0) {
      throw new Error('模拟原图暂时读不到');
    }
    return { key: `thumbs/${task.data.photoId}-320.webp` };
  }, { connection });
  worker.on('error', (error) => console.error(error));

  const result = await job.waitUntilFinished(events, 10_000);
  console.log('已完成', await job.getState(), result.key);
} finally {
  await worker?.close();
  await events.close();
  await queue.close();
}
```

你会看到任务 `1` 先处于 `waiting`，随后打印两次「开始处理」。第二次启动和第一次之间约隔一秒，最后输出 `completed` 和 `thumbs/mountain-7-320.webp`。示例为了打印完整过程，特意在同一脚本里等任务结束。实际上传接口可以在拿到 `job.id` 后就返回，由页面后续查询。以上结果用 BullMQ 5.81.6 和 Redis 7.4 验证。

把 `attempts` 改为 `1` 再跑一遍，只会处理一次，`waitUntilFinished()` 会因任务最终失败而抛错。再想一道题：如果第一次已经写好缩略图才退出，第二次该先检查什么？答案就在第五格的取货格里。
