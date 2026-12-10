# 往 dsh-pet 里加一个新桌宠形象

把一套素材接入成可用的桌宠，从「拿到素材包」到「提交进仓库」的完整流程。

**与 [PET-PACK.md](./PET-PACK.md) 的分工：**

- **本文** = 操作流程与运行时坑（怎么装、怎么让它真的跑起来、装完怎么验）
- **[PET-PACK.md](./PET-PACK.md)** = 素材本身的规格与制作（尺寸、alpha、切分、`feetY`）
- **[SPRITESHEET-TO-WEBM.md](./SPRITESHEET-TO-WEBM.md)** = 素材是「精灵图拼贴」格式时怎么转成 webm

素材需要现场制作/转码的，先看对应那份；素材已经是能用的 webm，按本文走。

---

## 一、动手前先做四项检查

跳过检查直接装，最坏情况是装完发现画风不搭或脚底悬空，白折腾一轮。

### 1. 规格能不能直接用

pet pack 的理想规格（PET-PACK.md 第二节详述）：

| 项 | 理想值 | 是否硬要求 |
|---|---|---|
| 分辨率 | 640×360 | 否，但必须是**统一宽高比** |
| 宽高比 | 16:9 | 否，非 16:9 要写 `aspect` |
| 帧率 | 12 fps | 否 |
| 时长 | ~10 秒 | 否，但走位动画要好用 |
| 编码 | VP9 + `yuva420p` | **是**（没有 alpha 就是一块黑板） |

宽高比不统一会在同一套里出现「有的被压扁、有的正常」，**必须整套一致**。
非 16:9 的整套写顶层 `"aspect": "1:1"` 之类（支持值见 `SUPPORTED_ASPECTS`）。

### 2. alpha 还在不在

必须解码验证，不能只看 `ffmpeg -i` 有没有打印 `alpha_mode`（那个只是编码声明）。
方法见 PET-PACK.md 第三节「正确验证方法」。

跑一次自检也能查出来：

```bash
pnpm run check:pet-pack <前缀>
```

### 3. 画风与现有宠物是否协调

这条最主观但最重要。实测过的教训：曾经整批接入 `ai-pet-7in1` 的 4 套
（gemini/glm/grok/kimi），装好后发现风格与原有三只明显不是一套，又整批删掉。

当时的规格对比（这就是差异的量化形式）：

| | 原有三只 | ai-pet-7in1 |
|---|---|---|
| 分辨率 | 640×360 / 720×720 | 1280×720 |
| 帧率 | 12 fps | 24 fps |
| 时长 | ~10 秒 | ~3 秒 |
| 画风 | 精细立绘感 | Q 版偏简笔 |

**判据**：把候选素材的 idle 帧与现有宠物的 idle 帧并排拼一张图看。
线条粗细、上色方式、头身比是否接近，一眼就能判断。
规格差异（分辨率/帧率/时长）是重要信号——同一作者/同一管线的素材通常相近。

### 4. 命名是否对得上 dsh-pet 的动画名

dsh-pet 的动画名是**语义化中文名**，不是任意文件名：

```
待机呼吸休闲 / 东张西望 / 被鼠标拖拽悬空反馈
点击回应-*  /  工作状态-*  /  余额-*  /  碎碎念-*
```

素材若是这些名字，直接能映射；若是编号（`idle` / `01` / `move_left`），
需要自己按语义归类到 `idle` / `turn` / `drag` / `clicks` / `moves` / `categories` / `events`。

参考 `assets/config.jsonc` 的 `animations` 段——内置素材的分组就是标准答案。

---

## 二、接入步骤

### ① 放进仓库

```
assets/pet/<名>-config.json(c)      配置
assets/pet/<名>-animation/*.webm    素材
assets/pet/<名>-memes/*.png         表情包（可选）
assets/pet/<名>-avatar.png          头像（可选）
```

**`<名>` 是素材根**，等于配置文件名前缀。它不一定要等于 `pets[].id`，
但两者不一致会让人排查时看岔，建议写成一样。

素材根的限制（`isValidPetId`）：非空、≤64 字符、不含 `\` `/` `:` 与控制字符。
**中文合法**，`菲比-animation/` 这种是支持的。

### ② 写配置

最小可用骨架：

```jsonc
{
  "feetY": 323,                  // 可选，脚底对不齐时才写，见 PET-PACK.md
  "whisperPrompt": "你是……",     // 条目级人设，碎碎念与聊天共用

  "pets": [{
    "id": "feibi",
    "name": "菲比",
    "size": 380,
    "display": "desktop",        // web / desktop / both / none
    "position": { "corner": "bottom-left", "marginX": 200, "marginY": 100 },
    "balanceEnabled": true,
    "whisperEnabled": true,
    "workStatusEnabled": true,
    "fixedEnabled": false
  }],

  "animations": {
    "idle": ["待机呼吸休闲"],
    "turn": ["东张西望"],
    "drag": ["被鼠标拖拽悬空反馈"],
    "clicks": ["点击回应-开心跃动"],
    "impacts": [],               // 没有整帧撞击素材就留空
    "moves": {
      "default": { "minDist": 80, "maxDist": 220, "margin": 20, "leadSec": 0.3, "tailSec": 0.3 },
      "actions": [{ "name": "原地漂浮踏步" }]
    },
    "categories": [{ "id": "小动作", "weight": 30, "actions": ["超大伸懒腰"] }],
    "events": {
      "balance": ["…", "…", "…", "…", "…", "…"],   // 必须 6 档
      "whisper": ["…"],
      "workStatus": ["…", "…", "…", "…", "…", "…"] // 必须 6 档，顺序固定
    }
  },

  "animationWeights": { "idle": 30, "turn": 5, "move": 10 }
}
```

**四个硬约束**（写错不报错，只是行为不对，所以务必记住）：

1. **`animations` 必须写全**：`idle / turn / drag / clicks / impacts / moves /
   categories / events` 缺键即整段失效，不会回落全局默认。
2. **权重合计 = 100**：
   `animationWeights.idle + turn + move + Σ(categories[].weight) = 100`。
   不等于 100 时 `rollKind` 的概率分布整体偏移（不是报错，是行为怪）。
3. **`events.balance` 与 `events.workStatus` 各 6 档**，`workStatus` 顺序固定：
   `0 思考 / 1 忙碌 / 2 整理 / 3 等待 / 4 完成 / 5 出错`。
   素材不足时复用同一段可以，但不能少于 6 项。
4. **走位窗口必须为正**：`duration - leadSec - tailSec > 0`。
   为负会被 `Math.max(0.1, …)` 夹成 0.1 秒，表现为「瞬移」或「看起来没动」。

可选段：`sleep`（三段套，没有就别写，右键不出现「睡觉」）、
`baifan`（恰好 5 个）、`memes`（表情包文案映射）。

### ③ 跑自检

```bash
pnpm run check:pet-pack <前缀>     # 只查这一套
pnpm run check:pet-pack            # 查全部
```

覆盖：配置解析（含 BOM）、权重 100、事件档位、素材名完整性、
死素材提示、宽高比、走位窗口、**逐帧 alpha 解码**。

退出码 0 才算过。有 `⚠` 不死人，但要看一眼是不是有意的
（例如白龙娘只放 `left` 一套走位、靠镜像出 `right`，那 3 个 `right` 素材被标为未引用是预期的）。

### ④ 安装到三处

| 位置 | 作用 | 是否必需 |
|---|---|---|
| `assets/pet/`（仓库） | 随仓库分发、可复现 | 必需（提交用） |
| `~/.dsh/profiles/desktop/node_modules/dsh-pet/assets/pet/` | **当前运行的插件实例** | 必需（否则现在看不到） |
| `~/.dsh/dsh-pet/pet/` | 用户数据层，优先级最高 | 建议（宿主重启前的兜底） |

查找顺序是 **用户目录 → 包内 `assets/pet/`**（`packedPetDir`）。

所以只放仓库那份时，**正在运行的插件读不到**——它读的是自己 `node_modules` 下的副本。
这正是白龙娘当初必须先拷到用户目录才生效的原因。

```powershell
# 三处都放（把 <名> 换成实际名字）
$src  = "D:\LocalProject\dsh-pet-fork\dsh-pet\assets\pet"
$plg  = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-pet\assets\pet"
$user = "$env:USERPROFILE\.dsh\dsh-pet\pet"
foreach ($p in $plg, $user) {
  Copy-Item "$src\<名>-animation" $p -Recurse -Force
  Copy-Item "$src\<名>-config.json*" $p -Force
  if (Test-Path "$src\<名>-memes")     { Copy-Item "$src\<名>-memes" $p -Recurse -Force }
  if (Test-Path "$src\<名>-avatar.png") { Copy-Item "$src\<名>-avatar.png" $p -Force }
}
```

> **纯数据包不用重建 `lib` / 重新构建。**
> 只有在改动了 `src/` 或 `runtime/` 里的**代码**时才需要
> `pnpm run build` 再覆盖 `lib` + `runtime`。加宠物形象只动 `assets/pet/`。

### ⑤ 让宿主重算并重启 helper

这一步最容易卡住，详见下面的坑 3。两条命令即可：

```powershell
# 1) 找到当前端口（DSH 每次启动会变，别写死）
$port = (Get-NetTCPConnection -State Listen |
  Where-Object { $_.OwningProcess -in (Get-Process -Name 'DeepSeek Harness').Id } |
  Select-Object -First 1 -ExpandProperty LocalPort)

# 2) 确认宿主已经读到新条目
(Invoke-WebRequest "http://127.0.0.1:$port/dsh-pet-7340/config" -UseBasicParsing).Content |
  ConvertFrom-Json | Select-Object -ExpandProperty PSObject |
  ForEach-Object { $_.Properties.Name }

# 3) 触发 restartDesktop()，让它重算宠物列表并重启 helper
Invoke-WebRequest "http://127.0.0.1:$port/dsh-pet-7340/pet-display" -Method Post `
  -Body (@{ id='<某个已存在的 id>'; display='desktop' } | ConvertTo-Json) `
  -ContentType 'application/json' -UseBasicParsing
```

⚠ `pet-display` 的请求体字段是 **`id`**，不是 `pet`。用错会返回
`{"ok":false,"reason":"pet-required"}`。

`display` 填该宠物当前的值（通常 `desktop`）——**这个接口会写盘**，
填成别的值等于顺手改配置。

> 除了 `/pet-display`，**配置保存（`/config`）与「重载配置」也都会走
> `requestRestart()`**——它是唯一的重启入口（`plugin/desktop/sync.ts`，
> 内部串行、不重叠）。所以改动配置后只要触发其中任意一个写接口即可，
> 不必手动 kill helper。

### ⑥ 验证

**看窗口数量对不对：**

```powershell
Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class W {
  [DllImport("user32.dll")] public static extern bool EnumWindows(P cb, IntPtr l);
  public delegate bool P(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out R r);
  public struct R { public int L, T, Ri, B; }
}
"@
$list = New-Object System.Collections.ArrayList
$cb = [W+P]{ param($h,$l)
  if ([W]::IsWindowVisible($h)) {
    $sb = New-Object System.Text.StringBuilder 256
    [W]::GetWindowText($h,$sb,256) | Out-Null
    if ($sb.ToString() -like '*dsh-pet*') {
      $r = New-Object W+R; [W]::GetWindowRect($h,[ref]$r) | Out-Null
      if (($r.Ri-$r.L) -gt 100) { $null = $list.Add("$($r.Ri-$r.L)x$($r.B-$r.T) @ $($r.L),$($r.T)") }
    }
  }; $true }
[W]::EnumWindows($cb,[IntPtr]::Zero) | Out-Null
$list
```

**窗口宽度能反推 `size` 是否生效 —— 但要留意缩放：**

```
窗口宽 = 生效 size × (1 + 2 × 0.5) = 2 × 生效 size        （WINDOW_MARGIN_RATIO = 0.5）
```

「生效 size」= 配置的 `size`，**再乘设置页里的整体缩放**（`sizePercent` 一类）。
所以只有在你确认缩放为 100% 时，宽度才严格等于 `2 × size`：
`size=380 → 760`、`320 → 640`、`300 → 600`。

**窗口高度更不适合单独当判据**——它除了视频高与 `bottomPad`，还要加「气泡上边距」，
而那个值是 `max(size/2, 气泡所需高度)`，没有干净闭式：

```
窗口高 = size/aspect + bottomPad + max(size/2, 气泡上边距) + size/2
```

**结论**：判「换没换成功」看三样就够 ——
① 窗口数对不对 ② renderer 进程数对不对 ③ 截图里形象与脚底位置对不对。
不要靠算尺寸反推。

**renderer 进程数应等于宠物数**（每只一个渲染进程）：

```powershell
@(Get-CimInstance Win32_Process -Filter "Name='electron.exe'" |
  Where-Object { $_.CommandLine -like '*--type=renderer*' }).Count
```

**最后截图看一眼**：位置是否在屏内、脚底是否齐、气泡是否正常。

### ⑦ 提交

```bash
git add dsh-pet/assets/pet/<名>-* dsh-pet/scripts/*.md
git commit -m "feat(pet-pack): 新增 <名> 宠物形象"
```

提交前确认 `git status` 里**没有** `package.json` 的意外改动（见坑 1）。

---

## 三、踩过的坑（都是真事）

### 坑 1：`package.json` 的 BOM 会让构建直接失败

仓库根 `package.json` 上游自带 BOM。`tsdown` 读它会：

```
FATAL  Unexpected token '﻿', "﻿{
```

处理：存成**无 BOM** 再构建。
但注意——如果你只是想加宠物形象，**根本不该动这个文件**。
某些编辑器/PowerShell 的 `Set-Content -Encoding UTF8` 会自动加 BOM，
一保存就在 diff 里多出一条「首行 BOM 变化」的噪音。

### 坑 2：不要顺手覆盖 `package.json` 和 `lib`

fork 基线（上游 `main`）的 `package.json` 里 peer 依赖是**精确版本**：

```
@deepseek-ai/dsh-llm: 0.2.2-rc.5
```

而当前 DSH 可能是更早的版本（如 `0.2.2-rc.3`）。直接用它覆盖已装插件，
插件页会报「与当前 DSH 不兼容」。

**加宠物形象不需要碰这两处。** 已装插件（`^0.2.0-rc.1` 那套）本来就支持
`packedPetDir` 和 `feetY`，纯数据包放进去即可。

只有当你确实改了 `src/` 代码、要更新插件本体时，才需要处理兼容性：

```powershell
# 改代码后：只覆盖 lib/runtime/assets，保留已装那份 package.json
$t = "$env:USERPROFILE\.dsh\profiles\desktop\node_modules\dsh-pet"
foreach ($i in 'lib','runtime','assets') {
  Remove-Item "$t\$i" -Recurse -Force
  Copy-Item "D:\LocalProject\dsh-pet-fork\dsh-pet\$i" "$t\$i" -Recurse -Force
}
# package.json / cordis.patch.yml 不动
```

### 坑 3：`DSH_PET_PETS` 是**启动时算一次**的快照

这是最容易白折腾的一条。

host 启动 helper 时把宠物列表塞进环境变量 `DSH_PET_PETS`（`spawn.ts`）。
helper **崩溃自动重启时会复用旧快照**，不会重算。

表现：文件都放好了、`/config` 端点也能看到新宠物，但**桌面上就是少一只**。
或者反过来——删掉宠物后窗口还在。

诊断：读 helper 进程的实际环境变量，或看日志里的
`桌面判定：pets=N，桌面可见=N（...）`。

解法：POST 一次 `/pet-display`（步骤 ⑤），它走 `requestRestart()` →
`stopHelperAndWait` → `startHelper()`，会重新 `desktopPetList()`。

**删宠物同理**——删文件后不触发重启，窗口会作为「孤儿」继续留在桌面上。

### 坑 4：素材根 ≠ `pets[].id`

素材是按 **`pet/<素材根>-animation/`** 找的，素材根 = 配置文件名前缀，
不是 `pets[0].id`。

所以 `菲比-config.jsonc` 必须配 `菲比-animation/`。
把目录改名成 `feibi-animation/` 而 `id` 写 `feibi`，素材会 404、
宠物显示成空白或完全不出现。

### 坑 5：`impacts` 需要**整帧**素材

撞击动画池要求整帧 640×360 的 webm。
如果素材方给的是「若干张尺寸不一的裁切图」（帧序列），直接转 webm 会因
角色位置不齐而跳动。

**留空比硬做更好**：留空只是没有撞击动画，其余功能完全不受影响。

### 坑 6：端口每次启动都变

`http://127.0.0.1:<port>/dsh-pet-7340/...` 里的 port 不固定。
写死会得到 `无法连接到远程服务器`。用步骤 ⑤ 的第一条命令现查。

### 坑 7：`display: "both"` 会出两只

`both` = 网页 + 桌面各一只。多只宠物时容易误以为是 bug。
统一用 `desktop` 更省心（本仓库现有三套都是）。

---

## 四、常见症状速查

| 症状 | 大概率原因 | 去看 |
|---|---|---|
| 整块矩形绿底 | alpha 丢了（漏 `yuva420p` / 用了 `concat` 拼接） | PET-PACK.md 第三节 |
| 宠物空白 / 不出现 | 素材根与目录名不符，素材 404 | 坑 4 |
| 桌面上少一只窗口 | `DSH_PET_PETS` 陈旧快照 | 坑 3 |
| 删了宠物窗口还在 | 同上 | 坑 3 |
| 脚底对不齐 | `feetY` 没写或写反 | PET-PACK.md 第二节 |
| 走两步停一下 | 走位动画放了整段（含起势/收尾） | PET-PACK.md 第四节 |
| 走位看起来没动 | `leadSec+tailSec ≥ 时长`，窗口被夹成 0.1s | 步骤 ② 约束 4 |
| 动作频率很怪 | 权重合计 ≠ 100 | 步骤 ② 约束 2 |
| 工作状态动画错位 | `workStatus` 档位顺序写错 | 步骤 ② 约束 3 |
| 插件页报不兼容 | 覆盖了 fork 的 `package.json` | 坑 2 |
| 构建 `Unexpected token '﻿'` | `package.json` 带 BOM | 坑 1 |
| 宠物被压扁 | 非 16:9 素材没写 `aspect` | PET-PACK.md 第二节 |

---

## 五、清单一页纸

```
[ ] 1. 规格检查：宽高比整套统一、有 alpha（解码验证）
[ ] 2. 画风检查：idle 帧与原宠并排对比
[ ] 3. 命名检查：能映射到 dsh-pet 的语义名
[ ] 4. 拷贝到 assets/pet/<名>-animation/ + <名>-config.json
[ ] 5. 写配置：animations 写全、权重 100、事件各 6 档、走位窗口 > 0
[ ] 6. pnpm run check:pet-pack <名>  → exit 0
[ ] 7. 装到 node_modules 插件目录 + 用户目录
[ ] 8. POST /pet-display（body 用 id）触发重启
[ ] 9. 验窗口数 / 尺寸 / renderer 进程数 / 截图
[ ] 10. 提交（确认 diff 里没有 package.json）
```
