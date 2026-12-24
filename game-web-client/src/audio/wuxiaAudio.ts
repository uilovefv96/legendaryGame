/**
 * 零外部素材的 WebAudio 武侠音效合成器。
 *
 * <p>设计要点：
 * 1. 纯表现层模块，不依赖 React 或 PixiJS；在 SSR / 无头单测环境下自动静默降级。
 * 2. 遵循浏览器自动播放策略，在首次用户交互时懒创建并 resume AudioContext。
 * 3. 高频音效（如踏雪步声）内置节流，避免连续按键或自动寻路产生刺耳叠音。</p>
 */

const MUTE_STORAGE_KEY = 'legendary:audio-muted';

function readInitialMuted(): boolean {
  try {
    return typeof window !== 'undefined' && window.localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

class WuxiaAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted: boolean = readInitialMuted();
  private lastStepAt = 0;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(next: boolean): void {
    this.muted = next;
    try {
      if (typeof window !== 'undefined') {
        window.localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
      }
    } catch {
      // 隐私模式下忽略本地存储异常
    }
  }

  toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  private ensureContext(): AudioContext | null {
    if (this.muted || typeof window === 'undefined') {
      return null;
    }
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) {
      return null;
    }
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {
        // 浏览器未激活手势时忽略
      });
    }
    return this.ctx;
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (this.noiseBuffer && this.noiseBuffer.sampleRate === ctx.sampleRate) {
      return this.noiseBuffer;
    }
    const length = Math.floor(ctx.sampleRate * 0.35);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
    return buffer;
  }

  /** 青锋剑诀：短促破风 + 清亮剑吟 */
  playSlash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;

    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(1900, t);
    filter.frequency.exponentialRampToValueAtTime(520, t + 0.14);
    filter.Q.value = 1.8;

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.16, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.15);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);
    noise.stop(t + 0.16);

    this.playTone(ctx, 'triangle', 760, 420, 0.09, 0.06, t);
  }

  /** 万剑归宗：多道凌厉剑鸣齐发 */
  playSwordsRain(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const base = ctx.currentTime;
    const freqs = [980, 1240, 1480, 1120];
    freqs.forEach((f, i) => {
      this.playTone(ctx, 'sine', f, f * 0.58, 0.16, 0.045, base + i * 0.035);
    });
  }

  /** 金铁交击受击声 */
  playHit(heavy = false): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(ctx, 'sawtooth', heavy ? 220 : 280, 72, heavy ? 0.16 : 0.11, heavy ? 0.13 : 0.09, t);
    this.playTone(ctx, 'sine', heavy ? 1320 : 1080, 620, 0.08, 0.055, t);
  }

  /** 破敌击杀：低沉鼓震 + 清越剑收 */
  playKill(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(ctx, 'sine', 160, 46, 0.28, 0.18, t);
    this.playTone(ctx, 'triangle', 523.25, 783.99, 0.22, 0.08, t + 0.05);
  }

  /** 踏雪无痕：轻盈风声掠过 */
  playDash(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.setValueAtTime(1400, t);
    filter.frequency.exponentialRampToValueAtTime(600, t + 0.18);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.11, t + 0.03);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.2);

    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);
    noise.stop(t + 0.21);
  }

  /** 御剑凌空：清越剑诀升调 */
  playFlight(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    this.playTone(ctx, 'sine', 440, 880, 0.34, 0.08, t);
    this.playTone(ctx, 'triangle', 660, 1320, 0.28, 0.045, t + 0.04);
  }

  /** 境界突破：五声调式和弦（宫商角徵羽） */
  playLevelUp(): void {
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const notes = [523.25, 587.33, 659.25, 783.99, 1046.5];
    notes.forEach((n, idx) => {
      this.playTone(ctx, 'triangle', n, n * 1.01, 0.32, 0.085, t + idx * 0.075);
    });
  }

  /** 轻柔踏雪脚步（带 180ms 节流） */
  playStep(): void {
    const now = typeof performance !== 'undefined' ? performance.now() : Date.now();
    if (now - this.lastStepAt < 180) return;
    this.lastStepAt = now;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const t = ctx.currentTime;
    const noise = ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(ctx);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 680;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.001, t);
    gain.gain.linearRampToValueAtTime(0.035, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(t);
    noise.stop(t + 0.07);
  }

  private playTone(
    ctx: AudioContext,
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    durationSec: number,
    peakGain: number,
    startTime: number
  ): void {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, startTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + durationSec);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + durationSec);

    osc.connect(gain).connect(ctx.destination);
    osc.start(startTime);
    osc.stop(startTime + durationSec + 0.01);
  }
}

export const wuxiaAudio = new WuxiaAudioEngine();
