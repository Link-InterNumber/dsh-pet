#!/usr/bin/env node
/**
 * 把仓库自带的 pet pack（assets/pet/）安装到用户数据目录。
 *
 * 为什么需要它：`assets/pet/` 故意**不进 package.json 的 files**（146 MB 素材不该随 npm 包分发），
 * 所以从 npm 安装的用户拿不到白龙娘。插件运行时会回退读取包内 `assets/pet/`，
 * 但那只在「仓库/解压目录」形态下成立；想把素材放进 `~/.dsh/dsh-pet/pet/`
 * （用户可改、可备份、升级插件不丢）就跑这个脚本。
 *
 * 行为：
 *   · 逐个前拷贝；默认**不覆盖**用户已改过的同名文件（加 --force 覆盖）。
 *   · 只负责配置与 webm 素材，不碰用户自己的其它宠物。
 *
 * 用法：
 *   node scripts/install-pet-pack.mjs            # 装所有 pack，跳过已存在
 *   node scripts/install-pet-pack.mjs --force    # 覆盖
 *   node scripts/install-pet-pack.mjs bailong    # 只装指定前缀
 *
 * ⚠ 改素材、转码、或从上游重新导入之前，先读同目录的 **PET-PACK.md**（素材规格与坑）。
 *   要做「接入一个新形象」的完整流程，看 **ADD-A-PET.md**（装到哪几处、
 *   怎么让宿主重算宠物列表、验证与常见症状速查）。
 *   最容易被静默搞坏的两件事：
 *     ① VP9-alpha 编码要 `-pix_fmt yuva420p`；
 *     ② 重复拼接**必须用 `-stream_loop`，不能用 `-f concat`** —— concat 会丢 alpha，
 *        桌面上宠物会变成一块绿底方块，而且加什么参数都救不回来。
 *   另有走位动画只能放步态循环区间（放整段会「走两步停一下」）、
 *   睡觉动画怎么切三段、配置无 BOM 等规格要求，文档里都写了。
 *
 * ✅ 改完跑 `node scripts/check-pet-pack.mjs`：它把上述规则变成可执行检查
 *   （含逐帧 alpha 解码、走位窗口按真实时长计算）。退出码非 0 就是有问题。
 */
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

const PACK_ROOT = resolve(import.meta.dirname, '..');
const SRC = join(PACK_ROOT, 'assets', 'pet');
const DSH_HOME = process.env.DSH_HOME || join(homedir(), '.dsh');
const DEST = join(DSH_HOME, 'dsh-pet', 'pet');

const argv = process.argv.slice(2);
const force = argv.includes('--force');
const only = argv.filter((a) => !a.startsWith('--'));

function main() {
  if (!existsSync(SRC)) {
    console.error('[install-pet-pack] 找不到源目录：' + SRC);
    console.error('本脚本只对仓库/解压目录形态有效（npm 安装包不含 assets/pet）。');
    process.exit(1);
  }

  const configs = readdirSync(SRC).filter((n) => /^.+?-config\.(json|jsonc)$/.test(n));
  if (configs.length === 0) {
    console.log('[install-pet-pack] 没有可安装的 pet pack。');
    return;
  }

  mkdirSync(DEST, { recursive: true });
  console.log('[install-pet-pack] 源：' + SRC);
  console.log('[install-pet-pack] 目标：' + DEST);
  console.log('');

  for (const name of configs) {
    const prefix = name.replace(/-config\.(json|jsonc)$/, '');
    if (only.length > 0 && !only.includes(prefix)) continue;

    const destCfg = join(DEST, name);
    if (existsSync(destCfg) && !force) {
      console.log(`  ${prefix}: 已存在配置，跳过（--force 覆盖）`);
      continue;
    }

    // 配置
    cpSync(join(SRC, name), destCfg, { force: true });
    console.log(`  ${prefix}: 配置 ✓`);

    // 素材目录
    const animDir = prefix + '-animation';
    const srcAnim = join(SRC, animDir);
    if (existsSync(srcAnim) && statSync(srcAnim).isDirectory()) {
      const destAnim = join(DEST, animDir);
      // 素材体积大且不该被改，直接覆盖式同步（recursive + force）
      cpSync(srcAnim, destAnim, { recursive: true, force: true });
      const n = readdirSync(destAnim).filter((f) => f.endsWith('.webm')).length;
      console.log(`  ${prefix}: 素材 ✓（${n} 段 webm）`);
    } else {
      console.log(`  ${prefix}: 无素材目录，仅配置`);
    }
  }

  console.log('');
  console.log('[install-pet-pack] 完成。重启 DeepSeek Harness 或刷新插件后生效。');
}

main();
