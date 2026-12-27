import type { ChunkLod } from './worldChunkManager';

export type GraphicsQualityPresetId = 'low' | 'medium' | 'high' | 'ultra';

export interface GraphicsQualityProfile {
  id: GraphicsQualityPresetId;
  label: string;
  /** WebGLRenderer devicePixelRatio 上限，控制高分屏像素填充率。 */
  maxPixelRatio: number;
  /** 1024 标准分块默认纹理精度档位（512 / 1024 / 2048）。 */
  chunkLod: ChunkLod;
  /** 大世界 LRU 分块最大缓存数。 */
  maxCachedChunks: number;
  /** 是否开启竹溪动态水波 Shader。 */
  enableWaterShader: boolean;
  /** 是否开启竹林/植被微风摇曳。 */
  enableWindSway: boolean;
  /** 是否开启夜间灯笼暖光发光层。 */
  enableLanternGlow: boolean;
  /** 微风飘尘粒子数量。 */
  moteCount: number;
}

export const GRAPHICS_QUALITY_PROFILES: Record<GraphicsQualityPresetId, GraphicsQualityProfile> = {
  low: {
    id: 'low',
    label: '流畅',
    maxPixelRatio: 1.0,
    chunkLod: 'low',
    maxCachedChunks: 5,
    enableWaterShader: false,
    enableWindSway: false,
    enableLanternGlow: false,
    moteCount: 12,
  },
  medium: {
    id: 'medium',
    label: '均衡',
    maxPixelRatio: 1.25,
    chunkLod: 'standard',
    maxCachedChunks: 7,
    enableWaterShader: true,
    enableWindSway: true,
    enableLanternGlow: true,
    moteCount: 32,
  },
  high: {
    id: 'high',
    label: '高清',
    maxPixelRatio: 1.5,
    chunkLod: 'standard',
    maxCachedChunks: 8,
    enableWaterShader: true,
    enableWindSway: true,
    enableLanternGlow: true,
    moteCount: 48,
  },
  ultra: {
    id: 'ultra',
    label: '极致',
    maxPixelRatio: 2.0,
    chunkLod: 'high',
    maxCachedChunks: 10,
    enableWaterShader: true,
    enableWindSway: true,
    enableLanternGlow: true,
    moteCount: 72,
  },
};

export const GRAPHICS_QUALITY_ORDER: ReadonlyArray<GraphicsQualityPresetId> = ['low', 'medium', 'high', 'ultra'];

export function getGraphicsQualityProfile(id: GraphicsQualityPresetId): GraphicsQualityProfile {
  return GRAPHICS_QUALITY_PROFILES[id];
}
