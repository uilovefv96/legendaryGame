import type { StreetPoint } from '../../state/streetNavigation';

export type WorldEnemyState = 'idle' | 'chase' | 'windup' | 'recover' | 'dead';

export interface WorldEnemyTemplate {
  id: string;
  name: string;
  title: string;
  home: StreetPoint;
  maxHp: number;
  aggroRadius: number;
  leashRadius: number;
  attackRadius: number;
  speed: number;
  damage: number;
  respawnSeconds: number;
}

export interface WorldEnemyRuntime {
  template: WorldEnemyTemplate;
  pos: StreetPoint;
  yaw: number;
  hp: number;
  state: WorldEnemyState;
  stateTimer: number;
  hitFlashTimer: number;
  walkPhase: number;
  idlePhase: number;
}

export interface WorldLootDrop {
  id: string;
  name: string;
  kind: 'silver' | 'gear';
  amount: number;
  pos: StreetPoint;
  age: number;
}

export interface FloatingDamageNumber {
  id: string;
  text: string;
  x: number;
  y: number;
  crit: boolean;
  kind: 'damage' | 'loot' | 'heal';
  age: number;
  life: number;
}

export interface SlashArcEffect {
  id: string;
  x: number;
  y: number;
  yaw: number;
  radius: number;
  color: number;
  age: number;
  life: number;
}

export interface WorldCombatConfig {
  comboWindowSec: number;
  dashCooldownSec: number;
  pickupRadiusPx: number;
}

export const DEFAULT_COMBAT_CONFIG: WorldCombatConfig = {
  comboWindowSec: 1.65,
  dashCooldownSec: 3.5,
  pickupRadiusPx: 88,
};

/** 30 秒体验闭环野外敌人数据表（过桥三岔口即可遭遇，远郊成群挑战）。 */
export const DEFAULT_WORLD_ENEMIES: ReadonlyArray<WorldEnemyTemplate> = [
  {
    id: 'bandit-bridge-south-1',
    name: '拦路山贼',
    title: '〈竹溪寨〉',
    home: { x: 2135, y: 1505 },
    maxHp: 120,
    aggroRadius: 230,
    leashRadius: 420,
    attackRadius: 68,
    speed: 155,
    damage: 12,
    respawnSeconds: 18,
  },
  {
    id: 'bandit-bridge-south-2',
    name: '山寨刀客',
    title: '〈竹溪寨〉',
    home: { x: 2295, y: 1735 },
    maxHp: 150,
    aggroRadius: 240,
    leashRadius: 450,
    attackRadius: 72,
    speed: 162,
    damage: 15,
    respawnSeconds: 20,
  },
  {
    id: 'bandit-woods-1',
    name: '寒林哨探',
    title: '〈黑风帮〉',
    home: { x: 2420, y: 2140 },
    maxHp: 165,
    aggroRadius: 260,
    leashRadius: 480,
    attackRadius: 72,
    speed: 170,
    damage: 16,
    respawnSeconds: 20,
  },
  {
    id: 'bandit-camp-leader',
    name: '黑风寨头目',
    title: '〈精英〉',
    home: { x: 3480, y: 2540 },
    maxHp: 280,
    aggroRadius: 280,
    leashRadius: 520,
    attackRadius: 82,
    speed: 176,
    damage: 22,
    respawnSeconds: 25,
  },
];

export const COMBO_STAGE_LABELS = ['一式·拂云', '二式·穿林', '三式·回风'] as const;

export interface HeroStrikeResult {
  skillName: string;
  comboStep: number;
  hits: number;
  kills: number;
  hitstopSec: number;
  slashArc: SlashArcEffect;
}

export interface WorldCombatEngine {
  enemies: WorldEnemyRuntime[];
  drops: WorldLootDrop[];
  floaters: FloatingDamageNumber[];
  slashes: SlashArcEffect[];
  heroHp: number;
  heroMaxHp: number;
  silver: number;
  lootCount: number;
  killCount: number;
  comboCount: number;
  comboStep: number;
  dashCooldownLeft: number;
  hitstopLeft: number;
  blocked: number;
  blockFlash: number;
  /** 执行普通三段连击（J）或突进斩（1），返回命中与刀光结果。 */
  performHeroStrike(
    kind: 'combo' | 'dash',
    heroPos: StreetPoint,
    heroYaw: number,
    options?: {step?: number; clear:(from:StreetPoint,to:StreetPoint)=>boolean; blade:boolean}
  ): HeroStrikeResult | null;
  /** 推进敌人 AI、受击闪白、掉落自动拾取与特效生命周期。 */
  step(
    dt: number,
    heroPos: StreetPoint,
    canMoveTo: (from: StreetPoint, to: StreetPoint) => boolean,
    guarding?: boolean
  ): { effectiveDt: number; lootPicked: WorldLootDrop[] };
}

/** 创建大世界离线战斗演练引擎（纯逻辑状态机，便于单元测试与后续接入服务端权威同步）。 */
export function createWorldCombatEngine(
  templates: ReadonlyArray<WorldEnemyTemplate> = DEFAULT_WORLD_ENEMIES,
  config: WorldCombatConfig = DEFAULT_COMBAT_CONFIG
): WorldCombatEngine {
  let seq = 1;
  let comboResetTimer = 0;

  const engine: WorldCombatEngine = {
    enemies: templates.map((t, idx) => ({
      template: t,
      pos: { x: t.home.x, y: t.home.y },
      yaw: 0.6 + idx * 0.4,
      hp: t.maxHp,
      state: 'idle',
      stateTimer: 0,
      hitFlashTimer: 0,
      walkPhase: 0,
      idlePhase: idx * 0.9,
    })),
    drops: [],
    floaters: [],
    slashes: [],
    heroHp: 200,
    heroMaxHp: 200,
    silver: 0,
    lootCount: 0,
    killCount: 0,
    comboCount: 0,
    comboStep: 0,
    dashCooldownLeft: 0,
    hitstopLeft: 0,
    blocked: 0,
    blockFlash: 0,

    performHeroStrike(kind, heroPos, heroYaw, options) {
      if (kind === 'dash' && engine.dashCooldownLeft > 0) return null;

      let step = 1;
      let skillName: string;
      let baseDamage: number;
      let range: number;
      let knockback: number;
      let color: number;

      if (kind === 'dash') {
        engine.dashCooldownLeft = config.dashCooldownSec;
        step = 3;
        skillName = '突进·青锋破阵';
        baseDamage = 64;
        range = 148;
        knockback = 42;
        color = 0x7ef3e8;
      } else {
        // 动画已经选定的招式优先，不能在蓄力途中因旧连击过期又从一式开始结算。
        step = options?.step ?? (comboResetTimer > 0 ? (engine.comboStep % 3) + 1 : 1);
        engine.comboStep = step;
        comboResetTimer = config.comboWindowSec;
        skillName = COMBO_STAGE_LABELS[step - 1];
        baseDamage = step === 3 ? 52 : step === 2 ? 38 : 30;
        range = step === 3 ? 132 : 112;
        knockback = step === 3 ? 36 : 18;
        color = step === 3 ? 0xffd27a : 0xa8f0ff;
      }

      const slashArc: SlashArcEffect = {
        id: `slash-${seq++}`,
        x: heroPos.x,
        y: heroPos.y,
        yaw: heroYaw,
        radius: range,
        color,
        age: 0,
        life: kind === 'dash' ? 0.34 : 0.24,
      };
      if (!options?.blade) engine.slashes.push(slashArc);

      let hits = 0;
      let kills = 0;
      for (const enemy of engine.enemies) {
        if (enemy.state === 'dead') continue;
        const dx = enemy.pos.x - heroPos.x;
        const dy = enemy.pos.y - heroPos.y;
        const dist = Math.hypot(dx, dy);
        if (dist > range) continue;
        if (options && (!options.clear(heroPos,enemy.pos) ||
          dx*Math.sin(heroYaw)+dy*Math.SQRT2*Math.cos(heroYaw)<0)) continue;

        hits++;
        const crit = kind === 'dash' || step === 3;
        const dmg = Math.round(baseDamage * (crit ? 1.25 : 1));
        enemy.hp = Math.max(0, enemy.hp - dmg);
        enemy.hitFlashTimer = 0.16;
        engine.comboCount++;

        // 受击小幅击退
        if (dist > 1) {
          const next = {x:enemy.pos.x+(dx/dist)*knockback,y:enemy.pos.y+(dy/dist)*knockback};
          if (!options || options.clear(enemy.pos,next)) enemy.pos=next;
        }

        engine.floaters.push({
          id: `dmg-${seq++}`,
          text: crit ? `暴击 -${dmg}` : `-${dmg}`,
          x: enemy.pos.x,
          y: enemy.pos.y - 36,
          crit,
          kind: 'damage',
          age: 0,
          life: 0.85,
        });

        if (enemy.hp <= 0) {
          kills++;
          engine.killCount++;
          enemy.state = 'dead';
          enemy.stateTimer = enemy.template.respawnSeconds;

          // 生成银两与装备掉落光柱
          const isElite = enemy.template.maxHp >= 240;
          engine.drops.push({
            id: `drop-${seq++}`,
            name: isElite ? '精铁长剑' : '碎银 18 两',
            kind: isElite ? 'gear' : 'silver',
            amount: isElite ? 1 : 18,
            pos: { x: enemy.pos.x + 12, y: enemy.pos.y + 8 },
            age: 0,
          });
        } else if (enemy.state === 'idle') {
          enemy.state = 'chase';
        }
      }

      const hitstopSec = hits > 0 ? (kind === 'dash' || step === 3 ? 0.065 : 0.045) : 0;
      if (hitstopSec > 0) engine.hitstopLeft = Math.max(engine.hitstopLeft, hitstopSec);

      return { skillName, comboStep: step, hits, kills, hitstopSec, slashArc };
    },

    step(dt, heroPos, canMoveTo, guarding=false) {
      engine.blockFlash=Math.max(0,engine.blockFlash-dt);
      if (engine.dashCooldownLeft > 0) engine.dashCooldownLeft = Math.max(0, engine.dashCooldownLeft - dt);
      if (comboResetTimer > 0) {
        comboResetTimer = Math.max(0, comboResetTimer - dt);
        if (comboResetTimer === 0) {
          engine.comboStep = 0;
          engine.comboCount = 0;
        }
      }

      // 命中微顿帧：极短冻结动作推进，保留特效衰减，强化出刀分量感
      let effectiveDt = dt;
      if (engine.hitstopLeft > 0) {
        engine.hitstopLeft = Math.max(0, engine.hitstopLeft - dt);
        effectiveDt = dt * 0.12;
      }

      for (const s of engine.slashes) s.age += dt;
      engine.slashes = engine.slashes.filter((s) => s.age < s.life);

      for (const f of engine.floaters) f.age += dt;
      engine.floaters = engine.floaters.filter((f) => f.age < f.life);

      // 自动拾取靠近主角的战利品
      const lootPicked: WorldLootDrop[] = [];
      const remainDrops: WorldLootDrop[] = [];
      for (const drop of engine.drops) {
        drop.age += dt;
        const dist = Math.hypot(drop.pos.x - heroPos.x, drop.pos.y - heroPos.y);
        if (dist <= config.pickupRadiusPx && drop.age > 0.2) {
          lootPicked.push(drop);
          if (drop.kind === 'silver') engine.silver += drop.amount;
          engine.lootCount++;
          engine.floaters.push({
            id: `loot-${seq++}`,
            text: `拾取 ${drop.name}`,
            x: heroPos.x,
            y: heroPos.y - 52,
            crit: false,
            kind: 'loot',
            age: 0,
            life: 1.15,
          });
        } else {
          remainDrops.push(drop);
        }
      }
      engine.drops = remainDrops;

      // 推进野外敌人 AI 状态机
      for (const enemy of engine.enemies) {
        if (enemy.hitFlashTimer > 0) enemy.hitFlashTimer = Math.max(0, enemy.hitFlashTimer - dt);

        if (enemy.state === 'dead') {
          enemy.stateTimer -= dt;
          if (enemy.stateTimer <= 0) {
            enemy.hp = enemy.template.maxHp;
            enemy.pos = { x: enemy.template.home.x, y: enemy.template.home.y };
            enemy.state = 'idle';
            enemy.stateTimer = 0;
          }
          continue;
        }

        const dx = heroPos.x - enemy.pos.x;
        const dy = heroPos.y - enemy.pos.y;
        const distHero = Math.hypot(dx, dy);
        const distHome = Math.hypot(enemy.pos.x - enemy.template.home.x, enemy.pos.y - enemy.template.home.y);

        if (enemy.state === 'idle') {
          enemy.idlePhase += effectiveDt * 2.1;
          if (distHero <= enemy.template.aggroRadius) {
            enemy.state = 'chase';
          }
        } else if (enemy.state === 'chase') {
          if (distHome > enemy.template.leashRadius || distHero > enemy.template.leashRadius) {
            // 超出警戒圈缓慢回巢
            const hx = enemy.template.home.x - enemy.pos.x;
            const hy = enemy.template.home.y - enemy.pos.y;
            const hd = Math.hypot(hx, hy);
            if (hd > 12) {
              const step = enemy.template.speed * effectiveDt;
              const next = { x: enemy.pos.x + (hx / hd) * step, y: enemy.pos.y + (hy / hd) * step };
              if (canMoveTo(enemy.pos, next)) {
                enemy.pos = next;
                enemy.walkPhase += effectiveDt * 7;
              }
            } else {
              enemy.state = 'idle';
              enemy.hp = enemy.template.maxHp;
            }
          } else if (distHero <= enemy.template.attackRadius) {
            enemy.state = 'windup';
            enemy.stateTimer = 0.52;
          } else if (distHero > 1) {
            const step = enemy.template.speed * effectiveDt;
            const next = { x: enemy.pos.x + (dx / distHero) * step, y: enemy.pos.y + (dy / distHero) * step };
            if (canMoveTo(enemy.pos, next)) {
              enemy.pos = next;
              enemy.walkPhase += effectiveDt * 7.8;
            }
            enemy.yaw = Math.atan2(dx, dy);
          }
        } else if (enemy.state === 'windup') {
          enemy.stateTimer -= effectiveDt;
          if (enemy.stateTimer <= 0) {
            if (distHero <= enemy.template.attackRadius + 24 && canMoveTo(enemy.pos,heroPos)) {
              if(guarding){
                engine.blocked++;engine.blockFlash=.24;engine.hitstopLeft=Math.max(.045,engine.hitstopLeft);
              }else engine.heroHp = Math.max(20, engine.heroHp - enemy.template.damage);
              engine.floaters.push({
                id: `hero-hit-${seq++}`,
                text: guarding?'格挡':`-${enemy.template.damage}`,
                x: heroPos.x,
                y: heroPos.y - 44,
                crit: false,
                kind: 'damage',
                age: 0,
                life: 0.75,
              });
            }
            enemy.state = 'recover';
            enemy.stateTimer = 0.72;
          }
        } else if (enemy.state === 'recover') {
          enemy.stateTimer -= effectiveDt;
          if (enemy.stateTimer <= 0) {
            enemy.state = distHero <= enemy.template.aggroRadius * 1.25 ? 'chase' : 'idle';
          }
        }
      }

      // 脱战缓慢回血，保证 30 秒连续演示体验流畅
      const inCombat = engine.enemies.some((e) => e.state === 'chase' || e.state === 'windup');
      if (!inCombat && engine.heroHp < engine.heroMaxHp) {
        engine.heroHp = Math.min(engine.heroMaxHp, engine.heroHp + dt * 14);
      }

      return { effectiveDt, lootPicked };
    },
  };

  return engine;
}
