# AI 账号库与检查接口

管理员在「AI 账号库」录入平台和账号标识。账号标识用于与你的检查工具匹配，可以填邮箱或你们自己的账号编号。销售时在后台标记已售，退回库存的账号重新进入待确认状态。库内的可用、待确认和已封禁数量按平台汇总。

通过 [OpenAPI 规格](../public/ai-account-check.openapi.json) 导入两个操作。测试站通过本机转发使用 http://127.0.0.1:3001，正式发布后使用 https://aisubscr.com。将每个环境的专用令牌填入工具的 Bearer 鉴权配置。服务器从 AI_ACCOUNT_CHECK_TOKEN 读取令牌，长度至少 32 个字符。建议将令牌按工具的秘密配置保存。

## 检查工具工作流

1. 调用 GET /api/integrations/ai-accounts 获取在库账号。可用 platform 过滤平台，也可用 checkedBefore 取回尚未检查或早于指定时间检查的账号。响应有 nextCursor 时继续下一页，后续请求保留相同筛选条件。
2. 用 platform 与 accountRef 匹配工具里已有的账号。确认可用提交 ACTIVE，平台明确显示封禁提交 BANNED。遇到网络错误、验证提示或其他不确定结果时，保留当前状态。
3. 对每个已确认结果向 PATCH /api/integrations/ai-accounts/{id}/status 提交 checkStatus 和 ISO 8601 格式的实际检查时间 checkedAt。请求可携带 Z 或带偏移的时间。服务器接受最多超前 60 秒的时钟差。
4. 相同时间与状态重试会返回 applied 为 false。ACCOUNT_SOLD 表示账号已售，STALE_CHECK 表示结果已过期或与同一时间的记录冲突。碰到这两个结果时继续处理下一条。临时错误可使用同一份结果重试。

## 写回请求示例

~~~json
{
  "checkStatus": "BANNED",
  "checkedAt": "2026-12-04T22:00:00Z"
}
~~~

接口读写范围为在库账号的标识和检查结果。检查工具保留自己的账号登录资料。网站保留最近检查时间与来源，人工录入、销售状态变更和人工检查写入后台审计日志。
