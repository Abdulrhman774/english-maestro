import { Component, ElementRef, HostListener, ViewChild, inject, signal } from '@angular/core';
import { PomodoroService } from '../../services/pomodoro.service';

interface DialMark {
  minutes: number;
  x: number;
  y: number;
}

@Component({
  selector: 'app-pomodoro-modal',
  standalone: true,
  template: `
    @if (pomo.modalOpen()) {
      <div class="pomo-backdrop" (click)="pomo.closeModal()">
        <div class="pomo-card" (click)="$event.stopPropagation()">
          <!-- Top Corners: Stats & Reset/Close -->
          <div class="pomo-top">
            <button
              class="circle-icon-btn"
              [class.active]="showStats()"
              (click)="showStats.set(!showStats())"
              title="Today's Pomodoro Stats"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <rect x="4" y="12" width="3.5" height="8" rx="1" />
                <rect x="10.25" y="7" width="3.5" height="13" rx="1" />
                <rect x="16.5" y="4" width="3.5" height="16" rx="1" />
              </svg>
            </button>

            <span class="phase-pill">
              @if (pomo.phase() === 'focus') {
                Focus • Round {{ pomo.completedInCycle() + 1 }}/{{ pomo.sessionsBeforeLongBreak() }}
              } @else if (pomo.phase() === 'shortBreak') {
                ☕ Short Break
              } @else {
                📖 Long Break
              }
            </span>

            <div class="top-right-btns">
              <button
                class="circle-icon-btn"
                (click)="toggleSound()"
                [title]="pomo.soundEnabled() ? 'Sound ON (click to test/mute)' : 'Sound Muted (click to enable)'"
              >
                {{ pomo.soundEnabled() ? '🔔' : '🔕' }}
              </button>
              <button class="circle-icon-btn" (click)="pomo.reset()" title="Reset Timer">
                ↺
              </button>
              <button class="circle-icon-btn" (click)="pomo.closeModal()" title="Minimize to Header">
                ✕
              </button>
            </div>
          </div>

          @if (showStats()) {
            <div class="stats-banner">
              <div>
                <strong>{{ pomo.stats().sessions }}</strong>
                <span>Sessions Today</span>
              </div>
              <div>
                <strong>{{ pomo.stats().minutes }}m</strong>
                <span>Focused Time</span>
              </div>
            </div>
          }

          <!-- Iconic Circular Rotating Tomato Dial Gear (Click, Drag, or Scroll!) -->
          <div class="dial-stage">
            <div
              #dialRing
              class="dial-ring"
              [class.dragging]="isDragging()"
              (wheel)="onDialWheel($event)"
              (pointerdown)="onDialPointerDown($event)"
            >
              <!-- Top 12-o'clock Indicator Notch -->
              <div class="top-pointer"></div>

              <!-- Rotating Gear Layer (ticks + numbers rotate smoothly to 12 o'clock!) -->
              <div
                class="dial-rotor"
                [class.no-anim]="isDragging()"
                [style.transform]="'rotate(' + dialRotationDeg() + 'deg)'"
              >
                <svg class="gear-ticks" viewBox="0 0 300 300" aria-hidden="true">
                  @for (t of gearTicks; track t) {
                    <line
                      x1="150"
                      y1="4"
                      x2="150"
                      [attr.y2]="t % 5 === 0 ? 12 : 8"
                      [attr.stroke]="t % 5 === 0 ? 'rgba(255,255,255,0.45)' : 'rgba(255,255,255,0.2)'"
                      [attr.stroke-width]="t % 5 === 0 ? 2.2 : 1.2"
                      stroke-linecap="round"
                      [attr.transform]="'rotate(' + (t * 6) + ' 150 150)'"
                    />
                  }
                </svg>

                @for (mark of dialMarks; track mark.minutes) {
                  <button
                    class="dial-num"
                    [class.selected]="pomo.durationMinutes() === mark.minutes"
                    [class.no-anim]="isDragging()"
                    [style.left.%]="mark.x"
                    [style.top.%]="mark.y"
                    [style.transform]="'translate(-50%, -50%) rotate(' + (-dialRotationDeg()) + 'deg)'"
                    (click)="onDialNumberClick(mark.minutes)"
                    [title]="'Set ' + mark.minutes + ' minutes'"
                  >
                    {{ mark.minutes }}
                  </button>
                }
              </div>

              <button
                class="tomato-btn"
                [class.running]="pomo.running()"
                [class.tick-pop]="tickPop()"
                (click)="pomo.toggleStartPause()"
                [title]="pomo.running() ? 'Click to Pause' : 'Click to Start'"
              >
                <svg class="tomato-svg" viewBox="0 0 220 220" aria-hidden="true">
                  <path
                    d="M110 48 C62 46, 26 78, 28 124 C30 174, 68 198, 110 196 C152 198, 190 174, 192 124 C194 78, 158 46, 110 48 Z"
                    fill="#e53935"
                  />
                  <ellipse cx="76" cy="96" rx="22" ry="12" transform="rotate(-24 76 96)" fill="rgba(255,255,255,0.12)" />
                  <path
                    d="M110 54 C96 42, 74 44, 62 56 C78 58, 92 60, 102 68 C100 76, 104 82, 110 86 C116 82, 120 76, 118 68 C128 60, 142 58, 158 56 C146 44, 124 42, 110 54 Z"
                    fill="#2e9f47"
                  />
                  <path
                    d="M106 54 L106 28 C106 24, 114 24, 114 28 L114 54 Z"
                    fill="#2e9f47"
                  />
                </svg>

                <div class="tomato-overlay">
                  @if (!pomo.running()) {
                    <svg class="play-tri" viewBox="0 0 100 100" aria-hidden="true">
                      <polygon points="22,12 88,50 22,88" fill="rgba(255,255,255,0.28)" />
                    </svg>
                  }
                  <span class="big-digits" [class.clock-mode]="pomo.running()">
                    {{ pomo.running() ? pomo.formatClock() : pomo.currentPhaseMinutes() }}
                  </span>
                </div>
              </button>
            </div>
          </div>

          <!-- Bottom 3 Setting Icons (Coffee = Short Break, Book = Long Break, Briefcase = Rounds) -->
          <div class="mode-row">
            <button
              class="mode-btn"
              [class.active]="pomo.activeSetting() === 'shortBreak'"
              (click)="pomo.toggleSettingTab('shortBreak')"
              title="Short Break duration"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M5 10h11a3 3 0 0 1 0 6h-1.1A6 6 0 0 1 5 12V10zm11 4a1 1 0 0 0 0-2h-1v2h1zM4 18h13v1.5H4V18zm4-11.5c0-1.2 1-1.6 1-2.5h1.4c0 1.4-1 1.8-1 2.5H8zm3 0c0-1.2 1-1.6 1-2.5h1.4c0 1.4-1 1.8-1 2.5H11z" />
              </svg>
            </button>

            <button
              class="mode-btn"
              [class.active]="pomo.activeSetting() === 'longBreak'"
              (click)="pomo.toggleSettingTab('longBreak')"
              title="Long Break duration"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M12 6.5C10.3 5.4 8 5 5.5 5H4v13h1.5c2.5 0 4.8.4 6.5 1.5 1.7-1.1 4-1.5 6.5-1.5H20V5h-1.5c-2.5 0-4.8.4-6.5 1.5zm-1 10.6c-1.4-.7-3.2-1.1-5-1.1V7c1.8 0 3.6.4 5 1.1v9zm2 0v-9c1.4-.7 3.2-1.1 5-1.1v9c-1.8 0-3.6.4-5 1.1z" />
              </svg>
            </button>

            <button
              class="mode-btn"
              [class.active]="pomo.activeSetting() === 'sessions'"
              (click)="pomo.toggleSettingTab('sessions')"
              title="Sessions before Long Break"
            >
              <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                <path d="M9 5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v2h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2h4V5zm2 0v2h2V5h-2z" />
              </svg>
            </button>
          </div>

          <!-- Interactive Lavender Slider Row (exact match to reference!) -->
          @if (pomo.activeSetting(); as tab) {
            <div class="slider-row">
              @if (tab === 'shortBreak') {
                <input
                  type="range"
                  class="pomo-slider"
                  min="1"
                  max="30"
                  step="1"
                  [value]="pomo.shortBreakMinutes()"
                  (input)="pomo.setShortBreak(+$any($event.target).value)"
                />
                <span class="slider-val">{{ pomo.shortBreakMinutes() }} min</span>
              } @else if (tab === 'longBreak') {
                <input
                  type="range"
                  class="pomo-slider"
                  min="5"
                  max="60"
                  step="5"
                  [value]="pomo.longBreakMinutes()"
                  (input)="pomo.setLongBreak(+$any($event.target).value)"
                />
                <span class="slider-val">{{ pomo.longBreakMinutes() }} min</span>
              } @else {
                <input
                  type="range"
                  class="pomo-slider"
                  min="1"
                  max="10"
                  step="1"
                  [value]="pomo.sessionsBeforeLongBreak()"
                  (input)="pomo.setSessionsCount(+$any($event.target).value)"
                />
                <span class="slider-val">{{ pomo.sessionsBeforeLongBreak() }}</span>
              }
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .pomo-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(5, 6, 15, 0.72);
      backdrop-filter: blur(6px);
      display: grid;
      place-items: center;
      z-index: 110;
    }

    .pomo-card {
      width: min(440px, 92vw);
      padding: 1.35rem 1.5rem 1.65rem;
      border-radius: 26px;
      background: #9c1eb0;
      border: 1px solid rgba(255, 255, 255, 0.22);
      box-shadow: 0 28px 60px rgba(0, 0, 0, 0.65);
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 1.15rem;
      color: #fff;
      user-select: none;
    }

    .pomo-top {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .phase-pill {
      font-size: 0.78rem;
      font-weight: 700;
      padding: 0.28rem 0.75rem;
      border-radius: 999px;
      background: rgba(88, 28, 135, 0.55);
      color: rgba(255, 255, 255, 0.92);
    }

    .top-right-btns {
      display: flex;
      gap: 0.45rem;
    }

    .circle-icon-btn {
      width: 38px;
      height: 38px;
      border-radius: 50%;
      border: none;
      background: rgba(255, 255, 255, 0.32);
      color: #581c87;
      font-size: 1rem;
      font-weight: 800;
      display: grid;
      place-items: center;
      cursor: pointer;
      transition: background 0.15s, transform 0.12s;

      &:hover,
      &.active {
        background: rgba(255, 255, 255, 0.52);
        transform: scale(1.05);
      }
    }

    .stats-banner {
      width: 100%;
      display: flex;
      justify-content: space-around;
      padding: 0.65rem 1rem;
      border-radius: 14px;
      background: rgba(88, 28, 135, 0.55);

      div {
        display: flex;
        flex-direction: column;
        align-items: center;
      }

      strong {
        font-size: 1.25rem;
        font-weight: 800;
      }

      span {
        font-size: 0.72rem;
        opacity: 0.85;
      }
    }

    .dial-stage {
      padding: 0.25rem 0;
    }

    .dial-ring {
      position: relative;
      width: 300px;
      height: 300px;
      border-radius: 50%;
      background: #6b1593;
      display: grid;
      place-items: center;
      box-shadow: inset 0 0 24px rgba(0, 0, 0, 0.16);
      overflow: hidden;
      cursor: grab;
      touch-action: none;

      &.dragging {
        cursor: grabbing;
      }
    }

    .top-pointer {
      position: absolute;
      top: 0;
      left: 50%;
      transform: translateX(-50%);
      width: 0;
      height: 0;
      border-left: 6px solid transparent;
      border-right: 6px solid transparent;
      border-top: 8px solid rgba(255, 255, 255, 0.85);
      z-index: 4;
      pointer-events: none;
    }

    .dial-rotor {
      position: absolute;
      inset: 0;
      transition: transform 0.72s cubic-bezier(0.25, 1.12, 0.5, 1);
      will-change: transform;

      &.no-anim {
        transition: none;
      }
    }

    .gear-ticks {
      position: absolute;
      inset: 0;
      width: 100%;
      height: 100%;
      pointer-events: none;
    }

    .dial-num {
      position: absolute;
      width: 30px;
      height: 30px;
      border-radius: 50%;
      border: none;
      background: transparent;
      color: rgba(255, 255, 255, 0.92);
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
      display: grid;
      place-items: center;
      transition:
        transform 0.72s cubic-bezier(0.25, 1.12, 0.5, 1),
        background 0.25s ease,
        color 0.25s ease,
        box-shadow 0.25s ease;

      &.no-anim {
        transition: background 0.12s ease, color 0.12s ease;
      }

      &:hover {
        background: rgba(255, 255, 255, 0.22);
      }

      &.selected {
        background: #ffffff;
        color: #6b1593;
        font-weight: 800;
        box-shadow: 0 4px 14px rgba(0, 0, 0, 0.32);
      }
    }

    .tomato-btn {
      position: relative;
      width: 196px;
      height: 196px;
      border-radius: 50%;
      border: none;
      background: transparent;
      cursor: pointer;
      display: grid;
      place-items: center;
      padding: 0;
      transition: transform 0.16s ease;

      &:hover {
        transform: scale(1.03);
      }

      &:active {
        transform: scale(0.98);
      }

      &.running .tomato-svg {
        animation: gentlePulse 2s ease-in-out infinite;
      }

      &.tick-pop {
        animation: gearPop 0.38s cubic-bezier(0.25, 1.25, 0.5, 1);
      }
    }

    @keyframes gearPop {
      0% { transform: scale(1); }
      45% { transform: scale(1.06); }
      100% { transform: scale(1); }
    }

    @keyframes gentlePulse {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.025); }
    }

    .tomato-svg {
      width: 100%;
      height: 100%;
      filter: drop-shadow(0 12px 20px rgba(0, 0, 0, 0.3));
    }

    .tomato-overlay {
      position: absolute;
      inset: 0;
      display: grid;
      place-items: center;
      padding-top: 16px;
    }

    .play-tri {
      position: absolute;
      width: 92px;
      height: 92px;
      top: 56%;
      left: 53%;
      transform: translate(-50%, -50%);
      pointer-events: none;
    }

    .big-digits {
      position: relative;
      z-index: 2;
      font-family: 'JetBrains Mono', monospace;
      font-size: 3.1rem;
      font-weight: 800;
      color: #ffffff;
      text-shadow: 0 4px 12px rgba(0, 0, 0, 0.28);
      letter-spacing: -0.02em;

      &.clock-mode {
        font-size: 2.25rem;
      }
    }

    .mode-row {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-around;
      padding: 0 1.25rem;
    }

    .mode-btn {
      width: 48px;
      height: 48px;
      border-radius: 50%;
      border: none;
      background: #6b1593;
      color: #d8a7e8;
      display: grid;
      place-items: center;
      cursor: pointer;
      transition: color 0.15s, transform 0.15s, background 0.15s;

      &:hover {
        background: #5b1180;
        color: #ffffff;
        transform: translateY(-1px);
      }

      &.active {
        color: #38b03c;
        transform: scale(1.08);
      }
    }

    .slider-row {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 1rem;
      padding: 0.25rem 0.65rem 0;
    }

    .pomo-slider {
      flex: 1;
      -webkit-appearance: none;
      appearance: none;
      height: 10px;
      border-radius: 999px;
      background: #d8a7e8;
      outline: none;
      cursor: pointer;

      &::-webkit-slider-thumb {
        -webkit-appearance: none;
        appearance: none;
        width: 24px;
        height: 24px;
        border-radius: 50%;
        background: #e9c7f5;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
        cursor: pointer;
        transition: transform 0.12s;

        &:hover {
          transform: scale(1.12);
        }
      }

      &::-moz-range-thumb {
        width: 24px;
        height: 24px;
        border-radius: 50%;
        border: none;
        background: #e9c7f5;
        box-shadow: 0 2px 8px rgba(0, 0, 0, 0.3);
        cursor: pointer;
      }
    }

    .slider-val {
      min-width: 64px;
      text-align: right;
      font-family: 'JetBrains Mono', monospace;
      font-size: 1rem;
      font-weight: 700;
      color: #e9c7f5;
    }
  `],
})
export class PomodoroModalComponent {
  readonly pomo = inject(PomodoroService);
  readonly showStats = signal(false);
  readonly tickPop = signal(false);
  readonly isDragging = signal(false);

  @ViewChild('dialRing') dialRing?: ElementRef<HTMLDivElement>;

  private readonly orderedMinutes = [50, 55, 60, 5, 10, 15, 20, 25, 30, 35, 40, 45];
  readonly gearTicks = Array.from({ length: 60 }, (_, i) => i);
  readonly dialRotationDeg = signal<number>(0);

  private dragLastAngle = 0;
  private dragMoved = false;

  readonly dialMarks: DialMark[] = this.orderedMinutes.map((minutes, idx) => {
    const angleRad = ((idx * 30 - 90) * Math.PI) / 180;
    const radiusPct = 41;
    return {
      minutes,
      x: 50 + radiusPct * Math.cos(angleRad),
      y: 50 + radiusPct * Math.sin(angleRad),
    };
  });

  onDialPointerDown(event: PointerEvent): void {
    const target = event.target as HTMLElement | null;
    // Don't hijack clicks on the center tomato start/pause button
    if (target?.closest('.tomato-btn')) return;

    const ring = this.dialRing?.nativeElement;
    if (!ring) return;

    this.isDragging.set(true);
    this.dragMoved = false;
    this.dragLastAngle = this.pointerAngleDeg(event, ring);
  }

  @HostListener('window:pointermove', ['$event'])
  onWindowPointerMove(event: PointerEvent): void {
    if (!this.isDragging()) return;
    const ring = this.dialRing?.nativeElement;
    if (!ring) return;

    const angle = this.pointerAngleDeg(event, ring);
    let delta = angle - this.dragLastAngle;
    if (delta > 180) delta -= 360;
    if (delta < -180) delta += 360;

    if (Math.abs(delta) > 0.5) {
      this.dragMoved = true;
    }

    this.dragLastAngle = angle;
    // Moderate tactile drag sensitivity (0.55x) so the gear turns smoothly without jumping
    const nextDeg = this.dialRotationDeg() + delta * 0.55;
    this.dialRotationDeg.set(nextDeg);

    // Live-update selected minute as the dial crosses each 30-degree notch
    const snappedStep = Math.round(-nextDeg / 30);
    const idx = ((snappedStep % 12) + 12) % 12;
    const mins = this.orderedMinutes[idx];
    if (mins !== this.pomo.durationMinutes()) {
      this.pomo.selectMinutes(mins);
      this.triggerPop();
    }
  }

  @HostListener('window:pointerup')
  onWindowPointerUp(): void {
    if (!this.isDragging()) return;
    this.isDragging.set(false);
    // Snap cleanly to the nearest 30-degree gear notch with spring animation
    const snappedDeg = Math.round(this.dialRotationDeg() / 30) * 30;
    this.dialRotationDeg.set(snappedDeg);
  }

  onDialNumberClick(minutes: number): void {
    if (this.dragMoved) return;
    this.selectDialMinutes(minutes);
  }

  private pointerAngleDeg(event: PointerEvent, el: HTMLElement): number {
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    return (Math.atan2(event.clientY - cy, event.clientX - cx) * 180) / Math.PI;
  }

  selectDialMinutes(minutes: number): void {
    const targetIdx = this.orderedMinutes.indexOf(minutes);
    if (targetIdx !== -1) {
      // Shortest-path smooth rotation so the gear never spins wildly backward
      const currentDeg = this.dialRotationDeg();
      const desiredMod = ((-targetIdx * 30) % 360 + 360) % 360;
      const currentMod = ((currentDeg % 360) + 360) % 360;
      let delta = desiredMod - currentMod;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      this.dialRotationDeg.set(currentDeg + delta);
    }

    this.pomo.selectMinutes(minutes);
    this.triggerPop();
  }

  onDialWheel(event: WheelEvent): void {
    event.preventDefault();
    const cur = this.pomo.durationMinutes();
    const curIdx = this.orderedMinutes.indexOf(cur);
    const dir = event.deltaY > 0 ? 1 : -1;
    const nextIdx = (curIdx + dir + this.orderedMinutes.length) % this.orderedMinutes.length;
    this.selectDialMinutes(this.orderedMinutes[nextIdx]);
  }

  private triggerPop(): void {
    this.tickPop.set(false);
    setTimeout(() => this.tickPop.set(true), 10);
    setTimeout(() => this.tickPop.set(false), 280);
  }

  toggleSound(): void {
    const next = !this.pomo.soundEnabled();
    this.pomo.soundEnabled.set(next);
    if (next) this.pomo.playChime('focusDone');
  }
}
