import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CourseStateService } from '../../services/course-state.service';
import { ComponentsService } from '../../services/components.service';
import { GeminiAiService } from '../../services/gemini-ai.service';
import { SinglesService } from '../../services/singles.service';
import { YouTubeDownloadService } from '../../services/youtube-download.service';

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="settings-page">
      <div class="sp-head">
        <h2>⚙️ Settings</h2>
        <p>Configure AI, download YouTube playlists, link local course folders, and manage backups.</p>
      </div>

      <!-- 1. AI Engine -->
      <section class="sp-card">
        <div class="card-row">
          <div>
            <h3>🚀 AI Coach Engine</h3>
            <p>
              @if (ai.config().provider === 'agy') {
                <strong>Antigravity CLI (agy)</strong> · Model: <code>{{ ai.config().model }}</code> (Google AI Pro)
              } @else {
                <strong>Gemini REST API Key</strong> · Model: <code>{{ ai.config().model }}</code>
              }
            </p>
          </div>
          <button class="s-btn primary" (click)="ai.modalOpen.set(true)">
            Configure AI
          </button>
        </div>
      </section>

      <!-- 1b. Built-in & On-Demand Components -->
      <section class="sp-card">
        <div class="card-row">
          <div>
            <h3>🧩 Components &amp; Offline Engines</h3>
            <p class="card-sub">Core tools are built right into English Maestro. Whisper &amp; Antigravity CLI download on-demand when needed.</p>
          </div>
          <button class="s-btn" (click)="comp.refreshStatus(); comp.checkAgyStatus()">🔄 Check</button>
        </div>

        <div class="comp-grid">
          <div class="comp-pill ok">✅ .NET 9 &amp; WebView2 (Built-in)</div>
          <div class="comp-pill" [class.ok]="comp.status().ytDlpReady">
            {{ comp.status().ytDlpReady ? '✅' : '⚠️' }} yt-dlp
          </div>
          <div class="comp-pill" [class.ok]="comp.status().ffmpegReady">
            {{ comp.status().ffmpegReady ? '✅' : '⚠️' }} FFmpeg
          </div>
          <div class="comp-pill" [class.ok]="comp.status().ttsUsReady && comp.status().ttsUkReady">
            {{ (comp.status().ttsUsReady && comp.status().ttsUkReady) ? '✅' : '⚠️' }} Piper Neural TTS (US / UK)
          </div>
        </div>

        <div class="comp-rows">
          <div class="comp-row">
            <div>
              <strong>⚡ Whisper Offline Model (<code>large-v3-turbo-q5_0</code>)</strong>
              <span class="comp-sub">~547 MB · Generates synced captions &amp; timestamps locally on GPU/CPU</span>
            </div>
            @if (comp.status().whisperReady) {
              <span class="comp-status ok">✅ Ready</span>
            } @else {
              <button class="s-btn primary" (click)="comp.modalKind.set('whisper')">
                {{ comp.whisperDownload().active ? ('⬇ ' + comp.whisperDownload().percent + '%') : '⬇ Download (~547 MB)' }}
              </button>
            }
          </div>

          <div class="comp-row">
            <div>
              <strong>✨ Antigravity CLI (<code>agy</code>)</strong>
              <span class="comp-sub">Google AI Pro / Free Google sign-in for AI Coach (or use a Gemini API Key)</span>
            </div>
            @if (comp.agyStatus() === 'ready') {
              <span class="comp-status ok">✅ Signed In</span>
            } @else if (comp.agyStatus() === 'checking') {
              <span class="comp-status">⏳ Checking...</span>
            } @else {
              <button class="s-btn primary" (click)="comp.modalKind.set('agy')">
                {{ comp.status().agyInstalled ? '🔑 Sign In with Google' : '⬇ Setup agy' }}
              </button>
            }
          </div>
        </div>
      </section>

      <!-- 2. YouTube Downloader (Full Playlist OR Single Video into Singles Category) -->
      <section class="sp-card">
        <div class="card-row">
          <div>
            <h3>📺 YouTube Downloader</h3>
            <p class="card-sub">
              Downloads videos + synced English <code>.vtt</code> transcripts automatically (auto-detects Single Video vs Playlist).
            </p>
          </div>
          <div class="yt-mode-toggle">
            <button
              class="mode-btn"
              [class.active]="ytMode() === 'playlist'"
              (click)="ytMode.set('playlist')"
              [disabled]="yt.status().active"
            >📋 Full Playlist</button>
            <button
              class="mode-btn"
              [class.active]="ytMode() === 'single'"
              (click)="ytMode.set('single')"
              [disabled]="yt.status().active"
            >🎬 Single Video (Singles)</button>
          </div>
        </div>
        <div class="yt-form">
          <input
            type="text"
            placeholder="Paste YouTube Playlist or Single Video URL..."
            [ngModel]="ytUrl()"
            (ngModelChange)="onYtUrlChanged($event)"
            [disabled]="yt.status().active"
          />
          @if (ytMode() === 'single') {
            <select
              class="yt-name yt-cat-select"
              [ngModel]="ytSingleCat()"
              (ngModelChange)="ytSingleCat.set($event)"
              [disabled]="yt.status().active"
              title="Singles Category"
            >
              @for (c of singles.orderedCategoryNames(); track c) {
                <option [value]="c">{{ singles.getIcon(c) }} Singles / {{ c }}</option>
              }
            </select>
          } @else {
            <input
              type="text"
              class="yt-name"
              placeholder="Course / Playlist Name (e.g. A2 Listening)"
              [ngModel]="ytName()"
              (ngModelChange)="ytName.set($event)"
              [disabled]="yt.status().active"
            />
          }
          @if (yt.status().active) {
            <button class="s-btn danger" (click)="yt.cancel()">✕ Cancel</button>
          } @else {
            <button class="s-btn primary" (click)="startDownload()">⬇ Download</button>
          }
        </div>

        @if (yt.status().active || yt.status().summary) {
          <div class="yt-progress-card" [class.done]="!yt.status().active && yt.status().doneOk">
            <div class="yt-meta-row">
              <strong>{{ yt.status().playlistName }}</strong>
              <div class="yt-chips">
                <span class="yt-chip">
                  🎬 Videos: {{ yt.status().videosDone }}{{ yt.status().videosTotal > 0 ? ' / ' + yt.status().videosTotal : '' }}
                </span>
                <span class="yt-chip">
                  📜 Transcripts: {{ yt.status().transcriptsDone }}{{ yt.status().videosTotal > 0 ? ' / ' + yt.status().videosTotal : '' }}
                </span>
                @if (yt.status().sizeLabel) {
                  <span class="yt-chip">📦 {{ yt.status().sizeLabel }}</span>
                }
                @if (yt.status().speedLabel) {
                  <span class="yt-chip">⚡ {{ yt.status().speedLabel }}</span>
                }
                @if (yt.status().etaLabel) {
                  <span class="yt-chip">⏱ {{ yt.status().etaLabel }}</span>
                }
              </div>
            </div>

            @if (yt.status().active) {
              <div class="yt-bar">
                <div class="yt-fill" [style.width.%]="yt.status().percent"></div>
              </div>
            }

            <div class="yt-line">{{ yt.status().line }}</div>
          </div>
        }
      </section>

      <!-- 3. Import Course Folders (Copies into Workspace) -->
      <section class="sp-card">
        <div class="card-row">
          <div>
            <h3>📁 Import Course Folders</h3>
            <p class="card-sub">Select any folder of videos, MP3s, or transcripts — media copies cleanly into <code>courses/</code> and transcripts into <code>transcripts/</code>.</p>
          </div>
          <div class="btn-wrap">
            <button class="s-btn primary" (click)="state.addLinkedCourseFolder()">+ Import Course Folder</button>
            <button class="s-btn" (click)="state.rescanWorkspace()">🔄 Rescan</button>
          </div>
        </div>

        @if (state.linkedFolders().length > 0) {
          <div class="linked-list">
            @for (f of state.linkedFolders(); track f.key) {
              <div class="linked-row">
                <div class="linked-info">
                  <strong>📂 {{ f.name }}</strong>
                  <span>{{ f.path }}</span>
                </div>
                <button class="s-btn danger" (click)="state.removeLinkedCourseFolder(f.key)">Remove</button>
              </div>
            }
          </div>
        }
      </section>

      <!-- 4. Library & Resources Location (Switch OR Move across Drives/Folders) -->
      <section class="sp-card">
        <div class="card-row">
          <div>
            <h3>🗂️ Library &amp; Resources Location</h3>
            <p class="card-sub">
              Where your <code>courses/</code>, <code>transcripts/</code>, and <code>UserData/</code> are stored (separate from the app installation).
            </p>
            @if (state.workspaceRoot()) {
              <div class="ws-path-pill">
                <span>📁</span>
                <code>{{ state.workspaceRoot() }}</code>
              </div>
            }
          </div>
          <div class="btn-wrap">
            <button class="s-btn" (click)="openWorkspaceFolder()" [disabled]="moveState().active">📂 Open</button>
            <button class="s-btn" (click)="switchWorkspaceFolder()" [disabled]="moveState().active">🔄 Switch Folder</button>
            <button class="s-btn primary" (click)="moveWorkspaceFolder()" [disabled]="moveState().active">🚚 Move Library</button>
          </div>
        </div>

        <label class="move-opt-lbl">
          <input
            type="checkbox"
            [ngModel]="deleteOldAfterMove()"
            (ngModelChange)="deleteOldAfterMove.set($event)"
            [disabled]="moveState().active"
          />
          <span>Remove old copy from previous folder after verifying every file moved safely</span>
        </label>

        @if (moveState().active || moveState().message) {
          <div class="yt-progress-card" [class.done]="!moveState().active && moveState().ok">
            <div class="yt-meta-row">
              <strong>{{ moveState().active ? '🚚 Moving Library...' : (moveState().ok ? '✅ Move Complete' : '❌ Move Failed') }}</strong>
              @if (moveState().total > 0) {
                <span class="yt-chip">{{ moveState().done }} / {{ moveState().total }} files ({{ moveState().percent }}%)</span>
              }
            </div>
            @if (moveState().active) {
              <div class="yt-bar">
                <div class="yt-fill" [style.width.%]="moveState().percent"></div>
              </div>
            }
            <div class="yt-line">{{ moveState().message }}</div>
          </div>
        }
      </section>

      <!-- 5. Daily Goals -->
      <section class="sp-card">
        <h3>🎯 Daily Goals</h3>
        <div class="goals-row">
          <div class="goal-ctl">
            <span>🎧 Daily Listening</span>
            <div class="adj-group">
              <button class="adj-btn" (click)="adjustListening(-5)">−</button>
              <strong>{{ state.listeningStats().dailyListeningGoalMin }} min</strong>
              <button class="adj-btn" (click)="adjustListening(5)">+</button>
            </div>
          </div>
          <div class="goal-ctl">
            <span>📖 Daily New Words</span>
            <div class="adj-group">
              <button class="adj-btn" (click)="adjustWords(-2)">−</button>
              <strong>{{ state.listeningStats().dailyWordsGoal }} words</strong>
              <button class="adj-btn" (click)="adjustWords(2)">+</button>
            </div>
          </div>
        </div>
      </section>

      <!-- 5. Clean Backup & Data (3 buttons only) -->
      <section class="sp-card">
        <div class="card-row">
          <div>
            <h3>💾 Backup &amp; Data</h3>
            <p class="card-sub">Export or restore all your progress, vocabulary, notes, and AI guides in one file.</p>
          </div>
          <div class="btn-wrap">
            <button class="s-btn primary" (click)="state.exportWorkspaceJson()">💾 Export Backup</button>
            <button class="s-btn" (click)="backupInput.click()">📥 Restore Backup</button>
            <button class="s-btn" (click)="state.openUserDataFolder()">📂 Open Data Folder</button>
            <input #backupInput type="file" accept=".json,application/json" hidden (change)="onImportFull($event)" />
          </div>
        </div>
      </section>
    </div>
  `,
  styles: [`
    .settings-page {
      max-width: 900px;
      margin: 0 auto;
      padding: 1.5rem 1.4rem 3.5rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .sp-head {
      h2 { margin: 0; font-size: 1.35rem; }
      p { margin: 0.25rem 0 0; font-size: 0.85rem; color: var(--text-muted); }
    }

    .sp-card {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 14px;
      padding: 1.05rem 1.2rem;
      display: flex;
      flex-direction: column;
      gap: 0.7rem;

      h3 { margin: 0; font-size: 0.96rem; }
      p { margin: 0.2rem 0 0; font-size: 0.82rem; color: var(--text-secondary); }
      code {
        padding: 0.08rem 0.35rem;
        border-radius: 5px;
        background: var(--bg-surface);
        font-family: 'JetBrains Mono', monospace;
        font-size: 0.76rem;
      }
    }

    .card-sub { color: var(--text-muted) !important; margin: 0 !important; }

    .card-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.8rem;
    }

    .yt-form {
      display: flex;
      flex-wrap: wrap;
      gap: 0.5rem;

      input {
        flex: 2;
        min-width: 240px;
        padding: 0.52rem 0.75rem;
        border-radius: 9px;
        border: 1px solid var(--border);
        background: var(--bg-surface);
        color: var(--text-primary);
        font-size: 0.83rem;
        outline: none;
        &:focus { border-color: var(--accent-indigo); }
      }

      .yt-name { flex: 1; min-width: 190px; }
    }

    .yt-progress-card {
      padding: 0.75rem 0.9rem;
      border-radius: 11px;
      background: var(--bg-surface);
      border: 1px solid rgba(34, 211, 238, 0.35);
      display: flex;
      flex-direction: column;
      gap: 0.5rem;

      &.done { border-color: rgba(16, 185, 129, 0.45); }
    }

    .yt-meta-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.82rem;
    }

    .yt-chips { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    .yt-chip {
      padding: 0.16rem 0.5rem;
      border-radius: 999px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      font-size: 0.72rem;
      font-weight: 700;
      color: var(--accent-cyan);
    }

    .yt-bar {
      height: 6px;
      border-radius: 999px;
      background: rgba(148, 163, 184, 0.18);
      overflow: hidden;
    }

    .yt-fill {
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--accent-indigo), var(--accent-cyan));
      transition: width 0.2s ease;
    }

    .yt-line {
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem;
      color: var(--text-muted);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .linked-list {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }

    .linked-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
      padding: 0.55rem 0.75rem;
      border-radius: 9px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
    }

    .linked-info {
      display: flex;
      flex-direction: column;
      min-width: 0;
      strong { font-size: 0.84rem; }
      span {
        font-size: 0.72rem;
        color: var(--text-muted);
        font-family: 'JetBrains Mono', monospace;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
    }

    .goals-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(250px, 1fr));
      gap: 0.75rem;
    }

    .goal-ctl {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.68rem 0.9rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      font-size: 0.84rem;
    }

    .adj-group { display: inline-flex; align-items: center; gap: 0.45rem; }

    .adj-btn {
      width: 26px;
      height: 26px;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-weight: 800;
      cursor: pointer;
      &:hover { border-color: var(--accent-indigo); }
    }

    .btn-wrap { display: flex; flex-wrap: wrap; gap: 0.45rem; }

    .yt-mode-toggle {
      display: inline-flex;
      gap: 0.25rem;
      padding: 0.2rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
    }

    .mode-btn {
      padding: 0.34rem 0.68rem;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
      &.active {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        color: #fff;
      }
    }

    .yt-cat-select {
      padding: 0.5rem 0.7rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 700;
      outline: none;
    }

    .ws-path-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      margin-top: 0.45rem;
      padding: 0.3rem 0.6rem;
      border-radius: 8px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      font-size: 0.76rem;
      code { font-family: var(--font-mono); color: var(--accent-cyan); word-break: break-all; }
    }

    .move-opt-lbl {
      display: inline-flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.76rem;
      color: var(--text-secondary);
      cursor: pointer;
    }

    .comp-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 0.45rem;
    }

    .comp-pill {
      padding: 0.28rem 0.65rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      font-size: 0.74rem;
      font-weight: 700;
      color: var(--text-secondary);
      &.ok {
        border-color: rgba(16, 185, 129, 0.4);
        background: rgba(16, 185, 129, 0.1);
        color: #34d399;
      }
    }

    .comp-rows {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .comp-row {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
      padding: 0.68rem 0.85rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      strong { display: block; font-size: 0.84rem; }
      code { font-family: var(--font-mono); color: var(--accent-cyan); }
      .comp-sub { font-size: 0.74rem; color: var(--text-muted); }
    }

    .comp-status {
      font-size: 0.76rem;
      font-weight: 800;
      color: var(--text-muted);
      &.ok { color: #34d399; }
    }

    .s-btn {
      padding: 0.44rem 0.82rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;

      &:hover { border-color: var(--accent-indigo); }
      &.primary {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
      }
      &.danger { color: var(--danger); border-color: rgba(239, 68, 68, 0.45); }
    }
  `],
})
export class SettingsComponent implements OnInit {
  readonly state = inject(CourseStateService);
  readonly ai = inject(GeminiAiService);
  readonly yt = inject(YouTubeDownloadService);
  readonly singles = inject(SinglesService);
  readonly comp = inject(ComponentsService);

  readonly ytMode = signal<'playlist' | 'single'>('playlist');
  readonly ytUrl = signal('');
  readonly ytName = signal('');
  readonly ytSingleCat = signal('General');

  readonly deleteOldAfterMove = signal(true);
  readonly moveState = signal<{ active: boolean; done: number; total: number; percent: number; ok: boolean; message: string }>({
    active: false,
    done: 0,
    total: 0,
    percent: 0,
    ok: false,
    message: '',
  });
  private moveListenerRegistered = false;

  ngOnInit(): void {
    void this.state.refreshLinkedFolders();
    void this.singles.refreshDiskCategories();
    this.registerMoveListener();
  }

  private registerMoveListener(): void {
    if (this.moveListenerRegistered) return;
    const wv = (window as unknown as {
      chrome?: { webview?: { addEventListener(t: string, cb: (e: MessageEvent) => void): void } };
    }).chrome?.webview;
    if (!wv) return;
    this.moveListenerRegistered = true;

    wv.addEventListener('message', (event: MessageEvent) => {
      let data: Record<string, unknown> | null = null;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!data) return;

      if (data['type'] === 'workspace_move_progress') {
        this.moveState.set({
          active: true,
          done: Number(data['done']) || 0,
          total: Number(data['total']) || 0,
          percent: Number(data['percent']) || 0,
          ok: false,
          message: `Copying: ${String(data['currentFile'] || '')}`,
        });
      } else if (data['type'] === 'workspace_move_done') {
        const ok = !!data['ok'];
        const newRoot = String(data['newRoot'] || '');
        const msg = String(data['message'] || (ok ? 'Library moved successfully!' : 'Move failed.'));
        this.moveState.set({
          ...this.moveState(),
          active: false,
          ok,
          percent: ok ? 100 : this.moveState().percent,
          message: msg,
        });
        if (ok && newRoot) {
          this.state.workspaceRoot.set(newRoot);
          void this.state.rescanWorkspace();
          void this.singles.refreshDiskCategories();
          this.state.showToast(`🚚 Library moved to ${newRoot}`);
        }
      }
    });
  }

  async openWorkspaceFolder(): Promise<void> {
    const host = this.getDesktopHost();
    await host?.OpenWorkspaceFolder?.();
  }

  async switchWorkspaceFolder(): Promise<void> {
    const host = this.getDesktopHost();
    if (!host?.SwitchWorkspaceFolder) {
      this.state.showToast('Switch Folder works inside English Maestro desktop app.');
      return;
    }
    const raw = await host.SwitchWorkspaceFolder();
    try {
      const res = JSON.parse(raw || '{}') as { ok?: boolean; cancelled?: boolean; workspaceRoot?: string; message?: string };
      if (res.cancelled) return;
      if (res.ok && res.workspaceRoot) {
        this.state.workspaceRoot.set(res.workspaceRoot);
        await this.state.rescanWorkspace();
        await this.singles.refreshDiskCategories();
        this.state.showToast(`📂 Switched Library to ${res.workspaceRoot}`);
      } else if (res.message) {
        this.state.showToast(`❌ ${res.message}`);
      }
    } catch {
      // ignore
    }
  }

  async moveWorkspaceFolder(): Promise<void> {
    const host = this.getDesktopHost();
    if (!host?.StartMoveWorkspaceFolder) {
      this.state.showToast('Move Library works inside English Maestro desktop app.');
      return;
    }
    const res = await host.StartMoveWorkspaceFolder(this.deleteOldAfterMove());
    if (res === 'CANCELLED') return;
    if (res !== 'STARTED') {
      this.moveState.set({
        active: false,
        done: 0,
        total: 0,
        percent: 0,
        ok: false,
        message: res,
      });
      this.state.showToast(`❌ ${res}`);
      return;
    }
    this.moveState.set({
      active: true,
      done: 0,
      total: 0,
      percent: 0,
      ok: false,
      message: 'Preparing files to move...',
    });
  }

  private getDesktopHost(): {
    OpenWorkspaceFolder?(): Promise<string>;
    SwitchWorkspaceFolder?(): Promise<string>;
    StartMoveWorkspaceFolder?(deleteSource: boolean): Promise<string>;
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              hostObjects?: {
                englishHost?: {
                  OpenWorkspaceFolder?(): Promise<string>;
                  SwitchWorkspaceFolder?(): Promise<string>;
                  StartMoveWorkspaceFolder?(deleteSource: boolean): Promise<string>;
                };
              };
            };
          };
        }
      ).chrome?.webview?.hostObjects?.englishHost ?? null
    );
  }

  onYtUrlChanged(val: string): void {
    this.ytUrl.set(val);
    if (val.trim().length > 10) {
      this.ytMode.set(this.yt.detectUrlKind(val));
    }
  }

  adjustListening(delta: number): void {
    const cur = this.state.listeningStats();
    this.state.updateDailyGoals(cur.dailyListeningGoalMin + delta, cur.dailyWordsGoal);
  }

  adjustWords(delta: number): void {
    const cur = this.state.listeningStats();
    this.state.updateDailyGoals(cur.dailyListeningGoalMin, cur.dailyWordsGoal + delta);
  }

  async startDownload(): Promise<void> {
    if (this.ytMode() === 'single') {
      const started = await this.yt.startSingle(this.ytUrl(), this.ytSingleCat());
      if (started) {
        this.ytUrl.set('');
      }
      return;
    }
    const started = await this.yt.start(this.ytUrl(), this.ytName());
    if (started) {
      this.ytUrl.set('');
      this.ytName.set('');
    }
  }

  async onImportFull(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    await this.state.importWorkspaceJson(file);
    input.value = '';
  }
}
