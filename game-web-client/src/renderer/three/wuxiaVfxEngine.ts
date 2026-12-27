import * as THREE from 'three';
import type {
  QualityTierId,
  VfxPresetV1,
  WuxiaFourStateEffect,
  WuxiaMoveV1,
} from '../../data/wuxiaArts';
import { buildTrailRibbon, type MotionTrailPoint } from './motionTrail';

/**
 * 五段式数据驱动武学 VFX 引擎（工作台与大世界共用）：
 * Beat 1 蓄力起光 -> Beat 2 剑光/刀罡弧带 -> Beat 3 接触爆闪与木桩受击 -> Beat 4 格挡金属火花环 -> Beat 5 余韵消散。
 * 严格遵守四档画质策略（low 关闭连续拖尾与刀罡波，但始终保留清晰的接触/格挡落点可读性）。
 */
export class WuxiaVfxEngine {
  readonly group = new THREE.Group();
  private trailPoints: MotionTrailPoint[] = [];
  private trailMesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshBasicMaterial>;
  private anticipationOrb: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private waveMesh: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private impactFlash: THREE.Mesh<THREE.SphereGeometry, THREE.MeshBasicMaterial>;
  private blockRing: THREE.Mesh<THREE.RingGeometry, THREE.MeshBasicMaterial>;
  private sparkGroup = new THREE.Group();
  private sparks: Array<{ mesh: THREE.Mesh<THREE.BoxGeometry, THREE.MeshBasicMaterial>; dir: THREE.Vector3 }> = [];
  private practicePost: THREE.Group;

  constructor() {
    this.group.name = 'WuxiaVfxEngineRoot';

    // Beat 1: 蓄力起光球
    this.anticipationOrb = new THREE.Mesh(
      new THREE.SphereGeometry(1, 14, 10),
      new THREE.MeshBasicMaterial({
        color: 0xa8e6ff,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.anticipationOrb.visible = false;

    // Beat 2: 动态剑光/刀罡带状几何（复用 motionTrail.ts 的双边条带构造器）
    this.trailMesh = new THREE.Mesh(
      new THREE.BufferGeometry(),
      new THREE.MeshBasicMaterial({
        color: 0x6dd3f5,
        transparent: true,
        opacity: 0.78,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.trailMesh.visible = false;

    // Beat 2b: 进阶刀罡/剑气月牙弧波
    this.waveMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.68, 1.0, 28, 1, -Math.PI * 0.42, Math.PI * 0.84),
      new THREE.MeshBasicMaterial({
        color: 0x6dd3f5,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.waveMesh.rotation.x = -Math.PI / 2;
    this.waveMesh.visible = false;

    // Beat 3: 命中接触爆闪球
    this.impactFlash = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({
        color: 0xffe4a8,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.impactFlash.visible = false;

    // Beat 4: 格挡金属火花环
    this.blockRing = new THREE.Mesh(
      new THREE.RingGeometry(0.72, 1.0, 28),
      new THREE.MeshBasicMaterial({
        color: 0xffd98a,
        transparent: true,
        opacity: 0,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.blockRing.visible = false;

    // 预分配 20 根复用的放射火花条（零每帧 GC）
    const sparkGeo = new THREE.BoxGeometry(0.016, 0.016, 0.16);
    for (let i = 0; i < 20; i++) {
      const ang = (i / 20) * Math.PI * 2;
      const elev = ((i % 5) - 2) * 0.28;
      const dir = new THREE.Vector3(Math.cos(ang) * Math.cos(elev), Math.sin(elev), Math.sin(ang) * Math.cos(elev)).normalize();
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffe6a3,
        transparent: true,
        opacity: 0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(sparkGeo, mat);
      mesh.lookAt(dir);
      mesh.visible = false;
      this.sparkGroup.add(mesh);
      this.sparks.push({ mesh, dir });
    }

    // 演武练功木桩（仅在格挡/命中模式显示，表现受击受力与缠绳发光）
    this.practicePost = new THREE.Group();
    this.practicePost.position.set(0.0, 0.0, 1.48);
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.13, 1.48, 16),
      new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.88 })
    );
    trunk.position.y = 0.74;
    trunk.castShadow = true;
    trunk.receiveShadow = true;
    const rope = new THREE.Mesh(
      new THREE.CylinderGeometry(0.125, 0.125, 0.36, 16),
      new THREE.MeshStandardMaterial({ color: 0x8f744c, roughness: 0.92, emissive: new THREE.Color(0x000000) })
    );
    rope.name = 'PostRope';
    rope.position.y = 1.02;
    const shield = new THREE.Mesh(
      new THREE.CylinderGeometry(0.145, 0.145, 0.42, 16, 1, true, -0.8, 1.6),
      new THREE.MeshStandardMaterial({ color: 0x6f777f, roughness: 0.35, metalness: 0.78, side: THREE.DoubleSide })
    );
    shield.name = 'BlockPlate';
    shield.position.y = 1.04;
    shield.rotation.y = Math.PI;
    shield.visible = false;
    this.practicePost.add(trunk, rope, shield);
    this.practicePost.visible = false;

    this.group.add(
      this.anticipationOrb,
      this.trailMesh,
      this.waveMesh,
      this.impactFlash,
      this.blockRing,
      this.sparkGroup,
      this.practicePost
    );
  }

  /** 切招、取消或重置时钟时立即清空轨迹，防拉丝残留。 */
  clearTrail(): void {
    this.trailPoints = [];
    this.trailMesh.visible = false;
  }

  update(params: {
    phase: number;
    move: WuxiaMoveV1;
    preset: VfxPresetV1;
    effect: WuxiaFourStateEffect;
    quality: QualityTierId;
    grip: THREE.Vector3;
    tip: THREE.Vector3;
    recordTrailSample: boolean;
  }): void {
    const { phase, move, preset, effect, quality, grip, tip, recordTrailSample } = params;
    const qPolicy = preset.qualityPolicy[quality];
    const showPost = effect === 'block' || effect === 'hit';
    this.practicePost.visible = showPost;

    const blockPlate = this.practicePost.getObjectByName('BlockPlate');
    if (blockPlate) blockPlate.visible = effect === 'block';
    const postRope = this.practicePost.getObjectByName('PostRope') as THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> | undefined;

    if (effect === 'plain') {
      this.clearTrail();
      this.anticipationOrb.visible = false;
      this.waveMesh.visible = false;
      this.impactFlash.visible = false;
      this.blockRing.visible = false;
      for (const s of this.sparks) s.mesh.visible = false;
      this.practicePost.rotation.x = 0;
      if (postRope) postRope.material.emissive.setHex(0x000000);
      return;
    }

    // Beat 1: 蓄力起光（lightPhase 前后短暂汇聚）
    const antiStart = Math.max(0, move.lightPhase - 0.14);
    const antiEnd = move.contactPhase;
    if (phase >= antiStart && phase <= antiEnd) {
      const k = Math.sin(((phase - antiStart) / Math.max(0.01, antiEnd - antiStart)) * Math.PI);
      this.anticipationOrb.visible = true;
      this.anticipationOrb.position.copy(tip);
      const r = preset.anticipation.radiusM * (0.65 + k * 0.7);
      this.anticipationOrb.scale.setScalar(r);
      this.anticipationOrb.material.color.set(preset.anticipation.color);
      this.anticipationOrb.material.opacity = k * 0.65;
    } else {
      this.anticipationOrb.visible = false;
    }

    // Beat 2: 剑光/刀罡连续带状拖尾（严格受 qualityPolicy.trail 控制，复用 motionTrail.ts）
    const inSlash = phase >= move.lightPhase && phase <= move.fadePhase;
    if (inSlash && qPolicy.trail) {
      if (recordTrailSample) {
        this.trailPoints.push({ grip: grip.clone(), tip: tip.clone(), age: 0 });
        while (this.trailPoints.length > preset.trail.maxSamples) {
          this.trailPoints.shift();
        }
        const total = Math.max(1, this.trailPoints.length - 1);
        for (let i = 0; i < this.trailPoints.length; i++) {
          this.trailPoints[i].age = 1 - i / total;
        }
      }
      if (this.trailPoints.length >= 2) {
        const positions = buildTrailRibbon(this.trailPoints, 0.055 * preset.trail.widthScale);
        const segCount = this.trailPoints.length - 1;
        const indices: number[] = [];
        for (let i = 0; i < segCount; i++) {
          const b = i * 4;
          indices.push(b, b + 1, b + 2, b, b + 2, b + 3);
        }
        const geo = this.trailMesh.geometry;
        geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
        geo.setIndex(indices);
        geo.computeBoundingSphere();
        const fadeT = phase > move.contactPhase
          ? 1 - (phase - move.contactPhase) / Math.max(0.05, move.fadePhase - move.contactPhase)
          : 1;
        this.trailMesh.material.color.set(preset.trail.edgeColor);
        this.trailMesh.material.opacity = Math.max(0.12, preset.trail.opacity * fadeT);
        this.trailMesh.visible = true;
      }
    } else {
      this.clearTrail();
    }

    // Beat 2b: 高画质月牙剑气/刀罡波
    const waveWindow = 0.24;
    if (qPolicy.wave && preset.trail.crescentWave && phase >= move.contactPhase - 0.04 && phase <= move.contactPhase + waveWindow) {
      const u = Math.max(0, Math.min(1, (phase - (move.contactPhase - 0.04)) / (waveWindow + 0.04)));
      this.waveMesh.visible = true;
      this.waveMesh.position.set(0, Math.max(0.7, tip.y), 0.3 + u * 1.15);
      const s = preset.trail.waveRadiusM * (0.55 + u * 0.85);
      this.waveMesh.scale.set(s, s, s);
      this.waveMesh.material.color.set(preset.trail.coreColor);
      this.waveMesh.material.opacity = (1 - u) * 0.72;
    } else {
      this.waveMesh.visible = false;
    }

    // Beat 3 & Beat 4: 接触时刻（以 contactPhase 为零点驱动命中爆闪/顿帧受力 或 格挡火花环）
    const postImpactWindow = 0.28;
    const dtContact = phase - move.contactPhase;
    const contactPos = showPost ? new THREE.Vector3(0, 1.06, 1.34) : tip.clone();

    if ((effect === 'hit' || effect === 'block') && dtContact >= 0 && dtContact <= postImpactWindow) {
      const u = dtContact / postImpactWindow;
      const decay = Math.pow(1 - u, 1.6);

      if (effect === 'hit') {
        this.impactFlash.visible = true;
        this.impactFlash.position.copy(contactPos);
        this.impactFlash.scale.setScalar(preset.impact.shockwaveRadiusM * (0.28 + u * 0.85));
        this.impactFlash.material.color.set(preset.impact.flashColor);
        this.impactFlash.material.opacity = decay * 0.78;
        this.blockRing.visible = false;

        // 木桩受击后倾与缠绳短暂高光
        this.practicePost.rotation.x = Math.sin(u * Math.PI) * 0.22;
        if (postRope) {
          postRope.material.emissive.set(preset.impact.sparkColor).multiplyScalar(decay * 0.65);
        }
      } else {
        this.impactFlash.visible = false;
        this.blockRing.visible = true;
        this.blockRing.position.copy(contactPos);
        this.blockRing.scale.setScalar(preset.block.ringRadiusM * (0.35 + u * 1.25));
        this.blockRing.material.color.set(preset.block.ringColor);
        this.blockRing.material.opacity = decay * 0.92;
        this.practicePost.rotation.x = Math.sin(u * Math.PI) * 0.06;
        if (postRope) postRope.material.emissive.setHex(0x000000);
      }

      const activeSparks = Math.min(
        this.sparks.length,
        Math.max(4, Math.round((effect === 'hit' ? preset.impact.sparkCount : preset.block.sparkCount) * qPolicy.sparkScale))
      );
      const sparkColor = effect === 'hit' ? preset.impact.sparkColor : preset.block.sparkColor;
      for (let i = 0; i < this.sparks.length; i++) {
        const s = this.sparks[i];
        if (i >= activeSparks) {
          s.mesh.visible = false;
          continue;
        }
        s.mesh.visible = true;
        s.mesh.position.copy(contactPos).addScaledVector(s.dir, 0.08 + u * (0.48 + (i % 3) * 0.14));
        s.mesh.material.color.set(sparkColor);
        s.mesh.material.opacity = decay * 0.95;
      }
    } else {
      this.impactFlash.visible = false;
      this.blockRing.visible = false;
      for (const s of this.sparks) s.mesh.visible = false;
      this.practicePost.rotation.x = 0;
      if (postRope) postRope.material.emissive.setHex(0x000000);
    }
  }

  dispose(): void {
    this.trailMesh.geometry.dispose();
    this.trailMesh.material.dispose();
    this.anticipationOrb.geometry.dispose();
    this.anticipationOrb.material.dispose();
    this.waveMesh.geometry.dispose();
    this.waveMesh.material.dispose();
    this.impactFlash.geometry.dispose();
    this.impactFlash.material.dispose();
    this.blockRing.geometry.dispose();
    this.blockRing.material.dispose();
    const sparkGeo = this.sparks[0]?.mesh.geometry;
    sparkGeo?.dispose();
    for (const s of this.sparks) s.mesh.material.dispose();
    this.practicePost.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        obj.geometry.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) m.dispose();
      }
    });
  }
}
