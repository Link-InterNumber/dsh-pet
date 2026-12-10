# pet pack 素材制作与安装

本目录的 `install-pet-pack.mjs` 负责把仓库自带的 pet pack 装到用户目录。
这份文档记录**素材本身**的规格要求与坑，改素材之前先读一遍。

> **想做「接入一个新形象」的完整流程**（装到哪几处、怎么让宿主重算、
> 验证与常见症状），看 [ADD-A-PET.md](./ADD-A-PET.md)。
> **素材是精灵图拼贴格式**（一张大图切多帧），看
> [SPRITESHEET-TO-WEBM.md](./SPRITESHEET-TO-WEBM.md)。
> 本文只管素材制作这一段。

---

## 一、安装脚本怎么用

```bash
pnpm run install:pet-pack              # 装所有 pack，已存在的配置跳过
pnpm run install:pet-pack -- --force   # 覆盖已存在的配置
pnpm run install:pet-pack bailong      # 只装指定前缀
```

装到 `$DSH_HOME/dsh-pet/pet/`（Windows 默认 `~/.dsh/dsh-pet/pet/`）。

**两层来源，用户目录优先**：插件运行时会先查用户目录的 `pet/<名>-animation/`，
找不到才回退到包内 `assets/pet/<名>-animation/`。所以：

- 仓库/解压形态 → 包内素材开箱可用，不用跑这个脚本
- npm 安装形态 → 包里不含素材（见下），需要跑脚本
- 想改素材 → 改**用户目录**那份，包内保留原样

`assets/pet/` 故意**不进 `package.json` 的 `files`**：素材动辄一两百 MB，
不该随 npm 包分发。

---

## 二、素材规格（必须满足）

| 项目 | 要求 |
|---|---|
| 容器 / 编码 | WebM / **VP9** |
| 分辨率 | **640 × 360**（16:9） |
| 像素格式 | **`yuva420p`**（带 alpha） |
| 帧率 | 12 fps |
| 时长 | 约 10 秒 / 120 帧 |
| 音频 | 无（`-an`） |

dsh-pet 的几何换算、命中框、脚垫位置全部按 640×360 推导，
**分辨率不一致会导致角色位置错位**。

如果是非 16:9 的素材（如白龙娘的 720×720），必须在 pet pack 配置里写
顶层 `"aspect": "1:1"`，否则会被压扁、命中区偏移。

### 脚底线 `feetY`（多只并排对不齐时调这个）

`feetY` 是**素材里角色脚底真实所在的画布 y**（0..360，默认 330）。

它决定 `bottomPad`（视频在窗口里下移多少），进而决定脚底落在屏幕哪条线上：

```
bottomPad = (size / aspect) * (360 - feetY) / 360
脚底屏幕 y = marginY + round(size/2) + bottomPad
```

**方向**（容易记反，记这句就够）：

| 现象 | 调法 |
|---|---|
| 宠物**陷进**地面（脚底偏下） | 写**更大**的 `feetY` |
| 宠物**悬空**（脚底偏上） | 写**更小**的 `feetY` |

因为 `feetY` 越大 → `bottomPad` 越小 → 视频下移越少 → 宠物越靠上。

**怎么量**：抽一帧，找最下面一行 alpha > 40 的像素的 y，再乘 `360 / 素材高`。
实测过的四套：

| 角色 | 画布 | 内容底边 | 折算 360 | 配置值 |
|---|---|---|---|---|
| 内置素材（蓝鱼） | 640×360 | 329 | 329.0 | 不写（默认 330） |
| 白龙娘 | 720×720 | 676 | 338.0 | `338` |
| 克劳迪娅 | 640×360 | 320 | 320.0 | `320` |
| 菲比 | 640×360 | 323 | 323.0 | `323` |

**调 `feetY` 修不了「摆放不齐」**。脚底屏幕 y 里的 `marginY + round(size/2)`
只跟配置有关：`size` 不同的两只并排，脚底天然会差
`round(size/2)` 的差值。要让它们站在同一条线上，得用 `position.marginY`
互相抵消，而不是改 `feetY`。

- `feetY` = 「素材自己画得正不正」
- `marginY` = 「把这只摆在哪」

两者是两件事。

---

## 三、⚠ VP9-alpha 的两个坑

VP9 的 alpha 很脆，有**两处**会静默丢掉它。两处的共同症状都是
**桌面上宠物整块矩形变成不透明绿底**（那个绿色是编码器给透明区域填的默认色）。

### 坑 1：编码时漏了 `-pix_fmt yuva420p`

只写 `-c:v libvpx-vp9` 而不指定像素格式，默认是 `yuv420p` —— 没有 alpha 平面。

```bash
# ✗ 丢 alpha
ffmpeg -i in.webm -c:v libvpx-vp9 -b:v 0 -crf 28 -an out.webm

# ✓ 保留 alpha
ffmpeg -i in.webm -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 -b:v 0 -crf 28 -an out.webm
```

### 坑 2：用 `concat` demuxer 拼接会丢 alpha ← **最隐蔽**

**把一段视频重复拼接**时，如果用 `-f concat` demuxer 读文件列表再编码，
**alpha 一定会丢，而且加什么参数都救不回来**（实测 `-auto-alt-ref 0`、
`-vf format=yuva420p` 全部无效）。

```bash
# ✗ concat demuxer —— alpha 必丢
ffmpeg -f concat -safe 0 -i list.txt -c:v libvpx-vp9 -pix_fmt yuva420p ... out.webm

# ✓ stream_loop —— alpha 保留
ffmpeg -stream_loop 5 -c:v libvpx-vp9 -i clip.webm -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 ... out.webm
```

`-stream_loop N` 表示在输入侧把这段素材循环播放 N 次（总次数 = N + 1），
不需要中间文件列表，也就绕开了 concat demuxer。

**这一条是实测结论**：同样的单次剪辑，走 `concat` 得到角落 alpha=254（不透明），
走 `stream_loop` 得到 alpha=0（正常），其余参数完全一致。

### 为什么容易漏掉

`ffmpeg -i` 仍会显示 `alpha_mode : 1` —— 那只是**编码时声明**了 alpha，
不代表真的保留下来了。**别看元数据，要解码验证像素。**

### 正确验证方法

逐帧解码成 RGBA 后检查角落像素的 alpha：

```bash
ffmpeg -c:v libvpx-vp9 -i out.webm \
  -vf "fps=3,scale=160:160:flags=lanczos" -pix_fmt rgba -f rawvideo pipe:1
```

然后检查角落像素：

```python
from PIL import Image
SIZE = 160
im = Image.frombytes("RGBA", (SIZE, SIZE), raw[:SIZE*SIZE*4])
print(im.load()[0, 0])          # 角落应为 (r, g, b, 0)，alpha == 0
```

合格标准：

- 角落像素 **alpha == 0**（若是 254/255 就是丢了）
- 全片透明像素占比 **约 75% ~ 85%**（角色只占中间一块）
- **逐帧都要检查**，不能只看首帧

> 这些检查已脚本化：`node scripts/check-pet-pack.mjs`（见第八节）。

---

## 四、走位动画：只放步态循环，不要整段

上游素材常把走路动作做成**三段式生命周期**：

```
起势（站着不动） → 步态循环 → 收尾（停住）
```

例如某套素材的 `螃蟹走路`：`from 8 / cycle [37,58] / outro 92`。

dsh-pet 的走位会按**视频总时长**循环播放，如果把整段放进去，
宠物每走一步都会先「准备起跑」、再走、再「停下收尾」——
表现为**走两步停一下、反复重新起跑**。

### 正确做法

只保留 `cycle` 区间的帧，重复拼接到约 10 秒。

先按 `秒 = 帧号 / 12` 算好时间（下文示例以 `cycle [37,58]` 为例）：

| 项 | 帧 | 秒（FPS=12） |
|---|---|---|
| 起点 `-ss` | 37 | 3.0833 |
| 时长 `-t` | 22 帧（37..58 含两端） | 1.8333 |

```bash
# 1) 抽循环（-auto-alt-ref 0 保 alpha）
ffmpeg -c:v libvpx-vp9 -i src.webm \
  -ss 3.0833 -t 1.8333 \
  -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 \
  -b:v 0 -crf 18 -an clip.webm

# 2) 重复拼接（同样要 -auto-alt-ref 0）
ffmpeg -stream_loop 5 -c:v libvpx-vp9 -i clip.webm \
  -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 \
  -b:v 0 -crf 28 -an out.webm
```

`-stream_loop 5` = 总共播 6 次（原始 1 次 + 5 次重复）。
挑重复次数时让总时长落在 10 秒左右即可，不必精确。

> ⚠ **重复这一步必须用 `-stream_loop`，不要用 `-f concat` demuxer**。
> concat 会丢 alpha（见第三节坑 2），整段走位动画会变成绿底方块。

验证接缝：抽首帧与末帧做差分图，差异应该很小（接近全黑）。
验证 alpha：`node scripts/check-pet-pack.mjs`。

### leadSec / tailSec 的含义

配置里的 `leadSec` / `tailSec` 是**位移**的首尾缓动，不是动画的起势/收尾。
素材已经是纯步态的情况下，取小值（如 0.3~0.4）即可，
让实际位移窗口尽量宽。

---

## 五、睡觉动画需要三段

dsh-pet 的 `animations.sleep` 要 `start` / `loop` / `end` 三段，
而上游常只给一段完整睡觉动画。按上游的帧标记切开。

下面的例子是一段 **167 帧 / 13.92 秒**的睡觉素材，
上游标记 `cycle [28,123]`、`exit.from 124`：

| 段 | 帧范围 | `-ss` | `-t` |
|---|---|---|---|
| 入睡 | 0..27 | 0 | 2.3333 |
| 循环 | 28..123 | 2.3333 | 8.0000 |
| 醒来 | 124..166 | 10.3333 | 3.5833 |

```bash
ffmpeg -c:v libvpx-vp9 -i src.webm -ss 0      -t 2.3333 -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 -b:v 0 -crf 28 -an 入睡.webm
ffmpeg -c:v libvpx-vp9 -i src.webm -ss 2.3333 -t 8.0000 -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 -b:v 0 -crf 28 -an 循环.webm
ffmpeg -c:v libvpx-vp9 -i src.webm -ss 10.3333 -t 3.5833 -c:v libvpx-vp9 -pix_fmt yuva420p -auto-alt-ref 0 -b:v 0 -crf 28 -an 醒来.webm
```

切完要**目视确认**三段画面确实对应「闭眼入睡 → 熟睡 → 睁眼醒来」，
帧号算错会得到「蹲着入睡、躺着醒来」这种错位。

⚠ 注意源文件的实际帧数 —— 别按「10 秒 = 120 帧」想当然。
先 `ffmpeg -i src.webm` 看真实时长，再乘 12 得到帧数。

---

## 六、其它注意事项

**中文文件名可以直接用。** 素材名即动画名，中文不会被 URL 编码搞坏
（主素材池本来就在用中文名）。

**撞击动画（`impacts`）需要整帧素材。** 如果上游给的是若干张
尺寸不一的裁切图（帧序列），直接转 webm 会因角色位置不齐而跳动，
这种情况**留空**比硬做更好 —— 留空只是没有撞击动画，其余功能不受影响。

**权重必须凑够 100。**
`animationWeights.idle + turn + move + Σ(categories[].weight) = 100`
不等于 100 时，`rollKind` 的概率分布会整体偏移。

**配置是严格 JSONC。** 支持 `//` 注释，但**不要带 BOM**。
用 PowerShell 的 `Set-Content -Encoding UTF8` 写文件会加 BOM，
导致 `tsdown` 构建时 `JSON.parse` 报
`Unexpected token '﻿'`。用 `UTF8Encoding($false)` 或编辑器保存为无 BOM。

> 同一个坑在仓库根 `package.json` 上也存在：上游那份**本来就带 BOM**，
> 直接 `pnpm run build` 会在 `tsdown` 阶段失败
> （`FATAL Unexpected token '﻿'`）。如果构建报这个错，
> 先把 `package.json` 存成无 BOM 再构建。改完记得确认 diff 里
> 除了你自己的改动没有多出「首行 BOM 变化」这种噪音。

---

## 七、改动清单（一次完整的 pet pack 要动哪些地方）

```
assets/pet/<名>-config.json          # 动画池映射
assets/pet/<名>-animation/*.webm     # 素材
```

配置必须写全 `animations`（idle / turn / drag / clicks / impacts /
moves / categories / events），缺键即报错，不会回落全局默认。
可选：`sleep`（三段套）、`baifan`（恰好 5 个）。

---

## 八、改完跑自检

```bash
node scripts/check-pet-pack.mjs            # 查全部 pack
node scripts/check-pet-pack.mjs claudia    # 只查指定前缀
```

它把本文档里的规则变成了可执行检查：

| 检查项 | 说明 |
|---|---|
| 配置解析 | JSONC 去注释解析，**顺带查 BOM** |
| 权重合计 | idle + turn + move + Σcategories = 100 |
| 事件档位 | balance / workStatus 各 6 档 |
| 素材完整性 | 配置引用的动画名都能在素材目录找到 |
| 死素材 | 有素材但没被任何池引用（仅提示，不失败） |
| 分辨率 | 全部 640×360 |
| **走位窗口** | 用**真实时长**算 `duration − leadSec − tailSec`，< 0.5s 即报错 |
| **alpha** | 逐帧解码，角落 alpha 必须 == 0；透明占比偏低会提示 |

**依赖**：`ffmpeg` 在 PATH；alpha 检查还需要 Python + Pillow
（缺 Python 时跳过该项并提示，不判失败）。
Python 不在 PATH 时可用 `PET_CHECK_PYTHON` 指定绝对路径。

退出码 0 = 通过，1 = 有问题，可直接接进 CI 或 prepack 流程。

自检通过后再 `pnpm run build`。
