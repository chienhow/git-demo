# 云函数架构：单 api + action 路由

## 为什么单云函数

一个 `api` 云函数，前端统一 `api.call(action, data)` 收发，云函数内 `switch(action)` 分发。好处：
- 部署/权限只需管一个函数
- openid 统一从 `cloud.getWXContext()` 取，不信任前端身份
- action 增删不影响前端调用层（加路由 case 即可）

代价：单文件会变大（本次约 40 个 action / 1300+ 行），靠清晰分区注释维持可读性。

## 骨架

```js
const cloud = require('wx-server-sdk');
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV });
const db = cloud.database();
const _ = db.command;

const C = {
  customers: db.collection('customers'),
  drivers: db.collection('drivers'),
  // ...所有集合集中声明
};

exports.main = async (event, context) => {
  const openid = cloud.getWXContext().OPENID;
  try {
    let data;
    switch (event.action) {
      case 'login':        data = await login(openid); break;
      case 'someAction':   data = await someAction(openid, event.payload); break;
      // ...
      default: return { ok:false, msg:'未知操作' };
    }
    return { ok:true, data };
  } catch (e) {
    return { ok:false, msg: e.message || String(e) };
  }
};
```

约定：返回 `{ok:true, data}` / `{ok:false, msg}` 统一结构。未知 action 返回「未知操作」——真机验证靠这个判断 action 是否已部署。

## 集合自举

新集合首次使用需存在。云函数启动时幂等创建：
```js
async function ensureCollections(){
  const names = ['customers','drivers',/*...*/];
  for (const n of names) {
    try { await db.createCollection(n); } catch(e) { /* 已存在则忽略 */ }
  }
}
```
每次 `login` 触发即可，保证新环境部署后集合自动就有了。

## 权限校验（服务端是唯一安全边界）

```js
async function requireAdmin(openid){
  const r = await C.admins.where({ openid }).get();
  if (!r.data.length) throw new Error('仅负责人可操作');
  return r.data[0];
}
```
前端隐藏入口只是体验，服务端必须每个管理 action 都校验。guest 调管理 action 返回「仅负责人可操作」是正确表现。

## fetchAll：突破云开发 20 条默认限制

云数据库单次 get 默认最多 20 条。要全量读取必须分页：
```js
async function fetchAll(coll, where, max=1000){
  let all=[], skip=0;
  while(skip<max){
    const r = await coll.where(where||{}).skip(skip).limit(20).get();
    all = all.concat(r.data);
    if (r.data.length<20) break;
    skip += 20;
  }
  return all;
}
```
mock 测试里也要模拟这个分页，否则 `getWeekList` 之类集合级 limit 的调用会漏测。

## 状态机设计要点

- 状态用显式常量表 + 流转白名单，不要散落判断。
- `isOpenStatus(s)` 判断未完成态；取消/撤销要在 open 判断**之前**处理——曾出现「撤销取消被 isOpenStatus 提前跳过」真 bug。
- 时间字段用 `nowMs()` 存毫秒数，展示时再格式化。
- 班次类对象 `_id` 用业务键（如 `日期_时段_乘客ID`）保证幂等，重复生成不覆盖历史快照。

## 派单引擎演进的教训

- 「只派当天」→「未来班次也提前派」时，必须同步改司机占用模型：从单值 `currentShiftId`（一个司机一单）改成「可持多条已派班次，真正接单才 busy」。只改一半会导致未来班次派不出去或误占司机。
- 无定位权限时，排序规则里的「距离最近」因无数据要自动跳过，降级到「空闲最久 → 今日单量最少」，不要让排序崩掉。
- 派单动作要可降级重试：前端在关键节点（司机上线/完成一单、看板进入、乘客注册后）调用 sweep，无需服务端定时器。

## 数据结构变更留痕

每次加集合/加字段，同步更新：
- C 集合声明
- ensureCollections 名单
- README 的集合表
- mock 测试的 store 结构

漏一处会导致本地绿、云端报错。
