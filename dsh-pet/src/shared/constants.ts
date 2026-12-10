/**
 * 共享常量叶子：画布几何、播放扩展名与插件 HTTP 挂载路径。
 * 路径对两端语义不同——宿主只认服务端路由段，浏览器才带挂载前缀，因此拆成两个导出。
 * 不 import 任何模块：宿主半侧直接引本文件，不经 shared/index 桶（桶里有 DOM 挂载代码）。
 * @module dsh-pet/src/shared/constants
 */
/** thumb 画布高度。 */
export const CANVAS_H = 360;
/** thumb 画布上脚底的 y 坐标（人物站在 y=330 线上）。 */
export const FEET_Y = 330;
/** 点击与拖拽的命中矩形（thumb 640×360 像素坐标）。 */
export const HIT_BOX = { x0: 200, y0: 50, x1: 440, y1: 335 };

/** 默认动画宽高比（宽/高）：主宠物素材是 640×360 的 16:9。 */
export const DEFAULT_ASPECT = 16 / 9;

/**
 * pet pack 可声明的素材宽高比。
 *
 * 主宠物素材固定 16:9，但外来素材未必：白龙娘图集是 720×720 的 1:1。
 * 宽高比参与「由宽度推高度」的全部换算（盒半高、脚垫、命中区、移动夹取），
 * 写错会让宠物被压扁或命中区错位，所以只允许这两个已验证过的值。
 */
export const SUPPORTED_ASPECTS: Readonly<Record<string, number>> = {
  '16:9': 16 / 9,
  '1:1': 1,
};

/**
 * 把配置里的宽高比写法解析成数值。
 *
 * @param value - `"1:1"` / `"16:9"` 或数字；缺省/非法返回默认 16:9。
 * @returns 宽/高比值。
 */
export function aspectOf(value: unknown): number {
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) return value;
  if (typeof value === 'string') {
    const hit = SUPPORTED_ASPECTS[value.trim()];
    if (hit !== undefined) return hit;
  }
  return DEFAULT_ASPECT;
}

/**
 * pet pack 可声明的脚底线位置（画布 0..360 坐标系下的 y）。
 *
 * 为什么需要它：{@link FEET_Y} 是**全局假设**——内置素材的人物脚底都在 y=330。
 * 但外来素材的画布留白各不相同，实测四套素材折算到 360 高分别是
 * 329（内置）/ 338（白龙娘）/ 320（克劳迪娅）/ 323（菲比）。
 * 用同一个 330 换算，脚底偏下的会陷进地面、偏上的会悬空，多只并排时对不齐。
 *
 * 语义：**素材里角色脚底真实所在的 y**（不是「偏移量」）。
 * 数值越大 = 画布下方留白越少 = 宠物整体越靠上。
 * 所以「陷进地面」要写更大的值，「悬空」要写更小的值。
 *
 * 合法区间：`0 < feetY <= CANVAS_H`。0 会让脚垫等于整幅高度（宠物被顶到天上），
 * 所以下限排它；越界按默认处理并告警。
 */
export const FEET_Y_MIN = 1;

/**
 * 把配置里的脚底线解析成可用的 y 值。
 *
 * @param value - 配置里写的数字；缺省/非法返回全局默认 {@link FEET_Y}。
 * @returns 落在 `(0, CANVAS_H]` 内的 y 值。
 */
export function feetYOf(value: unknown): number {
  const n = Number(value);
  if (value !== undefined && value !== null && Number.isFinite(n) && n >= FEET_Y_MIN && n <= CANVAS_H) {
    return n;
  }
  return FEET_Y;
}

/**
 * 没配 `feetY` 时用的脚底线 = 内置素材的 {@link FEET_Y}。
 *
 * 单独起名是为了让调用点读起来是「取默认值」而不是「恰好用了内置素材的常量」——
 * 前者在语义上稳定，后者一改内置素材就会连带改变所有未配置的 pet pack。
 */
export const DEFAULT_FEET_Y = FEET_Y;

/**
 * 脚底垂直微调（px）：**负数上移、正数下移**。
 *
 * 为什么除了 `feetY` 还要这个：
 *   `feetY` 的语义是「素材里脚底在画布上的 y 坐标」，范围锁在 0..360。
 *   但实际调校时常需要把宠物整体挪动几十像素——按 `feetY` 换算会算出
 *   超过 360 的值（进而让 bottomPad 变负），语义就扭曲了。
 *   而这个偏移是**叠加在最终位置上的像素量**，直觉、无上限、互不干扰。
 *
 * 两者的分工：
 *   - `feetY`     = 素材自身脚底画在哪（换素材才需要动，一般写一次就不管）
 *   - `feetOffset` = 我想让这只宠物再上下挪多少（调校用，随时改）
 *
 * 单位是**屏幕像素**，不随 `size` 缩放——用户看到的就是实际挪多少。
 */
export const FEET_OFFSET_MIN = -400;
export const FEET_OFFSET_MAX = 400;

/**
 * 把配置里的 `feetOffset` 解析成可用数值。
 *
 * @param value - 配置里写的数字（px）；缺省/非法返回 0（不偏移）。
 * @returns 夹在 [{@link FEET_OFFSET_MIN}, {@link FEET_OFFSET_MAX}] 内的偏移量。
 */
export function feetOffsetOf(value: unknown): number {
  const n = Number(value);
  if (value === undefined || value === null || !Number.isFinite(n)) return 0;
  return Math.max(FEET_OFFSET_MIN, Math.min(FEET_OFFSET_MAX, n));
}
/** 拖拽判定阈值（px）。 */
export const DRAG_THRESHOLD = 5;
/** 越界摆放的可见下限（px）：命中区至少留这么多在可视区内，右键才点得到。
 *  网页端由 clampReachableBox 在提交位置时夹取，桌面端由窗口落位按同一条规则留边界。 */
export const MIN_REACHABLE_PX = 24;
/** 弹弓窗口（ms）：两次按下之间的间隔小于它即按弹弓算，与这次拖了多久、何时松手无关。
 *  只认左键，没有待拉状态（换算见 physics.ts）。 */
export const SLINGSHOT_DOUBLE_MS = 200;
/** 移动距离的缩放基准（px）：配置里的 minDist/maxDist 是基准宠物宽 462px 下的像素，
 *  运行时按「实际 size / 基准」等比缩放，任何缩放下行进距离都与人物自身大小成比例。 */
export const PET_REF_WIDTH = 462;

/**
 * 宿主注册的路由段：服务端路径，永远不带浏览器挂载前缀。
 * 路由注册、匹配与桌面/独立模式拼地址都用它；带了前缀的地址在服务端是错的路由。
 */
export const ROUTE_SEGMENT = '/dsh-pet-7340';

/**
 * 从文档基准地址取出挂载前缀（baseURI 的目录部分）。
 *
 * dsh 返回 index 时注入 `<base href="./">`，baseURI 因此正是「宿主提供 UI 的那个目录」，
 * 也是浏览器解析相对请求的基准；反代/应用网关把 UI 挂在子路径下时，缺的就是这一段前缀。
 *
 * @param baseURI - 文档基准地址；宿主进程、桌面本地页与 Node 测试都没有它。
 * @returns 去掉尾部斜杠的目录部分；空串、非 http(s)、非法地址一律 `''`，且不抛异常。
 */
export function mountPrefixOf(baseURI: string | undefined): string {
  if (baseURI === undefined || baseURI === '') return '';
  try {
    const url = new URL(baseURI);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    return url.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

/**
 * 一处算出浏览器侧地址：挂载前缀 + 路由段，供模块加载与单测共用。
 *
 * @param baseURI - 文档基准地址；缺省时按无前缀处理。
 * @returns 请求与素材的公共前缀，形如 `/app/x/dsh-pet-7340`。
 */
export function routePathOf(baseURI: string | undefined): string {
  return mountPrefixOf(baseURI) + ROUTE_SEGMENT;
}

/**
 * 浏览器侧地址：请求、素材与 CSS url() 都按文档基准解析，必须带挂载前缀。
 * 无 `document` 的三处（宿主、桌面 Helper 的主进程侧、独立模式）取到的是纯路由段。
 */
export const ROUTE_PATH = routePathOf(typeof document === 'undefined' ? undefined : document.baseURI);

/**
 * 是否给视频挂 1/255 alpha 修正滤镜。开着能去掉 WebM 背景那层淡灰矩形，但会掉帧：滤镜每帧
 * 按视频尺寸重算，桌宠越大越明显，动起来会卡顿。灰框只在多只宠物重叠时才看得出来，单只基本
 * 没差别，所以默认关闭。
 */
export const PET_ALPHA_FIX_ENABLED = false;

/** 播放动画扩展名（集中开关）：默认 .webm（VP9-alpha）两端可直接透明播放；
 *  macOS 的 Safari/WKWebView 不认 webm alpha（渲染黑底），需改为 .mov（HEVC-with-Alpha）——
 *  素材从仓库 Release 的 assets-mov tag 取，放进 main-animation/mov/ 后重新构建；
 *  npm 包用户改产物里的同名常量。 */
export const ANIMATION_EXT = '.webm';
