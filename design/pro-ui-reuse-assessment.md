# Fishing 与 Web Pro 的复用边界

Fishing 使用 [package.json](../package.json) 中固定的 Pro 提交。两个项目共用管理界面，分别提供数据、权限和业务操作。Fishing 只连接自己的 Supabase 项目，沿用移动端用户 UUID。业务约束见[菜单与角色授权评估](menu-role-access-assessment.md)。

## 六项改造

| 范围 | Pro 提供 | Fishing 负责 |
| --- | --- | --- |
| 依赖与入口 | 提供源码包、构建和类型检查脚本、主题、布局 | 从 `e525e151` 对齐后升级固定提交，保留品牌和环境配置，构建至 `docs/` |
| 字典 | `DictionaryWorkspace`、树内新增入口、筛选、表格和操作列，用户 Store 按注入的字典查询 | 通过 `dictionarySourceKey` 提供目录、共享和自定义选项、操作权限和版本。保留历史值 |
| 角色 | `RoleWorkspace`、`roleColumns`、`RolePermissionDialog`、选择、搜索、变更原因和冲突重载 | 限制固定管理员、审核员可选菜单和成员，按打开时的版本提交 |
| 菜单 | `MenuWorkspace`、指标、树表、详情、排序和编辑控件 | 映射允许的页面，校验保护项、合法父级和同级节点版本。隐藏保留直链，停用撤销访问 |
| 框架 | 登录布局、表单和渠道，设置面板，路由初始化、动态注册、刷新、撤权清理和错误恢复 | 注册业务视图，提供会话、菜单快照、账号页及旧链接跳转规则 |
| 清理与验证 | `@/management` 导出管理组件，`@/components/core/views/login` 导出登录控件 | 删除重复守卫、菜单排序弹窗、字典接口别名和设置面板补丁。由 Pro 构建配置把 `@/router` 指向本应用的路由实例 |

## 其他通用界面

钓友管理、社区与水域列表使用 `ManagementWorkspace`。Pro 同一组件也服务用户、组织、角色和菜单。钓友列表通过 `UserIdentityCell` 显示账号，业务分区使用 `ManagementSectionSwitcher`。Pro 还导出个人中心、组织身份列和网站展示字段，按需要接入。

启动使用 `createSessionViteConfig`、`bootstrapSessionApp` 和 `createSessionRouter`。框架负责公共加载画面、账号页和登录页路由、异常恢复、会话重检和工作区状态。Fishing 负责审核权限、菜单数据、身份恢复和移动端账号绑定。可查阅 [Pro 接入说明](https://gitee.com/art-si/art-supabase-pro/blob/4b7593706b57ca7dd142635a3e863242a2ba2f83/src/management.md)。

## 后续扩展

- 通用样式、键盘行为、焦点和表格交互在 Pro 的原组件上维护。字典使用 `DictionaryEditor`，角色使用 `RoleDefinitionDialog` 和 `RoleUserDialog`。菜单编辑使用 `MenuEditor` 与 `createMenuEditorItems`，复用父级、标识、地址、组件、图标、排序和页面行为。目录创建和移动通过 `createMenuFields` 复用同一组字段。业务项目提供可用能力、数据源与提交逻辑。
- 目录树悬停和键盘聚焦时在节点上显示操作。移动端共用类型不能改名和删除，可维护的选项支持直接新增。自定义类型删除前须先清空关联项。菜单排序复用完整树，`MenuOrderSource` 限制同级拖动，放下后确认原因，取消和版本冲突都还原原顺序。
- Fishing 的页面适配器位于 [字典](../src/views/system/dictionaries/index.vue)、[角色](../src/views/system/roles/index.vue)、[菜单](../src/views/system/menus/index.vue)。鉴权和会话接入点见 [main.ts](../src/main.ts) 和 [路由入口](../src/router/index.ts)。后端仍需校验权限、版本和操作原因。
- 升级 Pro 时同步更新固定提交、锁文件和安装依赖，运行 `pnpm check`、`pnpm build` 和 `pnpm test:e2e`。浏览器测试使用模拟数据，地图用例需在构建时提供 Web JS Key 并由测试替代地图 SDK。真实登录和数据库事务需分别验证。
