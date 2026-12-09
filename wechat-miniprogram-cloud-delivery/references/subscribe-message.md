# 微信订阅消息配置（不编造 ID 与字段名）

## 三条铁律

1. **模板 ID 必须在小程序后台从公共模板库选用后复制**，或用云调用按真实公共模板 `tid + kidList` 创建。凭空编一个假 ID 会导致推送必然失败。
2. **字段名 key（thing1/phrase2/time3...）必须从该模板的真实 content 读取**，不能按中文关键词猜。猜错微信直接拒收。
3. 用户给的关键词是**中文名**（如「审核结果」），接口要的是**字段名 key**——两者不同，需要映射。

## 可靠方案：运行时自动同步字段名

不要让手填字段名。做法：

1. 把用户提供的真实模板 ID 写进云函数默认配置（可被环境变量覆盖）：
```js
subscribeTemplateId: process.env.SUBSCRIBE_TEMPLATE_ID || 'Wi0iCNA-真实ID',
```

2. 云函数加 `syncSubscribeTemplate` action，用云调用拉取模板 content：
```js
const r = await cloud.openapi.subscribeMessage.getTemplateList({});
// r.data.list[] 里按 priTmplId 找到目标模板，取 content
// content 形如 "注册者:{{thing1.DATA}}\n审核结果:{{phrase2.DATA}}"
// 正则解析 /(.+?):\{\{(\w+)\.DATA\}\}/g 得到 { 中文标签: key }
```

3. 按中文关键词语义映射到业务池键：
```
注册者→name  审核结果→status  审核人→reviewer
审核时间→time  备注→remark
```

4. 映射结果写进 `settings.subscribeFieldMap`，发送时按此构造 data。

**关键**：字段名来自微信返回的 content，不是猜的。若微信返回的标签与预设词不完全一致，未识别字段安全跳过（不臆造），其余照常推送。

## 权限声明（config.json）

云函数 `cloudfunctions/api/config.json` 必须声明，否则推送必然失败：
```json
{
  "permissions": {
    "openapi": ["subscribeMessage.send", "subscribeMessage.getTemplateList"]
  }
}
```
漏 `send` 是最常见的真 bug——配好了模板 ID 也发不出去。

## 消息环境

`miniprogramState` 可配置，默认 `trial`（体验版可收推送），正式发布切 `formal`：
```js
subscribeMiniprogramState: 'trial'
```

## 发送逻辑

```js
await cloud.openapi.subscribeMessage.send({
  touser: openid,
  templateId: tplId,
  page: 'pages/customers/customers',
  miniprogramState: s.subscribeMiniprogramState,
  lang: 'zh_CN',
  data: {
    [fieldMap.name]:     { value: name },
    [fieldMap.status]:   { value: '待审核' },
    [fieldMap.reviewer]: { value: '调度负责人' },
    [fieldMap.time]:     { value: now }
  }
});
```
单个接收人失败要 catch 静默，不影响其他人和主流程。

## 授权与降级

- 订阅消息只能发给**主动授权过的用户**。调度端加「开启审核通知」按钮：点一次先 `syncSubscribeTemplate` 同步字段，再 `wx.requestSubscribeMessage` 拉起授权。
- 模板未配置/同步失败/未授权 → 全部静默降级为**站内待审核提醒**，审核流程不受影响。这是必须有的兜底。

## 真机验证限制

`getTemplateList` 必须在真实小程序账号下执行。模拟器 guest 身份调会返回「仅负责人可操作」，无法当场验证真实拉取。要在报告里如实说明：首次在体验版负责人点「审核通知」时才真实拉取。
