import { Component, ElementRef, ViewChild, inject } from '@angular/core';
import { AppTheme } from '../../models/course.model';
import { CourseStateService } from '../../services/course-state.service';
import { PomodoroService } from '../../services/pomodoro.service';
import { VocabularyService } from '../../services/vocabulary.service';

@Component({
  selector: 'app-header',
  standalone: true,
  template: `
    <header class="top-header">
      <div class="brand-group">
        @if (state.activeView() === 'player') {
          <button
            class="icon-btn"
            (click)="state.toggleFocusMode()"
            [title]="state.focusMode() ? 'Show Sidebar' : 'Focus Mode (Hide Sidebar)'"
          >
            @if (state.focusMode()) {
              <span>☰</span>
            } @else {
              <span>◧</span>
            }
          </button>
        }

        <div class="brand" (click)="state.activeView.set('home')" style="cursor:pointer" title="Go to Home Library">
          <img class="brand-logo" src="./logo.png" alt="English Maestro Logo" />
          <div class="brand-text">
            <span class="brand-title">English Maestro</span>
          </div>
        </div>
      </div>

      <div
        class="progress-group"
        [title]="state.completedCount() + ' of ' + state.allLectures().length + ' completed • ~' + state.remainingCourseEta() + ' left @ ' + state.playbackSpeed() + 'x'"
      >
        <div class="progress-track">
          <div class="progress-fill" [style.width.%]="state.completionPercent()"></div>
        </div>
        <span class="progress-label">
          {{ state.completionPercent() }}%
          <small>• ⏳ {{ state.remainingCourseEta() }}</small>
        </span>
      </div>

      <div class="actions-group">
        <!-- Daily Goals Quick Pill -->
        <button
          class="goal-pill"
          (click)="state.activeView.set('home')"
          title="Daily Goals: Listening Minutes & New Vocabulary (click to open Home)"
        >
          🎧 {{ state.todayListeningMinutes() }}/{{ state.listeningStats().dailyListeningGoalMin }}m
          <span class="g-sep">•</span>
          📚 {{ vocab.addedTodayCount() }}/{{ state.listeningStats().dailyWordsGoal }}
        </button>

        <!-- Pomodoro Study Timer (opens Tomato Dial modal) -->
        <button
          class="pomo-pill"
          [class.running]="pomo.running()"
          (click)="pomo.openModal()"
          title="Open Tomato Dial Pomodoro Timer"
        >
          🍅 {{ pomo.formatClock() }}
        </button>

        <!-- Daily Streak -->
        @if (state.streak().days > 0) {
          <span class="streak-pill" title="Daily study streak">
            🔥 {{ state.streak().days }}d
          </span>
        }

        <input
          #folderFallbackInput
          type="file"
          webkitdirectory
          multiple
          hidden
          (change)="onFallbackFolderSelected($event)"
        />

        <button
          class="icon-btn"
          (click)="state.globalSearchOpen.set(true)"
          title="Global Search across Notes & Lectures (Ctrl+K)"
        >
          🔍
        </button>

        <select
          class="theme-select"
          [value]="state.theme()"
          (change)="state.setTheme($any($event.target).value)"
          title="Choose Color Theme"
        >
          @for (t of themes; track t.id) {
            <option [value]="t.id">{{ t.label }}</option>
          }
        </select>
      </div>
    </header>
  `,
  styles: [`
    .top-header {
      height: 58px;
      padding: 0 1rem;
      background: var(--bg-surface);
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-shrink: 0;
      z-index: 20;
    }

    .brand-group {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      min-width: 0;
    }

    .brand {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }

    .brand-logo {
      width: 44px;
      height: 44px;
      object-fit: contain;
      flex-shrink: 0;
      background: transparent;
      filter: drop-shadow(0 2px 8px rgba(99, 102, 241, 0.35));
    }

    .brand-text {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      white-space: nowrap;
    }

    .brand-title {
      font-weight: 700;
      font-size: 0.98rem;
      letter-spacing: -0.01em;
    }

    .brand-sep {
      color: var(--text-muted);
    }

    .brand-sub {
      color: var(--text-secondary);
      font-size: 0.86rem;
      font-weight: 500;
    }

    .progress-group {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      flex: 0 1 360px;
    }

    .progress-track {
      flex: 1;
      height: 7px;
      background: var(--bg-hover);
      border-radius: 999px;
      overflow: hidden;
    }

    .progress-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--accent), var(--accent-cyan));
      border-radius: 999px;
      transition: width 0.25s ease;
    }

    .progress-label {
      font-size: 0.8rem;
      font-weight: 600;
      color: var(--text-secondary);
      white-space: nowrap;

      small {
        color: var(--text-muted);
        font-weight: 400;
      }
    }

    .actions-group {
      display: flex;
      align-items: center;
      gap: 0.4rem;
    }

    .top-nav-pills {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.2rem;
      border-radius: 10px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
    }

    .nav-count {
      font-size: 0.66rem;
      padding: 0.04rem 0.36rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.28);
      color: var(--text-primary);
      margin-left: 0.2rem;
    }

    .action-pill,
    .view-pill,
    .goal-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.3rem;
      padding: 0.3rem 0.65rem;
      border-radius: 999px;
      border: 1px solid rgba(34, 211, 238, 0.35);
      background: rgba(34, 211, 238, 0.1);
      color: var(--text-primary);
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover {
        border-color: var(--accent-cyan);
        background: rgba(34, 211, 238, 0.18);
      }
    }

    .g-sep { opacity: 0.5; }

    .pomo-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.36rem 0.68rem;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      font-size: 0.77rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      transition: border-color 0.15s, background 0.15s;

      &:hover {
        border-color: var(--accent);
        background: var(--bg-hover);
      }

      &.active,
      &.running {
        border-color: var(--accent);
        background: var(--bg-active);
        color: var(--accent-hover);
      }

      &.connected {
        border-color: rgba(16, 185, 129, 0.5);
        color: var(--success);
      }
    }

    .action-pill {
      max-width: 195px;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .streak-pill {
      padding: 0.32rem 0.55rem;
      border-radius: 8px;
      background: rgba(245, 158, 11, 0.14);
      border: 1px solid rgba(245, 158, 11, 0.4);
      color: var(--warning);
      font-size: 0.76rem;
      font-weight: 800;
    }

    .theme-select {
      height: 34px;
      padding: 0 0.55rem;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.76rem;
      font-weight: 700;
      cursor: pointer;
      outline: none;

      &:hover,
      &:focus {
        border-color: var(--accent);
      }

      option {
        background: var(--bg-surface);
        color: var(--text-primary);
      }
    }

    .icon-btn {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      display: grid;
      place-items: center;
      cursor: pointer;
      font-size: 0.92rem;
      transition: background 0.15s, border-color 0.15s;

      &:hover {
        background: var(--bg-hover);
        border-color: var(--border-strong);
      }
    }

    @media (max-width: 960px) {
      .brand-sub,
      .brand-sep,
      .progress-label small {
        display: none;
      }
    }
  `],
})
export class HeaderComponent {
  readonly state = inject(CourseStateService);
  readonly pomo = inject(PomodoroService);
  readonly vocab = inject(VocabularyService);

  @ViewChild('folderFallbackInput') folderFallbackInput!: ElementRef<HTMLInputElement>;

  readonly themes: { id: AppTheme; label: string }[] = [
    { id: 'dark', label: '🌌 Midnight Indigo' },
    { id: 'obsidian-gold', label: '👑 Obsidian Gold' },
    { id: 'crimson-light', label: '❤️ Crimson White' },
    { id: 'emerald-dark', label: '🌿 Emerald Night' },
    { id: 'cyber-violet', label: '🔮 Cyber Violet' },
    { id: 'light', label: '☀️ Clean Light' },
  ];

  async onConnectOrResume(): Promise<void> {
    if (!this.state.connectedFolderName() && this.state.savedVideosFolderName()) {
      const resumed = await this.state.resumeSavedVideosFolder();
      if (resumed) return;
    }
    await this.onConnectFolder();
  }

  async onConnectFolder(): Promise<void> {
    try {
      await this.state.pickLocalVideosFolder();
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      this.folderFallbackInput?.nativeElement.click();
    }
  }

  onFallbackFolderSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    if (input.files && input.files.length > 0) {
      this.state.connectVideoFileList(input.files, 'Local Folder');
    }
    input.value = '';
  }
}
