#!/usr/bin/env node
/**
 * 把 aboutme-pets 风格的「精灵图 + JSON 元数据」转成 dsh-pet 用的透明 WebM。
 *
 * 为什么不用上游的 spritesheet_to_video_pet.py：
 *   那个脚本在检测到 audio/<id>.m4a 时会把 `-frames:v` 放到第二个输入之前，
 *   参数位置错误导致 ffmpeg 直接失败（100 个里 96 个带音频，几乎全挂）。
 *   而且 dsh-pet 的 pet pack **不能带音频**（规格要求 `-an`），
 *   所以这里直接忽略音频，只出纯视频。
 *
 * 输入目录约定（与 aboutme-pets 一致）：
 *   <id>.webp   拼贴精灵图，按 Columns × Rows 网格排布
 *   <id>.json   同名元数据（FrameWidth / FrameHeight / Columns / Rows / FrameCount / SampleFps）
 *
 * 用法：
 *   node scripts/spritesheet-to-webm.mjs --input-dir <dir> --output-dir <dir>
 *   node scripts/spritesheet-to-webm.mjs --input-dir <dir> --output-dir <dir> --resume
 *
 * 依赖：ffmpeg（用 --ffmpeg 指定绝对路径，或已在 PATH 里）。
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

/* ---------- 参数 ---------- */
function parseArgs(argv) {
  const out = { resume: false, crf: 20, jobs: 3 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--input-dir') out.inputDir = argv[++i];
    else if (a === '--output-dir') out.outputDir = argv[++i];
    else if (a === '--ffmpeg') out.ffmpeg = argv[++i];
    else if (a === '--crf') out.crf = Number(argv[++i]);
    else if (a === '--jobs') out.jobs = Number(argv[++i]);
    else if (a === '--resume') out.resume = true;
    else if (a === '--help' || a === '-h') out.help = true;
    else throw new Error('未知参数: ' + a);
  }
  return out;
}

const USAGE = `
用法：
  node scripts/spritesheet-to-webm.mjs --input-dir <dir> --output-dir <dir> [选项]

选项：
  --ffmpeg <path>   ffmpeg 可执行文件路径（默认从 PATH 找）
  --crf <n>         VP9 CRF，默认 20（越小质量越高、体积越大）
  --jobs <n>        并行数，默认 3（再高容易 OOM，见下方注意）
  --resume          跳过已存在的输出

注意：精灵图单张 5120×5400，并行过多会吃满内存导致 ffmpeg 静默失败。
      实测 8 并行时 100 个里只成功 7 个，降到 2~3 才稳。
`;

/* ---------- 主流程 ---------- */
const args = parseArgs(process.argv.slice(2));
if (args.help || !args.inputDir || !args.outputDir) {
  console.log(USAGE.trim());
  process.exit(args.help ? 0 : 1);
}

const inputDir = resolve(args.inputDir);
const outputDir = resolve(args.outputDir);
if (!existsSync(inputDir)) {
  console.error('输入目录不存在: ' + inputDir);
  process.exit(1);
}
mkdirSync(outputDir, { recursive: true });

/** 定位 ffmpeg：显式路径优先，其次 PATH。 */
function findFfmpeg() {
  if (args.ffmpeg) {
    if (!existsSync(args.ffmpeg)) {
      console.error('找不到 ffmpeg: ' + args.ffmpeg);
      process.exit(1);
    }
    return args.ffmpeg;
  }
  try {
    execFileSync(process.platform === 'win32' ? 'where' : 'which', ['ffmpeg'], { stdio: 'ignore' });
    return 'ffmpeg';
  } catch {
    console.error('PATH 里没有 ffmpeg，用 --ffmpeg 指定绝对路径。');
    process.exit(1);
  }
}
const FF = findFfmpeg();

/* 收集成对存在的 <id>.webp + <id>.json */
const ids = readdirSync(inputDir)
  .filter((n) => n.toLowerCase().endsWith('.webp'))
  .map((n) => n.slice(0, -'.webp'.length))
  .filter((id) => existsSync(join(inputDir, id + '.json')))
  .sort();

if (ids.length === 0) {
  console.error('输入目录里没有成对的 .webp + .json: ' + inputDir);
  process.exit(1);
}

console.log(`输入: ${inputDir}`);
console.log(`输出: ${outputDir}`);
console.log(`待转换: ${ids.length} 个，并行 ${args.jobs}，CRF ${args.crf}`);
console.log('');

let done = 0;
let skipped = 0;
const failures = [];

/** 转换一张精灵图。 */
function convertOne(id) {
  const webp = join(inputDir, id + '.webp');
  const meta = JSON.parse(readFileSync(join(inputDir, id + '.json'), 'utf8'));
  const fw = Number(meta.FrameWidth);
  const fh = Number(meta.FrameHeight);
  const cols = Number(meta.Columns);
  const count = Number(meta.FrameCount);
  const fps = Number(meta.SampleFps || 12);

  if (!(fw > 0 && fh > 0 && cols > 0 && count > 0)) {
    throw new Error(`元数据非法: ${id}.json`);
  }

  const out = join(outputDir, id + '.webm');
  if (args.resume && existsSync(out) && statSync(out).size > 0) {
    skipped++;
    console.log(`  [跳过] ${id}（已存在）`);
    return;
  }

  // 逐帧从网格裁出来。n 从 0 开始：
  //   x = (n mod cols) * fw   y = floor(n / cols) * fh
  // -loop 1 + -frames:v 把这张静态大图当成 count 帧的序列。
  // 关键参数与 PET-PACK.md 一致：yuva420p + -auto-alt-ref 0，少一个 alpha 就丢。
  const vf =
    `crop=${fw}:${fh}:x='mod(n\\,${cols})*${fw}':y='floor(n/${cols})*${fh}',` +
    'format=yuva420p';

  const cmd = [
    '-hide_banner', '-nostdin', '-y', '-v', 'error',
    '-loop', '1', '-framerate', String(fps), '-i', webp,
    '-frames:v', String(count),
    '-vf', vf,
    '-fps_mode', 'passthrough',
    '-c:v', 'libvpx-vp9',
    '-auto-alt-ref', '0',
    '-pix_fmt', 'yuva420p',
    '-row-mt', '1',
    '-b:v', '0', '-crf', String(args.crf),
    // pet pack 不能带音频（规格要求 -an）：精灵图本身无声，这里显式去掉。
    '-an',
    out,
  ];

  try {
    execFileSync(FF, cmd, { stdio: ['ignore', 'ignore', 'pipe'], encoding: 'utf8' });
  } catch (e) {
    throw new Error(`${id}: ${String(e.stderr || e.message).slice(0, 300)}`);
  }

  const size = statSync(out).size;
  if (size === 0) throw new Error(`${id}: 输出为空`);
  done++;
  console.log(`  [${done + skipped}/${ids.length}] ${id}  ${count}帧 ${cols}列 ${fw}x${fh} @${fps}fps  ${(size / 1048576).toFixed(2)} MB`);
}

/* 简单并发池：固定 workers 个循环取任务。 */
async function runPool() {
  let next = 0;
  const workers = Array.from({ length: Math.max(1, args.jobs) }, async () => {
    while (next < ids.length) {
      const id = ids[next++];
      if (!id) break;
      try {
        convertOne(id);
      } catch (e) {
        failures.push({ id, msg: e.message });
        console.error(`  [失败] ${e.message}`);
      }
    }
  });
  await Promise.all(workers);
}

await runPool();

console.log('');
const total = readdirSync(outputDir).filter((n) => n.endsWith('.webm'));
let bytes = 0;
for (const n of total) bytes += statSync(join(outputDir, n)).size;
console.log(`完成 ${done} 个，跳过 ${skipped} 个，失败 ${failures.length} 个。`);
console.log(`输出目录共 ${total.length} 个 webm，合计 ${(bytes / 1048576).toFixed(1)} MB`);
if (failures.length > 0) {
  console.error('');
  console.error('失败项：');
  for (const f of failures) console.error('  ' + f.msg);
  process.exit(1);
}
