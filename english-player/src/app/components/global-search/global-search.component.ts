import { Component, computed, inject, signal } from '@angular/core';
import { CourseStateService } from '../../services/course-state.service';

@Component({
  selector: 'app-global-search',
  standalone: true,
  template: `
    @if (state.globalSearchOpen()) {
      <div class="modal-backdrop" (click)="close()">
        <div class="modal-card" (click)="$event.stopPropagation()">
          <div class="modal-input-row">
            <span>🔍</span>
            <input
              type="text"
              autofocus
              placeholder="Search across all lectures and Notion notes..."
              [value]="query()"
              (input)="query.set($any($event.target).value)"
              (keydown.escape)="close()"
            />
            <button class="esc-btn" (click)="close()">ESC</button>
          </div>

          <div class="results-body">
            @if (filteredCommands().length > 0) {
              <div class="section-label">QUICK COMMANDS</div>
              @for (c of filteredCommands(); track c.id) {
                <button class="result-item" (click)="runCommand(c.run)">
                  <span class="res-icon">{{ c.icon }}</span>
                  <div class="res-main">
                    <div class="res-title">{{ c.label }}</div>
                    <div class="res-snippet">{{ c.desc }}</div>
                  </div>
                </button>
              }
            }

            @if (!query().trim()) {
              <div class="hint">
                Type to search <strong>330 lectures</strong>, <strong>36 modules</strong>, and all <strong>Notion note pages</strong>.
              </div>
            } @else {
              @if (noteResults().length > 0) {
                <div class="section-label">MY NOTION NOTES ({{ noteResults().length }})</div>
                @for (r of noteResults(); track r.page.id) {
                  <button class="result-item" (click)="openNote(r.lecture.id, r.page.id)">
                    <span class="res-icon">{{ r.page.icon }}</span>
                    <div class="res-main">
                      <div class="res-title">{{ r.page.title }} <small>• {{ r.lecture.title }}</small></div>
                      <div class="res-snippet">{{ r.snippet }}</div>
                    </div>
                  </button>
                }
              }

              @if (lectureResults().length > 0) {
                <div class="section-label">LECTURES ({{ lectureResults().length }})</div>
                @for (lec of lectureResults(); track lec.id) {
                  <button class="result-item" (click)="openLecture(lec.id)">
                    <span class="res-icon">{{ lec.type === 'video' ? '▶' : '📄' }}</span>
                    <div class="res-main">
                      <div class="res-title">{{ lec.title }}</div>
                      <div class="res-snippet">{{ lec.moduleTitle }} {{ lec.duration ? '• ' + lec.duration : '' }}</div>
                    </div>
                  </button>
                }
              }

              @if (noteResults().length === 0 && lectureResults().length === 0) {
                <div class="hint">No matching notes or lectures found for "{{ query() }}".</div>
              }
            }
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.72);
      backdrop-filter: blur(4px);
      display: flex;
      align-items: flex-start;
      justify-content: center;
      padding-top: 10vh;
      z-index: 100;
    }

    .modal-card {
      width: min(640px, 92vw);
      max-height: 74vh;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      border-radius: 14px;
      box-shadow: var(--shadow-lg);
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }

    .modal-input-row {
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.85rem 1rem;
      border-bottom: 1px solid var(--border-subtle);

      input {
        flex: 1;
        border: none;
        outline: none;
        background: transparent;
        font-size: 0.96rem;
        color: var(--text-primary);
      }
    }

    .esc-btn {
      font-size: 0.68rem;
      padding: 0.2rem 0.45rem;
      border-radius: 5px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-muted);
      cursor: pointer;
    }

    .results-body {
      padding: 0.65rem;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .section-label {
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      padding: 0.45rem 0.5rem 0.2rem;
    }

    .result-item {
      width: 100%;
      display: flex;
      align-items: flex-start;
      gap: 0.65rem;
      padding: 0.6rem 0.65rem;
      border-radius: 9px;
      border: none;
      background: transparent;
      text-align: left;
      cursor: pointer;

      &:hover {
        background: var(--bg-active);
      }
    }

    .res-icon {
      font-size: 1rem;
      margin-top: 2px;
    }

    .res-main {
      flex: 1;
      min-width: 0;
    }

    .res-title {
      font-size: 0.86rem;
      font-weight: 600;
      color: var(--text-primary);

      small {
        color: var(--text-muted);
        font-weight: 400;
      }
    }

    .res-snippet {
      font-size: 0.76rem;
      color: var(--text-secondary);
      margin-top: 0.15rem;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .hint {
      padding: 2rem 1rem;
      text-align: center;
      color: var(--text-muted);
      font-size: 0.86rem;
    }
  `],
})
export class GlobalSearchComponent {
  readonly state = inject(CourseStateService);
  readonly query = signal('');

  private readonly quickCommands = [
    { id: 'home', icon: '🏠', label: 'Open Home Library', desc: 'View your Courses, Audio & Free Videos', run: () => this.state.activeView.set('home') },
    { id: 'vocab', icon: '📚', label: 'Open Vocabulary Bank', desc: 'Review saved words & flashcards', run: () => this.state.activeView.set('vocab') },
    { id: 'settings', icon: '⚙️', label: 'Open Settings', desc: 'Configure Antigravity CLI, YouTube Downloader & Goals', run: () => this.state.activeView.set('settings') },
    { id: 'focus', icon: '◧', label: 'Toggle Focus Mode', desc: 'Hide or show the course sidebar', run: () => this.state.toggleFocusMode() },
    { id: 'theme', icon: '🌓', label: 'Switch Dark / Light Theme', desc: 'Toggle application color theme', run: () => this.state.toggleTheme() },
    { id: 'next', icon: '→', label: 'Next Lecture', desc: 'Jump to the next lesson in sequence', run: () => this.state.nextLecture() && this.state.selectLecture(this.state.nextLecture()!.id) },
    { id: 'prev', icon: '←', label: 'Previous Lecture', desc: 'Go back to the previous lesson', run: () => this.state.prevLecture() && this.state.selectLecture(this.state.prevLecture()!.id) },
    { id: 'backup', icon: '💾', label: 'Export Workspace Backup (JSON)', desc: 'Download all notes and progress', run: () => this.state.exportWorkspaceJson() },
  ];

  readonly filteredCommands = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.quickCommands;
    return this.quickCommands.filter(
      (c) => c.label.toLowerCase().includes(q) || c.desc.toLowerCase().includes(q)
    );
  });

  runCommand(fn: () => void): void {
    fn();
    this.close();
  }

  readonly noteResults = computed(() => this.state.searchAllNotes(this.query()).slice(0, 12));

  readonly lectureResults = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.state
      .allLectures()
      .filter((l) => l.title.toLowerCase().includes(q) || l.moduleTitle?.toLowerCase().includes(q))
      .slice(0, 12);
  });

  openNote(lectureId: string, pageId: string): void {
    this.state.openNotePage(lectureId, pageId);
    this.close();
  }

  openLecture(lectureId: string): void {
    this.state.selectLecture(lectureId);
    this.close();
  }

  close(): void {
    this.state.globalSearchOpen.set(false);
    this.query.set('');
  }
}
