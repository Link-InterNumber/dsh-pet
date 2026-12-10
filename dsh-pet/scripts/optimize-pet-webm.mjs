#!/usr/bin/env node
/**
 * 批量规范/压缩 pet pack 的 .webm。
 *
 * 做两件事（都可单独关掉）：
 *   ① 统一分辨率：把非标准尺寸缩到目标宽高（默认 640×360，保持宽高比）
 *   ② 压缩体积：重编码到统一 CRF（默认 32）
 *
 * 为什么不直接改原文件：默认写到 `--output-dir`，确认满意后自己覆盖。
 * 加 `--in-place` 才原地替换，且会先备份到 `<file>.orig.webm`。
 *
 * 用法：
 *   node scripts/optimize-pet-webm.mjs --dir <pet根目录> --out <输出目录>
 *   node scripts/optimize-pet-webm.mjs --dir ... --out ... --crf 32 --max-width 640
 *   node scripts/optimize-pet-webm.mjs --dir ... --in-place --jobs 3
 *
 * 关键：-auto-alt-ref 0 + yuva420p，否则 alpha 丢失（见 PET-PACK.md 第三节）。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';

/* ---------- 参数 ---------- */
const argv = process.argv.slice(2);
const opt = {
  dir: null,
  out: null,
  crf: 32,
  maxWidth: 640,
  jobs: 3,
  inPlace: false,
  keepDuration: true,
  ffmpeg: null,
  dryRun: false,
};
for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--dir') opt.dir = argv[++i];
  else if (a === '--out') opt.out = argv[++i];
  else if (a === '--crf') opt.crf = Number(argv[++i]);
  else if (a === '--max-width') opt.maxWidth = Number(argv[++i]);
  else if (a === '--jobs') opt.jobs = Number(argv[++i]);
  else if (a === '--ffmpeg') opt.ffmpeg = argv[++i];
  else if (a === '--in-place') opt.inPlace = true;
  else if (a === '--dry-run') opt.dryRun = true;
  else if (a === '--help' || a === '-h') {
    console.log(`用法：
  node scripts/optimize-pet-webm.mjs --dir <pet根目录> [选项]

选项：
  --out <目录>        输出目录（默认 --dir 旁的 optimized/）
  --crf <n>           VP9 CRF，默认 32（越小越清晰越大）
  --max-width <n>     目标最大宽度，默认 640（只缩不放）
  --jobs <n>          并行数，默认 3
  --in-place          原地替换（会先备份为 <名>.orig.webm）
  --ffmpeg <path>     ffmpeg 路径（不在 PATH 时必须给）
  --dry-run           只打印计划，不实际转码

按「只缩不放」处理：已经小于目标宽度的素材不放大，避免糊化。
`);
    process.exit(0);
  } else throw new Error('未知参数: ' + a);
}

if (!opt.dir) {
  console.error('缺少 --dir');
  process.exit(1);
}
const dir = resolve(opt.dir);
if (!existsSync(dir)) {
  console.error('目录不存在: ' + dir);
  process.exit(1);
}

function findFfmpeg() {
  if (opt.ffmpeg) {
    if (!existsSync(opt.ffmpeg)) {
      console.error('找不到 ffmpeg: ' + opt.ffmpeg);
      process.exit(1);
    }
    return opt.ffmpeg;
  }
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { stdio: 'ignore' });
    return 'ffmpeg';
  } catch {
    console.error('PATH 里没有 ffmpeg，用 --ffmpeg 指定。');
    process.exit(1);
  }
}
const FF = findFfmpeg();

/* ---------- 收集 ---------- */
/** 递归找出所有 webm（跳过已备份的 .orig.webm）。 */
function walk(d) {
  const out = [];
  for (const e of readdirSync(d, { withFileTypes: true })) {
    const p = join(d, e.name);
    if (e.isDirectory()) out.push(...walk(p));
    else if (e.name.endsWith('.webm') && !e.name.endsWith('.orig.webm')) out.push(p);
  }
  return out;
}

const files = walk(dir).sort();
if (files.length === 0) {
  console.error('目录里没有 .webm: ' + dir);
  process.exit(1);
}

const outRoot = opt.inPlace ? null : resolve(opt.out ?? join(dirname(dir), 'optimized'));

console.log('源目录 : ' + dir);
console.log('输出   : ' + (opt.inPlace ? '（原地替换，先备份 .orig.webm）' : outRoot));
console.log(`参数   : CRF ${opt.crf}，最大宽 ${opt.maxWidth}（只缩不放），并行 ${opt.jobs}`);
console.log(`文件数 : ${files.length}`);
console.log('');

let done = 0;
let skipped = 0;
let failed = 0;
let beforeBytes = 0;
let afterBytes = 0;

function probeWidth(p) {
  const r = execFileSync(FF, ['-hide_banner', '-i', p], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  return r;
}

function encodeOne(src) {
  const sizeBefore = statSync(src).size;
  let w = 0;
  let h = 0;
  try {
    execFileSync(FF, ['-hide_banner', '-i', src], { stdio: ['ignore', 'pipe', 'pipe'], encoding: 'utf8' });
  } catch (e) {
    const info = String(e.stderr ?? '');
    const m = info.match(/(\d{2,4})x(\d{2,4})/);
    if (m) {
      w = Number(m[1]);
      h = Number(m[2]);
    }
  }
  if (!w || !h) throw new Error(`${basename(src)}: 读不到分辨率`);

  const target = opt.inPlace ? src + '.tmp.webm' : join(outRoot, relative(dir, src));
  mkdirSync(dirname(target), { recursive: true });

  // 只缩不放：宽度已 <= maxWidth 时用 -1 保持原尺寸
  const needScale = w > opt.maxWidth;
  const vf = [
    needScale ? `scale=${opt.maxWidth}:-2:flags=lanczos` : null,
    'format=yuva420p',
  ].filter(Boolean).join(',');

  if (opt.dryRun) {
    console.log(`  [计划] ${basename(src)}  ${w}x${h} → ${needScale ? opt.maxWidth + 'x?' : '不变'}  ${(sizeBefore / 1048576).toFixed(2)} MB`);
    return 'dry';
  }

  execFileSync(FF, [
    '-hide_banner', '-loglevel', 'error', '-y',
    '-c:v', 'libvpx-vp9', '-i', src,
    '-vf', vf,
    '-c:v', 'libvpx-vp9',
    '-pix_fmt', 'yuva420p',
    // 关键：不加这个 alpha 会丢（PET-PACK.md 第三节）
    '-auto-alt-ref', '0',
    '-row-mt', '1',
    '-b:v', '0', '-crf', String(opt.crf),
    '-an',
    target,
  ], { stdio: ['ignore', 'pipe', 'pipe'] });

  const sizeAfter = statSync(target).size;
  if (opt.inPlace) {
    renameSync(src, src.replace(/\.webm$/, '.orig.webm'));
    renameSync(target, src);
  }
  beforeBytes += sizeBefore;
  afterBytes += sizeAfter;
  done++;
  console.log(
    `  [${done}/${files.length}] ${basename(src)}  ${w}x${h}  ` +
    `${(sizeBefore / 1048576).toFixed(2)} → ${(sizeAfter / 1048576).toFixed(2)} MB ` +
    `(${((sizeAfter / sizeBefore) * 100).toFixed(0)}%)`,
  );
  return 'ok';
}

async function run() {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, opt.jobs) }, async () => {
    while (next < files.length) {
      const f = files[next++];
      try {
        const r = encodeOne(f);
        if (r === 'dry') skipped++;
      } catch (e) {
        failed++;
        console.error(`  [失败] ${e.message}`);
      }
    }
  });
  await Promise.all(workers);

  console.log('');
  if (opt.dryRun) {
    console.log(`计划 ${skipped} 个文件（未执行，去掉 --dry-run 才会转码）`);
    return;
  }
  const pct = beforeBytes ? (afterBytes / beforeBytes) * 100 : 0;
  console.log(`完成 ${done} 个，失败 ${failed} 个`);
  console.log(`体积 ${(beforeBytes / 1048576).toFixed(1)} → ${(afterBytes / 1048576).toFixed(1)} MB（${pct.toFixed(0)}%，省 ${((1 - afterBytes / beforeBytes) * 100).toFixed(0)}%）`);
  if (failed > 0) process.exit(1);
}

await run();
