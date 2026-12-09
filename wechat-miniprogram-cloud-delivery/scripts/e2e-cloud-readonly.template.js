/* 真实云只读验证模板
 * 前置：cli auto --auto-port 9420 --port <IDE服务端口>（不带管道，后台常驻）
 * 运行：把本文件复制到项目 tools/，改 PROBES / OWNER_ACTIONS / COLLECTIONS 后 node 运行
 * 安全：只调只读 action，或用会被权限/参数校验提前拒绝的调用，不写业务数据
 */
'use strict';
const automator = require('miniprogram-automator');
const ENDPOINT = process.env.AUTO_WS || 'ws://127.0.0.1:9420';

// === 按项目修改 ===
const COLLECTIONS = ['customers', 'drivers', 'admins', 'shifts', 'settings'];
const NEW_ACTIONS = ['someNewAction', 'getConfig', 'listApplications']; // 本版新增 action
const REMOVED_ACTIONS = ['oldAction1', 'oldAction2'];                    // 本版已移除
const OWNER_ACTIONS = ['listCustomers', 'getDashboard', 'diagIdentity']; // 负责人专属
// ==================

let pass = 0, fail = 0;
function ok(c, label, extra) {
  if (c) { pass++; console.log('  PASS  ' + label); }
  else { fail++; console.log('  FAIL  ' + label + (extra ? '  → ' + extra : '')); }
}
function isUnknown(r) {
  return !!(r && r.ok === false && String(r.msg || '').indexOf('未知操作') >= 0);
}
function callApi(mp, data) {
  return mp.evaluate(function (payload) {
    return wx.cloud.callFunction({ name: 'api', data: payload })
      .then(function (r) { return r.result; })
      .catch(function (e) { return { ok: false, transportError: String(e && (e.errMsg || e.message) || e) }; });
  }, data);
}
const brief = r => JSON.stringify(r).slice(0, 180);

(async function () {
  let mp;
  const timer = setTimeout(function () { console.error('超时'); process.exit(3); }, 90000);
  try {
    mp = await automator.connect({ wsEndpoint: ENDPOINT });
    console.log('已连接', ENDPOINT);

    // 1. login + 集合自举 + 探测身份
    const login = await callApi(mp, { action: 'login' });
    ok(login && login.ok === true, 'login 成功', brief(login));
    const d = (login && login.data) || {};
    const role = d.role || 'guest';
    const cols = (login && login.collections) || {};
    COLLECTIONS.forEach(function (n) { ok(cols[n] === true, '集合 ' + n + ' 存在', brief(cols)); });

    // 2. 新增 action 存在（非未知操作 = 云端已部署新版）。注意用 for 串行 await，勿用 forEach 悬空 Promise
    for (let i = 0; i < NEW_ACTIONS.length; i++) {
      const r = await callApi(mp, { action: NEW_ACTIONS[i] });
      ok(!isUnknown(r) && !r.transportError, NEW_ACTIONS[i] + ' 已部署', brief(r));
    }

    // 3. 已移除 action 应返回未知操作
    for (let i = 0; i < REMOVED_ACTIONS.length; i++) {
      const r = await callApi(mp, { action: REMOVED_ACTIONS[i] });
      ok(isUnknown(r), REMOVED_ACTIONS[i] + ' 已移除', brief(r));
    }

    // 4. 权限校验：按身份分类断言
    for (let i = 0; i < OWNER_ACTIONS.length; i++) {
      const r = await callApi(mp, { action: OWNER_ACTIONS[i] });
      if (role === 'guest') ok(r && r.ok === false, OWNER_ACTIONS[i] + ' guest 被拒', brief(r));
      else ok(r && r.ok === true, OWNER_ACTIONS[i] + ' 负责人可读', brief(r));
    }

    console.log('\n==== 真实云只读验证：PASS ' + pass + ' / FAIL ' + fail + ' ====');
    clearTimeout(timer);
    await mp.disconnect();
    process.exit(fail > 0 ? 1 : 0);
  } catch (e) {
    console.error('失败：', e && (e.stack || e.message || e));
    clearTimeout(timer);
    process.exit(2);
  }
})();
