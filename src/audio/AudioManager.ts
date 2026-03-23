type DrumKind = 'eat' | 'die' | 'portal' | 'pause' | 'shoot' | 'powerup' | 'bounce';

export class AudioManager {
  private context: AudioContext | null = null;

  private getContext(): AudioContext {
    if (!this.context) {
      const Ctx = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      this.context = new Ctx();
    }
    return this.context;
  }

  resume(): void { void this.getContext().resume(); }

  play(kind: DrumKind): void {
    const ctx = this.getContext();
    if (ctx.state === 'suspended') void ctx.resume();
    switch (kind) {
      case 'eat': this.kick(ctx, 0, 180, 0.14, 0.7); this.tom(ctx, 0.045, 280, 0.08, 0.18); break;
      case 'die': this.kick(ctx, 0, 110, 0.32, 0.95); this.snare(ctx, 0.04, 0.18, 0.22); break;
      case 'portal': this.tom(ctx, 0, 240, 0.12, 0.25); this.tom(ctx, 0.06, 340, 0.1, 0.2); break;
      case 'pause': this.hat(ctx, 0, 0.04, 0.02); break;
      case 'shoot': this.hat(ctx, 0, 0.05, 0.06); this.tom(ctx, 0.015, 220, 0.06, 0.12); break;
      case 'powerup': this.tom(ctx, 0, 280, 0.1, 0.22); this.tom(ctx, 0.06, 360, 0.1, 0.2); break;
      case 'bounce': this.tom(ctx, 0, 180, 0.08, 0.18); break;
    }
  }

  private kick(ctx: AudioContext, offset: number, startFreq: number, duration: number, peak: number): void {
    const now = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(42, now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now); osc.stop(now + duration + 0.02);
  }

  private snare(ctx: AudioContext, offset: number, duration: number, volume: number): void {
    const now = ctx.currentTime + offset;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * duration, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    const noise = ctx.createBufferSource(); noise.buffer = buffer;
    const filter = ctx.createBiquadFilter(); filter.type = 'highpass'; filter.frequency.value = 1400;
    const gain = ctx.createGain(); gain.gain.setValueAtTime(volume, now); gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    noise.connect(filter).connect(gain).connect(ctx.destination);
    noise.start(now); noise.stop(now + duration);
  }

  private hat(ctx: AudioContext, offset: number, duration: number, volume: number): void { this.snare(ctx, offset, duration, volume); }

  private tom(ctx: AudioContext, offset: number, freq: number, duration: number, volume: number): void {
    const now = ctx.currentTime + offset;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freq, now);
    osc.frequency.exponentialRampToValueAtTime(freq * 0.72, now + duration);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(volume, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain).connect(ctx.destination);
    osc.start(now); osc.stop(now + duration + 0.02);
  }
}
