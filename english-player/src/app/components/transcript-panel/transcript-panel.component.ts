import { Component, EventEmitter, OnDestroy, Output, computed, effect, inject, signal } from '@angular/core';
import { marked } from 'marked';
import { CourseStateService } from '../../services/course-state.service';
import { BatchSyncService } from '../../services/batch-sync.service';
import { ComponentsService } from '../../services/components.service';
import { GeminiAiService } from '../../services/gemini-ai.service';
import { PronunciationService } from '../../services/pronunciation.service';
import { TranscriptCue, TranscriptService } from '../../services/transcript.service';
import { VocabularyService } from '../../services/vocabulary.service';

interface DesktopTranscriptHost {
  StartGenerateTranscript(lectureId: string, expectedFilename: string): Promise<string>;
  CancelGenerateTranscript(): Promise<void>;
  GetCachedTranscript(lectureId: string): Promise<string>;
}

@Component({
  selector: 'app-transcript-panel',
  standalone: true,
  template: `
    <div class="transcript-box">
      <div class="tr-topbar">
        <div class="tr-search">
          <span>🔍</span>
          <input
            type="text"
            placeholder="Search spoken words in this video..."
            [value]="query()"
            (input)="query.set($any($event.target).value)"
          />
        </div>

        <div class="tr-actions">
          @if (cues().length > 0) {
            <div class="view-toggle" title="Switch between Timestamped List and Continuous Article">
              <button
                class="vt-btn"
                [class.active]="viewMode() === 'timestamps'"
                (click)="viewMode.set('timestamps')"
              >
                ⏱ Timestamps
              </button>
              <button
                class="vt-btn"
                [class.active]="viewMode() === 'article'"
                (click)="viewMode.set('article')"
              >
                📄 Article
              </button>
            </div>

            <button class="tr-btn" (click)="copyFullTranscript()" title="Copy entire transcript text">
              📋 Copy All
            </button>

            <span class="saved-badge" title="Saved permanently offline — no need to regenerate">
              ✓ Saved Offline
            </span>
          }

          @if (isDesktop() && cues().length === 0) {
            <button
              class="tr-btn ai-btn"
              [disabled]="generating()"
              (click)="generateWithWhisper()"
              title="Generate English transcript offline using Whisper large-v3-turbo"
            >
              {{ isGeneratingThisLecture() ? '⏳ Generating...' : '✨ Generate AI Transcript' }}
            </button>
          }

          <button class="tr-btn primary" (click)="fileInput.click()">
            📄 Import .vtt / .srt
          </button>
          <input #fileInput type="file" accept=".vtt,.srt,.txt" hidden (change)="onImportFile($event)" />

          <button class="tr-btn" (click)="showPaste.set(!showPaste())">
            📋 Paste
          </button>

          @if (cues().length > 0) {
            <div class="more-wrap">
              <button
                class="tr-btn"
                (click)="moreMenuOpen.set(!moreMenuOpen())"
                title="More transcript options"
              >
                ⋯
              </button>
              @if (moreMenuOpen()) {
                <div class="more-menu">
                  @if (isDesktop()) {
                    <button
                      class="more-item"
                      [disabled]="generating()"
                      (click)="moreMenuOpen.set(false); generateWithWhisper(true)"
                    >
                      🔄 Regenerate AI Transcript
                    </button>
                  }
                  <button
                    class="more-item danger"
                    (click)="moreMenuOpen.set(false); clearTranscript()"
                  >
                    🗑 Clear Transcript
                  </button>
                </div>
              }
            </div>
          }
        </div>
      </div>

      @if (isDesktop() && isUnsynced() && !isGeneratingThisLecture() && !batchSync.status().active) {
        <div class="sync-banner">
          <div class="sync-banner-text">
            <strong>⏱ Text only (no exact timestamps yet)</strong>
            <span>Generate synced <code>.vtt</code> timestamps offline with Whisper GPU to enable live highlight, CC overlay, Repeat (R) &amp; Auto-Pause.</span>
          </div>
          <div class="sync-banner-actions">
            <button class="tr-btn primary" [disabled]="generating()" (click)="generateWithWhisper(true)">
              ⚡ Sync This Lesson
            </button>
            <button class="tr-btn" [disabled]="generating()" (click)="syncCourseWithWhisper()">
              ⚡ Sync Whole Course
            </button>
          </div>
        </div>
      }

      @if (isGeneratingThisLecture()) {
        <div class="ai-progress-card">
          <div class="ai-prog-head">
            <span>🤖 {{ progressStatus() }}</span>
            <div class="ai-prog-right">
              <strong>{{ progressPercent() }}%</strong>
              <button class="cancel-mini" (click)="cancelGeneration()">Cancel</button>
            </div>
          </div>
          <div class="ai-prog-track">
            <div class="ai-prog-fill" [style.width.%]="progressPercent()"></div>
          </div>
        </div>
      }

      @if (showPaste()) {
        <div class="paste-area">
          <textarea
            rows="5"
            placeholder="Paste .vtt, .srt, or timestamped lines like [02:15] Explanation here..."
            [value]="pasteDraft()"
            (input)="pasteDraft.set($any($event.target).value)"
          ></textarea>
          <div class="paste-footer">
            <button class="tr-btn primary" (click)="savePasted()">Save Transcript</button>
            <button class="tr-btn" (click)="showPaste.set(false)">Cancel</button>
          </div>
        </div>
      }

      @if (selectedPhrase(); as sel) {
        <div class="selection-bar">
          <span class="sel-text">Selected: <strong>“{{ sel.term }}”</strong></span>
          <div class="sel-actions">
            <button class="tr-btn primary" (click)="saveSelectedToVocab()">✨ Save to Vocab Vault</button>
            <button class="tr-btn" (click)="tts.speak(sel.term, 'us', false)">🔊 US</button>
            <button class="tr-btn" (click)="tts.speak(sel.term, 'uk', false)">🔊 UK</button>
            <button class="tr-btn" (click)="selectedPhrase.set(null)">✕</button>
          </div>
        </div>
      }

      @if (viewMode() === 'article' && filteredCues().length > 0) {
        <div class="article-body" dir="auto" (mouseup)="onTextSelection()">
          @for (para of articleParagraphs(); track $index) {
            <p class="article-para">
              @for (cue of para; track cue.id) {
                <span
                  class="article-span"
                  [class.speaking]="isCueActive(cue)"
                  (click)="seekTo(cue)"
                  [title]="'Jump to ' + transcripts.formatTime(cue.start)"
                >{{ cue.text }} </span>
              }
            </p>
          }
        </div>
      } @else {
        <div class="cues-list">
          @for (cue of filteredCues(); track cue.id) {
            <div
              class="cue-row"
              [class.speaking]="isCueActive(cue)"
              (click)="seekTo(cue)"
            >
              <span class="cue-time">{{ transcripts.formatTime(cue.start) }}</span>

              @if (editingCueId() === cue.id) {
                <input
                  class="cue-edit-input"
                  dir="auto"
                  [value]="editingDraft()"
                  (click)="$event.stopPropagation()"
                  (input)="editingDraft.set($any($event.target).value)"
                  (keydown.enter)="commitEdit(cue.id)"
                  (keydown.escape)="editingCueId.set(null)"
                  (blur)="commitEdit(cue.id)"
                />
              } @else {
                <span
                  class="cue-text"
                  dir="auto"
                  (dblclick)="$event.stopPropagation(); startEdit(cue)"
                  title="Click to jump • Double-click to edit text"
                >
                  {{ cue.text }}
                </span>
              }

              <button
                class="cue-copy"
                (click)="$event.stopPropagation(); sendToNote.emit(cue)"
                title="Send this quote + timestamp to your Notion note"
              >
                + Note
              </button>
            </div>
          } @empty {
            <div class="tr-empty">
              <p><strong>No transcript loaded for this lecture yet.</strong></p>
              <p class="tr-hint">
                @if (isDesktop()) {
                  Click <strong>✨ Generate AI Transcript</strong> above to transcribe Arabic + English offline with Whisper large-v3-turbo, or import a <code>.vtt</code> / <code>.srt</code> file.
                } @else {
                  Import a <code>.vtt</code> / <code>.srt</code> file above, paste text, or run inside <strong>English Maestro Desktop</strong> for 1-click offline AI transcription.
                }
              </p>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .transcript-box {
      padding: 1rem 1.25rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .tr-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      flex-wrap: wrap;
    }

    .tr-search {
      flex: 1 1 220px;
      display: flex;
      align-items: center;
      gap: 0.45rem;
      padding: 0.42rem 0.7rem;
      border-radius: 9px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);

      input {
        flex: 1;
        border: none;
        outline: none;
        background: transparent;
        font-size: 0.84rem;
      }
    }

    .tr-actions {
      display: flex;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .view-toggle {
      display: inline-flex;
      padding: 2px;
      border-radius: 8px;
      background: var(--bg-app);
      border: 1px solid var(--border-subtle);
      gap: 2px;
    }

    .vt-btn {
      padding: 0.28rem 0.58rem;
      border-radius: 6px;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;

      &.active {
        background: var(--accent);
        color: #fff;
      }
    }

    .article-body {
      max-height: 440px;
      overflow-y: auto;
      padding: 1.1rem 1.3rem;
      border-radius: 12px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
      line-height: 1.95;
      font-size: 0.98rem;
      color: var(--text-primary);
      user-select: text;
    }

    .article-para {
      margin: 0 0 1rem;
      unicode-bidi: plaintext;

      &:last-child {
        margin-bottom: 0;
      }
    }

    .article-span {
      cursor: pointer;
      border-radius: 4px;
      padding: 1px 2px;
      transition: background 0.14s;

      &:hover {
        background: var(--bg-hover);
      }

      &.speaking {
        background: var(--bg-active);
        color: var(--accent-hover);
      }
    }

    .saved-badge {
      display: inline-flex;
      align-items: center;
      padding: 0.32rem 0.62rem;
      border-radius: 8px;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.45);
      color: var(--success);
      font-size: 0.74rem;
      font-weight: 800;
    }

    .more-wrap {
      position: relative;
    }

    .more-menu {
      position: absolute;
      right: 0;
      top: 38px;
      min-width: 210px;
      padding: 0.35rem;
      border-radius: 10px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-strong);
      box-shadow: var(--shadow-lg);
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      z-index: 30;
    }

    .more-item {
      width: 100%;
      text-align: left;
      padding: 0.45rem 0.65rem;
      border-radius: 7px;
      border: none;
      background: transparent;
      font-size: 0.78rem;
      font-weight: 700;
      color: var(--text-primary);
      cursor: pointer;

      &:hover:not(:disabled) {
        background: var(--bg-hover);
      }

      &.danger {
        color: var(--danger);
      }
    }

    .tr-btn {
      padding: 0.4rem 0.75rem;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;

      &:hover:not(:disabled) {
        background: var(--bg-hover);
      }

      &:disabled {
        opacity: 0.6;
        cursor: wait;
      }

      &.primary {
        background: var(--accent);
        border-color: var(--accent);
        color: #fff;
      }

      &.ai-btn {
        background: linear-gradient(135deg, var(--accent), var(--accent-cyan));
        border: none;
        color: #fff;
      }

      &.danger:hover {
        border-color: var(--danger);
        color: var(--danger);
      }
    }

    .ai-prompts-group {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.3rem;
      padding: 0.16rem;
      border-radius: 10px;
      background: rgba(99, 102, 241, 0.08);
      border: 1px solid rgba(99, 102, 241, 0.25);
    }

    .selection-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.45rem 0.75rem;
      border-radius: 10px;
      background: rgba(99, 102, 241, 0.14);
      border: 1px solid rgba(99, 102, 241, 0.42);
      font-size: 0.8rem;
    }

    .sel-actions {
      display: flex;
      gap: 0.35rem;
    }

    .sync-banner {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.65rem;
      padding: 0.65rem 0.85rem;
      border-radius: 11px;
      background: rgba(34, 211, 238, 0.1);
      border: 1px solid rgba(34, 211, 238, 0.38);
    }

    .sync-banner-text {
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      font-size: 0.78rem;
      strong { color: var(--accent-cyan); font-size: 0.82rem; }
      span { color: var(--text-secondary); }
      code {
        padding: 0.05rem 0.3rem;
        border-radius: 4px;
        background: var(--bg-surface);
        font-family: 'JetBrains Mono', monospace;
      }
    }

    .sync-banner-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
    }

    .gemini-result-card {
      border-radius: 12px;
      border: 1px solid rgba(168, 85, 247, 0.42);
      background: var(--bg-elevated);
      overflow: hidden;
    }

    .gr-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.55rem 0.8rem;
      background: rgba(168, 85, 247, 0.12);
      border-bottom: 1px solid rgba(168, 85, 247, 0.28);
      font-size: 0.82rem;
    }

    .gr-actions { display: flex; gap: 0.35rem; }
    .gr-loading { padding: 1rem; font-size: 0.85rem; color: var(--accent-cyan); font-weight: 600; }
    .gr-error { padding: 0.85rem 1rem; font-size: 0.84rem; color: var(--danger); }

    .gr-content {
      padding: 0.9rem 1.1rem;
      max-height: 460px;
      overflow-y: auto;
      font-size: 0.88rem;
      line-height: 1.65;
      color: var(--text-primary);

      :is(h1, h2, h3) { margin: 0.9rem 0 0.45rem; color: var(--accent-cyan); }
      table {
        width: 100%;
        border-collapse: collapse;
        margin: 0.65rem 0;
        font-size: 0.8rem;
      }
      th, td {
        border: 1px solid var(--border);
        padding: 0.4rem 0.55rem;
        text-align: left;
      }
      th { background: var(--bg-surface); }
      blockquote {
        border-left: 3px solid var(--accent-indigo);
        margin: 0.6rem 0;
        padding: 0.35rem 0.75rem;
        background: rgba(99, 102, 241, 0.08);
      }
    }

    .ai-progress-card {
      padding: 0.75rem 0.95rem;
      border-radius: 10px;
      background: var(--bg-elevated);
      border: 1px solid rgba(99, 102, 241, 0.4);
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .ai-prog-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 0.82rem;
      font-weight: 600;
    }

    .ai-prog-right {
      display: flex;
      align-items: center;
      gap: 0.6rem;
    }

    .cancel-mini {
      border: 1px solid var(--border-subtle);
      background: transparent;
      border-radius: 6px;
      padding: 0.16rem 0.48rem;
      font-size: 0.72rem;
      cursor: pointer;

      &:hover {
        border-color: var(--danger);
        color: var(--danger);
      }
    }

    .ai-prog-track {
      height: 7px;
      border-radius: 999px;
      background: var(--bg-hover);
      overflow: hidden;
    }

    .ai-prog-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--accent), var(--accent-cyan));
      transition: width 0.25s ease;
    }

    .paste-area {
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      padding: 0.75rem;
      border-radius: 10px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);

      textarea {
        width: 100%;
        border: 1px solid var(--border-subtle);
        border-radius: 8px;
        background: var(--bg-surface);
        color: var(--text-primary);
        padding: 0.6rem;
        font-family: 'JetBrains Mono', monospace;
        font-size: 0.8rem;
        outline: none;
        resize: vertical;
      }
    }

    .paste-footer {
      display: flex;
      gap: 0.45rem;
      justify-content: flex-end;
    }

    .cues-list {
      max-height: 360px;
      overflow-y: auto;
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
    }

    .cue-row {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      padding: 0.52rem 0.7rem;
      border-radius: 9px;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background 0.14s, border-color 0.14s;

      &:hover {
        background: var(--bg-hover);
      }

      &.speaking {
        background: var(--bg-active);
        border-color: rgba(99, 102, 241, 0.45);
      }
    }

    .cue-time {
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.76rem;
      font-weight: 700;
      color: var(--accent-cyan);
      padding-top: 2px;
      flex-shrink: 0;
    }

    .cue-text {
      flex: 1;
      font-size: 0.9rem;
      line-height: 1.55;
      unicode-bidi: plaintext;
    }

    .cue-edit-input {
      flex: 1;
      padding: 0.25rem 0.5rem;
      border-radius: 6px;
      border: 1px solid var(--accent);
      background: var(--bg-surface);
      font-size: 0.88rem;
      outline: none;
    }

    .cue-copy {
      opacity: 0;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      border-radius: 6px;
      padding: 0.18rem 0.48rem;
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
      flex-shrink: 0;

      .cue-row:hover & {
        opacity: 1;
      }

      &:hover {
        border-color: var(--accent);
        color: var(--accent-hover);
      }
    }

    .tr-empty {
      padding: 2rem 1rem;
      text-align: center;
      color: var(--text-muted);
      border: 1px dashed var(--border-subtle);
      border-radius: 10px;
      font-size: 0.86rem;

      p {
        margin: 0.3rem 0;
      }

      code {
        background: var(--bg-elevated);
        padding: 0.12rem 0.35rem;
        border-radius: 5px;
        color: var(--accent-cyan);
      }
    }
  `],
})
export class TranscriptPanelComponent implements OnDestroy {
  readonly state = inject(CourseStateService);
  readonly transcripts = inject(TranscriptService);
  readonly vocab = inject(VocabularyService);
  readonly tts = inject(PronunciationService);
  readonly ai = inject(GeminiAiService);
  readonly batchSync = inject(BatchSyncService);
  readonly components = inject(ComponentsService);

  readonly isUnsynced = computed<boolean>(() => {
    const list = this.cues();
    return list.length > 0 && !!list[0].isSynthetic;
  });

  readonly aiBusy = signal<boolean>(false);
  readonly aiOutputTitle = signal<string>('');
  readonly aiOutputMarkdown = signal<string>('');
  readonly aiOutputHtml = signal<string>('');
  readonly aiOutputSaved = signal<boolean>(false);
  readonly aiError = signal<string>('');

  readonly selectedPhrase = signal<{ term: string; sentence: string; startSeconds: number } | null>(null);

  onTextSelection(): void {
    const sel = window.getSelection();
    const text = sel?.toString().trim() || '';
    if (!text || text.length > 80) {
      this.selectedPhrase.set(null);
      return;
    }
    const anchorEl = sel?.anchorNode?.parentElement;
    const sentence = anchorEl?.textContent?.trim() || text;
    this.selectedPhrase.set({
      term: text,
      sentence,
      startSeconds: this.state.currentVideoTime(),
    });
  }

  saveSelectedToVocab(): void {
    const sel = this.selectedPhrase();
    const lec = this.state.activeLecture();
    if (!sel || !lec) return;
    const res = this.vocab.quickSave({
      term: sel.term,
      contextSentence: sel.sentence,
      lectureId: lec.id,
      lectureTitle: lec.title,
      playlistTitle: lec.moduleTitle || 'English',
      timestampSeconds: sel.startSeconds,
    });
    this.selectedPhrase.set(null);
    window.getSelection()?.removeAllRanges();
    this.state.showToast(
      res.added ? `✨ Saved "${res.item.term}" to Vocab Vault!` : `✓ "${res.item.term}" already saved`
    );
  }

  @Output() sendToNote = new EventEmitter<TranscriptCue>();

  readonly query = signal('');
  readonly viewMode = signal<'article' | 'timestamps'>('timestamps');
  readonly showPaste = signal(false);
  readonly pasteDraft = signal('');
  readonly editingCueId = signal<number | null>(null);
  readonly editingDraft = signal('');

  readonly generating = signal(false);
  readonly generatingLectureId = signal<string | null>(null);
  readonly progressStatus = signal('');
  readonly progressPercent = signal(0);
  readonly moreMenuOpen = signal(false);

  readonly isGeneratingThisLecture = computed(
    () => this.generating() && this.generatingLectureId() === this.state.activeLecture()?.id
  );

  private readonly messageHandler = (event: MessageEvent) => {
    const data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
    if (!data?.type) return;

    if (data.type === 'transcript_progress') {
      this.generating.set(true);
      if (data.lectureId) this.generatingLectureId.set(data.lectureId);
      this.progressStatus.set(data.status || 'Transcribing...');
      this.progressPercent.set(Number(data.percent) || 0);
    } else if (data.type === 'transcript_done') {
      this.generating.set(false);
      this.generatingLectureId.set(null);
      this.progressPercent.set(100);
      const count = this.transcripts.setFromRawText(data.lectureId, data.vtt || '');
      this.state.showToast(`✨ Generated ${count} transcript segments!`);
    } else if (data.type === 'transcript_error') {
      this.generating.set(false);
      this.generatingLectureId.set(null);
      this.state.showToast(`Transcript: ${data.error}`);
    }
  };

  readonly cues = computed<TranscriptCue[]>(() => {
    const lec = this.state.activeLecture();
    return lec ? this.transcripts.getForLecture(lec.id) : [];
  });

  readonly filteredCues = computed<TranscriptCue[]>(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.cues();
    return this.cues().filter((c) => c.text.toLowerCase().includes(q));
  });

  // Group cues into smooth readable paragraphs (~6 sentences per paragraph)
  readonly articleParagraphs = computed<TranscriptCue[][]>(() => {
    const list = this.filteredCues();
    const paras: TranscriptCue[][] = [];
    const chunkSize = 6;
    for (let i = 0; i < list.length; i += chunkSize) {
      paras.push(list.slice(i, i + chunkSize));
    }
    return paras;
  });

  async copyFullTranscript(): Promise<void> {
    const text = this.articleParagraphs()
      .map((p) => p.map((c) => c.text).join(' '))
      .join('\n\n');
    await navigator.clipboard?.writeText(text).catch(() => {});
    this.state.showToast('📋 Full transcript copied!');
  }

  async runGeminiStudy(mode: 'vocab' | 'sentences' | 'grammar' | 'pronunciation'): Promise<void> {
    const prompt = this.buildEnglishPrompt(mode);
    if (!this.ai.config().hasKey) {
      await navigator.clipboard?.writeText(prompt).catch(() => {});
      this.ai.modalOpen.set(true);
      this.state.showToast('🔑 Add your Gemini API Key to run live (prompt also copied!)');
      return;
    }

    const titles = {
      vocab: 'Vocabulary, Idioms & Phrasal Verbs',
      sentences: 'Key Everyday Sentences',
      grammar: 'Grammar Focus & Practice',
      pronunciation: 'Pronunciation & Shadowing Guide',
    };

    this.aiOutputTitle.set(titles[mode]);
    this.aiError.set('');
    this.aiOutputMarkdown.set('');
    this.aiOutputHtml.set('');
    this.aiOutputSaved.set(false);
    this.aiBusy.set(true);

    const res = await this.ai.ask(prompt, false);
    this.aiBusy.set(false);
    if (!res.ok) {
      this.aiError.set(res.error || 'Gemini request failed.');
      return;
    }

    this.aiOutputMarkdown.set(res.text);
    const rendered = await Promise.resolve(marked.parse(res.text));
    this.aiOutputHtml.set(rendered);
  }

  async autoImportVocabWithGemini(): Promise<void> {
    const lec = this.state.activeLecture();
    if (!lec) return;
    if (!this.ai.config().hasKey) {
      this.ai.modalOpen.set(true);
      this.state.showToast('🔑 Add your Gemini API Key first');
      return;
    }

    const transcriptText = this.articleParagraphs()
      .map((p) => p.map((c) => c.text).join(' '))
      .join('\n\n');

    this.aiOutputTitle.set('Auto-Extracting Vocabulary to Vault...');
    this.aiError.set('');
    this.aiBusy.set(true);

    const extracted = await this.ai.extractVocabList(transcriptText, lec.title);
    this.aiBusy.set(false);

    if (!extracted.length) {
      this.aiError.set('Could not extract vocabulary from Gemini. Please try again.');
      return;
    }

    let addedCount = 0;
    for (const entry of extracted) {
      if (!entry.term) continue;
      const res = this.vocab.quickSave({
        term: entry.term,
        category: entry.category,
        meaningEn: entry.meaningEn,
        meaningAr: entry.meaningAr,
        contextSentence: entry.contextSentence || '',
        notes: entry.notes || '',
        lectureId: lec.id,
        lectureTitle: lec.title,
        playlistTitle: lec.moduleTitle || 'English',
        timestampSeconds: 0,
      });
      if (res.added) addedCount++;
    }

    this.aiOutputTitle.set('');
    this.state.showToast(`✨ Imported ${addedCount} new words/phrases into Vocab Vault!`);
  }

  saveAiOutputToNotes(): void {
    if (this.aiOutputSaved()) return;
    const lec = this.state.activeLecture();
    const html = this.aiOutputHtml();
    const md = this.aiOutputMarkdown();
    if (!lec || !html) return;
    const page = this.state.createNotePage(lec.id, null, `✨ ${this.aiOutputTitle()}`, '🤖');
    this.state.updateNotePage(page.id, { contentHtml: html, plainText: md, dir: 'ltr' });
    this.aiOutputSaved.set(true);
    this.state.showToast(`📝 Saved "${page.title}" to My Notes!`);
  }

  async copyAiOutputMarkdown(): Promise<void> {
    if (!this.aiOutputMarkdown()) return;
    await navigator.clipboard?.writeText(this.aiOutputMarkdown()).catch(() => {});
    this.state.showToast('📋 Copied Gemini response (Markdown)!');
  }

  clearAiOutput(): void {
    this.aiOutputTitle.set('');
    this.aiOutputMarkdown.set('');
    this.aiOutputHtml.set('');
    this.aiOutputSaved.set(false);
    this.aiError.set('');
  }

  private buildEnglishPrompt(mode: 'vocab' | 'sentences' | 'grammar' | 'pronunciation'): string {
    const lec = this.state.activeLecture();
    const transcriptText = this.articleParagraphs()
      .map((p) => p.map((c) => c.text).join(' '))
      .join('\n\n');

    const header = [
      `You are an expert English language coach (ESL/EFL).`,
      `CRITICAL RULE: Write your ENTIRE response in clear, natural, learner-friendly ENGLISH ONLY. Do NOT use Arabic or any other language.`,
      `Base everything strictly on the lesson transcript provided below.`,
      ``,
      `Lesson Details:`,
      `- Playlist / Course: ${lec?.moduleTitle || 'English Listening'}`,
      `- Lesson Title: ${lec?.title || ''}`,
      ``,
      `Formatting Rules (for clean Markdown / Notion paste):`,
      `- Use clean standard Markdown only (headings, bullet lists, tables, blockquotes).`,
      `- Separate major sections with \`---\`.`,
      ``,
    ];

    let body: string[] = [];

    if (mode === 'vocab') {
      body = [
        `Task — Extract Important Vocabulary, Idioms & Phrasal Verbs:`,
        `1. **## 📚 Key Vocabulary & Expressions Table**`,
        `   Create a Markdown table with columns: \`| Word / Phrase | Type (Noun/Verb/Adj/Phrasal Verb/Idiom) | Simple English Meaning | Sentence from Lesson | New Everyday Example |\`.`,
        `   Pick the 12–18 most useful words, collocations, and phrasal verbs from the transcript.`,
        `2. **## 🔗 Useful Collocations**`,
        `   List 6–8 natural word partnerships (collocations) used or related to the topic.`,
        `3. **## ✍️ Quick Mini-Quiz (5 Questions)**`,
        `   Write 5 fill-in-the-blank sentences using the extracted words, with an Answer Key at the bottom.`,
      ];
    } else if (mode === 'sentences') {
      body = [
        `Task — Extract Useful Everyday Sentences & Spoken Patterns:`,
        `1. **## 💬 Top 12 Key Sentences from the Lesson**`,
        `   Pick the 12 most practical sentences from the transcript. For each sentence, provide:`,
        `   - The original sentence (cleaned up with proper punctuation).`,
        `   - When/why native speakers use it (Context).`,
        `   - 2 natural alternative ways to say the same thing.`,
        `2. **## 🧩 Reusable Sentence Frames**`,
        `   Extract 5 reusable speaking templates (e.g., *"One of the biggest reasons is..."*, *"I tend to..."*) with 2 fresh examples each.`,
        `3. **## 🎭 Short Practice Dialogue**`,
        `   Write a realistic 8-line conversation using at least 6 of these key sentences.`,
      ];
    } else if (mode === 'grammar') {
      body = [
        `Task — Analyze the Grammar & Sentence Structures in This Lesson:`,
        `1. **## 📐 Main Grammar Points Used**`,
        `   Identify the 3–5 most important grammar structures or verb tenses used in the transcript (e.g., Present Simple, Present Continuous, Modals, Conditionals, Comparatives, Prepositions).`,
        `   For each point: explain the rule in simple English, quote 2 exact examples from the transcript, and add 2 fresh examples.`,
        `2. **## ⚠️ Common Learner Mistakes to Avoid**`,
        `   Highlight 4 common mistakes learners make with these grammar points (show ❌ Incorrect vs ✅ Correct).`,
        `3. **## 📝 Practice Exercises (6 Questions)**`,
        `   Create 3 fill-in-the-blank + 3 sentence-correction exercises, followed by a clear Answer Key.`,
      ];
    } else {
      body = [
        `Task — Pronunciation, Connected Speech & Shadowing Coach:`,
        `1. **## 🗣️ Tricky Words to Pronounce**`,
        `   Pick 10–12 words from the transcript that learners often mispronounce. Show them in a table: \`| Word | IPA | Simple Sound Guide (with STRESSED syllable in CAPS) | Common Mistake |\`.`,
        `2. **## 🔗 Connected Speech & Natural Reductions**`,
        `   Identify places in the transcript where native speakers link words, drop sounds, or reduce forms (e.g., *gonna*, *wanna*, *kind of*, consonant-to-vowel linking, weak forms of *to/for/and*). Show how it's written vs how it actually sounds.`,
        `3. **## 🎯 5 Shadowing Practice Lines**`,
        `   Select 5 great sentences from the transcript and mark **stressed words** in bold and pauses with \`/\` so I can shadow them with natural rhythm and intonation.`,
      ];
    }

    return [
      ...header,
      ...body,
      ``,
      `---`,
      `Lesson Transcript:`,
      transcriptText.slice(0, 14000),
    ].join('\n');
  }

  constructor() {
    const wv = this.getWebView();
    wv?.addEventListener('message', this.messageHandler);

    // Auto-load cached desktop transcript when switching lectures
    effect(() => {
      const lec = this.state.activeLecture();
      const host = this.getDesktopHost();
      if (!lec || !host || this.transcripts.hasTranscript(lec.id)) return;
      host
        .GetCachedTranscript(lec.id)
        .then((vtt) => {
          if (vtt) this.transcripts.setFromRawText(lec.id, vtt);
        })
        .catch(() => {});
    });
  }

  ngOnDestroy(): void {
    this.getWebView()?.removeEventListener('message', this.messageHandler);
  }

  isDesktop(): boolean {
    return !!this.getDesktopHost();
  }

  async generateWithWhisper(forceRegenerate = false): Promise<void> {
    const lec = this.state.activeLecture();
    const host = this.getDesktopHost();
    if (!lec || !host) return;

    if (!forceRegenerate) {
      const cached = await host.GetCachedTranscript(lec.id);
      if (cached) {
        const count = this.transcripts.setFromRawText(lec.id, cached);
        this.state.showToast(`Loaded ${count} cached transcript segments!`);
        return;
      }
    }

    const ready = await this.components.ensureWhisperReady(() => {
      void this.generateWithWhisper(forceRegenerate);
    });
    if (!ready) return;

    this.generating.set(true);
    this.generatingLectureId.set(lec.id);
    this.progressStatus.set('Preparing audio...');
    this.progressPercent.set(4);

    const resp = await host.StartGenerateTranscript(
      lec.id,
      lec.expectedRelativePath || lec.expectedFilename || ''
    );
    if (resp !== 'STARTED') {
      this.generating.set(false);
      this.generatingLectureId.set(null);
      this.state.showToast(resp);
    }
  }

  cancelGeneration(): void {
    this.getDesktopHost()?.CancelGenerateTranscript().catch(() => {});
    this.generating.set(false);
    this.generatingLectureId.set(null);
  }

  async syncCourseWithWhisper(): Promise<void> {
    const ready = await this.components.ensureWhisperReady(() => {
      void this.batchSync.syncCurrentCourse();
    });
    if (!ready) return;
    void this.batchSync.syncCurrentCourse();
  }

  startEdit(cue: TranscriptCue): void {
    this.editingCueId.set(cue.id);
    this.editingDraft.set(cue.text);
  }

  commitEdit(cueId: number): void {
    const lec = this.state.activeLecture();
    if (lec) {
      this.transcripts.updateCueText(lec.id, cueId, this.editingDraft());
    }
    this.editingCueId.set(null);
  }

  isCueActive(cue: TranscriptCue): boolean {
    const t = this.state.currentVideoTime();
    return t >= cue.start && t < cue.end;
  }

  seekTo(cue: TranscriptCue): void {
    const lec = this.state.activeLecture();
    if (lec) {
      this.state.requestSeek(lec.id, cue.start);
    }
  }

  async onImportFile(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const lec = this.state.activeLecture();
    if (!file || !lec) return;
    const text = await file.text();
    const count = this.transcripts.setFromRawText(lec.id, text);
    this.state.showToast(`Loaded ${count} transcript lines from ${file.name}`);
    input.value = '';
  }

  savePasted(): void {
    const lec = this.state.activeLecture();
    if (!lec || !this.pasteDraft().trim()) return;
    const count = this.transcripts.setFromRawText(lec.id, this.pasteDraft());
    this.pasteDraft.set('');
    this.showPaste.set(false);
    this.state.showToast(`Saved ${count} transcript lines`);
  }

  clearTranscript(): void {
    const lec = this.state.activeLecture();
    if (!lec) return;
    this.transcripts.clearForLecture(lec.id);
    this.state.showToast('Transcript cleared');
  }

  private getWebView(): {
    addEventListener(type: string, listener: (e: MessageEvent) => void): void;
    removeEventListener(type: string, listener: (e: MessageEvent) => void): void;
    hostObjects?: { englishHost?: DesktopTranscriptHost };
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              addEventListener(type: string, listener: (e: MessageEvent) => void): void;
              removeEventListener(type: string, listener: (e: MessageEvent) => void): void;
              hostObjects?: { englishHost?: DesktopTranscriptHost };
            };
          };
        }
      ).chrome?.webview ?? null
    );
  }

  private getDesktopHost(): DesktopTranscriptHost | null {
    return this.getWebView()?.hostObjects?.englishHost ?? null;
  }
}
