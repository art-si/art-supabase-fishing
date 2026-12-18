# 钓友集 Web 管理后台

- 只使用 .mcp.json 指向的 Fishing 项目 jupuypvmgjpnpntfetqv。Web 与移动端共用同一用户 UUID、资料和业务数据。禁止接入企业 Pro 身份中心、租户或业务数据库。
- Web Pro 由 package.json 固定版本提供。按已链接的 project-code-quality、art-supabase-pro-conventions、professional-ui-quality 与 supabase 技能工作。共享界面、布局、主题、路由注册和交互组件从包导入；业务留在本仓。不要改 node_modules 或复制公共源码。
- 仅用可公开密钥和当前账号会话。角色来自数据库。站点管理员资格由项目负责人指定，禁止按手机号、邮箱、昵称或用户可写的 metadata 自动授权。
- 只审核共享内容。不能把私人日志、个人水域上报、隐蔽钓位坐标或举报人身份加入管理列表。不得代用户验证手机号、邮箱。保留自审拦截、处理说明、撤权及版本冲突校验。
- Web 专属 SQL 迁移和事务验证在 supabase/ 下。与移动端共用的线上函数变动要验证移动端的读写契约。使用项目级 MCP 部署，回读并检查 advisors。不要把 .env.local、人员账号、真实用户数据、会话、签名 URL 或服务端密钥写入仓库。
- 提交前执行 pnpm check、pnpm build、pnpm test:e2e，区分模拟浏览器测试、数据库事务测试和真实登录。不要自动发送验证码、改变真实内容或开启全站评论。
