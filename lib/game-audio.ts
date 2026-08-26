type AudioWindow = Window & typeof globalThis & {
  webkitAudioContext?: typeof AudioContext;
};

type MergeSound = {
  level: number;
  combo: number;
};

/**
 * Small synthesized effects avoid delaying the first playable frame with audio
 * downloads. Browsers only create/resume the context after the player's first
 * launch gesture, which also keeps mobile autoplay policies satisfied.
 */
export class GameAudio {
  private context: AudioContext | null = null;
  private mergeQueue: MergeSound[] = [];
  private nextMergeAt = 0;

  unlock() {
    if (typeof window === 'undefined') return;
    const AudioContextConstructor = window.AudioContext
      ?? (window as AudioWindow).webkitAudioContext;
    if (!AudioContextConstructor) return;
    if (!this.context) this.context = new AudioContextConstructor();
    if (this.context.state === 'suspended') {
      void this.context.resume().then(() => this.drainMergeQueue()).catch(() => {});
    } else {
      this.drainMergeQueue();
    }
  }

  playMerge(level: number, combo: number) {
    this.mergeQueue.push({ level, combo });
    this.drainMergeQueue();
  }

  dispose() {
    this.mergeQueue = [];
    this.nextMergeAt = 0;
    if (this.context && this.context.state !== 'closed') void this.context.close().catch(() => {});
    this.context = null;
  }

  private drainMergeQueue() {
    const context = this.context;
    if (!context || context.state !== 'running') return;
    while (this.mergeQueue.length > 0) {
      const { level, combo } = this.mergeQueue.shift()!;
      const startAt = Math.max(context.currentTime + .01, this.nextMergeAt);
      this.scheduleMerge(context, startAt, level, combo);
    }
  }

  private scheduleMerge(context: AudioContext, startAt: number, level: number, combo: number) {
    const pitch = Math.min(970, 520 * 2 ** (level / 24));
    const volume = .065 + Math.min(4, combo - 1) * .007;
    this.playTone(context, startAt, pitch, .12, volume, 'sine');
    this.playTone(context, startAt + .034, pitch * 1.25, .11, volume * .72, 'sine');
    this.playTone(context, startAt + .068, pitch * 1.5, .10, volume * .52, 'triangle');
    this.nextMergeAt = startAt + .14;
  }

  private playTone(
    context: AudioContext,
    startAt: number,
    frequency: number,
    duration: number,
    volume: number,
    type: OscillatorType,
  ) {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(frequency, startAt);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * .995, startAt + Math.min(.05, duration * .55));
    gain.gain.setValueAtTime(.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(volume, startAt + .012);
    gain.gain.exponentialRampToValueAtTime(.0001, startAt + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(startAt);
    oscillator.stop(startAt + duration + .02);
  }

}
