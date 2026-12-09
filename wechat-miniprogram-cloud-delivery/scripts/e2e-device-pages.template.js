/* 真机页面遍历模板
 * 前置：cli auto --auto-port 9420 --port <IDE服务端口>（不带管道，后台常驻）
 * 运行：复制到项目 tools/，改 PAGES 后 node 运行
 * 作用：逐页 reLaunch，确认每页可渲染、无 console error/warn
 */
'use strict';
const automator = require('miniprogram-automator');
const ENDPOINT = process.env.AUTO_WS || 'ws://127.0.0.1:9420';

// === 按项目修改：从 app.json 的 pages 数组照抄 ===
const PAGES = [
  'pages/index/index',
  'pages/bind/bind',
  'pages/client/client'
];
// ================================================

let pass = 0, fail = 0;
function ok(c, label, extra) {
  if (c) { pass++; console.log('  PASS  ' + label); }
  else { fail++; console.log('  FAIL  ' + label + (extra ? '  → ' + extra : '')); }
}
const wait = ms => new Promise(r => setTimeout(r, ms));

(async function () {
  let mp;
  const consoleErrors = [];
  try {
    mp = await automator.connect({ wsEndpoint: ENDPOINT });
    mp.on('console', function (m) {
      if (m && (m.type === 'error' || m.type === 'warn')) consoleErrors.push(m.type + ': ' + m.text);
    });
    console.log('已连接', ENDPOINT);

    for (let i = 0; i < PAGES.length; i++) {
      const p = PAGES[i];
      const before = consoleErrors.length;
      let err = '';
      try {
        // 关键：用 evaluate 内调 wx.reLaunch，不用 mp.reLaunch（兼容问题）
        const r = await mp.evaluate(function (url) {
          return new Promise(function (resolve) {
            wx.reLaunch({ url: '/' + url,
              success: function () { resolve({ ok: true }); },
              fail: function (e) { resolve({ ok: false, errMsg: e.errMsg }); } });
          });
        }, p);
        if (!r.ok) err = 'reLaunch ' + r.errMsg;
        await wait(450);
        const info = await mp.evaluate(function () {
          const pages = getCurrentPages();
          const cur = pages[pages.length - 1];
          return { route: cur ? cur.route : '', hasData: !!(cur && cur.data) };
        });
        if (info.route !== p) err = err || ('route=' + info.route);
        else if (!info.hasData) err = err || 'no page data';
      } catch (e) { err = String(e && (e.message || e)); }
      const newErrs = consoleErrors.slice(before);
      if (newErrs.length && !err) err = 'console: ' + newErrs.join(' | ');
      ok(!err, '渲染 ' + p, err);
    }

    console.log('\n==== 真机页面遍历：PASS ' + pass + ' / FAIL ' + fail + ' ====');
    if (consoleErrors.length) {
      console.log('console error/warn 共 ' + consoleErrors.length + ' 条：\n  ' + consoleErrors.slice(0, 15).join('\n  '));
    }
    await mp.disconnect();
    process.exit(fail > 0 ? 1 : 0);
  } catch (e) {
    console.error('失败：', e && (e.stack || e.message || e));
    process.exit(2);
  }
})();
