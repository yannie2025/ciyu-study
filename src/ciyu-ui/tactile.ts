/**
 * 极轻微触感音效引擎（WebAudio 零依赖合成，灵感源自 Apple Watch / Things 3）
 * 所有波形均控制在 14ms–180ms、极低增益（0.025–0.045），不抢戏、零外链、无头测试安全静默。
 */

export type TactileSoundKind = 'flip' | 'rate-good' | 'rate-hard' | 'archive' | 'complete';

let tactileEnabled = true;
let sharedAudioCtx: AudioContext | null = null;

export function setTactileSoundEnabled(enabled: boolean): void {
  tactileEnabled = Boolean(enabled);
}

export function isTactileSoundEnabled(): boolean {
  return tactileEnabled;
}

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (typeof Ctor !== 'function') return null;
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new Ctor();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume?.().catch(() => {});
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function scheduleTone(
  ctx: AudioContext,
  freqStart: number,
  freqEnd: number,
  startOffsetSec: number,
  durationSec: number,
  peakGain: number,
  type: OscillatorType = 'sine'
): void {
  const now = ctx.currentTime + startOffsetSec;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  if (freqEnd !== freqStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(40, freqEnd), now + durationSec);
  }
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peakGain, now + Math.min(0.006, durationSec * 0.35));
  gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);
  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + durationSec + 0.01);
}

export function playTactileTick(kind: TactileSoundKind): void {
  if (!tactileEnabled) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  try {
    if (kind === 'flip') {
      // 14ms 轻柔翻纸滴答
      scheduleTone(ctx, 520, 340, 0, 0.018, 0.026, 'triangle');
    } else if (kind === 'rate-good') {
      // 温暖清脆的双微音上扬（记得 / 轻松）
      scheduleTone(ctx, 587.33, 659.25, 0, 0.028, 0.032, 'sine');
      scheduleTone(ctx, 880, 880, 0.024, 0.042, 0.024, 'sine');
    } else if (kind === 'rate-hard') {
      // 克制低沉轻叩（模糊 / 忘记）
      scheduleTone(ctx, 310, 220, 0, 0.026, 0.028, 'triangle');
    } else if (kind === 'archive') {
      // 归档确认微震清音
      scheduleTone(ctx, 698.46, 880, 0, 0.032, 0.03, 'sine');
    } else if (kind === 'complete') {
      // Things 3 式静谧三音收尾和弦（极低音量）
      scheduleTone(ctx, 523.25, 523.25, 0, 0.08, 0.026, 'sine');
      scheduleTone(ctx, 659.25, 659.25, 0.065, 0.09, 0.026, 'sine');
      scheduleTone(ctx, 783.99, 783.99, 0.13, 0.14, 0.028, 'sine');
    }
  } catch {
    // 忽略浏览器音频策略或无头环境异常
  }
}
