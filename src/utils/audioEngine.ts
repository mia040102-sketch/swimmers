/**
 * Subtle generative underwater ambience & stroke splash synthesizer using Web Audio API.
 * Stays silent until explicitly enabled by a user interaction.
 */
export class WaterAudioEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private ambientGain: GainNode | null = null;
  private enabled = false;
  private lastSplashTime = 0;

  public isEnabled(): boolean {
    return this.enabled;
  }

  public enable(): void {
    if (this.enabled) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as {webkitAudioContext: typeof AudioContext}).webkitAudioContext;
      if (!AudioCtx) return;

      if (!this.ctx) {
        this.ctx = new AudioCtx();
        this.noiseBuffer = this.createNoiseBuffer(this.ctx);
        this.startAmbientLayer();
      }
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.ambientGain && this.ctx) {
        this.ambientGain.gain.cancelScheduledValues(this.ctx.currentTime);
        this.ambientGain.gain.setTargetAtTime(0.055, this.ctx.currentTime, 0.4);
      }
      this.enabled = true;
    } catch {
      this.enabled = false;
    }
  }

  public disable(): void {
    this.enabled = false;
    if (this.ambientGain && this.ctx) {
      this.ambientGain.gain.cancelScheduledValues(this.ctx.currentTime);
      this.ambientGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.25);
    }
  }

  public triggerStroke(intensity: number): void {
    if (!this.enabled || !this.ctx || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    if (now - this.lastSplashTime < 0.18) return;
    this.lastSplashTime = now;

    const clamped = Math.max(0.15, Math.min(1, intensity));
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(340 + clamped * 480, now);
    filter.frequency.exponentialRampToValueAtTime(140, now + 0.42);
    filter.Q.setValueAtTime(1.4, now);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.075 * clamped, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.48);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);

    source.start(now, Math.random() * 1.2, 0.52);
  }

  public dispose(): void {
    this.disable();
    if (this.ctx) {
      void this.ctx.close();
      this.ctx = null;
      this.noiseBuffer = null;
      this.ambientGain = null;
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 2;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      // Soft pink/brown noise for realistic warm water wash.
      lastOut = (lastOut + 0.04 * white) / 1.04;
      data[i] = lastOut * 2.8;
    }
    return buffer;
  }

  private startAmbientLayer(): void {
    if (!this.ctx || !this.noiseBuffer) return;
    const source = this.ctx.createBufferSource();
    source.buffer = this.noiseBuffer;
    source.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(220, this.ctx.currentTime);

    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0, this.ctx.currentTime);

    source.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    source.start();

    this.ambientGain = gain;
  }
}
