import { TOWN_CROWD_NPC_RECIPES, TOWN_SMALL_ANIMAL_RECIPES, resolveCrowdSpawnPoints } from '../data/townCrowdRecipes';
import { isWorldPointWalkable, isWorldSegmentClear, type WorldStreamManifest } from '../renderer/three/worldManifest';
import type { StreetPoint } from '../state/streetNavigation';
import type {
  CrowdActorFrame,
  CrowdBehaviorState,
  CrowdBubbleData,
  CrowdInteractableNpc,
  CrowdNpcRecipe,
  CrowdSimulationController,
  CrowdSimulationOptions,
  CrowdSimulationStepParams,
  CrowdSimulationStepResult,
  CrowdSpeechKind,
  SmallAnimalRecipe,
} from './crowdTypes';

const VIEWPORT_BUFFER_PX = 120;
const MAX_ACTIVE_BUBBLES = 4;
const CHAT_TRIGGER_DIST_PX = 120;
const INTERACT_RANGE_PX = 200;

/** 确定性伪随机数生成器（Mulberry32），保证相同 seed 下群演行为可复现 */
function createSeededRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function computeYaw(dx: number, dy: number, fallback: number): number {
  if (Math.hypot(dx, dy) < 0.001) return fallback;
  return Math.atan2(dx, dy * Math.SQRT2);
}

interface NpcRuntime {
  recipe: CrowdNpcRecipe;
  x: number;
  y: number;
  liftPx: number;
  yaw: number;
  state: CrowdBehaviorState;
  stateTimer: number;
  chatCooldown: number;
  bubbleCooldown: number;
  walkPhase: number;
  idlePhase: number;
  moving: boolean;
  waypoints: StreetPoint[];
  wpIndex: number;
  path: StreetPoint[];
  inView: boolean;
}

interface AnimalRuntime {
  recipe: SmallAnimalRecipe;
  x: number;
  y: number;
  liftPx: number;
  yaw: number;
  state: 'roam' | 'idle';
  stateTimer: number;
  walkPhase: number;
  idlePhase: number;
  moving: boolean;
  waypoints: StreetPoint[];
  wpIndex: number;
  inView: boolean;
}

interface ActiveBubbleEntry {
  actorId: string;
  speakerName: string;
  text: string;
  kind: CrowdSpeechKind;
  age: number;
  duration: number;
}

/**
 * 创建 20 人市井 NPC 与小动物纯逻辑模拟内核：
 * - 状态机覆盖 patrol / pause / chat / vendor-call（NPC）与 roam / idle（小动物）；
 * - 视野外（±120px 缓冲外）标记 inView=false，供渲染层严格跳过骨骼与材质更新；
 * - 气泡支持晴雪天气联动（snowAmount >= 0.35 优先雪景台词）、单屏 <= 4 条与平滑淡入淡出；
 * - 通过 getElevationPx 回调指数平滑跟随桥面高差（liftPx）。
 */
export function createCrowdSimulation(
  manifest: WorldStreamManifest,
  options: CrowdSimulationOptions = {}
): CrowdSimulationController {
  const npcs = options.npcs ?? TOWN_CROWD_NPC_RECIPES;
  const animals = options.animals ?? TOWN_SMALL_ANIMAL_RECIPES;
  const rng = createSeededRng(options.seed ?? 20261227);
  const getElevationPx = options.getElevationPx;
  const spawnPlan = resolveCrowdSpawnPoints(manifest, npcs, animals);

  const npcRuntimes: NpcRuntime[] = npcs.map((recipe, idx) => {
    const resolved = spawnPlan.npcs[recipe.id];
    const spawn = resolved?.spawnPoint ?? { x: 860, y: 480 };
    const waypoints = resolved?.waypoints?.length >= 2 ? resolved.waypoints : [{ ...spawn }, { ...spawn }];
    const initTimer =
      recipe.initialState === 'patrol'
        ? 0
        : 1.2 + rng() * 2.2;
    return {
      recipe,
      x: spawn.x,
      y: spawn.y,
      liftPx: getElevationPx ? getElevationPx(spawn.x, spawn.y) : 0,
      yaw: (idx * 0.85) % (Math.PI * 2) - Math.PI,
      state: recipe.initialState,
      stateTimer: initTimer,
      chatCooldown: rng() * 4,
      bubbleCooldown: 0.25 + (idx % 5) * 0.55 + rng() * 2.5,
      walkPhase: rng() * Math.PI * 2,
      idlePhase: rng() * Math.PI * 2,
      moving: false,
      waypoints,
      wpIndex: waypoints.length > 1 ? 1 : 0,
      path: [],
      inView: true,
    };
  });

  const npcById = new Map<string, NpcRuntime>();
  for (const rt of npcRuntimes) {
    npcById.set(rt.recipe.id, rt);
  }

  const animalRuntimes: AnimalRuntime[] = animals.map((recipe, idx) => {
    const resolved = spawnPlan.animals[recipe.id];
    const spawn = resolved?.spawnPoint ?? { x: 880, y: 500 };
    const waypoints = resolved?.waypoints?.length >= 2 ? resolved.waypoints : [{ ...spawn }, { ...spawn }];
    return {
      recipe,
      x: spawn.x,
      y: spawn.y,
      liftPx: getElevationPx ? getElevationPx(spawn.x, spawn.y) : 0,
      yaw: (idx * 1.1) % (Math.PI * 2) - Math.PI,
      state: idx % 2 === 0 ? 'roam' : 'idle',
      stateTimer: idx % 2 === 0 ? 0 : 1.0 + rng() * 1.8,
      walkPhase: rng() * Math.PI * 2,
      idlePhase: rng() * Math.PI * 2,
      moving: false,
      waypoints,
      wpIndex: waypoints.length > 1 ? 1 : 0,
      inView: true,
    };
  });

  let activeBubbles: ActiveBubbleEntry[] = [];
  let globalBubbleGap = 0.2;
  let lastSnowAmount = 0;

  function planLegPath(from: StreetPoint, to: StreetPoint): StreetPoint[] {
    if (options.router) {
      const routed = options.router(from, to);
      if (routed.length > 0) return routed.slice();
    }
    if (isWorldSegmentClear(manifest, from, to)) {
      return [{ ...to }];
    }
    // 无路由且直线穿障时禁止硬穿墙，返回空路径等待下一可达航点
    return [];
  }

  function pickSpeechForNpc(rt: NpcRuntime, snowAmount: number): { text: string; kind: CrowdSpeechKind } | null {
    const pool = rt.recipe.speechPool;
    if (pool.length === 0) return null;
    const isSnowing = snowAmount >= 0.35;

    if (isSnowing) {
      const weatherPool = pool.filter((s) => s.snowOnly || s.kind === 'weather');
      if (weatherPool.length > 0) {
        const picked = weatherPool[Math.floor(rng() * weatherPool.length)];
        return { text: picked.text, kind: picked.kind };
      }
    }

    const normalPool = pool.filter((s) => !s.snowOnly);
    const candidates = normalPool.length > 0 ? normalPool : pool;

    if (rt.state === 'vendor-call') {
      const vendorLines = candidates.filter((s) => s.kind === 'vendor');
      if (vendorLines.length > 0) {
        const picked = vendorLines[Math.floor(rng() * vendorLines.length)];
        return { text: picked.text, kind: picked.kind };
      }
    }
    if (rt.state === 'chat') {
      const chatLines = candidates.filter((s) => s.kind === 'chat');
      if (chatLines.length > 0) {
        const picked = chatLines[Math.floor(rng() * chatLines.length)];
        return { text: picked.text, kind: picked.kind };
      }
    }

    const picked = candidates[Math.floor(rng() * candidates.length)];
    return { text: picked.text, kind: picked.kind };
  }

  function buildInteractable(rt: NpcRuntime, dist: number, snowAmount: number): CrowdInteractableNpc {
    const isSnowing = snowAmount >= 0.35;
    const pool = rt.recipe.speechPool;
    const ordered = isSnowing
      ? [
          ...pool.filter((s) => s.snowOnly || s.kind === 'weather'),
          ...pool.filter((s) => !s.snowOnly && s.kind !== 'weather'),
        ]
      : pool.filter((s) => !s.snowOnly);
    const lines = (ordered.length > 0 ? ordered : pool).map((s) => s.text);
    return {
      id: rt.recipe.id,
      name: rt.recipe.name,
      title: rt.recipe.title,
      roleArchetype: rt.recipe.roleArchetype,
      lines,
      worldX: rt.x,
      worldY: rt.y,
      distancePx: Number(dist.toFixed(2)),
    };
  }

  function isInsideViewport(x: number, y: number, vp: CrowdSimulationStepParams['viewport']): boolean {
    return (
      x >= vp.minX - VIEWPORT_BUFFER_PX &&
      x <= vp.maxX + VIEWPORT_BUFFER_PX &&
      y >= vp.minY - VIEWPORT_BUFFER_PX &&
      y <= vp.maxY + VIEWPORT_BUFFER_PX
    );
  }

  function step(params: CrowdSimulationStepParams): CrowdSimulationStepResult {
    const dt = Number.isFinite(params.dt) && params.dt > 0 ? Math.min(params.dt, 0.1) : 0;
    lastSnowAmount = params.snowAmount;
    const liftBlend = dt > 0 ? 1 - Math.exp(-dt * 12) : 0;

    // 1. 推进 20 名市井 NPC 状态机（patrol / pause / chat / vendor-call）
    for (const rt of npcRuntimes) {
      rt.moving = false;
      if (dt > 0) {
        if (rt.chatCooldown > 0) rt.chatCooldown = Math.max(0, rt.chatCooldown - dt);
        if (rt.bubbleCooldown > 0) rt.bubbleCooldown = Math.max(0, rt.bubbleCooldown - dt);

        if (rt.state === 'patrol') {
          // 巡逻途中若靠近结伴者且冷却结束，双方同步切入面对面闲聊
          if (rt.recipe.chatPartnerId && rt.chatCooldown <= 0) {
            const partner = npcById.get(rt.recipe.chatPartnerId);
            if (partner && partner.state !== 'chat' && partner.chatCooldown <= 0) {
              const d = Math.hypot(partner.x - rt.x, partner.y - rt.y);
              if (d <= CHAT_TRIGGER_DIST_PX) {
                const chatSec = 3.2 + rng() * 1.8;
                rt.state = 'chat';
                rt.stateTimer = chatSec;
                rt.chatCooldown = 14;
                rt.path = [];
                rt.yaw = computeYaw(partner.x - rt.x, partner.y - rt.y, rt.yaw);

                partner.state = 'chat';
                partner.stateTimer = chatSec;
                partner.chatCooldown = 14;
                partner.path = [];
                partner.yaw = computeYaw(rt.x - partner.x, rt.y - partner.y, partner.yaw);
              }
            }
          }

          if (rt.state === 'patrol') {
            if (rt.path.length === 0) {
              const targetWp = rt.waypoints[rt.wpIndex];
              rt.path = planLegPath({ x: rt.x, y: rt.y }, targetWp);
            }
            if (rt.path.length > 0) {
              const next = rt.path[0];
              const dx = next.x - rt.x;
              const dy = next.y - rt.y;
              const dist = Math.hypot(dx, dy);
              const moveStep = rt.recipe.speedPxPerSec * dt;
              if (dist <= moveStep || dist < 1) {
                if (isWorldPointWalkable(manifest, next)) {
                  rt.x = next.x;
                  rt.y = next.y;
                }
                rt.path.shift();
                rt.moving = dist > 0.5;
              } else {
                // 轻量防扎堆横向微避让：非结伴 NPC 间距 < 42px 时温和侧向错身，消除牌坊下排成一列现象
                let sepX = 0;
                let sepY = 0;
                for (const other of npcRuntimes) {
                  if (other === rt || other.recipe.id === rt.recipe.chatPartnerId) continue;
                  const ox = rt.x - other.x;
                  const oy = rt.y - other.y;
                  const od = Math.hypot(ox, oy);
                  if (od > 0.5 && od < 42) {
                    const push = ((42 - od) / 42) * 0.45;
                    sepX += (ox / od) * push;
                    sepY += (oy / od) * push;
                  }
                }
                const dirX = dx / dist + sepX;
                const dirY = dy / dist + sepY;
                const dirLen = Math.hypot(dirX, dirY) || 1;
                const candidate: StreetPoint = {
                  x: rt.x + (dirX / dirLen) * moveStep,
                  y: rt.y + (dirY / dirLen) * moveStep,
                };
                if (isWorldPointWalkable(manifest, candidate)) {
                  rt.x = candidate.x;
                  rt.y = candidate.y;
                  rt.yaw = computeYaw(dirX, dirY, rt.yaw);
                  rt.moving = true;
                } else {
                  const directCand: StreetPoint = {
                    x: rt.x + (dx / dist) * moveStep,
                    y: rt.y + (dy / dist) * moveStep,
                  };
                  if (isWorldPointWalkable(manifest, directCand)) {
                    rt.x = directCand.x;
                    rt.y = directCand.y;
                    rt.yaw = computeYaw(dx, dy, rt.yaw);
                    rt.moving = true;
                  } else {
                    rt.path = [];
                  }
                }
              }
            }

            if (rt.moving) {
              rt.walkPhase += dt * 7.2;
            } else {
              rt.idlePhase += dt * 2.0;
            }

            // 抵达当前航点：根据角色身份切入 vendor-call / chat / pause
            if (rt.path.length === 0) {
              const partner = rt.recipe.chatPartnerId ? npcById.get(rt.recipe.chatPartnerId) : undefined;
              const partnerNear =
                partner &&
                partner.state !== 'chat' &&
                rt.chatCooldown <= 0 &&
                partner.chatCooldown <= 0 &&
                Math.hypot(partner.x - rt.x, partner.y - rt.y) <= CHAT_TRIGGER_DIST_PX;

              if (partner && partnerNear) {
                const chatSec = 3.2 + rng() * 1.8;
                rt.state = 'chat';
                rt.stateTimer = chatSec;
                rt.chatCooldown = 14;
                rt.yaw = computeYaw(partner.x - rt.x, partner.y - rt.y, rt.yaw);

                partner.state = 'chat';
                partner.stateTimer = chatSec;
                partner.chatCooldown = 14;
                partner.path = [];
                partner.yaw = computeYaw(rt.x - partner.x, rt.y - partner.y, partner.yaw);
              } else if ((rt.recipe.roleArchetype === 'vendor' || rt.recipe.roleArchetype === 'keeper') && rng() < 0.6) {
                rt.state = 'vendor-call';
                rt.stateTimer = 2.0 + rng() * 1.8;
              } else {
                rt.state = 'pause';
                rt.stateTimer = 1.5 + rng() * 2.5;
              }
            }
          }
        } else {
          // pause / chat / vendor-call 状态停留计时，归零后切回 patrol
          rt.idlePhase += dt * 2.0;
          if (rt.state === 'chat' && rt.recipe.chatPartnerId) {
            const partner = npcById.get(rt.recipe.chatPartnerId);
            if (partner) {
              rt.yaw = computeYaw(partner.x - rt.x, partner.y - rt.y, rt.yaw);
            }
          }
          rt.stateTimer -= dt;
          if (rt.stateTimer <= 0) {
            rt.wpIndex = (rt.wpIndex + 1) % rt.waypoints.length;
            rt.path = planLegPath({ x: rt.x, y: rt.y }, rt.waypoints[rt.wpIndex]);
            rt.state = 'patrol';
            rt.stateTimer = 0;
          }
        }
      }

      if (getElevationPx) {
        const targetLift = getElevationPx(rt.x, rt.y);
        rt.liftPx += (targetLift - rt.liftPx) * liftBlend;
      } else {
        rt.liftPx = 0;
      }
      rt.inView = isInsideViewport(rt.x, rt.y, params.viewport);
    }

    // 2. 推进小动物漫游状态机（roam / idle）
    for (const an of animalRuntimes) {
      an.moving = false;
      if (dt > 0) {
        if (an.state === 'roam') {
          const targetWp = an.waypoints[an.wpIndex];
          const dx = targetWp.x - an.x;
          const dy = targetWp.y - an.y;
          const dist = Math.hypot(dx, dy);
          const moveStep = an.recipe.speedPxPerSec * dt;
          if (dist <= moveStep || dist < 1) {
            if (isWorldPointWalkable(manifest, targetWp)) {
              an.x = targetWp.x;
              an.y = targetWp.y;
            }
            an.state = 'idle';
            an.stateTimer = 1.4 + rng() * 2.2;
          } else {
            const candidate: StreetPoint = {
              x: an.x + (dx / dist) * moveStep,
              y: an.y + (dy / dist) * moveStep,
            };
            if (isWorldPointWalkable(manifest, candidate)) {
              an.x = candidate.x;
              an.y = candidate.y;
              an.yaw = computeYaw(dx, dy, an.yaw);
              an.moving = true;
            } else {
              an.state = 'idle';
              an.stateTimer = 1.2;
            }
          }
          if (an.moving) {
            an.walkPhase += dt * 8.4;
          } else {
            an.idlePhase += dt * 2.4;
          }
        } else {
          an.idlePhase += dt * 2.4;
          an.stateTimer -= dt;
          if (an.stateTimer <= 0) {
            an.wpIndex = (an.wpIndex + 1) % an.waypoints.length;
            an.state = 'roam';
          }
        }
      }

      if (getElevationPx) {
        const targetLift = getElevationPx(an.x, an.y);
        an.liftPx += (targetLift - an.liftPx) * liftBlend;
      } else {
        an.liftPx = 0;
      }
      an.inView = isInsideViewport(an.x, an.y, params.viewport);
    }

    // 3. 更新头顶气泡生命周期（仅视野内触发，单屏最多 4 条，平滑淡入淡出）
    if (dt > 0) {
      globalBubbleGap = Math.max(0, globalBubbleGap - dt);
      const nextBubbles: ActiveBubbleEntry[] = [];
      for (const b of activeBubbles) {
        const owner = npcById.get(b.actorId);
        const age = b.age + dt;
        if (owner && owner.inView && age < b.duration) {
          nextBubbles.push({ ...b, age });
        }
      }
      activeBubbles = nextBubbles;

      if (activeBubbles.length < MAX_ACTIVE_BUBBLES && globalBubbleGap <= 0) {
        const busyIds = new Set(activeBubbles.map((b) => b.actorId));
        const candidates = npcRuntimes
          .filter((rt) => rt.inView && !busyIds.has(rt.recipe.id) && rt.bubbleCooldown <= 0)
          .sort((a, b) => {
            const pa = a.state === 'vendor-call' || a.state === 'chat' ? 1 : 0;
            const pb = b.state === 'vendor-call' || b.state === 'chat' ? 1 : 0;
            if (pa !== pb) return pb - pa;
            return a.bubbleCooldown - b.bubbleCooldown;
          });

        if (candidates.length > 0) {
          const pickedNpc = candidates[0];
          const speech = pickSpeechForNpc(pickedNpc, params.snowAmount);
          if (speech) {
            activeBubbles.push({
              actorId: pickedNpc.recipe.id,
              speakerName: pickedNpc.recipe.name,
              text: speech.text,
              kind: speech.kind,
              age: 0,
              duration: 3.2 + rng() * 1.1,
            });
            pickedNpc.bubbleCooldown = 7.5 + rng() * 6.5;
            globalBubbleGap = 0.45;
          }
        }
      }
    }

    // 4. 组装帧快照、视野冻结计数与最近可交互 NPC
    const actors: CrowdActorFrame[] = [];
    const npcPositions: Array<{ id: string; x: number; y: number }> = [];
    let activeSkeletonCount = 0;
    let frozenSkeletonCount = 0;
    let nearestNpc: NpcRuntime | null = null;
    let nearestDist = INTERACT_RANGE_PX;

    for (const rt of npcRuntimes) {
      if (rt.inView) activeSkeletonCount++;
      else frozenSkeletonCount++;

      actors.push({
        id: rt.recipe.id,
        kind: 'npc',
        name: rt.recipe.name,
        title: rt.recipe.title,
        roleArchetype: rt.recipe.roleArchetype,
        appearanceId: rt.recipe.appearanceId,
        bodyPreset: rt.recipe.bodyPreset,
        state: rt.state,
        x: rt.x,
        y: rt.y,
        liftPx: rt.liftPx,
        yaw: rt.yaw,
        moving: rt.moving,
        walkPhase: rt.walkPhase,
        idlePhase: rt.idlePhase,
        inView: rt.inView,
      });
      npcPositions.push({ id: rt.recipe.id, x: rt.x, y: rt.y });

      const dHero = Math.hypot(rt.x - params.heroPos.x, rt.y - params.heroPos.y);
      if (dHero <= nearestDist) {
        nearestDist = dHero;
        nearestNpc = rt;
      }
    }

    for (const an of animalRuntimes) {
      if (an.inView) activeSkeletonCount++;
      else frozenSkeletonCount++;

      actors.push({
        id: an.recipe.id,
        kind: 'animal',
        name: an.recipe.label,
        species: an.recipe.species,
        state: an.state,
        x: an.x,
        y: an.y,
        liftPx: an.liftPx,
        yaw: an.yaw,
        moving: an.moving,
        walkPhase: an.walkPhase,
        idlePhase: an.idlePhase,
        inView: an.inView,
      });
    }

    const bubbles: CrowdBubbleData[] = activeBubbles.slice(0, MAX_ACTIVE_BUBBLES).map((b) => {
      const rt = npcById.get(b.actorId)!;
      const fadeIn = Math.min(1, Math.max(0.08, b.age / 0.35));
      const fadeOut = Math.min(1, Math.max(0, (b.duration - b.age) / 0.45));
      const opacity = Number(Math.min(1, Math.max(0, Math.min(fadeIn, fadeOut))).toFixed(3));
      const baseStature = rt.recipe.bodyPreset === 'female_01' ? 78 : 84;
      return {
        actorId: b.actorId,
        speakerName: b.speakerName,
        text: b.text,
        kind: b.kind,
        worldX: rt.x,
        worldY: rt.y,
        headLiftPx: baseStature + rt.liftPx,
        opacity,
      };
    });

    return {
      actors,
      bubbles,
      npcPositions,
      totalActors: actors.length,
      activeSkeletonCount,
      frozenSkeletonCount,
      nearbyInteractable: nearestNpc ? buildInteractable(nearestNpc, nearestDist, params.snowAmount) : null,
    };
  }

  function findNpcAtWorldPoint(wx: number, wy: number, maxDistPx = 64): CrowdInteractableNpc | null {
    let best: NpcRuntime | null = null;
    let bestDist = maxDistPx;
    for (const rt of npcRuntimes) {
      // 同时匹配脚点与视觉身躯中心（兼容桥面抬升后的点击命中）
      const dFoot = Math.hypot(rt.x - wx, rt.y - wy);
      const dBody = Math.hypot(rt.x - wx, rt.y - rt.liftPx - 28 - wy);
      const d = Math.min(dFoot, dBody);
      if (d <= bestDist) {
        bestDist = d;
        best = rt;
      }
    }
    return best ? buildInteractable(best, bestDist, lastSnowAmount) : null;
  }

  return {
    step,
    findNpcAtWorldPoint,
    getNpcCount: () => npcRuntimes.length,
    getAnimalCount: () => animalRuntimes.length,
  };
}
