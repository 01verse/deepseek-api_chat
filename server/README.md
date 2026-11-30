# 零一宇宙授权服务

激活网站 + 授权 API + 管理后台，配合 App 端的激活门、24 小时心跳与在线更新使用。

- 激活页：`/activate?device=<机器码>`
- 管理后台：`/admin`
- 授权 API：`/api/config`、`/api/challenge`、`/api/claim`、`/api/verify`、`/api/heartbeat`、`/api/release`
- 购买凭证：小红书订单编号 + 下单账号昵称；也兼容卡密、邀请口令
- 临时授权：订单还没同步时先放行 7 天；作者在后台「激活审核」人工通过后转正；逾期未审核自动停用，之后仍可人工恢复
- 风控：可拉黑机器码或 IP；被封 IP 无法领取新授权，已激活设备下次心跳即停用

## 一、整体设计

1. App 首次启动显示激活门，把本机机器码（Android ID）带到激活网站。
2. 用户在网站阅读须知与协议，等待 10 秒（服务端强校验，不可绕过），勾选同意。
3. 用户在激活页填写订单编号 + 下单账号昵称；订单已同步且昵称一致时立即发放正式激活码，订单未同步时发放临时激活码并写入核验截止时间。
4. 用户回到 App 输入激活码，App 调用 `/api/verify` 完成绑定。
5. 作者在后台「激活审核」处理待审核记录：
   - 昵称一致的记录，导入订单后会自动通过；
   - 昵称不一致或订单异常：保留在待审核列表，人工「通过」或「驳回」；
   - 超过截止时间仍未审核：临时授权和设备一起停用，之后仍可人工通过恢复；
   - 可随时拉黑机器码或 IP。
6. App 使用期间每 24 小时调用一次 `/api/heartbeat`：
   - 服务器正常或网络不通：不做处理；
   - 服务器返回“授权已停用”：App 立即进入停用界面，无法继续使用。
7. 心跳响应同时带回最新版本信息，App 据此提示在线更新；下载地址可随时在后台修改。

激活码、设备、卡密、邀请口令、订单号、IP 黑名单与发布信息都保存在 `data/license.json`（原子写入）。

### 为什么用订单号而不是自动发货

小红书个人售卖/快捷售卖不支持商家自动发货能力，也不要求企业资质。交易必须留在平台内，作者无法从小红书实时拿到订单回调。订单编号是平台同时展示给买家和卖家的唯一凭据，因此用它做提货凭证：

- 买家在「我的订单」里能看到完整订单编号，自行到激活页领取；
- 作者在订单列表里能看到订单编号、买家昵称、下单时间，批量粘贴即可核验；
- 不需要店铺、不需要企业资质、不需要第三方发卡工具。

代价是：买家下单后到作者同步订单之间有一个空窗。临时授权就是在空窗期先放行，并用「昵称 + 7 天截止 + 设备停用 + IP 黑名单」控制白嫖和订单号猜测。

## 二、DNS 与服务器准备

在当前 01cosmos 域名的 DNS 服务商新增一条 A 记录：

| 主机记录 | 类型 | 记录值 |
| --- | --- | --- |
| `activate` | A | 你的服务器公网 IP |

生效后地址为 `https://activate.01cosmos.top`。App 已固定使用该域名：以后更换服务器或 IP，只需修改这条 DNS 的 A 记录，App 无需重新打包。

注意：

- 中国大陆服务器需要域名已完成备案；服务器安全组/防火墙只开放 80、443，**不要**对公网开放 8790。
- 必须配置 HTTPS。Android WebView 从 `https://localhost` 发起请求，HTTP 会被当作混合内容拦截。

## 三、上传与启动

把整个 `server` 目录上传到服务器，例如 `/www/wwwroot/activate.01cosmos.top/app`：

```bash
cd /www/wwwroot/activate.01cosmos.top/app
npm install --omit=dev
cp .env.example .env
```

编辑 `.env`：

```ini
HOST=127.0.0.1
PORT=8790
ADMIN_PASSWORD=换成一个足够长的强密码
INVITE_REQUIRED=true
PROVISIONAL_HOURS=168
COUNTDOWN_SECONDS=10
PUBLIC_ORIGIN=https://activate.01cosmos.top
COOKIE_SECURE=true
ALLOWED_ORIGINS=https://localhost,https://activate.01cosmos.top
DATA_DIR=data
TRUST_PROXY=1
```

`ALLOWED_ORIGINS` 必须保留 `https://localhost`（App 内 WebView 的来源）。
`PROVISIONAL_HOURS=0` 可关闭临时授权，此时订单必须先导入后台才能领取。

### 常驻运行（systemd）

**本机实际使用 systemd，不是 PM2。** 在服务器上执行 `pm2 restart` 会报 `command not found`。

```bash
systemctl status zero-universe-license    # 查看状态
systemctl restart zero-universe-license   # 重启（改 .env 后必须执行）
journalctl -u zero-universe-license -n 30 --no-pager   # 看日志
```

对应的 unit 文件 `/etc/systemd/system/zero-universe-license.service`：

```ini
[Unit]
Description=Zero Universe License Server
After=network.target

[Service]
Type=simple
WorkingDirectory=/www/wwwroot/activate.01cosmos.top/app
ExecStart=/usr/bin/node src/index.mjs
Restart=always
RestartSec=3
User=www
Group=www
NoNewPrivileges=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
```

> 注意 `User=www`：`.env` 和 `data/` 必须对 `www` 可读可写，否则服务启动即失败。
> 新建 unit 后需要 `systemctl daemon-reload && systemctl enable --now zero-universe-license`。

## 四、宝塔站点与反向代理

1. 宝塔「网站」→「添加站点」，域名填 `activate.01cosmos.top`，不创建数据库，PHP 选纯静态。
2. 站点设置 →「SSL」→ Let's Encrypt 申请证书，开启「强制 HTTPS」。
3. 站点设置 →「反向代理」→ 添加代理：

   - 代理名称：`license`
   - 目标 URL：`http://127.0.0.1:8790`
   - 发送域名：`$host`

   对应的 Nginx 配置等价于：

   ```nginx
   location / {
       proxy_pass http://127.0.0.1:8790;
       proxy_http_version 1.1;
       proxy_set_header Host $host;
       proxy_set_header X-Real-IP $remote_addr;
       proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
       proxy_set_header X-Forwarded-Proto $scheme;
   }
   ```

4. 浏览器打开 `https://activate.01cosmos.top/`，应跳转到激活页；`/admin` 是管理后台。

`TRUST_PROXY=1` 与反向代理配套，用于取真实客户端 IP 做限流与记录。

## 五、日常运营：激活审核

### 买家流程

1. 在小红书完成下单；
2. 打开 App → 复制机器码 → 点「打开授权网站」，在激活页填写订单编号和下单账号昵称；
3. 订单已同步且昵称一致时立即拿到正式授权；订单未同步时先拿到 7 天临时授权；
4. 复制激活码回 App 完成激活。

临时授权会显示核验截止时间。作者审核通过后转为正式授权；逾期未审核会停用授权和设备。

### 作者审核流程

登录 `https://activate.01cosmos.top/admin` →「激活审核」：

1. 从小红书订单列表复制「订单编号」和「买家昵称」两列，按每行一单粘贴：

   ```text
   P758707419707206451 小明
   P758707419707206452 阿青
   ```

   也支持 `P758...,小明`、Tab 分隔；只粘贴订单编号也可以，但建议带昵称。

2. 点「导入并核验」：
   - 新增订单进入「未领取」；
   - 昵称一致的临时授权，会自动通过并恢复/转为正式授权；
   - 昵称不一致时保留在待审核列表，显示「领取昵称」与「订单记录昵称」，由你判断。
3. 待审核列表排在最前，临时授权按到期时间从近到远排列。可直接看到领取时间、首次激活时间、最近在线时间和 IP，可执行：
   - **通过**：核对无误后转为正式授权；无昵称或昵称不一致时会二次确认，确认后强制通过；
   - **驳回**：判定为冒领，停用领取该订单的设备；误操作可通过「通过」恢复；
   - **拉黑设备**：停用该机器码，App 下次心跳即被阻断；
   - **封 IP**：该 IP 无法领取新授权，使用该 IP 的设备下次心跳即被停用；解封后自动恢复；
   - **释放**：解除订单与设备的绑定，让买家可重新领取；因该订单被停用的设备会同时恢复。
4. 超过 `PROVISIONAL_HOURS`（默认 168 小时 / 7 天）未审核的临时授权会显示「临时授权过期」，绑定设备自动停用。此时仍可通过订单把它恢复为正式授权。

建议每 1–3 天同步一次订单。同步越及时，需要人工审核的窗口越短。

### 订单状态

| 状态 | 含义 |
| --- | --- |
| 未领取 | 已导入，买家还没领取 |
| 待审核 | 买家已领取临时授权，订单还未导入、无昵称待人工核对，或昵称不一致 |
| 已核验 | 正式授权，订单与设备绑定 |
| 临时授权过期 | 超过核验截止时间，设备已停用，可人工通过恢复 |
| 已驳回 | 人工判定冒领，领取设备已停用 |
| 已停用 | 订单被手动停用，不能用于领取 |

### 风控说明

- **订单号相当于提货凭证**，提醒买家不要转发；被他人抢先领取时，先「驳回」停用对方设备，再「释放」订单让买家重新领取。
- 临时授权接受一个有限白嫖窗口：每个设备最多获得一次临时授权，过期即停用；换设备重新领取需要新的有效订单。
- 昵称是领取时的第二道校验，能挡住大部分随机猜订单号的行为；请让买家按下单账号原样填写。
- **IP 黑名单按精确 IP 生效**，会连带影响同一公网 IP 下的其他设备；确认是恶意行为再封，普通纠纷优先拉黑机器码。
- 「释放」已核验订单前，请先拉黑旧设备，否则同一订单可能同时绑定两台设备。

### 卡密 / 邀请口令（可选）

如果以后开通了支持自动发货的服务市场，或者用于朋友赠送/测试，仍可在「卡密 / 邀请口令」批量生成一码一机的卡密。卡密和邀请口令在激活页同样可以代替订单编号，但**不是当前的主流程**，日常运营不需要生成或导出卡密。

## 六、发布新版本 APK

> 🚨 **每次有内容更新，都必须先升版本号，否则更新推不出去。**
>
> App 的「检查更新」只比较版本号字符串（`src/services/license/config.ts` 的 `compareVersions`），
> 判断依据是 `线上发布版本 > 当前安装版本`。如果只改代码、不升版本号就重新打包上传，
> 会出现两个后果：
>
> 1. **已装同版本的用户收不到更新提示** —— 两边版本号相等，比较结果为 0，界面显示「已是最新」，
>    实际上用户拿到的还是旧代码；
> 2. **安卓无法覆盖安装** —— `versionCode` 没变，系统拒绝安装同名同版本的包。
>
> 换句话说：**改了代码但没升版本号 = 这次更新对用户完全不可见。**
> 哪怕只改一行文案、只调一个参数，也要走完整的升版本流程。

发版步骤：

1. 修改 `package.json` 的 `version`（例如 `1.0.6` → `1.0.7`）。
   `android/app/build.gradle` 的 `versionName` / `versionCode` **不用手改**，
   `pnpm build` 会自动同步（`scripts/sync-version.mjs`）：
   - `versionName` = `package.json` 的 version
   - `versionCode` = major×10000 + minor×100 + patch（只增不减）

   也可以手动执行 `pnpm sync-version` 单独同步，或用 `pnpm check-version` 校验两边是否一致。

2. 项目根目录执行 `pnpm apk:release`，产物在 `android/app/build/outputs/apk/release/app-release.apk`。

3. 上传 APK 到又拍云，路径按版本命名，例如
   `download.01cosmos.top/01zy/DeepSeekapi-1.0.7.apk`。
   **文件名必须带版本号**，否则无法区分新旧，也无法安全清理旧版本。

4. 在后台「版本发布」填写版本号与**下载地址**并保存。保存后线上 `/api/release` 立刻返回新版本。

   > 🚨 **下载地址必须填又拍云上的真实 APK 路径，不能填 `/api/download`。**
   >
   > 正确：`https://download.01cosmos.top/01zy/DeepSeekapi-1.0.8.apk`
   > 错误：`https://activate.01cosmos.top/api/download`
   >
   > 原因：`/api/download` 会自己 302 到「`downloadUrl` + 签名」。如果 `downloadUrl`
   > 就是它自己，就会无限跳转，浏览器报 **`ERR_TOO_MANY_REDIRECTS`**（重定向次数过多）。
   >
   > 还有一个陷阱：后台界面和 `/api/release` 里显示的下载地址永远是
   > `${PUBLIC_ORIGIN}/api/download`，因为 `publicRelease()`（`src/store.mjs`）**故意
   > 不对外暴露真实直链**。所以**照抄界面上显示的地址是错误的**，
   > 必须填又拍云的真实路径。想确认实际存了什么，直接看服务器上
   > `data/license.json` 的 `release.downloadUrl`。

5. 验证（三处版本应当一致）：

   ```bash
   # 版本号
   curl -s https://activate.01cosmos.top/api/release

   # 跳转目标应是又拍云真实地址，且只有 1 跳
   curl -sI https://activate.01cosmos.top/api/download | grep -i location

   # 端到端：必须能完整下载，redirects 应为 1
   curl -sSL -o /tmp/t.apk -w 'status=%{http_code} size=%{size_download} redirects=%{num_redirects}\n' \
     https://activate.01cosmos.top/api/download
   ```

   `redirects` 若远大于 1 或报 `ERR_TOO_MANY_REDIRECTS`，就是第 4 步的地址填错了。
   最后在 App 里点「设置 → 关于 → 检查更新」，确认能弹出更新提示。

旧版本 App 的下一次心跳会收到更新提示。若要强制淘汰旧版，勾选「强制更新」。

### 版本号速查

| 改动类型 | 是否升版本号 |
| --- | --- |
| 任何代码、样式、文案改动 | ✅ 必须 |
| 服务端配置调整（不影响 App 包） | ❌ 不需要 |
| 仅后台数据、发布备注 | ❌ 不需要 |

> 判断标准很简单：**只要需要重新打包 APK，就必须升版本号。**

发货文案里可以固定写 `https://activate.01cosmos.top/download/latest.apk`（或 `/api/download`），它会自动 302 到当前发布版本的短时签名直链；以后发新版只需在后台改发布信息，不必修改旧文案。

这两个地址**只服务于 App 内的更新流程**，没有网页下载页，也不需要下载口令：

- 请求后立即 302 到又拍云直链，链接带 `_upt` 签名，默认 **10 分钟失效**，过期需重新请求；
- 每次请求计入**单 IP 限额**（`DOWNLOAD_MAX` / `DOWNLOAD_WINDOW_MINUTES`）；
- 限额按**版本号隔离计数**，并在每次发布新版本时自动清零——用户今天下载过 1.0.7，当晚发布 1.0.8 后他依然能正常下载，不会被旧版本的计数挡住；
- 真实的又拍云裸直链不对外公开，没有签名会被 CDN 直接拒绝（403），因此无法被长期盗用。

#### ⚠️ 限额是按「HTTP 请求」计，不是按「下载次数」计

这是最容易设错的地方。`DOWNLOAD_MAX=3` 的**真实含义是 3 个 HTTP 请求**，不是 3 次下载。

一次正常的 App 内更新，浏览器/下载器会发出多个请求：先 `GET /api/download` 拿签名，
再对签名地址发 `HEAD` 探大小、发多个 `GET` 试探断点续传。**每个请求都扣 1 次配额**。
实测一次下载就可能产生 **5–10 个请求**，所以：

| 配置 | 实际效果 |
| --- | --- |
| `DOWNLOAD_MAX=3` | ❌ 一次下载就可能把自己锁 10 小时 |
| `DOWNLOAD_MAX=100` | ✅ 当前线上值，足够覆盖并发探测，不会误伤 |

**建议值：`DOWNLOAD_MAX=100`，窗口 `600` 分钟（10 小时）。**
不要把 `DOWNLOAD_MAX` 设成个位数——那不是"限制次数"，是"禁止下载"。

真正防滥用靠的是签名机制（裸链 403、10 分钟过期），IP 限额只是兜底。

#### 改限额后必须重启才生效

`DOWNLOAD_MAX` / `DOWNLOAD_WINDOW_MINUTES` **只在进程启动时读取一次**，没有热加载。

```bash
# 本机实际用 systemd 管理（不是 PM2，pm2 restart 会报 command not found）
systemctl restart zero-universe-license
systemctl is-active zero-universe-license   # 应为 active
```

重启同时会清空全部计数（计数保存在内存中）。只想清空计数而不改配置时，
用后台重新保存一次相同的版本信息也能触发 `releaseBuckets.clear()`。

> 改 `.env` 时注意换行符。若从 Windows 复制内容过去，行尾可能混入 `\r`，
> 变成 `DOWNLOAD_MAX=3\r`，导致解析异常且 `grep`/`sed` 匹配不上。
> 改完用 `cat -A .env | grep DOWNLOAD` 检查，每行应以 `$` 结尾，不能出现 `^M$`。

> ⚠️ **不要把 APK 放进站点目录。** `activate.01cosmos.top` 的 Nginx 曾经配置过
> `location /download/ { root ... }` 用来直接托管 APK，结果 `/download/DeepSeekapi-1.0.1.apk`
> 这类地址成了完全无鉴权的永久直链，绕过所有限额与签名。该映射与目录已删除，
> 请勿恢复：所有下载都必须经过 `/api/download`（应用层限额 + 短时签名）。

## 七、备份与迁移

- **持久数据只有 `data/license.json`**：包含所有激活码、设备状态、订单、卡密、邀请口令与发布信息。请在宝塔「计划任务」中每天备份该文件；丢失后所有用户都需要重新激活。
- **仓库里的 `data/license.json` 是本地副本，不是线上数据源。** 线上发布信息以服务器上的那份为准，
  两边的 `release` 字段经常会不一致（仓库里的可能停在一个很旧的版本）。
  ⚠️ **绝不能用仓库里的副本覆盖服务器上的文件**，否则发布信息会被回退到旧版本，
  所有用户都会收到错误的更新提示。
- `.env` 含管理员密码，也不要丢失。
- 卡密导出文件（如果生成过）包含未使用明文卡密，等同于现金；上传后及时删除，不要提交到 Git 或长期留在下载目录。
- 更换服务器/IP：复制整个 app 目录与 `data/`，启动服务，然后只改 DNS 的 A 记录。App 无需重装。
- 更换域名：先用旧域名发布一个指向新域名服务的新版 APK，过渡期保留旧域名；因为 App 内固定了 `activate.01cosmos.top`，旧域名不能立刻下线。

## 八、本地开发

```bash
cd server
cp .env.example .env
# 本地调试把 COOKIE_SECURE 改为 false，ALLOWED_ORIGINS 加上 http://localhost:8090
npm install
npm start
```

开发模式（`pnpm dev`）下 App 默认访问 `http://localhost:8790`；生产构建默认访问 `https://activate.01cosmos.top`。需要临时覆盖时设置环境变量 `ACTIVATION_ORIGIN` 再构建。

本地测试临时授权时，可把 `PROVISIONAL_HOURS` 设得很小（例如 `0.001`），或直接修改 `data/license.json` 中的 `verifyBy` 后重启服务。

## 九、常见问题

- **App 提示网络异常**：检查域名解析、HTTPS 证书、反向代理是否指向 8790，以及 `ALLOWED_ORIGINS` 是否包含 `https://localhost`。
- **下载时报 `ERR_TOO_MANY_REDIRECTS`（重定向次数过多）**：`release.downloadUrl` 被填成了
  `/api/download` 自己，导致 302 死循环。改为又拍云真实路径
  （如 `https://download.01cosmos.top/01zy/DeepSeekapi-1.0.8.apk`）。
  注意后台界面显示的地址永远是 `/api/download`（`publicRelease()` 故意隐藏真实直链），
  **不能照抄**；要确认实际值请直接看服务器上的 `data/license.json`。
- **下载提示「下载过于频繁」**：`DOWNLOAD_MAX` 设得太小。它按 HTTP 请求计数，
  一次下载会产生多个请求，建议设为 `100`。改完需 `systemctl restart zero-universe-license`。
- **后台登录一直跳回登录页**：`COOKIE_SECURE=true` 时必须使用 HTTPS 访问后台。
- **领取提示「请填写下单账号昵称」**：订单需要昵称核验。让买家在激活页填写下单账号昵称，而不是随便输入。
- **领取提示「订单号与昵称不匹配」**：昵称和卖家导入的记录不一致。核对小红书订单列表中的买家昵称；如果确认是本人，作者可在后台强制通过。
- **领取提示「订单未找到」**：确认订单编号复制完整且符合平台格式；如果设置了 `PROVISIONAL_HOURS=0`，临时授权已关闭，必须先导入订单。
- **领取提示「该订单已激活其他设备」**：订单被其他设备先领了。先在该订单上「驳回」停用对方设备，再「释放」，让买家重新领取。
- **临时授权为什么会被停用**：默认 7 天内作者没有审核通过，或昵称不一致且未人工处理；设备会随授权一起停用。
- **临时授权过期了还能恢复吗**：可以。在「激活审核」中导入订单并点「通过」，激活码和设备会同时恢复。
- **后台导入后为什么还有待审核**：导入的昵称与领取时填写的不一致。需要人工核对后点「通过」。
- **心跳被阻断**：在后台「激活码」点「恢复」（仅适用于手动拉黑的设备）；因订单审核停用的设备，请在「激活审核」中处理对应订单；因 IP 封禁停用的设备，请在「激活审核 → IP 黑名单」中解封。
- **公众号还能领激活码吗**：不能。公众号远程激活已移除；请到公众号后台「设置与开发 → 基本配置 → 服务器配置」停用服务器配置，否则用户消息会被转发到已下线的接口，原生自动回复也不会生效。
