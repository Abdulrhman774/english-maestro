import { Component, computed, inject } from '@angular/core';
import { CourseModule } from '../../models/course.model';
import { CourseStateService } from '../../services/course-state.service';
import { SinglesService } from '../../services/singles.service';
import { VocabularyService } from '../../services/vocabulary.service';

interface CourseCardVm {
  courseId: string;
  title: string;
  sectionCount: number;
  lessonCount: number;
  completedCount: number;
  percent: number;
  hasAudio: boolean;
  hasVideo: boolean;
  modules: CourseModule[];
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  template: `
    <div class="home">
      <!-- Hero Continue Card -->
      @if (state.activeLecture(); as lec) {
        <section class="hero-card">
          <div class="hero-left">
            <span class="hero-kicker">
              {{ lec.type === 'audio' ? '🎧 CONTINUE LISTENING' : '🎬 CONTINUE WATCHING' }}
            </span>
            <h2>{{ lec.title }}</h2>
            <p>{{ lec.moduleTitle }} {{ lec.duration ? '• ' + lec.duration : '' }}</p>
          </div>
          <div class="hero-actions">
            <button class="hero-btn" (click)="resumeActive()">
              ▶ Resume
            </button>
          </div>
        </section>
      }

      <!-- Compact Stats Strip -->
      <section class="stats-strip">
        <div class="stat-pill">
          <span class="st-lbl">🎧 Listening</span>
          <strong>{{ state.totalListeningLabel() }}</strong>
          <small>Today: {{ state.todayListeningMinutes() }}/{{ state.listeningStats().dailyListeningGoalMin }}m</small>
        </div>

        <button class="stat-pill clickable" (click)="state.activeView.set('vocab')">
          <span class="st-lbl">📖 Vocab Bank</span>
          <strong class="green">{{ vocab.totalCount() }}</strong>
          <small>Today: +{{ vocab.addedTodayCount() }}/{{ state.listeningStats().dailyWordsGoal }} · ✅ {{ vocab.masteredCount() }}</small>
        </button>

        <div class="stat-pill">
          <span class="st-lbl">🎯 Mastery</span>
          <strong class="cyan">{{ state.completionPercent() }}%</strong>
          <small>{{ state.completedCount() }} / {{ state.allLectures().length }} lessons</small>
        </div>

        <div class="stat-pill">
          <span class="st-lbl">🔥 Streak</span>
          <strong class="warn">{{ state.streak().days }} {{ state.streak().days === 1 ? 'Day' : 'Days' }}</strong>
          <small>{{ state.activeNotes().length }} note pages</small>
        </div>
      </section>

      <!-- Unified Library Header -->
      <div class="lib-topbar">
        <h3>📚 My Courses &amp; Playlists ({{ courseCards().length }})</h3>
        <div class="lib-actions">
          <button class="mini-btn primary" (click)="state.addLinkedCourseFolder()" title="Link any local course folder (video, MP3, PDF) without copying">
            + Add Course Folder
          </button>
          <button class="mini-btn" (click)="state.rescanWorkspace()" title="Rescan folders">
            🔄 Rescan
          </button>
        </div>
      </div>

      <!-- Unified Course Cards Grid (Video, Audio/MP3, or Mixed — treated identically!) -->
      <div class="cards-grid">
        @for (card of courseCards(); track card.courseId) {
          <button class="lib-card" (click)="openCourse(card)">
            <div class="lc-top">
              <span class="lc-badge">
                @if (card.hasAudio && !card.hasVideo) {
                  🎧 Audio Course
                } @else if (card.sectionCount > 1) {
                  📂 {{ card.sectionCount }} Sections
                } @else {
                  🎬 Playlist
                }
              </span>
              <span class="lc-pct">{{ card.percent }}%</span>
            </div>
            <strong class="lc-title">{{ card.title }}</strong>
            <div class="lc-meta">
              <span>{{ card.lessonCount }} lessons</span>
              <span>•</span>
              <span>✓ {{ card.completedCount }} done</span>
            </div>
            <div class="lc-bar">
              <div class="lc-fill" [style.width.%]="card.percent"></div>
            </div>
          </button>
        } @empty {
          <div class="empty-hint">
            No courses found yet. Click <strong>+ Add Course Folder</strong> to import any folder on your PC, or open <strong>⚙️ Settings</strong> to download a YouTube playlist.
          </div>
        }

        <!-- Dedicated Singles & Quick Videos Card -->
        <button class="lib-card singles-card" (click)="openSingles()">
          <div class="lc-top">
            <span class="lc-badge singles-badge">🎬 Singles Library</span>
            <span class="lc-pct">{{ singles.orderedCategoryNames().length }} categories</span>
          </div>
          <strong class="lc-title">Singles &amp; Quick Videos</strong>
          <div class="lc-meta">
            <span>{{ singles.totalSinglesLessons() }} standalone videos</span>
            <span>•</span>
            <span>Custom categories &amp; order →</span>
          </div>
          <div class="lc-bar">
            <div class="lc-fill" [style.width.%]="singlesPercent()"></div>
          </div>
        </button>
      </div>
    </div>
  `,
  styles: [`
    .home {
      max-width: 1180px;
      margin: 0 auto;
      padding: 1.4rem 1.5rem 3rem;
      display: flex;
      flex-direction: column;
      gap: 1.35rem;
    }

    .hero-card {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      padding: 1.35rem 1.55rem;
      border-radius: 16px;
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.2), rgba(34, 211, 238, 0.12));
      border: 1px solid rgba(99, 102, 241, 0.35);
    }

    .hero-kicker {
      font-size: 0.7rem;
      font-weight: 800;
      letter-spacing: 0.08em;
      color: var(--accent-cyan);
    }

    .hero-left {
      h2 { margin: 0.28rem 0 0.25rem; font-size: 1.3rem; }
      p { margin: 0; font-size: 0.84rem; color: var(--text-secondary); }
    }

    .hero-btn {
      padding: 0.65rem 1.3rem;
      border-radius: 11px;
      border: none;
      background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
      color: #fff;
      font-size: 0.88rem;
      font-weight: 800;
      cursor: pointer;
      box-shadow: 0 8px 24px rgba(99, 102, 241, 0.35);
      transition: transform 0.15s ease;
      &:hover { transform: translateY(-1px); }
    }

    .stats-strip {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(210px, 1fr));
      gap: 0.75rem;
    }

    .stat-pill {
      display: flex;
      flex-direction: column;
      gap: 0.18rem;
      padding: 0.9rem 1.05rem;
      border-radius: 13px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      text-align: left;
      color: var(--text-primary);

      &.clickable {
        cursor: pointer;
        transition: border-color 0.15s ease;
        &:hover { border-color: var(--accent-cyan); }
      }

      .st-lbl { font-size: 0.74rem; font-weight: 700; color: var(--text-muted); }
      strong {
        font-size: 1.45rem;
        font-weight: 800;
        &.cyan { color: var(--accent-cyan); }
        &.green { color: var(--success); }
        &.warn { color: var(--warning); }
      }
      small { font-size: 0.73rem; color: var(--text-secondary); }
    }

    .lib-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      margin-top: 0.25rem;
      h3 { margin: 0; font-size: 1.12rem; }
    }

    .lib-actions { display: flex; gap: 0.45rem; }

    .mini-btn {
      padding: 0.4rem 0.8rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.76rem;
      font-weight: 700;
      cursor: pointer;
      &:hover { border-color: var(--accent-indigo); }
      &.primary {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
      }
    }

    .cards-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(275px, 1fr));
      gap: 0.9rem;
    }

    .lib-card {
      display: flex;
      flex-direction: column;
      gap: 0.52rem;
      padding: 1.05rem 1.1rem;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      text-align: left;
      cursor: pointer;
      transition: all 0.16s ease;

      &:hover {
        border-color: var(--accent-cyan);
        transform: translateY(-2px);
      }

      &.singles-card {
        border-color: rgba(34, 211, 238, 0.35);
        background: linear-gradient(145deg, rgba(34, 211, 238, 0.08), rgba(99, 102, 241, 0.09));
      }
    }

    .singles-badge {
      background: rgba(34, 211, 238, 0.2) !important;
      color: var(--accent-cyan) !important;
    }

    .lc-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
    }

    .lc-badge {
      font-size: 0.68rem;
      font-weight: 800;
      padding: 0.16rem 0.52rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.18);
      color: var(--accent-cyan);
    }

    .lc-pct { font-size: 0.76rem; font-weight: 800; color: var(--text-secondary); }
    .lc-title { font-size: 1rem; line-height: 1.35; }
    .lc-meta {
      display: flex;
      gap: 0.4rem;
      font-size: 0.76rem;
      color: var(--text-muted);
    }

    .lc-bar {
      height: 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      overflow: hidden;
      margin-top: 0.15rem;
    }

    .lc-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--accent-indigo), var(--accent-cyan));
    }

    .empty-hint {
      grid-column: 1 / -1;
      padding: 1.2rem;
      border-radius: 12px;
      border: 1px dashed var(--border);
      background: var(--bg-elevated);
      font-size: 0.84rem;
      color: var(--text-muted);
      text-align: center;
    }
  `],
})
export class DashboardComponent {
  readonly state = inject(CourseStateService);
  readonly singles = inject(SinglesService);
  readonly vocab = inject(VocabularyService);

  readonly singlesPercent = computed<number>(() => {
    const mods = this.singles.singlesModules();
    const progress = this.state.progressMap();
    const total = mods.reduce((sum, m) => sum + m.lectures.length, 0);
    if (!total) return 0;
    const done = mods.reduce((sum, m) => sum + m.lectures.filter((l) => progress[l.id]?.completed).length, 0);
    return Math.round((done / total) * 100);
  });

  readonly courseCards = computed<CourseCardVm[]>(() => {
    const mods = this.state.courseData()?.modules ?? [];
    const progress = this.state.progressMap();
    const grouped = new Map<string, CourseCardVm>();

    for (const mod of mods) {
      if (mod.collectionKind === 'singles' || (mod.courseTitle || '').toLowerCase() === 'singles') {
        continue;
      }
      const cId = mod.courseId || mod.id;
      const cTitle = mod.courseTitle || mod.title;
      const done = mod.lectures.filter((l) => progress[l.id]?.completed).length;
      const hasAud = mod.lectures.some((l) => l.type === 'audio');
      const hasVid = mod.lectures.some((l) => l.type === 'video');

      const cur = grouped.get(cId);
      if (cur) {
        cur.sectionCount += 1;
        cur.lessonCount += mod.lectures.length;
        cur.completedCount += done;
        cur.hasAudio = cur.hasAudio || hasAud;
        cur.hasVideo = cur.hasVideo || hasVid;
        cur.modules.push(mod);
      } else {
        grouped.set(cId, {
          courseId: cId,
          title: cTitle,
          sectionCount: 1,
          lessonCount: mod.lectures.length,
          completedCount: done,
          percent: 0,
          hasAudio: hasAud,
          hasVideo: hasVid,
          modules: [mod],
        });
      }
    }

    const list = Array.from(grouped.values());
    for (const c of list) {
      c.percent = c.lessonCount ? Math.round((c.completedCount / c.lessonCount) * 100) : 0;
    }
    return list;
  });

  resumeActive(): void {
    const lec = this.state.activeLecture();
    if (lec) {
      const mod = this.state.courseData()?.modules.find((m) => m.id === lec.moduleId);
      if (mod && (mod.collectionKind === 'singles' || (mod.courseTitle || '').toLowerCase() === 'singles')) {
        this.state.selectedCourseId.set(mod.courseId || 'course_singles');
        this.state.selectedSinglesCategory.set(mod.title);
      } else if (mod?.courseId) {
        this.state.selectedCourseId.set(mod.courseId);
        this.state.selectedSinglesCategory.set(null);
      }
    }
    this.state.activeView.set('player');
  }

  openSingles(): void {
    void this.singles.refreshDiskCategories();
    this.state.activeView.set('singles');
  }

  openCourse(card: CourseCardVm): void {
    this.state.selectedCourseId.set(card.courseId);
    this.state.selectedSinglesCategory.set(null);
    const map = this.state.progressMap();
    const allLessons = card.modules.flatMap((m) => m.lectures);
    const target = allLessons.find((l) => !map[l.id]?.completed) ?? allLessons[0];
    if (target) {
      this.state.selectLecture(target.id);
    } else {
      this.state.activeView.set('player');
    }
  }
}
