import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CourseModule, Lecture } from '../../models/course.model';
import { CourseStateService } from '../../services/course-state.service';
import { SinglesService } from '../../services/singles.service';
import { YouTubeDownloadService } from '../../services/youtube-download.service';

interface SinglesCategoryVm {
  name: string;
  icon: string;
  pinned: boolean;
  lessonCount: number;
  completedCount: number;
  percent: number;
  module: CourseModule | null;
}

@Component({
  selector: 'app-singles-view',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="singles-page">
      <!-- Top Bar -->
      <div class="sp-topbar">
        <div class="sp-title-group">
          <button class="back-btn" (click)="state.activeView.set('home')" title="Back to Library">
            ← Library
          </button>
          <div>
            <h2>🎬 Singles &amp; Quick Videos</h2>
            <p class="sp-sub">
              Organize standalone YouTube videos, podcasts, or clips into your own custom categories.
            </p>
          </div>
        </div>

        <div class="sp-actions">
          <button class="act-btn primary" (click)="togglePanel('download')">
            ⬇ YouTube Video
          </button>
          <button class="act-btn" (click)="togglePanel('new-cat')">
            + New Category
          </button>
          <button class="act-btn" (click)="singles.importLocalFiles(selectedImportCat())">
            📂 Import File
          </button>
        </div>
      </div>

      <!-- Quick YouTube Single Video Downloader Drawer -->
      @if (activePanel() === 'download' || yt.status().active) {
        <section class="action-drawer">
          <div class="drawer-head">
            <strong>⬇ Download Single YouTube Video</strong>
            <span class="drawer-hint">Uses <code>--no-playlist</code> so only this video + its synced <code>.vtt</code> transcript are downloaded.</span>
          </div>
          <div class="drawer-form">
            <input
              type="text"
              class="url-inp"
              placeholder="Paste any YouTube video URL (watch?v=... or youtu.be/...)..."
              [ngModel]="ytUrl()"
              (ngModelChange)="ytUrl.set($event)"
              [disabled]="yt.status().active"
            />
            <select
              class="cat-sel"
              [ngModel]="ytCategory()"
              (ngModelChange)="ytCategory.set($event)"
              [disabled]="yt.status().active"
              title="Choose Singles Category"
            >
              @for (c of singles.orderedCategoryNames(); track c) {
                <option [value]="c">{{ singles.getIcon(c) }} {{ c }}</option>
              }
            </select>
            @if (yt.status().active) {
              <button class="act-btn danger" (click)="yt.cancel()">✕ Cancel</button>
            } @else {
              <button class="act-btn primary" (click)="downloadSingle()">⬇ Download</button>
            }
          </div>

          @if (yt.status().active || yt.status().summary) {
            <div class="dl-status" [class.done]="!yt.status().active && yt.status().doneOk">
              <div class="dl-row">
                <strong>{{ yt.status().playlistName }}</strong>
                <span>{{ yt.status().speedLabel }} {{ yt.status().etaLabel ? '· ETA ' + yt.status().etaLabel : '' }}</span>
              </div>
              @if (yt.status().active) {
                <div class="dl-bar"><div class="dl-fill" [style.width.%]="yt.status().percent"></div></div>
              }
              <div class="dl-line">{{ yt.status().line }}</div>
            </div>
          }
        </section>
      }

      <!-- New Category Drawer -->
      @if (activePanel() === 'new-cat') {
        <section class="action-drawer">
          <div class="drawer-head">
            <strong>✨ Create New Singles Category</strong>
            <span class="drawer-hint">Creates matching folders in <code>courses/Singles/</code> &amp; <code>transcripts/Singles/</code>.</span>
          </div>
          <div class="drawer-form">
            <div class="emoji-strip">
              @for (em of emojiChoices; track em) {
                <button
                  type="button"
                  class="emoji-btn"
                  [class.active]="newCatIcon() === em"
                  (click)="newCatIcon.set(em)"
                >
                  {{ em }}
                </button>
              }
            </div>
            <input
              type="text"
              class="url-inp"
              placeholder="Category name (e.g. Interviews, TED Talks, Podcasts, Daily Clips)..."
              [ngModel]="newCatName()"
              (ngModelChange)="newCatName.set($event)"
              (keydown.enter)="createCategory()"
            />
            <button class="act-btn primary" (click)="createCategory()">+ Create</button>
          </div>
        </section>
      }

      <!-- Categories Grid Header -->
      <div class="grid-head">
        <h3>📂 Categories ({{ categoryCards().length }})</h3>
        <span class="grid-hint">Pin 📌 or reorder ◀ ▶ categories to customize your layout</span>
      </div>

      <!-- Categories Cards Grid (Same clean look as Courses!) -->
      <div class="cat-grid">
        @for (cat of categoryCards(); track cat.name; let i = $index; let last = $last) {
          <div class="cat-card" [class.pinned]="cat.pinned" (click)="openCategory(cat)">
            <div class="cc-top">
              <span class="cc-badge">
                {{ cat.icon }} {{ cat.pinned ? '📌 Pinned' : 'Category' }}
              </span>

              <div class="cc-tools" (click)="$event.stopPropagation()">
                @if (cat.lessonCount > 0) {
                  <button
                    class="move-card-btn"
                    [class.on]="managingCat() === cat.name"
                    (click)="openManageCategory(cat.name)"
                    title="Manage &amp; Move videos to another category"
                  >
                    <span class="mc-ico">⇄</span>
                    <span>Move</span>
                  </button>
                }
                <button
                  class="tool-btn"
                  [class.on]="cat.pinned"
                  (click)="singles.togglePin(cat.name)"
                  title="Pin / Unpin category"
                >📌</button>
                <button
                  class="tool-btn"
                  [disabled]="i === 0"
                  (click)="singles.moveCategory(cat.name, -1)"
                  title="Move earlier"
                >◀</button>
                <button
                  class="tool-btn"
                  [disabled]="last"
                  (click)="singles.moveCategory(cat.name, 1)"
                  title="Move later"
                >▶</button>
                <button
                  class="tool-btn"
                  (click)="startRename(cat.name)"
                  title="Rename category"
                >✏️</button>
                <button
                  class="tool-btn"
                  (click)="singles.importLocalFiles(cat.name)"
                  title="Import local video/audio into this category"
                >📂+</button>
              </div>
            </div>

            @if (renamingCat() === cat.name) {
              <div class="rename-row" (click)="$event.stopPropagation()">
                <input
                  type="text"
                  [ngModel]="renameDraft()"
                  (ngModelChange)="renameDraft.set($event)"
                  (keydown.enter)="confirmRename(cat.name)"
                  (keydown.escape)="renamingCat.set(null)"
                />
                <button class="tool-btn on" (click)="confirmRename(cat.name)">✓</button>
                <button class="tool-btn" (click)="renamingCat.set(null)">✕</button>
              </div>
            } @else {
              <strong class="cc-title">{{ cat.name }}</strong>
            }

            <div class="cc-meta">
              <span>{{ cat.lessonCount }} {{ cat.lessonCount === 1 ? 'video' : 'videos' }}</span>
              <span>•</span>
              <span>✓ {{ cat.completedCount }} done</span>
              <span class="cc-pct">{{ cat.percent }}%</span>
            </div>

            <div class="cc-bar">
              <div class="cc-fill" [style.width.%]="cat.percent"></div>
            </div>
          </div>
        }
      </div>

      <!-- Manage & Move Videos Panel (Single OR Bulk Move between Categories) -->
      @if (managingCat(); as mCat) {
        <section class="manage-drawer">
          <div class="md-head">
            <div>
              <strong>⇄ Manage &amp; Move Videos in "{{ mCat }}"</strong>
              <span class="md-sub">Select one or more videos to move (along with their transcripts) to another category.</span>
            </div>
            <button class="act-btn" (click)="closeManage()">✕ Close</button>
          </div>

          @if (otherCategoriesForManage().length === 0) {
            <div class="md-empty">
              Create another category first (click <strong>+ New Category</strong> above) so you can move videos into it.
            </div>
          } @else if (managedLectures().length === 0) {
            <div class="md-empty">
              No videos left in "{{ mCat }}".
            </div>
          } @else {
            <div class="md-bulk-bar">
              <label class="sel-all-lbl">
                <input
                  type="checkbox"
                  [checked]="allManagedSelected()"
                  (change)="toggleSelectAllManaged($any($event.target).checked)"
                />
                <span>Select All ({{ selectedIds().size }} / {{ managedLectures().length }})</span>
              </label>

              <div class="md-bulk-actions">
                <select
                  class="cat-sel"
                  [ngModel]="bulkTargetCat()"
                  (ngModelChange)="bulkTargetCat.set($event)"
                  title="Destination category"
                >
                  @for (c of otherCategoriesForManage(); track c) {
                    <option [value]="c">{{ singles.getIcon(c) }} {{ c }}</option>
                  }
                </select>
                <button
                  class="act-btn primary"
                  [disabled]="selectedIds().size === 0"
                  (click)="moveSelectedVideos()"
                >
                  ⇄ Move Selected ({{ selectedIds().size }})
                </button>
              </div>
            </div>

            <div class="md-list">
              @for (lec of managedLectures(); track lec.id) {
                <div class="md-row" [class.checked]="selectedIds().has(lec.id)">
                  <label class="md-row-left">
                    <input
                      type="checkbox"
                      [checked]="selectedIds().has(lec.id)"
                      (change)="toggleSelectOne(lec.id, $any($event.target).checked)"
                    />
                    <span class="md-ico">{{ lec.type === 'audio' ? '🎧' : '🎬' }}</span>
                    <span class="md-title">{{ lec.title }}</span>
                  </label>

                  <div class="md-row-actions">
                    <select
                      class="md-quick-sel"
                      [value]="''"
                      (change)="moveSingleFromPanel(lec, $any($event.target).value); $any($event.target).value = ''"
                    >
                      <option value="" disabled>⇄ Move to...</option>
                      @for (c of otherCategoriesForManage(); track c) {
                        <option [value]="c">{{ singles.getIcon(c) }} {{ c }}</option>
                      }
                    </select>
                    <button
                      class="tool-btn del-btn"
                      (click)="deleteFromPanel(lec)"
                      title="Delete video"
                    >🗑️</button>
                  </div>
                </div>
              }
            </div>
          }
        </section>
      }
    </div>
  `,
  styles: [`
    .singles-page {
      max-width: 1180px;
      margin: 0 auto;
      padding: 1.4rem 1.5rem 3rem;
      display: flex;
      flex-direction: column;
      gap: 1.2rem;
    }

    .sp-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
    }

    .sp-title-group {
      display: flex;
      align-items: center;
      gap: 0.9rem;

      h2 { margin: 0; font-size: 1.35rem; }
      .sp-sub { margin: 0.2rem 0 0; font-size: 0.82rem; color: var(--text-secondary); }
    }

    .back-btn {
      padding: 0.45rem 0.8rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      &:hover { border-color: var(--accent-cyan); }
    }

    .sp-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
    }

    .act-btn {
      padding: 0.46rem 0.88rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;
      &:hover { border-color: var(--accent-indigo); }
      &.primary {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
      }
      &.danger {
        border-color: rgba(239, 68, 68, 0.5);
        color: #f87171;
      }
    }

    .action-drawer {
      padding: 1rem 1.15rem;
      border-radius: 14px;
      background: var(--bg-elevated);
      border: 1px solid rgba(99, 102, 241, 0.4);
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .drawer-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.88rem;
      .drawer-hint { font-size: 0.75rem; color: var(--text-muted); }
      code { font-family: var(--font-mono); color: var(--accent-cyan); }
    }

    .drawer-form {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;
      align-items: center;
    }

    .url-inp {
      flex: 1 1 280px;
      padding: 0.52rem 0.75rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.82rem;
      outline: none;
      &:focus { border-color: var(--accent-cyan); }
    }

    .cat-sel {
      padding: 0.52rem 0.75rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 700;
      outline: none;
    }

    .emoji-strip {
      display: flex;
      gap: 0.25rem;
    }

    .emoji-btn {
      width: 34px;
      height: 34px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      cursor: pointer;
      font-size: 0.95rem;
      &.active {
        border-color: var(--accent-cyan);
        background: rgba(34, 211, 238, 0.16);
      }
    }

    .dl-status {
      padding: 0.65rem 0.8rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      &.done { border-color: rgba(16, 185, 129, 0.5); }
      .dl-row { display: flex; justify-content: space-between; font-size: 0.78rem; }
      .dl-bar { height: 6px; border-radius: 999px; background: var(--bg-hover); overflow: hidden; }
      .dl-fill { height: 100%; background: linear-gradient(90deg, var(--accent-indigo), var(--accent-cyan)); transition: width 0.2s; }
      .dl-line { font-size: 0.74rem; color: var(--text-muted); }
    }

    .grid-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      h3 { margin: 0; font-size: 1.08rem; }
      .grid-hint { font-size: 0.76rem; color: var(--text-muted); }
    }

    .cat-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(290px, 1fr));
      gap: 0.9rem;
    }

    .cat-card {
      display: flex;
      flex-direction: column;
      gap: 0.58rem;
      padding: 1.05rem 1.1rem;
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      cursor: pointer;
      transition: all 0.16s ease;

      &:hover {
        border-color: var(--accent-cyan);
        transform: translateY(-2px);
      }

      &.pinned {
        border-color: rgba(34, 211, 238, 0.48);
        background: linear-gradient(155deg, rgba(99, 102, 241, 0.1), var(--bg-elevated));
      }
    }

    .cc-top {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
    }

    .cc-badge {
      font-size: 0.68rem;
      font-weight: 800;
      padding: 0.16rem 0.52rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.18);
      color: var(--accent-cyan);
    }

    .cc-tools {
      display: flex;
      gap: 0.2rem;
    }

    .tool-btn {
      padding: 0.18rem 0.36rem;
      border-radius: 6px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.68rem;
      cursor: pointer;
      &:hover:not(:disabled) {
        border-color: var(--accent-cyan);
        color: var(--text-primary);
      }
      &.on {
        border-color: var(--accent-cyan);
        color: var(--accent-cyan);
      }
      &:disabled { opacity: 0.35; cursor: not-allowed; }
      &.del-btn:hover { border-color: rgba(239, 68, 68, 0.6); color: #f87171; background: rgba(239, 68, 68, 0.12); }
    }

    .move-card-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.18rem 0.54rem;
      border-radius: 999px;
      border: 1px solid rgba(34, 211, 238, 0.45);
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.18), rgba(34, 211, 238, 0.15));
      color: var(--accent-cyan);
      font-size: 0.68rem;
      font-weight: 800;
      cursor: pointer;
      transition: transform 0.2s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.2s ease, background 0.2s ease;

      .mc-ico {
        display: inline-block;
        transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
      }

      &:hover, &.on {
        transform: translateY(-1px) scale(1.03);
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
        box-shadow: 0 5px 15px rgba(34, 211, 238, 0.34);

        .mc-ico {
          transform: translateX(2px) rotate(180deg);
        }
      }
    }

    .md-row-actions {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-shrink: 0;
    }

    .rename-row {
      display: flex;
      gap: 0.3rem;
      input {
        flex: 1;
        padding: 0.3rem 0.5rem;
        border-radius: 7px;
        border: 1px solid var(--accent-cyan);
        background: var(--bg-surface);
        color: var(--text-primary);
        font-size: 0.88rem;
        font-weight: 700;
        outline: none;
      }
    }

    .cc-title { font-size: 1.05rem; line-height: 1.3; }

    .cc-meta {
      display: flex;
      align-items: center;
      gap: 0.42rem;
      font-size: 0.76rem;
      color: var(--text-muted);
      .cc-pct { margin-left: auto; font-weight: 800; color: var(--text-secondary); }
    }

    .cc-bar {
      height: 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.16);
      overflow: hidden;
    }

    .cc-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--accent-indigo), var(--accent-cyan));
    }

    .manage-drawer {
      padding: 1.1rem 1.2rem;
      border-radius: 14px;
      background: var(--bg-elevated);
      border: 1px solid rgba(34, 211, 238, 0.45);
      display: flex;
      flex-direction: column;
      gap: 0.75rem;
      animation: drawerSlideIn 0.22s cubic-bezier(0.22, 1, 0.36, 1);
    }

    @keyframes drawerSlideIn {
      from { opacity: 0; transform: translateY(10px) scale(0.985); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .md-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      strong { display: block; font-size: 0.96rem; }
      .md-sub { font-size: 0.76rem; color: var(--text-muted); }
    }

    .md-empty {
      padding: 0.9rem;
      border-radius: 10px;
      border: 1px dashed var(--border);
      font-size: 0.82rem;
      color: var(--text-muted);
      text-align: center;
    }

    .md-bulk-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.6rem 0.75rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
    }

    .sel-all-lbl {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;
    }

    .md-bulk-actions {
      display: flex;
      align-items: center;
      gap: 0.45rem;
    }

    .md-list {
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
      max-height: 360px;
      overflow-y: auto;
    }

    .md-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.55rem 0.75rem;
      border-radius: 9px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      &.checked { border-color: var(--accent-cyan); background: rgba(34, 211, 238, 0.08); }
    }

    .md-row-left {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      min-width: 0;
      cursor: pointer;
      flex: 1;
    }

    .md-ico { font-size: 0.86rem; flex-shrink: 0; }
    .md-title {
      font-size: 0.82rem;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .md-quick-sel {
      padding: 0.3rem 0.55rem;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.74rem;
      font-weight: 700;
      outline: none;
      cursor: pointer;
      &:hover { border-color: var(--accent-cyan); }
    }
  `],
})
export class SinglesViewComponent implements OnInit {
  readonly state = inject(CourseStateService);
  readonly singles = inject(SinglesService);
  readonly yt = inject(YouTubeDownloadService);

  readonly activePanel = signal<'none' | 'download' | 'new-cat'>('none');
  readonly ytUrl = signal<string>('');
  readonly ytCategory = signal<string>('General');
  readonly selectedImportCat = signal<string>('General');

  readonly newCatName = signal<string>('');
  readonly newCatIcon = signal<string>('🎙️');
  readonly emojiChoices = ['🎬', '🎙️', '🗣️', '📰', '🎞️', '💡', '🌍', '🎧'];

  readonly renamingCat = signal<string | null>(null);
  readonly renameDraft = signal<string>('');

  readonly managingCat = signal<string | null>(null);
  readonly selectedIds = signal<Set<string>>(new Set());
  readonly bulkTargetCat = signal<string>('');

  readonly managedLectures = computed<Lecture[]>(() => {
    const cat = this.managingCat();
    if (!cat) return [];
    const mod = this.singles.singlesModules().find((m) => m.title.toLowerCase() === cat.toLowerCase());
    if (!mod) return [];
    return this.singles.sortLecturesForCategory(cat, mod.lectures);
  });

  readonly otherCategoriesForManage = computed<string[]>(() => {
    const cur = (this.managingCat() || '').toLowerCase();
    return this.singles.orderedCategoryNames().filter((c) => c.toLowerCase() !== cur);
  });

  readonly allManagedSelected = computed<boolean>(() => {
    const list = this.managedLectures();
    return list.length > 0 && list.every((l) => this.selectedIds().has(l.id));
  });

  readonly categoryCards = computed<SinglesCategoryVm[]>(() => {
    const orderedNames = this.singles.orderedCategoryNames();
    const mods = this.singles.singlesModules();
    const progress = this.state.progressMap();

    return orderedNames.map((name) => {
      const mod = mods.find((m) => m.title.toLowerCase() === name.toLowerCase()) ?? null;
      const lessons = mod?.lectures ?? [];
      const done = lessons.filter((l) => progress[l.id]?.completed).length;
      const pct = lessons.length ? Math.round((done / lessons.length) * 100) : 0;

      return {
        name,
        icon: this.singles.getIcon(name),
        pinned: this.singles.isPinned(name),
        lessonCount: lessons.length,
        completedCount: done,
        percent: pct,
        module: mod,
      };
    });
  });

  ngOnInit(): void {
    void this.singles.refreshDiskCategories();
  }

  togglePanel(panel: 'download' | 'new-cat'): void {
    this.activePanel.set(this.activePanel() === panel ? 'none' : panel);
  }

  async downloadSingle(): Promise<void> {
    const ok = await this.yt.startSingle(this.ytUrl(), this.ytCategory());
    if (ok) {
      this.ytUrl.set('');
    }
  }

  async createCategory(): Promise<void> {
    const created = await this.singles.createCategory(this.newCatName(), this.newCatIcon());
    if (created) {
      this.ytCategory.set(created);
      this.selectedImportCat.set(created);
      this.newCatName.set('');
      this.activePanel.set('none');
    }
  }

  startRename(name: string): void {
    this.renamingCat.set(name);
    this.renameDraft.set(name);
  }

  async confirmRename(oldName: string): Promise<void> {
    const next = this.renameDraft().trim();
    this.renamingCat.set(null);
    if (next && next !== oldName) {
      await this.singles.renameCategory(oldName, next);
    }
  }

  openManageCategory(catName: string): void {
    if (this.managingCat() === catName) {
      this.closeManage();
      return;
    }
    this.managingCat.set(catName);
    this.selectedIds.set(new Set());
    const others = this.singles.orderedCategoryNames().filter((c) => c.toLowerCase() !== catName.toLowerCase());
    this.bulkTargetCat.set(others[0] ?? '');
  }

  closeManage(): void {
    this.managingCat.set(null);
    this.selectedIds.set(new Set());
  }

  toggleSelectOne(id: string, checked: boolean): void {
    const next = new Set(this.selectedIds());
    if (checked) next.add(id);
    else next.delete(id);
    this.selectedIds.set(next);
  }

  toggleSelectAllManaged(checked: boolean): void {
    if (!checked) {
      this.selectedIds.set(new Set());
      return;
    }
    this.selectedIds.set(new Set(this.managedLectures().map((l) => l.id)));
  }

  async moveSingleFromPanel(lec: Lecture, targetCat: string): Promise<void> {
    if (!targetCat) return;
    await this.singles.moveVideoToCategory(lec, targetCat);
    const next = new Set(this.selectedIds());
    next.delete(lec.id);
    this.selectedIds.set(next);
  }

  async deleteFromPanel(lec: Lecture): Promise<void> {
    if (!confirm(`Delete "${lec.title}" from this category?`)) return;
    await this.singles.deleteSingleVideo(lec);
    const next = new Set(this.selectedIds());
    next.delete(lec.id);
    this.selectedIds.set(next);
  }

  async moveSelectedVideos(): Promise<void> {
    const target = this.bulkTargetCat();
    const ids = this.selectedIds();
    if (!target || ids.size === 0) return;
    const toMove = this.managedLectures().filter((l) => ids.has(l.id));
    await this.singles.moveVideosToCategory(toMove, target);
    this.selectedIds.set(new Set());
  }

  openCategory(cat: SinglesCategoryVm): void {
    if (!cat.module || cat.module.lectures.length === 0) {
      this.ytCategory.set(cat.name);
      this.selectedImportCat.set(cat.name);
      this.activePanel.set('download');
      this.state.showToast(`"${cat.name}" is empty — download a YouTube video or import a file!`);
      return;
    }

    this.state.selectedCourseId.set(cat.module.courseId || 'course_singles');
    this.state.selectedSinglesCategory.set(cat.name);

    const sorted = this.singles.sortLecturesForCategory(cat.name, cat.module.lectures);
    const map = this.state.progressMap();
    const target = sorted.find((l) => !map[l.id]?.completed) ?? sorted[0];
    if (target) {
      this.state.selectLecture(target.id);
    } else {
      this.state.activeView.set('player');
    }
  }
}
