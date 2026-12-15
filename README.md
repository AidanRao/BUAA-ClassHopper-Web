# BUAA ClassHopper Web

移动端课表查询、即时签到、公告和广告。React + TypeScript + React Router + TanStack Query，UI 使用 shadcn/ui、Tailwind CSS 与 Radix Colors。Web 直接展示 iclass-service 已合并的课表，不额外合并连续课程。

## 本地运行

使用 Node **22.x**，本地已在 22.23.0 验证。推荐 `nvm use`。

```sh
npm ci
cp .env.example .env.development.local
# 填写现有 BUAA ClassHopper 公共 client ID
npm run dev
```

默认地址 `http://127.0.0.1:5180`。Vite 的本地同源代理将用户 API 转发到本地 API Platform `http://127.0.0.1:5173`；请同时启动该服务，并按 API Platform 的 `docs/classhopper-web.md` 设置测试 iClass 服务、KV 和服务调用 HMAC 密钥；授权与签到租约均使用现有 KV，不需要新增数据库迁移。

开发环境默认使用测试 SSO；Web client 必须配置 audience `api-platform-buaa-classhopper`，同时精确登记 Web 的 `/oauth/callback` 回调。保留 Android 原有回调；公共 client 不设置 secret。

| 环境变量                | 用途                                             |
| ----------------------- | ------------------------------------------------ |
| `SSO_ISSUER`            | 固定 SSO 源地址，必须 HTTPS，不含路径和凭据      |
| `SSO_CLIENT_ID`         | 与 Android 复用的公共 OAuth client ID            |
| `API_PLATFORM_BASE_URL` | 固定 API Platform 源地址；本地允许 loopback HTTP |
| `VITE_ANALYTICS_APP_ID` | 公开的事件统计应用 ID；构建时读取，留空关闭统计 |

生产配置由 Vercel Function 的 `/app-config` 在运行时返回公开的 issuer 和 client ID，浏览器不读取服务端密钥。`/oauth/token`、`/oauth/userinfo` 和允许的 `/api/buaa-classhopper/...` 请求通过固定目标代理；不提供任意 URL、管理 API 或登录 Cookie 转发。公告代理移除 Authorization。广告代理只为已接入的两个广告位转发可选的 Bearer 凭证。两者均不转发 Cookie。

## 路由和业务

- `/`：系统宣传首页，提供网页版入口与 Android 下载，不依赖登录服务配置。
- `/privacy-and-terms`：供 App 内置浏览器打开的用户协议与隐私页面，无需登录，不请求 `/app-config` 或初始化 SSO，支持系统深浅色与手机安全区。正文和联系方式维护在 `src/pages/privacy-and-terms.tsx`。
- `/app`、`/app/schedule`：跳转到北京时间当天。
- `/app/schedule/:date`：周历与当日课表；选择日期保存在 URL。
- `/app/schedule/:date/:courseScheduleId`：课程详情和签到，支持直接打开、刷新与返回原日期。
- `/app/announcements`、`/app/announcements/:id`：匿名公告列表与 Markdown 详情。
- `/app/account`：SSO 账号、iClass 授权状态和退出登录。
- `/app/login`：自动前往 SSO，登录后返回 `/app` 内的原页面。
- `/oauth/callback`：保留已登记的 PKCE 回调地址，完成一次性回调校验。

首页图片集中维护在 `src/pages/home.tsx` 的 `homeImages`：`hero` 使用 Android 首页截图，`reservation` 使用预约签到截图，原图保存在 `public/images/`；`schedule` 暂留 4:3 空白画框。填入 `src` 和原图 `width`、`height` 即可展示，截图按原始比例完整显示，不裁切。未填写时不请求图片。Android 下载地址由同文件的 `androidDownloadUrl` 维护。

登录需要浏览器支持 Web Crypto、Web Locks、localStorage 和 sessionStorage，跨标签页状态通过 BroadcastChannel 同步。Access Token 只放内存；Refresh Token 存在 `classhopper.session.v1`，会串行轮换；state、PKCE verifier 和站内返回地址只放 sessionStorage。明确拒绝刷新时退出，网络故障保留 Refresh Token。点击退出登录时先清除本站凭据和用户缓存，再前往 SSO 的 `/logout` 页面；用户在 SSO 确认退出后，由 SSO 注销全局会话。此流程与 Android 版一致，不撤销 iClass 授权。

App 必须在用户明确授权后调用 API Platform 的 `PUT /api/buaa-classhopper/v1/iclass/authorization`，请求体为 `{ loginName }`。API Platform 使用 iClass 登录响应获取姓名、学号和学院，随授权凭据和授权时间按 SSO JWT sub 保存到 KV。Web 通过 `GET /v1/iclass/authorization` 获取授权状态和 `identity`，在账号页展示北航身份。API 仅在服务端使用 `loginName`。KV 更新与撤销存在跨节点传播延迟。

签到前由 API Platform 再次核对该用户对应日期的课表。正常签到时段为北京时间课前 10 分钟到课程结束，时段外需要用户确认后尝试；结果不明先刷新课表，不自动重放 POST。

## 广告

两个广告位在会话恢复结束后读取当前有效的 SSO Access Token，沿用提前 30 秒失效的判断。广告请求不刷新令牌、不重试认证、不清除登录状态。登录、退出或换号时清理旧广告查询并按新身份请求。平台仅以验证后的 SSO ID 匹配人群，缺失或无效凭证按匿名处理，可命中「不在人群中」投放。

在 API Platform 的 `buaa-classhopper` 下创建 `web-schedule-banner`，并配置图片素材、活动与投放。周历下方支持 `banner`（展示首条投放）和 `carousel`（按接口顺序每 6 秒切换，手动切换后等待 10 秒再播放下一张）。`showAdLabel` 按投放控制「广告」角标，缺省时显示。图片加载失败时跳过该素材，无可用图片时隐藏广告位。图片与目标链接仅使用 HTTP/HTTPS。可交互广告链接参与通用点击统计。

「Web 顶部文字横幅」使用独立的 `web-app-text-banner` 广告位，格式为 `banner`。创建「文字横幅」素材并配置投放后，`/app` 下的页面会在 App 内容区顶部显示等宽横幅，下方内容随之下移。填写 HTTP/HTTPS 点击地址后整条可点，右侧显示按钮文案或默认箭头。无有效投放时隐藏文字横幅。`backgroundColor` 和 `textColor` 接收 `0xAARRGGBB` 字符串，例如 `"0xFFF4FBF6"`。

## 使用统计

使用锁定版本 `@aidanrao/event-analytics@0.2.0`，浏览器直接向 `https://events.aidanrao.top/v1/events` 上报。设置公开构建变量 `VITE_ANALYTICS_APP_ID` 后启用；为空或不符合 1–64 位字母、数字、下划线及连字符的 ID 时关闭。`appVersion` 来自本项目 `package.json`，不使用 SDK 版本。修改该变量后需要重新构建并部署；不要填入密钥或沿用 SDK 的示例 App ID。

采集宣传首页和 `/app` 的页面访问、可见停留、异常及交互点击，使用稳定的页面分类与主要操作标识。不采集隐私页、OAuth 回调页或仅用于跳转的入口路由。课程详情 Sheet 不产生额外页面访问。自动请求、性能、滚动及通用元素曝光采集未开启。页面 URL 不携带 query 或 hash，统计事件不读取表单值、请求体、请求头、姓名或邮箱。异常消息与堆栈属于诊断内容，业务代码应避免将凭据写入异常。

顶部文字横幅与课表图片广告上报 `ad_impression` 和 `ad_click`，使用广告投放 ID 和同次展示共用的 `show_id`。页面在前台且至少一半广告区域进入视口时计入曝光，图片广告还需加载成功。广告报表使用 public-api 的 `EVENT_ANALYTICS_APP_IDS` 映射查询，Web 构建变量需要与对应环境中 `buaa-classhopper` 的映射值一致。

点击手动签到或重试时上报 `iclass_sign_requested`，签到结束或用户取消超时段确认时上报 `iclass_sign_finished`。两者通过 `attempt_id` 关联，每次重试生成新 ID。结束事件记录确认状态、结果和执行耗时，结果区分成功、已签到、失败、结果未确认和取消。Web 不上传网络诊断、课程信息或服务端错误原文。

每条事件携带持久化的浏览器标识 `identity.web_id`；`identity.user_id` 对应常见埋点中的 `user_unique_id`：未登录时使用 `web_id`，验证登录后使用 `profile.id`，退出或失效时恢复为原来的 `web_id`。`identity.anonymous_id` 与 `web_id` 相同，不生成第二个浏览器标识；标签页会话仍由 SDK 管理。浏览器标识按接收地址和 App ID 隔离保存在 localStorage，存储受限时退化为页面内存，清除站点数据后会重新生成。独立打开首页不会初始化 SSO，因此使用 `web_id` 作为用户身份。访客事件也计入用户数与留存；已经上报的访客事件不会自动合并到登录账号。

Web 与 Android 共用统计 App：将 `VITE_ANALYTICS_APP_ID` 设置为 Android 的 `ANALYTICS_APP_ID`，在该应用的 Origin 白名单中增加 Web Origin，同时保留 Android 需要的 `allow_no_origin: true`。事件可通过 `context.platform` 区分 Web 和 Android。Android 当前使用设备 ID，Web 登录后使用账号 ID，因此共用 App 不代表跨端用户自动去重；同一浏览器登录前后的身份也可能分别计入用户数。

事件服务中对应应用必须允许实际 Web Origin（协议、域名和端口），按需添加生产、固定 Preview、本地 `http://127.0.0.1:5180` 及预览 `http://127.0.0.1:5181`，并保证跨域预检可通过。Web 的 CSP 仅额外放行 `https://events.aidanrao.top`，不通过本站网关转发。上报失败不影响登录、查询或签到；SDK 使用内存队列，离开页面时只尝试发送，不保证送达，也不提供离线补报。HTTP 202 仅表示接收成功，实际入库需要另行验证。

## 验证与构建

```sh
npm run typecheck
npm test
npm run build
npm run preview
```

`npm run build` 生成 `dist/` 静态资源，公告模块按需加载。Vercel 部署时另行构建 `api/gateway.ts`，运行在 Node.js 22；该函数与 Vite 本地代理共用 `server/proxy.ts`。`npm run preview` 在本地预览静态产物，并通过 Node HTTP 代理处理同源 API，不模拟完整 Vercel 路由平台。生产 CSP 限制脚本为同源，请求允许同源与指定事件统计域名，并禁止嵌入；开发模式放行 Vite 自身的预处理脚本。

组件和单元测试使用模拟 SSO、上游课表及签到响应，不会提交真实签到。浏览器验收包含 320、375、390、430px 布局；验证记录见 `docs/verification.md`。浏览器截图位于忽略目录 `output/playwright/`。

## Vercel 发布

前端静态资源与同源网关部署到 Vercel；API Platform、KV 授权和私网 iClass 调用继续运行在 Cloudflare。Web 不需要 Cloudflare bindings、数据库或服务端 client secret。

1. 在 Vercel 导入本仓库，Framework Preset 选择 **Vite**，Node.js 选择 **22.x**。构建命令 `npm run build`，输出目录 `dist`；`vercel.json` 已声明这些配置。
2. 在 Vercel 项目的 Environment Variables 中设置 `SSO_ISSUER`、`SSO_CLIENT_ID` 和 `API_PLATFORM_BASE_URL`，分别选择需要的 Development、Preview、Production 环境。生产 API 与 SSO 均使用 HTTPS 源地址。这些变量由 Function 运行时读取，不使用 `VITE_` 前缀。
   需要统计时另设公开构建变量 `VITE_ANALYTICS_APP_ID`，并在事件服务允许对应 Web Origin；该变量会写入浏览器产物。
3. 给生产环境绑定确定的 Web 域名，在现有 SSO 公共 client 中精确登记 `https://<Web 域名>/oauth/callback`，保留 Android 回调。Preview 联调也需要固定域名和独立精确登记，不能直接依赖每次变化的预览 URL。未登记的预览地址只能验收匿名页面。
4. 先发布 API Platform 的接口并配置服务调用 HMAC 密钥，准备 `web-schedule-banner` 广告位；本次新增能力只使用现有 KV，不新增 D1 migration。
5. 执行类型检查、测试与构建后，可通过 Vercel Git 集成发布；或在明确选择并关联项目后运行 `npm run deploy`。后者执行 **生产部署**。仓库不会自动创建或关联线上项目。
6. Android 显式授权入口已接入“设置 → 账号资料 → 授权网页端”。正式开放前用真实账号验收 SSO、App 授权、课表、撤销和真实签到；本地模拟验证不能替代该步骤。

`vercel.json` 将 `/app-config`、`/oauth/token`、`/oauth/userinfo` 和 `/api/...` 交给固定目标网关；其余页面路径回退到 SPA，静态文件优先。未知业务 API 返回 JSON 404，不回退为 HTML。SSO 登录页仍由浏览器直接跳转访问。

Functions 最大运行时间为 60 秒，上游请求超时为 35 秒；个人响应和配置接口均 `no-store`。静态页面安全响应头由 Vercel 配置设置。网关不转发 SSO 登录 Cookie，不开放 Android 的授权写入接口，也不提供任意目标代理。

常规本地开发不需要 Vercel 账号。需要平台本地模拟时，先手动关联正确的项目并获取 Development 环境配置，再运行 `npm run dev:vercel`。本地 `.env` 文件不会自动同步至 Vercel；修改平台环境变量后需重新部署相应环境。

当前仓库不包含 Android 或 iclass-service 的改动，也不会自动创建生产 client 或广告投放。
