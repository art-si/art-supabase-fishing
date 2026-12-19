<p align="center">
  <img src="src/assets/images/logo.png" width="80" height="80" alt="钓友集" />
</p>

<h1 align="center">钓友集 · Web 管理后台</h1>

<p align="center">审核社区动态与评论，管理共享钓位，处理举报和水域线索。</p>

<p align="center">
  <a href="https://art-si.github.io/art-supabase-fishing/"><strong>打开后台</strong></a> ·
  <a href="design/console-guide.md">操作手册</a> ·
  <a href="https://gitee.com/art-si/art-supabase-fishing">Gitee</a> ·
  <a href="https://github.com/art-si/art-supabase-fishing">GitHub</a> ·
  <a href="README.en.md">English</a>
</p>

<p align="center">
  <a href="https://github.com/art-si/art-supabase-fishing/actions/workflows/pages.yml"><img src="https://github.com/art-si/art-supabase-fishing/actions/workflows/pages.yml/badge.svg?branch=master" alt="GitHub Pages 发布状态" /></a>
</p>

钓友集 Web 供社区审核员和站点管理员使用。它与移动端共用 Fishing 的账号、资料、附件和业务数据。审核员可以从工作台进入待处理队列，查看原文和附件，记录决定，再由移动端展示处理结果。

**首次登录**　先在钓友集移动端注册。使用手机号、钓友号或已验证邮箱和密码登录，也可使用已注册手机号接收验证码。普通钓友只能管理自己的资料和账号安全。项目负责人分配管理权限后，后台才会显示相应菜单。

![社区工作台展示待处理举报、动态与钓位数量，以及各类内容的审核入口。截图使用合成数据。](design/images/overview.png)

<p align="center"><sub>社区工作台预览 · 使用合成测试数据</sub></p>

## 常用工作

| 入口 | 可以做什么 |
| --- | --- |
| 工作台 | 查看待处理数量及今日新增，直接进入动态评论、钓位讨论或修改稿队列。 |
| 钓友圈 | 核对图文、视频和修改稿。点击评论数查看讨论上下文，审核或回复评论。 |
| 钓位管理 | 在钓位列表、讨论、禁钓提醒和官方禁钓区之间切换。按钓位类型、水域和垂钓状态筛选，在地图上选点。 |
| 举报 | 核对被举报内容的当前版本，确认成立或驳回。另行处理钓友主动共享的水域上报。 |
| 管理与安全 | 管理钓友资料、发言与评论权限，维护业务字典、菜单和审核角色，按权限查看操作记录。 |

[账号与权限](design/console-guide.md#功能与权限) · [地图与附件](design/console-guide.md#发布和互动) · [批量处理](design/console-guide.md#批量处理) · [评论设置](design/console-guide.md#评论设置)

### 哪些内容会公开

开启投稿审核后，系统按以下规则处理动态评论、钓位讨论及回复。全站开关、分区设置和个人限制仍然生效。

| 提交内容 | 处理方式 | 其他钓友何时可见 |
| --- | --- | --- |
| 明确合规的纯文字 | 自动发布 | 文字审核通过后 |
| 风险文字、结果不确定或服务异常 | 转人工复核 | 审核员通过后 |
| 新图片或视频 | 人工核对附件，图片不发送给文字 AI | 审核员通过后 |
| 已标记违规的相同图片 | Fishing 在站内匹配文件指纹并拦截 | 包含被拦截图的提交不能直接放行 |

举报提交后等待人工决定。驳回会保留内容原状，已经隐藏的内容不会因此恢复。审核员不能处理自己提交的举报或涉及自己内容的案件。后台不展示私人日志、隐蔽钓位坐标、个人水域上报原件或举报人身份。

[查看审核与举报流程](design/console-guide.md#投稿审核和水域上报) · [查看 H5 双账号验收记录](design/comment-moderation-acceptance.md)

## 本地开发

使用 Node.js 24，最低版本为 22.21。pnpm 版本由 [package.json](package.json) 固定为 11.28.2。先安装对应版本的 pnpm，然后运行以下命令。

```sh
git clone https://gitee.com/art-si/art-supabase-fishing.git
cd art-supabase-fishing
pnpm install --frozen-lockfile
pnpm dev
```

打开 [本地后台](http://127.0.0.1:3026/)。安装时需要能下载锁文件中指定的 Gitee 源码包。依赖安装后也可以用 `npm run dev` 启动。

> **数据环境**　仓库中的 `.env` 提供 Fishing 的公开连接配置。本地开发服务也连接线上项目，登录后保存的内容和权限会真实生效。调试审核流程时，优先使用下方的隔离浏览器测试。

### 配置

需要本机覆盖时，将 [.env.example](.env.example) 复制为 `.env.local`。浏览器构建中的 `VITE_*` 值可被访问者读取。请勿填写服务端密钥、密码、会话令牌或高德安全密钥。

| 变量 | 用途 |
| --- | --- |
| `VITE_SUPABASE_URL`、`VITE_SUPABASE_KEY` | 保留随仓库提供的 Fishing 地址和可公开密钥。角色由服务端判定。 |
| `VITE_AMAP_KEY` | 高德 Web JS 公开 Key，地图选点需要。正式站点须加入高德来源白名单。 |
| `VITE_AMAP_SERVICE_HOST` | 可选。覆盖默认的 Fishing 地图代理。 |
| `FISHING_MOBILE_ROOT` | 可选。本地 H5 仓库绝对路径。仅在回环地址使用可信的本地地图代理，缺失时使用 Fishing 服务。 |
| `VITE_BASE_URL` | 默认 `/`，部署到子目录时保留首尾斜线。 |
| `VITE_OUT_DIR` | 默认 `docs`。构建会清空该目录，项目文档放在 `design/`。 |

### 验证

```sh
pnpm check
pnpm exec playwright install chromium
pnpm build
pnpm test:e2e
```

- `pnpm check` 检查公共组件复用边界、类型、代码风格和界面规则，并运行单元测试。
- Playwright 使用构建产物，在 Chromium 中拦截接口并加载合成数据。缺少高德 Key 时，可仅在测试终端中设置 `VITE_AMAP_KEY=playwright-local-stub` 后构建。测试产物不能用于发布。
- [数据库事务测试](supabase/tests/)依赖已有的 Fishing 数据结构，须在授权环境中完整执行至回滚。浏览器测试、数据库验证和真实账号验收各自独立。

## 发布到 GitHub Pages

[Gitee 主仓库](https://gitee.com/art-si/art-supabase-fishing)的 `master` 同步至 GitHub 后，[发布工作流](.github/workflows/pages.yml)安装锁定依赖，执行检查，并按 Pages 返回的子目录构建。只有入口资源和行政区数据通过校验，才会上传 `docs/` 产物并发布。

- **站点**　[https://art-si.github.io/art-supabase-fishing/](https://art-si.github.io/art-supabase-fishing/)，使用 Hash 路由。
- **仓库设置**　Pages 的发布源选 GitHub Actions。在 Actions 仓库变量中设置 `VITE_AMAP_KEY`。域名变更后同步检查高德来源和 Fishing Auth 的回跳地址，保留移动端已有地址。
- **重新发布**　在 [Deploy Fishing Web](https://github.com/art-si/art-supabase-fishing/actions/workflows/pages.yml) 选择 `master` 手动运行。回退时在 Gitee 撤销有问题的提交，等待镜像同步并核对部署提交号。
- **服务端**　该工作流只发布 Web 静态文件。数据库迁移、Edge Functions 和邮件模板分别管理。涉及接口变更时，先核对[后端依赖与上线顺序](design/console-guide.md#开发与部署参考)，再发布前端。

## 代码与文档

本项目使用 Vue 3、TypeScript、Vite 和 Supabase。固定版本的 `art-supabase-pro` 提供布局、主题、路由注册和公共组件。Fishing 负责业务页面、会话、权限与数据读写。

| 路径 | 内容 |
| --- | --- |
| [src/views](src/views/) | 工作台、社区、钓位、账号和系统管理页面 |
| [src/api](src/api/) · [src/domain](src/domain/) | Fishing 接口、权限映射、表单与业务规则 |
| [src/router](src/router/) · [src/store](src/store/) | 动态菜单、页面注册与登录会话 |
| [supabase](supabase/) | Web 增量迁移、审核函数、邮件模板和事务验证 |
| [tests](tests/) | 单元测试、浏览器测试和合成数据 |

[操作与维护手册](design/console-guide.md) · [Web 与 H5 联查](design/web-h5-workflow-review.md) · [菜单与角色](design/menu-role-access-assessment.md) · [Pro 复用边界](design/pro-ui-reuse-assessment.md) · [水域数据来源与许可](src/assets/water-index/manifest.json)
