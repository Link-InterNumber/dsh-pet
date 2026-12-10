#!/usr/bin/env node
/**
 * pet pack 素材自检：把 PET-PACK.md 里的规格与坑变成可执行检查。
 *
 * 为什么需要它：文档里那些坑（alpha 丢失、走位放了整段、权重不是 100）
 * 症状都很隐蔽 —— 绿底要肉眼看到才发现，走两步停一下要盯着看，
 * 权重偏移根本不报错。这里在改完素材后一次性扫出来。
 *
 * 只做静态检查（读配置 + 解码抽帧），不依赖 dsh-pet 运行时。
 *
 * 用法：
 *   node scripts/check-pet-pack.mjs            # 查全部 pack
 *   node scripts/check-pet-pack.mjs claudia    # 只查指定前缀
 *
 * 退出码：0 = 全部通过，1 = 有问题
 *
 * 依赖：ffmpeg、ffprobe、Python + Pillow（仅 alpha 检查需要；
 * 缺 Python 时跳过该项并提示，不判失败）。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const PET_DIR = join(ROOT, 'assets', 'pet');
const ONLY = process.argv.slice(2).filter((a) => !a.startsWith('--'));

/* 素材规格（与 PET-PACK.md 第二节一致） */
const EXPECT_W = 640;
const EXPECT_H = 360;
const EXPECT_FPS = 12;

/* 走位窗口下限：低于这个值，位移会被 Math.max(0.1, ...) 夹成 0.1 秒的瞬移 */
const MIN_TRAVEL_SEC = 0.5;

let failures = 0;
let warnings = 0;
const fail = (msg) => { console.log('  ✗ ' + msg); failures++; };
const warn = (msg) => { console.log('  ⚠ ' + msg); warnings++; };
const ok = (msg) => console.log('  ✓ ' + msg);

/* ---------- 工具 ---------- */

const which = (cmd) => {
  // 绝对路径（含路径分隔符）直接看文件存在性：where/which 对带路径的目标不可靠。
  if (cmd.includes('/') || cmd.includes('\\')) return existsSync(cmd);
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};

/** 读 ffmpeg -i 的 stderr，解析时长/分辨率/是否声明 alpha。 */
function probe(file) {
  let out = '';
  try {
    execFileSync('ffmpeg', ['-hide_banner', '-i', file], { stdio: 'pipe', encoding: 'utf8' });
  } catch (e) {
    out = String(e.stderr ?? '');
  }
  const durMatch = out.match(/Duration:\s*(\d+):(\d+):(\d+\.\d+)/);
  const dimMatch = out.match(/(\d{2,4})x(\d{2,4})/);
  const fpsMatch = out.match(/(\d+(?:\.\d+)?)\s*fps/);
  return {
    duration: durMatch ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3]) : 0,
    width: dimMatch ? Number(dimMatch[1]) : 0,
    height: dimMatch ? Number(dimMatch[2]) : 0,
    fps: fpsMatch ? Number(fpsMatch[1]) : 0,
    declaresAlpha: /alpha_mode/.test(out),
  };
}

/**
 * 逐帧解码，返回 { corner, minTransPct, frames }。
 * 用 fps=3 抽帧是为了覆盖整个时长又不至于太慢。
 */
function alphaStats(file, python) {
  const script = `
import subprocess, sys, json
from PIL import Image
file = sys.argv[1]
SIZE = 160
r = subprocess.run(["ffmpeg","-hide_banner","-loglevel","error","-threads","2",
                    "-c:v","libvpx-vp9","-i",file,"-an",
                    "-vf",f"fps=3,scale={SIZE}:{SIZE}:flags=lanczos",
                    "-pix_fmt","rgba","-f","rawvideo","pipe:1"], capture_output=True)
stride = SIZE*SIZE*4
n = len(r.stdout)//stride
if n == 0:
    print(json.dumps({"error":"decode-failed"})); sys.exit(0)
trans = []
corner = None
for i in range(n):
    im = Image.frombytes("RGBA",(SIZE,SIZE), r.stdout[i*stride:(i+1)*stride])
    px = im.load()
    if i == 0: corner = list(px[0,0])
    vals = [px[x,y][3] for y in range(0,SIZE,10) for x in range(0,SIZE,10)]
    trans.append(sum(1 for a in vals if a < 20)/len(vals)*100)
print(json.dumps({"corner":corner, "minTrans":min(trans), "maxTrans":max(trans), "frames":n}))
`;
  try {
    const out = execFileSync(python, ['-c', script, file], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return JSON.parse(out.trim() || '{}');
  } catch {
    return { error: 'python-failed' };
  }
}

/* ---------- 主流程 ---------- */

const hasFfmpeg = which('ffmpeg');
const python = process.env.PET_CHECK_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const hasPython = which(python);

console.log('=== pet pack 自检 ===');
console.log('素材目录: ' + PET_DIR);
if (!hasFfmpeg) console.log('  ⚠ 未找到 ffmpeg，跳过全部素材检查');
if (!hasPython) console.log('  ⚠ 未找到 Python，跳过 alpha 检查');
console.log('');

if (!existsSync(PET_DIR)) {
  console.log('没有 assets/pet 目录，无事可做。');
  process.exit(0);
}

const configs = readdirSync(PET_DIR).filter((n) => /^.+?-config\.(json|jsonc)$/.test(n));
if (configs.length === 0) {
  console.log('没有 pet pack 配置。');
  process.exit(0);
}

for (const cfgName of configs) {
  const prefix = cfgName.replace(/-config\.(json|jsonc)$/, '');
  if (ONLY.length > 0 && !ONLY.includes(prefix)) continue;

  console.log(`── ${prefix} ──`);

  // ① 配置能解析（JSONC：去行注释）
  const raw = execFileSync('node', ['-e', `
    const fs=require('fs');
    const p=process.argv[1];
    let s=fs.readFileSync(p,'utf8');
    if (s.charCodeAt(0)===0xFEFF) s=s.slice(1);
    if (s.charCodeAt(0)===0xFEFF) { console.error('BOM'); process.exit(2); }
    s=s.replace(/^\\s*\\/\\/.*$/gm,'');
    const j=JSON.parse(s);
    process.stdout.write(JSON.stringify(j));
  `, join(PET_DIR, cfgName)], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });

  let cfg;
  try {
    cfg = JSON.parse(raw);
    ok('配置解析通过');
  } catch (e) {
    fail('配置解析失败: ' + e.message);
    continue;
  }

  const anim = cfg.animations;
  if (!anim) { fail('缺少 animations'); continue; }

  // ② 权重合计 == 100
  const w = cfg.animationWeights ?? {};
  const catSum = (anim.categories ?? []).reduce((s, c) => s + (c.weight ?? 0), 0);
  const total = (w.idle ?? 0) + (w.turn ?? 0) + (w.move ?? 0) + catSum;
  total === 100 ? ok(`权重合计 = 100`) : fail(`权重合计 = ${total}，应为 100`);

  // ③ 事件档位
  const ev = anim.events ?? {};
  (ev.balance ?? []).length === 6 ? ok('balance 6 档') : fail(`balance 应为 6 档，实为 ${(ev.balance ?? []).length}`);
  (ev.workStatus ?? []).length === 6
    ? ok('workStatus 6 档')
    : fail(`workStatus 应为 6 档，实为 ${(ev.workStatus ?? []).length}`);

  // ④ 素材目录与规格
  const dir = join(PET_DIR, prefix + '-animation');
  if (!existsSync(dir)) { fail('素材目录不存在: ' + dir); continue; }
  const files = readdirSync(dir).filter((f) => f.endsWith('.webm'));
  ok(`素材 ${files.length} 个`);

  // ⑤ 配置引用的动画名都能找到（并检查规格）
  const used = new Set();
  const collect = (v) => {
    if (typeof v === 'string') { if (v) used.add(v); return; }
    if (Array.isArray(v)) { v.forEach(collect); return; }
    if (v && typeof v === 'object') Object.values(v).forEach(collect);
  };
  collect(anim.idle); collect(anim.turn); collect(anim.drag); collect(anim.clicks);
  collect(anim.impacts); collect(ev);
  (anim.categories ?? []).forEach((c) => collect(c.actions));
  (anim.moves?.actions ?? []).forEach((a) => collect(a.name));
  (anim.sleep ?? []).forEach((s) => { collect(s.start); collect(s.loop); collect(s.end); });

  const have = new Set(files.map((f) => f.replace(/\.webm$/, '')));
  const missing = [...used].filter((n) => !have.has(n));
  missing.length === 0 ? ok(`引用的 ${used.size} 个动画名全部存在`) : fail('缺失素材: ' + missing.join(' / '));

  const unused = [...have].filter((n) => !used.has(n));
  if (unused.length > 0) warn(`${unused.length} 个素材未被引用: ` + unused.join(' / '));

  // ⑥ 走位窗口（用真实时长，不是硬编码 10 秒）
  const moves = anim.moves;
  if (moves && hasFfmpeg) {
    for (const act of moves.actions ?? []) {
      const p = Object.assign({}, moves.default ?? {}, act.params ?? {});
      const f = join(dir, act.name + '.webm');
      if (!existsSync(f)) continue;
      const { duration } = probe(f);
      const win = duration - (p.leadSec ?? 0) - (p.tailSec ?? 0);
      if (win < MIN_TRAVEL_SEC) {
        fail(`走位「${act.name}」窗口 ${win.toFixed(2)}s < ${MIN_TRAVEL_SEC}s（时长 ${duration.toFixed(2)}s，lead ${p.leadSec} tail ${p.tailSec}）`);
      } else {
        ok(`走位「${act.name}」窗口 ${win.toFixed(2)}s`);
      }
    }
  }

  // ⑦ 宽高比：配置声明了 aspect 的 pack 允许非 16:9（素材尺寸不固定，只校验比例）
  if (hasFfmpeg) {
    const ASPECTS = { '16:9': 16 / 9, '1:1': 1, '4:3': 4 / 3, '9:16': 9 / 16 };
    const declared = cfg.aspect;
    let expectAr = EXPECT_W / EXPECT_H; // 16:9
    let label = `${EXPECT_W}x${EXPECT_H}`;
    if (declared !== undefined) {
      const ar = typeof declared === 'number' ? declared : ASPECTS[String(declared)];
      if (!ar) {
        fail(`aspect 无法识别: ${JSON.stringify(declared)}`);
      } else {
        expectAr = ar;
        label = `宽高比 ${(ar).toFixed(4)}（aspect=${declared}）`;
      }
    }
    const bad = [];
    for (const f of files) {
      const p = probe(join(dir, f));
      if (p.width <= 0 || p.height <= 0) { bad.push(`${f} 无法读取尺寸`); continue; }
      const ar = p.width / p.height;
      // 允许 1% 误差（编码器可能把奇数尺寸补齐）
      if (Math.abs(ar - expectAr) / expectAr > 0.01) {
        bad.push(`${f} ${p.width}x${p.height}`);
      }
    }
    bad.length === 0
      ? ok(`全部符合 ${label}`)
      : fail(`宽高比不符，期望 ${label}: ` + bad.slice(0, 5).join(' / '));
  }

  // ⑧ alpha：这是最容易静默出问题的一项
  if (hasFfmpeg && hasPython) {
    const noAlpha = [];
    const greenish = [];
    for (const f of files) {
      const s = alphaStats(join(dir, f), python);
      if (s.error) continue;
      // 角落 alpha 应为 0；若接近 255 说明 alpha 丢了（VP9 alt-ref 坑）
      if (s.corner && s.corner[3] > 200) noAlpha.push(f);
      // 全片透明占比应约 75%~85%；为 0 也说明带背景
      else if (s.minTrans < 40) greenish.push(`${f}(${s.minTrans.toFixed(0)}%)`);
    }
    noAlpha.length === 0
      ? ok('全部素材带透明通道')
      : fail(
          `alpha 丢失（角落不透明）。常见原因：① 编码时漏了 -pix_fmt yuva420p；` +
            `② 用 -f concat 拼接（必丢，改用 -stream_loop）。详见 PET-PACK.md 第三节: ` +
            noAlpha.slice(0, 8).join(' / '),
        );
    if (greenish.length > 0) warn(`透明占比偏低: ` + greenish.slice(0, 8).join(' / '));
  }

  console.log('');
}

console.log('=== ' + (failures === 0 ? '通过' : `${failures} 处失败`) + (warnings ? `，${warnings} 处提示` : '') + ' ===');
process.exit(failures === 0 ? 0 : 1);
