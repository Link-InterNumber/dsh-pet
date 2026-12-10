# 交接文档：dsh-pet 桌宠形象扩展

> 写于 2026-12-08。前一个会话上下文过长（累计 7.5 MB），在此收尾，
> 后续工作在新会话继续。本文记录**当前状态、待办、踩过的坑**，
> 读完即可接手，不必翻历史。

仓库：`D:\LocalProject\dsh-pet-fork`（fork 自 `PC2005-cloud/dsh-pet`）
远程：`https://github.com/Link-InterNumber/dsh-pet.git`

---

## 一、当前状态

### 已完成并提交（13 个提交，**尚未推送**）

```
a8a12d8 perf(pet-pack): 统一 webm 尺寸并压缩体积（455.8 → 197.9 MB，省 57%）
541c437 fix(settings): 中文角色包写不回去 —— 请求缺 charset=utf-8
03e6a8a fix(desktop): 1:1 素材的脚底微调无效 —— anchorPixel 写死 16:9
66ecb5c feat(pet-pack): 脚底微调参数 feetOffset + 设置页可直接调
333d19e feat(scripts): 精灵图拼贴转透明 WebM + 说明文档
c46ce6a docs(pet-pack): 新增「接入一个新桌宠形象」操作文档
1c30dcc feat(pet-pack): 新增 feetY 参数调节脚底对齐
780533a feat(pet-pack): 新增菲比宠物形象
bc9b3ac docs(pet-pack): 素材制作说明 + 自检脚本
915c0e6 fix(pet-pack): 修复克劳迪娅走位动画的绿色背景
8d91762 fix(pet-pack): 克劳迪娅走位动画只保留步态循环
80c2d32 feat(pet-pack): 新增克劳迪娅宠物形象
39f8c30 feat(pet-pack): 白龙娘形象 + 非 16:9 素材支持
```

### 四个宠物形象

| id | 名字 | size | aspect | 素材 | 位置 |
|---|---|---|---|---|---|
| `main` | 蓝毛小女仆 | 310 | 16:9 | 内置 assets/webm | top-right |
| `bailong` | 白龙娘 | 300 | **1:1** | 35 段 / 88.1 MB | bottom-right |
| `claudia` | 克劳迪娅 | 300 | 16:9 | 160 段 / 103.5 MB | bottom-right |
| `feibi` | 菲比 | 300 | 16:9 | 16 段 + 16 表情 + 头像 | bottom-left |

素材总 197.9 MB（原本 455.8 MB）。

### 运行环境

- DSH 主进程 PID 36416，启动于 12/08 15:15
- 端口 **64760**（每次启动会变，别写死）
- 插件 `dsh-pet@0.4.9`，peer `@deepseek-ai/dsh-llm: ^0.2.0-rc.1`
- `lib/index.js` 最后更新 12/08 15:53

---

## 二、待办

### 🔴 1. 脚底仍未对齐（未解决）

实测（工作区底 = 1032）：

| 窗口 | 脚底屏幕 y | 距工作区底 |
|---|---|---|
| 白龙娘 | 1064 | **+32** |
| 克劳迪娅 | 1079 | **+47** |
| 菲比 | 1079 | **+47** |
| 主宠 | 1075 | **+43** |

四只都比工作区底低 32~47px，最大差 15px。**需要每只往下填负数微调**。

当前配置：白龙娘实例级 `feetOffset: -5`，其余未设。

`feetOffset` 现在**确实生效了**（03e6a8a 修好了），所以这个待办可以纯靠调参完成：

- 白龙娘 → 再 `-32`（合计约 `-37`）
- 其余三只 → 约 `-43 ~ -47`

> ⚠ 测量受屏幕边界影响（屏幕底 1080，窗口底边已在 1032 以下），
> 建议在设置页面上直接试，比按数字算准。

### 🟡 2. 未推送（13 个提交）

网络受限，见第五节。

### 🟡 3. 可选优化

- **帧率不统一**：24fps 168 个 / 12fps 153 个 / 15fps 3 个 / 30fps 2 个。
  统一到 12fps 能再省约 30%，但动作会明显变卡。**未做，需你决定**。
- **白龙娘仍 4109 kbps**（克劳迪娅 485 kbps）。1:1 素材面积是 16:9 的 1.78 倍，
  这是几何决定的，不是压缩没做好。再压只能降分辨率，会糊。
- 原始高码率素材**没有备份**（当时是输出到新目录后覆盖）。要找回需从上游重转。

---

## 三、关键机制（改代码前必读）

### 素材查找顺序

```
~/.dsh/dsh-pet/pet/<名>-animation/          ← 用户目录，优先
        ↓ 没有
node_modules/dsh-pet/assets/pet/<名>-animation/   ← 包内，回退
```

`packedPetDir` 机制。**加素材必须同时放两处**，否则正在运行的插件读不到
（它读自己 `node_modules` 下的副本）。

### 素材根 ≠ pets[].id

素材目录名 = 配置文件名前缀 = **素材根**，不是 `pets[0].id`。
`菲比-config.jsonc` 必须配 `菲比-animation/`。

### `DSH_PET_PETS` 是启动时快照

host 启动 helper 时把宠物列表塞进环境变量，**helper 崩溃自动重启会复用旧快照**。

症状：文件都放好了、`/config` 能看到新宠物，但桌面上少一只；或删了宠物窗口还在。

解法：POST 一次 `/pet-display` 触发 `restartDesktop()`：

```powershell
$port = (Get-NetTCPConnection -State Listen | Where-Object {
  $_.OwningProcess -in (Get-Process -Name 'DeepSeek Harness').Id
} | Select-Object -First 1).LocalPort)

Invoke-WebRequest "http://127.0.0.1:$port/dsh-pet-7340/pet-display" -Method Post `
  -Body (@{ id='claudia'; display='desktop' } | ConvertTo-Json) `
  -ContentType 'application/json'
```

⚠ 请求体字段是 **`id`**，不是 `pet`。

### 脚底对齐的两个参数

| 参数 | 语义 | 什么时候动 |
|---|---|---|
| `feetY` | 素材里脚底画在画布哪个 y（0..360，默认 330） | 换素材时写一次 |
| `feetOffset` | 再挪多少 **px**（负数上移） | 调校时随时改 |

**`feetOffset` 是设置页暴露的那个**，「脚底微调（px）」，步长 5。

### 脚底位置的数学关系

```
bottomPad = (size / aspect) × (360 − feetY) / 360 + feetOffset
脚底屏幕 y = marginY + round(size/2) + bottomPad
```

由此可知：**`size` 不同的两只，脚底天然会差 `round(size/2)`**，
这只能靠 `marginY` 抵消，`feetOffset` 也能但语义不同。

---

## 四、踩过的坑（都真实发生过）

### 坑 1：VP9-alpha 丢 alpha

症状：桌面上整块矩形**绿底**。

| 原因 | 修法 |
|---|---|
| 漏 `-pix_fmt yuva420p` | 补上 |
| **用 `-f concat` 拼接** | **必丢，改用 `-stream_loop`**（加 `-auto-alt-ref 0` 也救不回来） |

验证必须**解码看像素**，不能看 `ffmpeg -i` 的 `alpha_mode` 标签（那只表示编码声明）：

```bash
ffmpeg -c:v libvpx-vp9 -i out.webm -vf "fps=3,scale=160:160" -pix_fmt rgba -f rawvideo pipe:1
```

角落 alpha 应为 0，全片透明占比 75%~85%。

### 坑 2：`package.json` 的 BOM

上游 `package.json` **自带 BOM**，`tsdown` 会 FATAL：`Unexpected token '﻿'`。
存成无 BOM 再构建。PowerShell 的 `Set-Content -Encoding UTF8` 会加 BOM，用
`[System.IO.File]::WriteAllText(..., New-Object System.Text.UTF8Encoding $false)`。

### 坑 3：不能覆盖 fork 的 `package.json`

fork 基线（上游 main）的 peer 是**精确版本** `0.2.2-rc.5`，当前 DSH 是 `0.2.2-rc.3`，
覆盖后插件页报「不兼容」。

**加宠物形象不需要碰 package.json 和 lib**。只有改了 `src/` 代码才需要更新插件本体：

```powershell
$t = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-pet"
foreach ($i in 'lib','runtime','assets') {
  Remove-Item "$t\$i" -Recurse -Force
  Copy-Item "D:\LocalProject\dsh-pet-fork\dsh-pet\$i" "$t\$i" -Recurse -Force
}
# package.json / cordis.patch.yml 不动
```

### 坑 4：写位移动画放了整段

上游把走路做成「起势 → 步态循环 → 收尾」三段式。整段放进 `moves` 会让宠物
**走两步停一下、反复重新起跑**。

只保留 `cycle` 区间并重复拼接。克劳迪娅已修：

```
螃蟹走路     帧[37..58] 1.833s × 6 = 11.00s
原地漂浮踏步  帧[51..84] 2.833s × 4 = 11.33s
原地左转奔跑  帧[38..46] 0.750s ×14 = 10.50s
```

⚠ **不要用上游原文件覆盖这三个名字**，否则问题复现。

### 坑 5：请求缺 `charset=utf-8`

`POST /pet-config` 的 content-type 只写 `application/json`，中文 entry（`菲比`）
被宿主按 ASCII 解成 `??`，报 `unknown-entry: 没有这个种类：??`，
设置页却显示「角色包配置非法/目录不可写」——**完全指错方向**。

已修（541c437）。同类问题还写坏过 `bailong` 的 `name`（变成 `???`），也已修回。

### 坑 6：`fingerprint` 漏字段 = 改它等于没改

`diffPackWrites` 的 `fingerprint()` 只比对一组字段，**漏了 `feetY` / `feetOffset`**。
只改脚底微调时该层被判为「无变化」，根本不进写回计划。

已修（541c437 同提交）。**加新字段到 pets[] 时，必须同步加进 fingerprint**。

### 坑 7：`anchorPixel` 写死 16:9

```js
const height = (o.size * 9) / 16;   // ← 1:1 素材会算错
```

白龙娘 720×720，`size=300` 时真实高 300，它按 168.75 算 → `pos.y` 偏低 131px →
窗口超出工作区被钳制 → **钳制量把 bottomPad 的变化整个吸收**，
导致 `feetY` / `feetOffset` 怎么调都不动。

已修（03e6a8a）：加可选 `bodyHeight`，桌面端传 `size/aspect`。
注意传**视频盒**高而非 `winH`（含 bottomPad），后者会再抵消一次。

### 坑 8：并行数过高导致 ffmpeg 静默失败

精灵图单张 5120×5400 解码约 110 MB 原始像素。`--jobs 8` 时 100 个只成功 7 个，
**stderr 为空**，极难排查。降到 2~3 全成功。

---

## 五、网络：推送受阻

**SSH 与 DNS 都被干扰**，目前推不上去：

| 路径 | 状态 |
|---|---|
| `git@github.com` (22) | banner 被伪造（`SSH-2.0-<随机hex>`，真身应为 `babeld-*`） |
| 直连 HTTPS | DNS 解析到伪造 IP（`20.6.7.17` 等），443 超时 |
| **经 Clash 代理** | ✅ `ls-remote` 成功 |

Clash 在 `127.0.0.1:7897` 正常监听，但**系统代理是关的**，git 不会自动走。

解法（改 repo 局部配置，不影响全局）：

```powershell
git -C D:\LocalProject\dsh-pet-fork config http.proxy http://127.0.0.1:7897
git -C D:\LocalProject\dsh-pet-fork config https.proxy http://127.0.0.1:7897
git -C D:\LocalProject\dsh-pet-fork push origin main
# 用完还原
git -C D:\LocalProject\dsh-pet-fork config --unset http.proxy
git -C D:\LocalProject\dsh-pet-fork config --unset https.proxy
```

认证需要 GitHub 凭据（PAT 或弹窗登录）。**机器上没有存储任何 GitHub 凭据**。

> 排查时踩过：`git ls-remote | Select-Object -First 3` 会因管道提前关闭而杀掉 git，
> 导致误判成失败。**先全量捕获再看 `$LASTEXITCODE`**。

---

## 六、工具与命令速查

### 仓库内脚本（都在 `dsh-pet/scripts/`）

| 脚本 | 用途 |
|---|---|
| `install-pet-pack.mjs` | 把包内 pet pack 装到用户目录（npm 安装形态用） |
| `check-pet-pack.mjs` | **素材自检**：配置/权重/事件档位/宽高比/alpha/走位窗口 |
| `spritesheet-to-webm.mjs` | 精灵图拼贴 → 透明 WebM |
| `optimize-pet-webm.mjs` | 批量规范化尺寸 + 压缩体积 |

```powershell
pnpm run check:pet-pack              # 全部
pnpm run check:pet-pack bailong      # 指定前缀
```

`ffmpeg` 不在 PATH，用 `D:\LocalProject\bailong-desktop-pet\tools\ffmpeg.exe`。

### 文档（都在 `dsh-pet/scripts/`）

| 文档 | 内容 |
|---|---|
| `ADD-A-PET.md` | 接入新形象的完整流程（装哪几处、怎么让宿主重算、症状速查） |
| `PET-PACK.md` | 素材规格、alpha 两个坑、走位循环、睡觉三段、`feetY` |
| `SPRITESHEET-TO-WEBM.md` | 精灵图转换方法 |

### 环境

```
Node      26.14.0
pnpm      12.25.1
Python    D:\LocalProject\bailong-desktop-pet\.venv\Scripts\python.exe
ffmpeg    D:\LocalProject\bailong-desktop-pet\tools\ffmpeg.exe
```

PowerShell 的 ExecutionPolicy 会挡 `.ps1` shim，**必须调 `npm.cmd` / `pnpm.cmd` / `npx.cmd`**。

### 构建与安装

```powershell
cd D:\LocalProject\dsh-pet-fork\dsh-pet
$env:Path = [System.Environment]::GetEnvironmentVariable('Path','Machine') + ';' +
            [System.Environment]::GetEnvironmentVariable('Path','User')
pnpm exec tsc --noEmit      # 类型检查
pnpm run build              # 构建到 lib/ 与 runtime/
```

---

## 七、相关路径一览

| 内容 | 路径 |
|---|---|
| 插件仓库 | `D:\LocalProject\dsh-pet-fork` |
| 上游素材：精灵图 | `D:\LocalProject\aboutme-pets\pets\<角色>\spritesheet` |
| 已转出的 webm | `D:\LocalProject\aboutme-pets\webm-restored\<角色>` |
| 菲比素材包 | `D:\LocalProject\菲比\菲比桌宠分享包` |
| 白龙娘素材 | `D:\LocalProject\bailong-desktop-pet\outputs\白龙桌宠素材\透明WebM` |
| 已装插件 | `~/.dsh/profiles/desktop/node_modules/dsh-pet` |
| 用户素材副本 | `~/.dsh/dsh-pet/pet` |
| 插件日志 | `~/.dsh/dsh-pet/logs.txt` |
| 会话记录 | `~/.dsh/sessions/…/session.v4.jsonl.zstd` |

---

## 八、新会话怎么接手

1. 读本文，确认第四节那些坑
2. 查当前端口：`Get-NetTCPConnection -State Listen` 找 `DeepSeek Harness` 的进程
3. 验宠物状态：`GET http://127.0.0.1:<port>/dsh-pet-7340/config`
4. 先处理**待办 1（脚底对齐）**——`feetOffset` 已能生效，只是数值没调到位
5. 要推送时看第五节

⚠ 这个会话里改过的代码都已提交、工作区干净。新会话可以直接改。
