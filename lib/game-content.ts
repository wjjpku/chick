import type { CollisionRect } from './sticker-physics';
import { STICKER_COLLISIONS } from './sticker-collisions.ts';

// Each level is visibly larger than the previous one. Level 1 is slightly
// larger, level 2 slightly smaller, and the grey level 6 avoids an abrupt jump.
export const LEVEL_RADII = [22, 29, 34, 42, 50, 59, 64, 77, 84, 89, 93] as const;

export type Mascot = {
  name: string;
  school: string;
  src: string;
  sourceSize: [number, number];
  collision: CollisionRect[];
  accent: string;
};

export const MASCOTS: Mascot[] = [
  { name: '破壳鸡', school: '破壳 · 初始状态', src: './stickers/05-egg.png', sourceSize: [435, 483], collision: STICKER_COLLISIONS[0], accent: '#dceec4' },
  { name: '起飞鸡', school: '展翼 · 开始出发', src: './stickers/07-flying.png', sourceSize: [460, 402], collision: STICKER_COLLISIONS[1], accent: '#fff06a' },
  { name: '歪头鸡', school: '懵懂 · 还在观察', src: './stickers/02-sideeye.png', sourceSize: [385, 407], collision: STICKER_COLLISIONS[2], accent: '#fff285' },
  { name: '害羞鸡', school: '腮红 · 开始社交', src: './stickers/01-shy.png', sourceSize: [421, 457], collision: STICKER_COLLISIONS[3], accent: '#ffe47a' },
  { name: '眩晕鸡', school: '眩晕 · 压力上升', src: './stickers/06-dizzy.png', sourceSize: [400, 462], collision: STICKER_COLLISIONS[4], accent: '#ffd870' },
  { name: '紧张鸡', school: '发抖 · 情绪峰值', src: './stickers/10-panic.png', sourceSize: [423, 510], collision: STICKER_COLLISIONS[5], accent: '#a8dff3' },
  { name: '低落鸡', school: '低谷 · 暂时躺平', src: './stickers/11-blue.png', sourceSize: [388, 375], collision: STICKER_COLLISIONS[6], accent: '#adc5df' },
  { name: '淡定鸡', school: '恢复 · 找回节奏', src: './stickers/08-proud.png', sourceSize: [383, 439], collision: STICKER_COLLISIONS[7], accent: '#f9e87f' },
  { name: '花束鸡', school: '收获 · 值得庆祝', src: './stickers/03-flowers.png', sourceSize: [371, 450], collision: STICKER_COLLISIONS[8], accent: '#ff9fb9' },
  { name: '博士鸡', school: '学成 · 博士帽与书', src: './stickers/04-scholar.png', sourceSize: [373, 521], collision: STICKER_COLLISIONS[9], accent: '#8ca8cc' },
  { name: '王者鸡', school: '登顶 · 王冠与利剑', src: './stickers/09-king.png', sourceSize: [453, 429], collision: STICKER_COLLISIONS[10], accent: '#ffd748' },
];
