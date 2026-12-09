# 四层验证体系与断言纪律

## 为什么要多层

单层验证会漏：mock 过了不代表真机渲染没问题，真机渲染过了不代表云端代码已部署。从内到外逐层兜底。

| 层 | 解决什么 | 典型失败 |
|---|---|---|
| 逻辑 mock | 业务对不对 | 状态机 bug、派单逻辑错 |
| native-check | 结构齐不齐 | 页面缺文件、WXML 括号不配对 |
| selfcheck | 残留旧东西 | 改完还留着抢单/降级链旧标识 |
| 页面联调 | 页面能不能加载 | WXML 用了 JS 方法、字段缺失 |
| 真机遍历 | 真机渲染 + console | automator 兼容、页面 onLoad 抛错 |
| 真实云 | 云端是不是新代码 | 部署了缓存旧码、action 没生效 |

## mock 云函数测试设计

用内存数据库模拟云数据库，把 `wx-server-sdk` 换成 mock SDK：
```js
function runApi(db, env, openapi){
  const sdk = {
    init(){}, DYNAMIC_CURRENT_ENV:'mock',
    database(){ return {
      collection(n){ return db.col(n); },
      createCollection: async()=>{},
      serverDate(){ return new Date().toISOString(); }
    };},
    getWXContext(){ return CTX; },
    openapi  // 订阅消息测试时注入
  };
  // 用 vm 或直接 require 注入 sdk，跑 index.js 的 exports.main
}
```

每测试段：设 `CTX.OPENID` 模拟身份 → `await api({action,payload})` → `ok(cond,label,extra)` 断言。

覆盖：正常路径 + 权限拒绝 + 参数校验 + 边界（空表单/重复/幂等）+ 取消/撤销。

## 断言纪律（重要）

**失败先分类，不要一律改断言**：
1. 断言写错（期望空但实际有值，且实际值正确）→ 改断言。
2. 真 bug（如撤销取消被跳过、状态机走错）→ 改代码。

判断方法：打印真实返回，对照业务判断「实际值是否本应如此」。本次实战 mock 失败 3 个：2 个断言写错、1 个真 bug。

## 测试互相污染

多段共享 db 时，后段保存会污染前段断言。解法：
- 需独立场景的段用独立 db 实例（`runApi(newDb(), ...)`）。
- 段尾恢复身份（`CTX.OPENID='owner'`）。
- 保存类 action 会重置未传字段（如 sortRule），注意副作用。

## 真机遍历 / 真实云验证

见 `scripts/` 下两个模板。要点：
- 真机用 `mp.evaluate` 内调 `wx.reLaunch`，不用 `mp.reLaunch`（兼容问题）。
- 监听 `mp.on('console')` 收集 error/warn；`mp.currentPage().path` 是属性。
- 真实云先 `login` 探测 `role`，**按身份分类断言**——guest 调管理 action 返回「仅负责人可操作」是正确表现。
- 判断「非未知操作」证明新代码已部署：`!isUnknown(r)`。

## 基线数据（对照用）

本次项目最终：逻辑 mock 59/0、页面联调 60/0、native 0/0、selfcheck FAIL 0、真机遍历 15/15、真实云 33/0、编译通过约 100 KB。

全绿不是终点——负责人真机操作（如订阅授权）仍需用户侧完成，报告里如实列出。
