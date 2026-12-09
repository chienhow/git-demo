# 微信开发者工具 CLI 与真机自动化踩坑

全部来自实战，不是推测。Windows 环境，微信开发者工具 2.02.x。

## 工具路径

```
C:/Program Files (x86)/Tencent/微信web开发者工具/cli.bat
```

用 PowerShell 调用，不要 Bash 直调——路径含空格，Bash 会报 `'C:\Program'` 错。
```powershell
Set-Location "C:\Program Files (x86)\Tencent\微信web开发者工具"
& ".\cli.bat" <命令>
```

CLI 输出里的中文乱码、DeprecationWarning、`NativeCommandError` 都是正常的，不影响结果，看关键返回行即可。

## 登录与服务端口

- `cli islogin` → `{"login":true}` 表示已登录（无需扫码）。
- **服务端口**（如 61551）需在 IDE 内手动开一次：项目列表右上角齿轮 → 设置 → 安全 → 服务端口。端口动态，每次可能不同，从 CLI 输出 `IDE server has started, listening on http://127.0.0.1:XXXXX` 读取。
- 所有 CLI 命令都带 `--port <服务端口>` 显式指定，避免自动探测失败。

## 常用命令

```powershell
# 打开项目
& ".\cli.bat" open --project "<项目绝对路径>" --port 61551

# 真实编译 + 出二维码
& ".\cli.bat" preview --project "<path>" --port 61551 --qr-format image --qr-output "<qr.png>" --info-output "<info.json>"

# 部署云函数
& ".\cli.bat" cloud functions deploy --env "cloud1-xxxxx" -r --names api --project "<path>"

# 上传体验版（不可逆，需确认）
& ".\cli.bat" upload -v 3.0.0 -d "版本说明" --project "<path>"

# 查云环境
& ".\cli.bat" cloud env list --project "<path>"
```

CLI **没有** `cloud functions invoke` 能力——想调用云函数只能走模拟器自动化端口。

## 坑 1：CLI 调 reg.exe 被安全软件拦

症状：`--check` 或部署时命令被 SIGTERM 终止，提示程序黑名单。
原因：CLI 内部调 `reg.exe` 查安装路径，被安全软件列入程序黑名单。
解法：让用户从「安全中心 → 命令安全 → 程序黑名单」移除 `reg.exe`。**不要反复重试**（沙箱/非沙箱都拦）。

## 坑 2：自动化端口 9420 起不来（反复踩）

这是最坑的一个，正确做法三条同时满足：

```powershell
# 1. 必须显式带 --port 指向 IDE 服务端口
# 2. 不能用 | Out-String 等管道——管道会让 CLI 输出后进程退出，端口随即掉线
# 3. 后台常驻运行
& ".\cli.bat" auto --project "<path>" --auto-port 9420 --port 61551
```

- 错误做法：`& ".\cli.bat" auto ... | Out-String` —— 命令返回 autoPort 后进程结束，9420 监听消失。
- 验证就绪：`Get-NetTCPConnection -LocalPort 9420 -State Listen`，循环等待，不要空 sleep。
- 读输出用 `TaskOutput`（后台任务），不要靠端口猜测。

## 坑 3：自动化会话被污染

症状：注入代码后所有页面 reLaunch 报 `Uncaught [object Object]`，但页面本身无 JS 异常。
原因：在 `mp.evaluate` 里调 `App({onError:...})` 覆盖了原 App 定义，导致 globalData 丢失、页面 onLoad 抛错。
解法：`cli close --project <path>` → `cli open --project <path>` → 重新 `cli auto`，开干净会话。**不要**在 evaluate 里重新定义 App。

## 坑 4：automator 的 mp.reLaunch 兼容问题

症状：`mp.reLaunch({url})` 报 `Uncaught [object Object]`，但页面内直接调 `wx.reLaunch` 成功。
解法：用 `mp.evaluate` 内调 `wx.reLaunch`：
```js
await mp.evaluate(function(url){
  return new Promise(function(resolve){
    wx.reLaunch({ url:'/'+url,
      success:function(){resolve({ok:true});},
      fail:function(e){resolve({ok:false,errMsg:e.errMsg});} });
  });
}, pagePath);
```
其他 API 注意：`mp.currentPage().path` 是**属性不是方法**（`path()` 会报 not a function）。

## 坑 5：模块解析路径

`miniprogram-automator` 装在 `tools/node_modules/` 下。从项目根用 `node -e "require(...)"` 找不到，要在 `tools/` 目录放脚本再 `node tools/xxx.js`，脚本内 `require('miniprogram-automator')` 才能解析。

## 坑 6：共用云环境

新副本与旧项目共用 AppID/云环境时，部署新 `api` 会覆盖线上旧云函数。若需完全隔离，改 `miniprogram/app.js` 的 `env` 为独立环境 ID。部署前明确告知用户这个影响。
