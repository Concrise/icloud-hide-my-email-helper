# iCloud 隐藏邮件地址助手

本目录包含一个 userscript：`icloud-hide-my-email-helper.user.js`。

它绕开 `icloud.com.cn` 的中文页面渲染问题，在 iCloud 页面右下角提供一个独立管理面板。脚本只在当前浏览器页面里运行，复用你已经登录的 iCloud 会话，不上传 Apple ID、密码、验证码、cookie 或隐藏邮箱列表。

## 已验证结果

- GitHub Raw 最新版安装链接：`https://raw.githubusercontent.com/Concrise/icloud-hide-my-email-helper/main/icloud-hide-my-email-helper.user.js`。
- 统一发布中心镜像安装链接：`https://scripts.e-perfumy.eu.org/userscripts/icloud-hme/latest.user.js`。
- 旧 Cloudflare Pages 最新版安装链接：`https://icloud-hme-helper.e-perfumy.eu.org/latest.user.js`；该脚本已把更新地址指向新版安装入口。
- 兼容旧安装链接：`https://icloud-hme-helper.e-perfumy.eu.org/icloud-hme-cn-helper.user.js`。
- 历史版本从 `0.3.2` 开始保留，例如：`https://scripts.e-perfumy.eu.org/userscripts/icloud-hme/0.3.2.user.js`、`https://scripts.e-perfumy.eu.org/userscripts/icloud-hme/0.3.4.user.js`。
- Pages 项目名：`icloud-hme-helper`；自定义域名：`icloud-hme-helper.e-perfumy.eu.org`。
- 脚本猫、Tampermonkey、Violentmonkey 导入时必须使用 `.user.js` 原始脚本链接；根路径 `/` 已重定向到该脚本，但最稳妥仍是复制完整 `.user.js` 链接。
- 国区账号可用端点：`setup.icloud.com.cn` 自动发现 `premiummailsettings`，本次实测服务主机为 `p217-maildomainws.icloud.com.cn`。
- `0.2.0` 起网络层对齐 `Aries-by/iCloud-Hide-My-Email-` 的可用实现：优先使用 `GM_xmlhttpRequest`，带 `withCredentials: true`、`Origin: https://www.icloud.com.cn` 和 `clientBuildNumber/clientId` 查询参数。
- `0.2.1` 增加按标签筛选管理、当前页全选/取消选择和每页最大展示数设置。
- `0.3.3` 修复移动端/脚本猫环境下面板主体滚动区被截断的问题。
- `0.3.4` 改为大尺寸管理面板，桌面端覆盖大半屏，移动端基本全屏，方便管理多个邮箱。
- 底层接口已验证：读取列表、创建、编辑标签/备注、停用、恢复、停用后删除。
- UI 已验证：通过面板创建一个 `opencode-ui-test-*` 临时地址，再停用并删除，最终列表恢复为 6 个停用地址。
- 最终确认：测试后没有留下启用地址或测试地址。

## 功能

- 刷新并查看全部 Hide My Email 地址。
- 搜索地址、标签、备注。
- 按标签筛选管理，标签下拉会显示该标签总数和启用数。
- 设置一页最大展示数：10、20、50、100、200。
- 对当前页面全选或取消当前页选择，避免误选全部筛选结果。
- 快速随机创建：一键生成 `quick-时间戳-随机码` 标签并创建地址，适合临时注册。
- 按指定标签创建新地址，支持设置数量批量创建，并尝试复制到剪贴板。
- 编辑标签和备注。
- 单个停用、恢复、删除停用地址。
- 单个“停用并删除”。
- 多选后批量停用、批量删除停用地址、批量停用并删除。
- 导出 CSV。

## Windows 安装

1. 在 Edge/Chrome 安装 Tampermonkey 或 Violentmonkey。
2. 打开安装链接：`https://raw.githubusercontent.com/Concrise/icloud-hide-my-email-helper/main/icloud-hide-my-email-helper.user.js`。
3. 打开 `https://www.icloud.com.cn/icloudplus/` 并登录。
4. 页面右下角会出现“隐藏邮箱”按钮。

## Android 安装

Android Chrome 不支持扩展，建议使用以下任一组合：

- 脚本猫 + 支持用户脚本的浏览器环境，导入链接使用 `https://raw.githubusercontent.com/Concrise/icloud-hide-my-email-helper/main/icloud-hide-my-email-helper.user.js`。
- Firefox Android + Tampermonkey/Violentmonkey。
- Kiwi Browser + Tampermonkey。
- Lemur Browser + Tampermonkey。

安装 userscript 后，打开 `https://www.icloud.com.cn/icloudplus/`，登录后使用右下角“隐藏邮箱”按钮。移动端面板做了窄屏适配。

## 安全边界

- 脚本权限只用于当前页面和 Apple/iCloud 域名。`0.2.0` 起默认使用 `GM_xmlhttpRequest` 发送 iCloud 请求；`@connect` 仅允许 `icloud.com`、`icloud.com.cn` 及其子域。
- 脚本只匹配 `https://www.icloud.com.cn/*` 和 `https://www.icloud.com/*`。
- 脚本只调用 Apple/iCloud 当前页面可访问的接口。
- Apple 官方文档未公开 Hide My Email 创建频率阈值；Apple Discussions 有用户反馈“2 个/分钟、10 个/小时”和短时间 20 个触发 `Email Limit Reached`。因此脚本默认批量快速创建最多 10 个，多个地址之间等待 35 秒。
- 永久删除前会弹出确认框。
- 批量删除建议先导出 CSV。

## 故障排查

- 如果 Firefox/Android 显示 `POST /setup/ws/1/validate failed: 421` 且响应里有 `trustTokens`，通常是脚本没有在 iCloud 页面主上下文执行，或 Firefox 增强跟踪保护/容器隔离导致请求没带上 iCloud 登录会话。
- 当前脚本从 `0.2.0` 开始会按 Aries 脚本方式请求：`GM_xmlhttpRequest`、`withCredentials`、`Origin`、`clientBuildNumber` 和 `clientId`。更新脚本后请确认面板副标题显示 `v0.2.1` 或更新版本。
- 首次安装或更新 `0.2.0+` 时，脚本管理器可能会提示新增跨域请求权限，请允许 Apple/iCloud 域名，否则请求无法生效。
- Firefox 上仍报 421 时，给 `icloud.com.cn` 关闭增强跟踪保护，确认没有放进临时容器/隐私容器，然后退出 iCloud 重新登录一次。
- Tampermonkey/Violentmonkey 设置里如果有注入模式选项，选择 `page`/`页面`，不要选择只在 content-script/isolated world 执行。

## 现有轮子

Windows 桌面端也可以参考 `dedoussis/icloud-hide-my-email-browser-extension`。它是 MIT 开源浏览器扩展，源码里已经包含 `icloud.com.cn`、`setup.icloud.com.cn` 和 `premiummailsettings` 的支持。本 userscript 复用了同一类公开接口思路，但做成了 Android 更容易落地的页面内管理面板。
