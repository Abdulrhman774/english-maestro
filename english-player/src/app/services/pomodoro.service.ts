import { Injectable, effect, inject, signal } from '@angular/core';
import { CourseStateService } from './course-state.service';
import { fireModuleConfetti } from '../utils/confetti.util';

export type PomodoroSettingTab = 'shortBreak' | 'longBreak' | 'sessions' | null;
export type PomodoroPhase = 'focus' | 'shortBreak' | 'longBreak';

interface PomodoroStats {
  date: string;
  sessions: number;
  minutes: number;
}

const STATS_KEY = 'english_studio_pomo_stats_v1';
const SETTINGS_KEY = 'english_studio_pomo_settings_v1';

interface PomodoroSettings {
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  sessionsBeforeLongBreak: number;
}

@Injectable({ providedIn: 'root' })
export class PomodoroService {
  private readonly courseState = inject(CourseStateService);

  private readonly savedSettings = this.loadSettings();

  readonly modalOpen = signal<boolean>(false);
  readonly activeSetting = signal<PomodoroSettingTab>(null);
  readonly phase = signal<PomodoroPhase>('focus');

  readonly durationMinutes = signal<number>(this.savedSettings.focusMinutes);
  readonly shortBreakMinutes = signal<number>(this.savedSettings.shortBreakMinutes);
  readonly longBreakMinutes = signal<number>(this.savedSettings.longBreakMinutes);
  readonly sessionsBeforeLongBreak = signal<number>(this.savedSettings.sessionsBeforeLongBreak);
  readonly completedInCycle = signal<number>(0);

  readonly secondsLeft = signal<number>(this.savedSettings.focusMinutes * 60);
  readonly running = signal<boolean>(false);
  readonly soundEnabled = signal<boolean>(true);
  readonly stats = signal<PomodoroStats>(this.loadTodayStats());

  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly hydrated = signal<boolean>(false);

  constructor() {
    // Persist Pomodoro stats + settings into <CourseRoot>/UserData/pomodoro.json (Desktop),
    // or localStorage only when running in a plain browser.
    effect(() => {
      const stats = this.stats();
      const cfg: PomodoroSettings = {
        focusMinutes: this.durationMinutes(),
        shortBreakMinutes: this.shortBreakMinutes(),
        longBreakMinutes: this.longBreakMinutes(),
        sessionsBeforeLongBreak: this.sessionsBeforeLongBreak(),
      };
      if (!this.hydrated()) return;

      if (this.courseState.isDesktopHost()) {
        this.courseState.writeUserFile(
          'pomodoro.json',
          JSON.stringify({ stats, settings: cfg }, null, 2)
        );
      } else {
        localStorage.setItem(STATS_KEY, JSON.stringify(stats));
        localStorage.setItem(SETTINGS_KEY, JSON.stringify(cfg));
      }
    });

    this.hydrateFromDesktop();
  }

  private async hydrateFromDesktop(): Promise<void> {
    if (!this.courseState.isDesktopHost()) {
      this.hydrated.set(true);
      return;
    }
    try {
      const raw = await this.courseState.readUserFile('pomodoro.json');
      if (raw) {
        const parsed = JSON.parse(raw) as { stats?: PomodoroStats; settings?: Partial<PomodoroSettings> };
        const s = parsed.settings;
        if (s) {
          if (s.focusMinutes) this.durationMinutes.set(s.focusMinutes);
          if (s.shortBreakMinutes) this.shortBreakMinutes.set(s.shortBreakMinutes);
          if (s.longBreakMinutes) this.longBreakMinutes.set(s.longBreakMinutes);
          if (s.sessionsBeforeLongBreak) this.sessionsBeforeLongBreak.set(s.sessionsBeforeLongBreak);
          if (!this.running() && this.phase() === 'focus') {
            this.secondsLeft.set(this.durationMinutes() * 60);
          }
        }
        const today = new Date().toISOString().slice(0, 10);
        if (parsed.stats?.date === today) {
          this.stats.set(parsed.stats);
        }
      }
      // One-time migration done (values already loaded from legacy localStorage) — clear browser storage
      localStorage.removeItem(STATS_KEY);
      localStorage.removeItem(SETTINGS_KEY);
    } catch {
      // ignore corrupted file
    }
    this.hydrated.set(true);
  }

  openModal(): void {
    this.modalOpen.set(true);
  }

  closeModal(): void {
    this.modalOpen.set(false);
  }

  toggleSettingTab(tab: Exclude<PomodoroSettingTab, null>): void {
    this.activeSetting.set(this.activeSetting() === tab ? null : tab);
  }

  selectMinutes(mins: number): void {
    this.pause();
    this.phase.set('focus');
    this.durationMinutes.set(mins);
    this.secondsLeft.set(mins * 60);
  }

  setShortBreak(mins: number): void {
    this.shortBreakMinutes.set(mins);
    if (this.phase() === 'shortBreak' && !this.running()) {
      this.secondsLeft.set(mins * 60);
    }
  }

  setLongBreak(mins: number): void {
    this.longBreakMinutes.set(mins);
    if (this.phase() === 'longBreak' && !this.running()) {
      this.secondsLeft.set(mins * 60);
    }
  }

  setSessionsCount(count: number): void {
    this.sessionsBeforeLongBreak.set(count);
  }

  toggleStartPause(): void {
    if (this.running()) {
      this.pause();
    } else {
      this.start();
    }
  }

  start(): void {
    if (this.running()) return;
    if (this.secondsLeft() <= 0) {
      this.secondsLeft.set(this.currentPhaseMinutes() * 60);
    }
    this.running.set(true);
    this.timer = setInterval(() => {
      const next = this.secondsLeft() - 1;
      if (next <= 0) {
        this.completePhase();
      } else {
        this.secondsLeft.set(next);
      }
    }, 1000);
  }

  pause(): void {
    this.running.set(false);
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  reset(): void {
    this.pause();
    this.phase.set('focus');
    this.secondsLeft.set(this.durationMinutes() * 60);
  }

  formatClock(): string {
    const s = Math.max(0, this.secondsLeft());
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  currentPhaseMinutes(): number {
    switch (this.phase()) {
      case 'shortBreak': return this.shortBreakMinutes();
      case 'longBreak': return this.longBreakMinutes();
      default: return this.durationMinutes();
    }
  }

  playChime(kind: 'focusDone' | 'breakDone' = 'focusDone'): void {
    if (!this.soundEnabled()) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      const ctx = new AudioCtx();
      const notes = kind === 'focusDone' ? [523.25, 659.25, 783.99, 1046.5] : [659.25, 880.0, 1046.5];
      const now = ctx.currentTime;

      notes.forEach((freq, idx) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(freq, now + idx * 0.16);

        gain.gain.setValueAtTime(0.001, now + idx * 0.16);
        gain.gain.exponentialRampToValueAtTime(0.24, now + idx * 0.16 + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + idx * 0.16 + 0.65);

        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + idx * 0.16);
        osc.stop(now + idx * 0.16 + 0.7);
      });

      setTimeout(() => ctx.close().catch(() => {}), 2000);
    } catch {
      // ignore audio context errors
    }
  }

  private completePhase(): void {
    this.pause();
    if (this.phase() === 'focus') {
      const mins = this.durationMinutes();
      const today = new Date().toISOString().slice(0, 10);
      const cur = this.stats();
      const sameDay = cur.date === today;
      this.stats.set({
        date: today,
        sessions: (sameDay ? cur.sessions : 0) + 1,
        minutes: (sameDay ? cur.minutes : 0) + mins,
      });
      this.courseState.recordStudyActivity();
      fireModuleConfetti();
      this.playChime('focusDone');

      const nextCount = this.completedInCycle() + 1;
      if (nextCount >= this.sessionsBeforeLongBreak()) {
        this.completedInCycle.set(0);
        this.phase.set('longBreak');
        this.secondsLeft.set(this.longBreakMinutes() * 60);
        this.courseState.showToast(`🍅 Focus done! Long Break (${this.longBreakMinutes()}m) started automatically.`);
      } else {
        this.completedInCycle.set(nextCount);
        this.phase.set('shortBreak');
        this.secondsLeft.set(this.shortBreakMinutes() * 60);
        this.courseState.showToast(`🍅 Round ${nextCount}/${this.sessionsBeforeLongBreak()} done! Short Break (${this.shortBreakMinutes()}m) started.`);
      }

      // Auto-start Break timer immediately!
      this.start();
    } else {
      this.playChime('breakDone');
      this.phase.set('focus');
      this.secondsLeft.set(this.durationMinutes() * 60);
      this.courseState.showToast(`⚡ Break over! Next Focus (${this.durationMinutes()}m) started automatically.`);

      // Auto-start next Focus timer immediately!
      this.start();
    }
  }

  private loadTodayStats(): PomodoroStats {
    const today = new Date().toISOString().slice(0, 10);
    try {
      const raw = localStorage.getItem(STATS_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PomodoroStats;
        if (parsed.date === today) return parsed;
      }
    } catch {
      // ignore
    }
    return { date: today, sessions: 0, minutes: 0 };
  }

  private loadSettings(): PomodoroSettings {
    const defaults: PomodoroSettings = {
      focusMinutes: 50,
      shortBreakMinutes: 15,
      longBreakMinutes: 30,
      sessionsBeforeLongBreak: 4,
    };
    try {
      const raw = localStorage.getItem(SETTINGS_KEY);
      return raw ? { ...defaults, ...(JSON.parse(raw) as Partial<PomodoroSettings>) } : defaults;
    } catch {
      return defaults;
    }
  }
}
