# 精灵图（spritesheet）转 dsh-pet 的透明 WebM

把「一张大图拼贴多帧」的精灵图格式，还原成 dsh-pet 需要的透明 WebM。

典型来源：[aboutme-pets](https://github.com/hunmer/aboutme-pets) 的 `pets/<角色>/spritesheet/`
——克劳迪娅（claudia）就是从这里来的。

---

## 一、这种素材长什么样

每个动作一对文件：

```
下五子棋.webp    5120×5400 的拼贴大图（8 列 × 15 行）
下五子棋.json    同名元数据
```

元数据内容：

```json
{
  "FrameWidth": 640, "FrameHeight": 360,
  "Columns": 8, "Rows": 15,
  "FrameCount": 120, "SampleFps": 12,
  "CanvasWidth": 5120, "CanvasHeight": 5400,
  "Alpha": "RGBA"
}
```

也就是：**大图按 8×15 网格切，每格 640×360，共 120 帧，12fps → 10 秒**。

这个规格恰好等于 dsh-pet 的理想值（640×360 / 12fps / 10s），
所以转出来**不需要改尺寸、不需要补帧、不需要调 fps**。

> 不同角色的网格一致（都是 8×15 / 640×360 / 12fps），但**动作数量不同**：
> gemini 100、glm 97、grok 106、kimi 105、claude 166、gpt 92、qwen 106、dsh 101。

---

## 二、用仓库里的脚本转

```bash
node scripts/spritesheet-to-webm.mjs \
  --input-dir  <含 .webp + .json 的目录> \
  --output-dir <输出目录> \
  --ffmpeg     <ffmpeg 绝对路径>    # 不在 PATH 时必须给
```

实例：

```powershell
node scripts/spritesheet-to-webm.mjs `
  --input-dir  D:\LocalProject\aboutme-pets\pets\gemini\spritesheet `
  --output-dir D:\LocalProject\aboutme-pets\webm-restored\gemini `
  --ffmpeg     D:\LocalProject\bailong-desktop-pet\tools\ffmpeg.exe `
  --jobs 3
```

选项：

| 选项 | 默认 | 说明 |
|---|---|---|
| `--ffmpeg` | 从 PATH 找 | 不在 PATH 时必须给绝对路径 |
| `--crf` | 20 | 越小质量越高、体积越大 |
| `--jobs` | 3 | **不要调高，见第六节** |
| `--resume` | 关 | 跳过已存在的输出，断了可以续跑 |

产出 `<id>.webm`，规格 640×360 / 12fps / 约 10 秒 / VP9-alpha / 无音频。

---

## 三、核心 ffmpeg 命令

脚本内部就是这条（单独调时照抄）：

```bash
ffmpeg -hide_banner -nostdin -y -v error \
  -loop 1 -framerate 12 -i 下五子棋.webp \
  -frames:v 120 \
  -vf "crop=640:360:x='mod(n\,8)*640':y='floor(n/8)*360',format=yuva420p" \
  -fps_mode passthrough \
  -c:v libvpx-vp9 \
  -auto-alt-ref 0 \
  -pix_fmt yuva420p \
  -row-mt 1 \
  -b:v 0 -crf 20 \
  -an \
  下五子棋.webm
```

三个关键点（每一个漏了都会出问题）：

1. **`-loop 1` + `-frames:v <帧数>`**
   把静态大图当成「重复 N 帧」的输入，再由 `crop` 按帧号切。

2. **`crop` 的表达式用 `n`（帧号）**
   `x = (n mod cols) * fw`，`y = floor(n / cols) * fh`。
   `n` 从 0 开始，所以第一帧是左上角那格。

3. **`format=yuva420p` + `-pix_fmt yuva420p` + `-auto-alt-ref 0`**
   三者都必要。少 `-auto-alt-ref 0` 或漏 `yuva420p`，alpha 会丢，
   桌面上就是一块绿底（PET-PACK.md 第三节有详细验证方法）。

**`-an` 是必须的**：dsh-pet 的 pet pack 不带音频。

---

## 四、为什么不用上游自带的脚本

`aboutme-pets` 里有 `spritesheet_to_video_pet.py`，但它有个 bug：

**当存在 `audio/<id>.m4a` 时，它生成的 ffmpeg 参数顺序是错的**——
`-frames:v` 被放到了第二个输入（音频）之前：

```
... -frames:v 120 -vf ... -c:v libvpx-vp9 ... -i audio/轻快记录.m4a -map 0:v:0 ...
                ↑ 这个输出选项跑到了音频输入前面
```

ffmpeg 直接报：

```
Option frames:v cannot be applied to input url ...m4a
Error parsing options for input file ...m4a
```

实测数据：gemini 有 100 个动作，其中 **96 个带音频**，
用上游脚本只成功 7 个（正好是没音频的那几个）。

就算修好参数顺序，**dsh-pet 也不需要音频**——带着 m4a 反而违反规范。
所以本仓库的脚本直接忽略音频目录。

---

## 五、转完必须验证

```bash
pnpm run check:pet-pack <前缀>    # 装进 pack 之后
```

或单独验一个文件：

```bash
# 看规格
ffmpeg -hide_banner -i 下五子棋.webm

# 逐帧解 alpha（关键）
ffmpeg -c:v libvpx-vp9 -i 下五子棋.webm \
  -vf "fps=3,scale=160:160" -pix_fmt rgba -f rawvideo pipe:1
```

合格标准：

- `640x360`、`12 fps`、约 `10s`
- 角落像素 **alpha == 0**
- 全片透明像素占比 **约 75%~85%**
- **不是**「整块矩形都是不透明的」

> 注意：`ffmpeg -i` 里 alpha 标签可能显示成 `ALPHA_MODE : 1`（大写）
> 也可能 `alpha_mode : 1`（小写），**两种都正常**，跟 ffmpeg 版本有关。
> 别用标签大小写判断成败，要看解码出来的像素。

---

## 六、⚠ 并行数不能开太高

精灵图单张 `5120×5400` 解码后约 **110 MB 原始像素**。
多个 ffmpeg 同时跑会把内存吃满，表现为 **ffmpeg 静默失败**（退出码非 0、
但 stderr 是空的或只有 `None`），看起来像「神秘失败」。

实测：

| `--jobs` | 结果 |
|---|---|
| 8 | 100 个只成功 **7** 个 |
| 2~3 | 全部成功 |

所以默认 `--jobs 3`。跑大批量时可以边跑边看输出，
失败项会列在最后并不返回 0。

---

## 七、接进 pet pack

转出 webm 之后，就是标准的接入流程（详见 [ADD-A-PET.md](./ADD-A-PET.md)）：

```
assets/pet/<名>-animation/<动作名>.webm
assets/pet/<名>-config.json(c)
```

`aboutme-pets` 的 `pets/<角色>/actions.json` 里有现成的分组信息，
可以拿来生成配置：

```json
{ "id": "下五子棋", "category": "玩耍", "spritesheet": { "frameWidth": 640, ... } }
```

`category` 的取值与 dsh-pet 的小动作分类接近（玩耍 / 吃喝 / 才艺表演 /
工作状态 / 余额 / 碎碎念 / 点击回应 / 移动 / 待机 / 拖拽 / 转向 …），
可以直接映射到 `categories[].id`。

特殊名字要单独处理：

- `待机呼吸休闲`、`原地小憩沉眠` → `animations.idle` 候选
- `东张西望` / `转向` 类 → `animations.turn`
- `被鼠标拖拽悬空反馈` → `animations.drag`
- `点击回应-*` → `animations.clicks`
- `余额-*` → `animations.events.balance`（注意**必须 6 档**）
- `工作状态-*` → `animations.events.workStatus`（**必须 6 档、顺序固定**）
- `碎碎念-*` → `animations.events.whisper`
- `原地漂浮踏步` / `原地左转奔跑` / `螃蟹走路` → `animations.moves.actions`

其余按 `category` 归入 `categories`，权重合计凑 100
（见 ADD-A-PET.md 第二节的四个硬约束）。

---

## 八、一句话流程

```
spritesheet/*.webp + *.json
   ↓  node scripts/spritesheet-to-webm.mjs（--jobs 3）
webm-restored/<角色>/*.webm
   ↓  验 alpha（解码看像素，不看标签）
   ↓  按 actions.json 的 category 生成 config
assets/pet/<名>-animation/ + <名>-config.json
   ↓  pnpm run check:pet-pack
   ↓  拷到插件目录 + 用户目录 → POST /pet-display
桌面上出现
```
