export const MIN_BPM = 40
export const MAX_BPM = 240
export const DEFAULT_BPM = 110

export function clampBpm(bpm: number): number {
  if (!Number.isFinite(bpm)) return DEFAULT_BPM
  return Math.max(MIN_BPM, Math.min(MAX_BPM, Math.round(bpm)))
}

/**
 * Computes BPM from recent tap timestamps (ms). Resets window after a 2.5s gap.
 */
export function calculateTapTempoBpm(timestamps: readonly number[]): number | null {
  if (timestamps.length < 2) return null
  const recent = timestamps.slice(-6)
  const intervals: number[] = []
  for (let i = 1; i < recent.length; i++) {
    const dt = recent[i] - recent[i - 1]
    if (dt > 120 && dt < 2500) {
      intervals.push(dt)
    }
  }
  if (intervals.length === 0) return null
  const avg = intervals.reduce((a, b) => a + b, 0) / intervals.length
  return clampBpm(60000 / avg)
}

export interface MetronomeCallbacks {
  onBeat?: (beatIndex: number) => void
}

/**
 * Sample-accurate Web Audio API lookahead scheduler metronome.
 * Cleans up its AudioContext cleanly on `dispose()`.
 */
export class MetronomeEngine {
  private ctx: AudioContext | null = null
  private timerId: number | null = null
  private running = false
  private bpm = DEFAULT_BPM
  private beatsPerBar = 4
  private currentBeat = 0
  private nextNoteTime = 0
  private callbacks: MetronomeCallbacks
  private readonly lookaheadMs = 25
  private readonly scheduleAheadSec = 0.12

  constructor(callbacks: MetronomeCallbacks = {}) {
    this.callbacks = callbacks
  }

  get isRunning(): boolean {
    return this.running
  }

  setBpm(bpm: number): void {
    this.bpm = clampBpm(bpm)
  }

  setBeatsPerBar(beats: number): void {
    this.beatsPerBar = Math.max(2, Math.min(8, Math.round(beats)))
  }

  private ensureContext(): AudioContext | null {
    if (this.ctx) return this.ctx
    const Ctor =
      typeof window !== 'undefined'
        ? window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
        : undefined
    if (!Ctor) return null
    this.ctx = new Ctor()
    return this.ctx
  }

  private scheduleClick(time: number, beatIndex: number): void {
    if (!this.ctx) return
    const osc = this.ctx.createOscillator()
    const gain = this.ctx.createGain()
    const isAccent = beatIndex === 0

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(isAccent ? 1080 : 760, time)

    gain.gain.setValueAtTime(0.0001, time)
    gain.gain.exponentialRampToValueAtTime(isAccent ? 0.35 : 0.2, time + 0.004)
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.055)

    osc.connect(gain)
    gain.connect(this.ctx.destination)

    osc.start(time)
    osc.stop(time + 0.06)

    const delayMs = Math.max(0, (time - this.ctx.currentTime) * 1000)
    window.setTimeout(() => {
      if (this.running) {
        this.callbacks.onBeat?.(beatIndex)
      }
    }, delayMs)
  }

  private scheduler(): void {
    if (!this.running || !this.ctx) return
    while (this.nextNoteTime < this.ctx.currentTime + this.scheduleAheadSec) {
      this.scheduleClick(this.nextNoteTime, this.currentBeat)
      const secondsPerBeat = 60 / this.bpm
      this.nextNoteTime += secondsPerBeat
      this.currentBeat = (this.currentBeat + 1) % this.beatsPerBar
    }
  }

  async start(): Promise<boolean> {
    if (this.running) return true
    const ctx = this.ensureContext()
    if (!ctx) return false
    if (ctx.state === 'suspended') {
      await ctx.resume()
    }
    this.running = true
    this.currentBeat = 0
    this.nextNoteTime = ctx.currentTime + 0.04
    this.timerId = window.setInterval(() => this.scheduler(), this.lookaheadMs)
    this.scheduler()
    return true
  }

  stop(): void {
    this.running = false
    if (this.timerId !== null) {
      window.clearInterval(this.timerId)
      this.timerId = null
    }
  }

  async dispose(): Promise<void> {
    this.stop()
    if (this.ctx) {
      const ctx = this.ctx
      this.ctx = null
      try {
        await ctx.close()
      } catch {
        // ignore close errors on already-closed contexts
      }
    }
  }
}
