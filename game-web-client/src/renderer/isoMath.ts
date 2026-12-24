import { TOWN_MAP_CONFIG } from '../data/gameData';
import { Direction, type DirectionCode } from '../protocol/protoMessages';

export interface IsoProjection {
  baseMapW: number;
  baseMapH: number;
  stepX: number;
  stepY: number;
  originU: number;
  originV: number;
}

export function createIsoProjection(baseMapW: number, baseMapH: number): IsoProjection {
  return {
    baseMapW,
    baseMapH,
    stepX: TOWN_MAP_CONFIG.iso.stepX,
    stepY: TOWN_MAP_CONFIG.iso.stepY,
    originU: TOWN_MAP_CONFIG.iso.originU,
    originV: TOWN_MAP_CONFIG.iso.originV,
  };
}

/** 逻辑网格坐标 (wx, wy) -> 2.5D 地图纹理坐标 (mx, my)。 */
export function gridToMap(
  wx: number,
  wy: number,
  proj: IsoProjection
): { mx: number; my: number } {
  return {
    mx: proj.baseMapW * proj.originU + (wx - wy) * proj.stepX,
    my: proj.baseMapH * proj.originV - (wx + wy) * proj.stepY,
  };
}

/** 地图纹理坐标 (mx, my) -> 四舍五入后的逻辑网格坐标 (gx, gy)。 */
export function mapToGrid(
  mx: number,
  my: number,
  proj: IsoProjection
): { gx: number; gy: number } {
  const dx = (mx - proj.baseMapW * proj.originU) / proj.stepX;
  const dy = (proj.baseMapH * proj.originV - my) / proj.stepY;
  return {
    gx: Math.round((dx + dy) * 0.5),
    gy: Math.round((dy - dx) * 0.5),
  };
}

/** 将四向枚举转换为等距平面上的弧度角，用于剑气与弹道朝向。 */
export function directionToIsoAngle(
  dir: DirectionCode,
  stepX = TOWN_MAP_CONFIG.iso.stepX,
  stepY = TOWN_MAP_CONFIG.iso.stepY
): number {
  switch (dir) {
    case Direction.RIGHT:
      return Math.atan2(-stepY, stepX);
    case Direction.LEFT:
      return Math.atan2(stepY, -stepX);
    case Direction.UP:
      return Math.atan2(-stepY, -stepX);
    case Direction.DOWN:
      return Math.atan2(stepY, stepX);
    default:
      return Math.atan2(-stepY, stepX);
  }
}
