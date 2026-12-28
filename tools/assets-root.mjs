import { resolve } from 'node:path';

// 默认相对代码仓库定位，独立工作树可指定共享资产盘。
const configured = process.env.LEGENDARY_ASSETS_ROOT?.trim();
export const assetsRoot = configured ? resolve(configured) : resolve(import.meta.dirname, '../../legendaryGame-assets');
