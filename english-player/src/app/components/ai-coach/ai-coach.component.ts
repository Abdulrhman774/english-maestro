import { Component, computed, inject, signal } from '@angular/core';
import {
  AiCoachStateService,
  CoachMode,
  CoachVocabItem,
} from '../../services/ai-coach-state.service';
import { CourseStateService } from '../../services/course-state.service';
import { ComponentsService } from '../../services/components.service';
import { GeminiAiService } from '../../services/gemini-ai.service';
import { PronunciationService } from '../../services/pronunciation.service';
import { TranscriptService } from '../../services/transcript.service';
import { VocabularyService } from '../../services/vocabulary.service';

@Component({
  selector: 'app-ai-coach',
  standalone: true,
  template: `
    <div class="coach-root" (click)="menuOpen.set(false)">
      <div class="coach-head">
        <div>
          <h3>✨ AI English Coach</h3>
          <p>Auto-saved permanently per video — runs in the background even if you switch tabs.</p>
        </div>

        <div class="coach-head-actions">
          @if (!ai.config().isReady) {
            <button class="cfg-btn" (click)="ai.modalOpen.set(true)">
              🔑 Setup Gemini AI
            </button>
          }
        </div>
      </div>

      @if (!hasTranscript()) {
        <div class="no-tr-box">
          <span>📜</span>
          <div>
            <strong>No transcript loaded for this video yet.</strong>
            <p>Switch to the <strong>Transcript</strong> tab and generate or import a transcript first so AI Coach can analyze it.</p>
          </div>
        </div>
      } @else {
        <!-- 4 Clean Action Cards with Live Background / Saved Badges -->
        <div class="coach-cards">
          @for (card of modeCards; track card.id) {
            <button
              class="coach-card"
              [class.active]="coach.activeMode() === card.id"
              [class.ready]="isModeReady(card.id)"
              (click)="openMode(card.id)"
            >
              <span class="c-icon">{{ card.icon }}</span>
              <div class="c-info">
                <div class="c-title-row">
                  <strong>{{ card.title }}</strong>
                  @if (isModeBusy(card.id)) {
                    <span class="c-status busy">⏳</span>
                  } @else if (isModeReady(card.id)) {
                    <span class="c-status ok" title="Saved — opens instantly">✓</span>
                  }
                </div>
                <span>{{ card.sub }}</span>
              </div>
            </button>
          }
        </div>

        <!-- Output Area -->
        @if (coach.activeMode(); as mode) {
          @if (isModeBusy(mode) || hasModeOutput(mode) || currentError()) {
            <div class="result-card">
              <div class="res-head">
                <strong>✨ {{ titleForMode(mode) }}</strong>

                @if (hasModeOutput(mode) && !isModeBusy(mode)) {
                  <div class="menu-wrap" (click)="$event.stopPropagation()">
                    <button
                      class="dots-btn"
                      (click)="menuOpen.set(!menuOpen())"
                      title="Options"
                    >
                      ⋮
                    </button>
                    @if (menuOpen()) {
                      <div class="dots-menu">
                        <button
                          class="dm-item"
                          (click)="menuOpen.set(false); regenerateMode(mode)"
                        >
                          🔄 Regenerate
                        </button>
                        <button
                          class="dm-item danger"
                          (click)="menuOpen.set(false); deleteMode(mode)"
                        >
                          🗑 Delete
                        </button>
                      </div>
                    }
                  </div>
                }
              </div>

              @if (isModeBusy(mode)) {
                <div class="res-loading">
                  ⏳ Gemini is working in the background — feel free to switch tabs or watch the video!
                </div>
              } @else if (currentError()) {
                <div class="res-error">❌ {{ currentError() }}</div>
              } @else {
                <!-- 1. INTERACTIVE VOCABULARY & IDIOMS -->
                @if (mode === 'vocab' && vocabItems().length > 0) {
                  <div class="interactive-list">
                    @for (v of vocabItems(); track v.term) {
                      <div class="item-card">
                        <div class="ic-head">
                          <div class="ic-title">
                            <strong>{{ v.term }}</strong>
                            <span class="tag">{{ v.category }}</span>
                          </div>
                          <div class="audio-btns">
                            <button class="a-btn" (click)="tts.speak(v.term, 'us', false)">🔊 US</button>
                            <button class="a-btn" (click)="tts.speak(v.term, 'uk', false)">🔊 UK</button>
                            <button class="a-btn" (click)="tts.speak(v.term, 'us', true)" title="Slow">🐢</button>
                            @if (vocab.hasTerm(v.term)) {
                              <span class="saved-mini">✓ In Bank</span>
                            } @else {
                              <button class="a-btn save" (click)="saveSingleVocab(v)">+ Bank</button>
                            }
                          </div>
                        </div>

                        <div class="ic-meaning">{{ v.meaningEn }}</div>

                        @if (v.lessonExample) {
                          <div class="ic-ex-row">
                            <div class="ic-ex"><span class="ex-lbl">Lesson:</span> “{{ v.lessonExample }}”</div>
                            <div class="mini-audio">
                              <button class="m-btn" (click)="tts.speak(v.lessonExample, 'us', false)">US</button>
                              <button class="m-btn" (click)="tts.speak(v.lessonExample, 'uk', false)">UK</button>
                            </div>
                          </div>
                        }

                        @if (v.everydayExample) {
                          <div class="ic-ex-row">
                            <div class="ic-ex alt"><span class="ex-lbl">Everyday:</span> “{{ v.everydayExample }}”</div>
                            <div class="mini-audio">
                              <button class="m-btn" (click)="tts.speak(v.everydayExample, 'us', false)">US</button>
                              <button class="m-btn" (click)="tts.speak(v.everydayExample, 'uk', false)">UK</button>
                            </div>
                          </div>
                        }
                      </div>
                    }
                  </div>
                }

                <!-- 2. INTERACTIVE KEY EVERYDAY SENTENCES -->
                @if (mode === 'sentences' && sentenceItems().length > 0) {
                  <div class="level-tabs">
                    <button class="lvl-pill" [class.active]="sentenceLevelFilter() === 'all'" (click)="sentenceLevelFilter.set('all')">
                      All ({{ sentenceItems().length }})
                    </button>
                    <button class="lvl-pill" [class.active]="sentenceLevelFilter() === 'casual'" (click)="sentenceLevelFilter.set('casual')">
                      🟢 Casual &amp; Everyday
                    </button>
                    <button class="lvl-pill" [class.active]="sentenceLevelFilter() === 'fluent'" (click)="sentenceLevelFilter.set('fluent')">
                      🔵 Natural &amp; Fluent
                    </button>
                    <button class="lvl-pill" [class.active]="sentenceLevelFilter() === 'native'" (click)="sentenceLevelFilter.set('native')">
                      🟣 Expressive &amp; Native-like
                    </button>
                  </div>

                  <div class="interactive-list">
                    @for (s of filteredSentences(); track $index) {
                      <div class="item-card">
                        <div class="ic-head">
                          <span class="lvl-badge">
                            {{ s.level === 'casual' ? '🟢 Casual' : s.level === 'fluent' ? '🔵 Fluent' : '🟣 Native-like' }}
                          </span>
                          <div class="audio-btns">
                            <button class="a-btn" (click)="tts.speak(s.sentence, 'us', false)">🔊 US</button>
                            <button class="a-btn" (click)="tts.speak(s.sentence, 'uk', false)">🔊 UK</button>
                            <button class="a-btn" (click)="tts.speak(s.sentence, 'us', true)">🐢 Slow</button>
                          </div>
                        </div>
                        <div class="sent-main">“{{ s.sentence }}”</div>
                        <div class="ic-ex"><span class="ex-lbl">When to use:</span> {{ s.whenToUse }}</div>
                        @if (s.naturalAlternative) {
                          <div class="ic-ex-row">
                            <div class="ic-ex alt"><span class="ex-lbl">Alternative:</span> “{{ s.naturalAlternative }}”</div>
                            <div class="mini-audio">
                              <button class="m-btn" (click)="tts.speak(s.naturalAlternative, 'us', false)">US</button>
                              <button class="m-btn" (click)="tts.speak(s.naturalAlternative, 'uk', false)">UK</button>
                            </div>
                          </div>
                        }
                      </div>
                    }
                  </div>
                }

                <!-- 3. GRAMMAR BREAKDOWN -->
                @if (mode === 'grammar' && grammarHtml()) {
                  <div class="res-body" [innerHTML]="grammarHtml()"></div>
                }

                <!-- 4. INTERACTIVE PRONUNCIATION & SHADOWING -->
                @if (mode === 'pronunciation' && pronData(); as p) {
                  <div class="interactive-list">
                    @if (p.words.length > 0) {
                      <h4 class="sub-h">🗣️ Tricky Words to Master</h4>
                      @for (w of p.words; track w.word) {
                        <div class="item-card">
                          <div class="ic-head">
                            <div class="ic-title">
                              <strong>{{ w.word }}</strong>
                              @if (w.ipa) { <span class="ipa">{{ w.ipa }}</span> }
                              @if (w.soundGuide) { <span class="tag">{{ w.soundGuide }}</span> }
                            </div>
                            <div class="audio-btns">
                              <button class="a-btn" (click)="tts.speak(w.word, 'us', false)">🔊 US</button>
                              <button class="a-btn" (click)="tts.speak(w.word, 'uk', false)">🔊 UK</button>
                              <button class="a-btn" (click)="tts.speak(w.word, 'us', true)">🐢 Slow</button>
                            </div>
                          </div>
                          @if (w.tip) {
                            <div class="ic-ex">{{ w.tip }}</div>
                          }
                        </div>
                      }
                    }

                    @if (p.connectedSpeech.length > 0) {
                      <h4 class="sub-h">🔗 Connected Speech &amp; Reductions</h4>
                      @for (cs of p.connectedSpeech; track $index) {
                        <div class="item-card">
                          <div class="ic-head">
                            <div class="ic-title">
                              <strong>{{ cs.written }}</strong>
                              <span class="arrow">→</span>
                              <span class="spoken-chip">{{ cs.spoken }}</span>
                            </div>
                            <div class="audio-btns">
                              <button class="a-btn" (click)="tts.speak(cs.example || cs.written, 'us', false)">🔊 US</button>
                              <button class="a-btn" (click)="tts.speak(cs.example || cs.written, 'uk', false)">🔊 UK</button>
                              <button class="a-btn" (click)="tts.speak(cs.example || cs.written, 'us', true)">🐢 Slow</button>
                            </div>
                          </div>
                          @if (cs.example) {
                            <div class="ic-ex">“{{ cs.example }}”</div>
                          }
                        </div>
                      }
                    }

                    @if (p.shadowingLines.length > 0) {
                      <h4 class="sub-h">🎯 Shadowing Practice Lines (Listen &amp; Repeat Aloud)</h4>
                      @for (line of p.shadowingLines; track $index) {
                        <div class="item-card shadow-card">
                          <div class="ic-head">
                            <span class="tag">Line {{ $index + 1 }}</span>
                            <div class="audio-btns">
                              <button class="a-btn" (click)="tts.speak(line.sentence, 'us', false)">🔊 US</button>
                              <button class="a-btn" (click)="tts.speak(line.sentence, 'uk', false)">🔊 UK</button>
                              <button class="a-btn" (click)="tts.speak(line.sentence, 'us', true)">🐢 Slow</button>
                            </div>
                          </div>
                          <div class="sent-main">“{{ line.sentence }}”</div>
                          @if (line.stressHint) {
                            <div class="ic-ex"><span class="ex-lbl">Rhythm &amp; Stress:</span> {{ line.stressHint }}</div>
                          }
                        </div>
                      }
                    }
                  </div>
                }
              }
            </div>
          }
        }
      }
    </div>
  `,
  styles: [`
    .coach-root {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
      padding: 1rem 1.1rem 1.5rem;
    }

    .coach-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      h3 { margin: 0; font-size: 1.05rem; }
      p { margin: 0.15rem 0 0; font-size: 0.8rem; color: var(--text-muted); }
    }

    .cfg-btn {
      padding: 0.42rem 0.85rem;
      border-radius: 10px;
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      background: var(--bg-elevated);
      border: 1px solid rgba(168, 85, 247, 0.45);
      color: var(--text-primary);
    }

    .no-tr-box {
      display: flex;
      align-items: center;
      gap: 0.85rem;
      padding: 1.1rem;
      border-radius: 12px;
      border: 1px dashed var(--border);
      background: var(--bg-elevated);
      span { font-size: 1.8rem; }
      p { margin: 0.2rem 0 0; font-size: 0.82rem; color: var(--text-muted); }
    }

    .coach-cards {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 0.65rem;
    }

    .coach-card {
      display: flex;
      align-items: flex-start;
      gap: 0.65rem;
      padding: 0.85rem 0.95rem;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      text-align: left;
      cursor: pointer;
      transition: all 0.16s ease;

      &:hover { border-color: var(--accent-indigo); transform: translateY(-1px); }
      &.ready { border-color: rgba(16, 185, 129, 0.35); }
      &.active {
        border-color: var(--accent-cyan);
        background: linear-gradient(135deg, rgba(99, 102, 241, 0.14), rgba(34, 211, 238, 0.1));
      }
    }

    .c-icon { font-size: 1.45rem; line-height: 1; }
    .c-info {
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
      flex: 1;
      min-width: 0;
      span { font-size: 0.74rem; color: var(--text-muted); line-height: 1.35; }
    }

    .c-title-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.4rem;
      strong { font-size: 0.88rem; }
    }

    .c-status {
      font-size: 0.74rem;
      font-weight: 800;
      &.ok { color: var(--success); }
      &.busy { color: var(--accent-cyan); }
    }

    .result-card {
      border-radius: 14px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      overflow: visible;
    }

    .res-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.65rem 0.9rem;
      background: rgba(99, 102, 241, 0.08);
      border-bottom: 1px solid var(--border);
      border-radius: 14px 14px 0 0;
      font-size: 0.86rem;
    }

    .menu-wrap { position: relative; }

    .dots-btn {
      width: 30px;
      height: 30px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 1.05rem;
      font-weight: 800;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;

      &:hover { border-color: var(--accent-indigo); color: var(--text-primary); }
    }

    .dots-menu {
      position: absolute;
      right: 0;
      top: calc(100% + 4px);
      z-index: 30;
      min-width: 145px;
      padding: 0.3rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      box-shadow: 0 12px 30px rgba(0, 0, 0, 0.45);
      display: flex;
      flex-direction: column;
      gap: 0.2rem;
    }

    .dm-item {
      text-align: left;
      padding: 0.42rem 0.65rem;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--text-primary);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;

      &:hover { background: var(--bg-elevated); }
      &.danger { color: var(--danger); }
    }

    .res-loading { padding: 1.15rem; font-size: 0.86rem; color: var(--accent-cyan); font-weight: 600; }
    .res-error { padding: 1rem; font-size: 0.85rem; color: var(--danger); }

    .level-tabs {
      display: flex;
      flex-wrap: wrap;
      gap: 0.38rem;
      padding: 0.75rem 0.9rem 0;
    }

    .lvl-pill {
      padding: 0.32rem 0.7rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;

      &.active {
        border-color: var(--accent-cyan);
        background: rgba(34, 211, 238, 0.14);
        color: var(--text-primary);
      }
    }

    .interactive-list {
      display: flex;
      flex-direction: column;
      gap: 0.6rem;
      padding: 0.85rem 0.95rem 1.1rem;
      max-height: 560px;
      overflow-y: auto;
    }

    .sub-h {
      margin: 0.65rem 0 0.15rem;
      font-size: 0.86rem;
      color: var(--accent-cyan);
    }

    .item-card {
      padding: 0.75rem 0.9rem;
      border-radius: 11px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      display: flex;
      flex-direction: column;
      gap: 0.38rem;
    }

    .shadow-card { border-color: rgba(34, 211, 238, 0.3); }

    .ic-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.45rem;
    }

    .ic-title {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.45rem;
      strong { font-size: 0.98rem; color: var(--text-primary); }
    }

    .tag {
      font-size: 0.67rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 0.14rem 0.46rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.16);
      color: var(--accent-indigo);
    }

    .ipa { font-family: 'JetBrains Mono', monospace; font-size: 0.78rem; color: var(--accent-cyan); }
    .arrow { color: var(--text-muted); font-weight: 700; }
    .spoken-chip {
      padding: 0.14rem 0.5rem;
      border-radius: 7px;
      background: rgba(16, 185, 129, 0.16);
      color: var(--success);
      font-weight: 700;
      font-size: 0.84rem;
    }

    .lvl-badge {
      font-size: 0.72rem;
      font-weight: 700;
      padding: 0.16rem 0.52rem;
      border-radius: 999px;
      background: var(--bg-elevated);
      border: 1px solid var(--border);
    }

    .audio-btns {
      display: inline-flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.28rem;
    }

    .a-btn {
      padding: 0.22rem 0.5rem;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;

      &:hover { border-color: var(--accent-cyan); color: var(--text-primary); }
      &.save { border-color: rgba(16, 185, 129, 0.5); color: var(--success); }
    }

    .saved-mini {
      font-size: 0.7rem;
      font-weight: 700;
      color: var(--success);
      padding: 0.18rem 0.45rem;
    }

    .ic-meaning { font-size: 0.88rem; color: var(--text-primary); font-weight: 500; }
    .sent-main { font-size: 0.96rem; font-weight: 700; color: var(--text-primary); line-height: 1.5; }

    .ic-ex-row {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .ic-ex {
      font-size: 0.81rem;
      color: var(--text-secondary);
      line-height: 1.5;
      &.alt { color: var(--text-muted); }
    }

    .mini-audio {
      display: inline-flex;
      flex-shrink: 0;
      gap: 0.22rem;
    }

    .m-btn {
      padding: 0.14rem 0.42rem;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.67rem;
      font-weight: 700;
      cursor: pointer;

      &:hover { border-color: var(--accent-cyan); color: var(--text-primary); }
    }

    .ex-lbl { font-weight: 700; color: var(--accent-cyan); margin-right: 0.25rem; }

    .res-body {
      padding: 1rem 1.2rem;
      max-height: 540px;
      overflow-y: auto;
      font-size: 0.9rem;
      line-height: 1.7;
      color: var(--text-primary);

      :is(h1, h2, h3) { margin: 0.95rem 0 0.45rem; color: var(--accent-cyan); }
      table { width: 100%; border-collapse: collapse; margin: 0.7rem 0; font-size: 0.82rem; }
      th, td { border: 1px solid var(--border); padding: 0.45rem 0.6rem; text-align: left; }
      th { background: var(--bg-surface); }
      blockquote {
        border-left: 3px solid var(--accent-indigo);
        margin: 0.65rem 0;
        padding: 0.4rem 0.8rem;
        background: rgba(99, 102, 241, 0.08);
      }
    }
  `],
})
export class AiCoachComponent {
  readonly state = inject(CourseStateService);
  readonly coach = inject(AiCoachStateService);
  readonly ai = inject(GeminiAiService);
  readonly components = inject(ComponentsService);
  readonly tts = inject(PronunciationService);
  readonly vocab = inject(VocabularyService);
  private readonly transcripts = inject(TranscriptService);

  readonly sentenceLevelFilter = signal<'all' | 'casual' | 'fluent' | 'native'>('all');
  readonly menuOpen = signal(false);

  readonly modeCards: Array<{ id: CoachMode; icon: string; title: string; sub: string }> = [
    {
      id: 'vocab',
      icon: '📚',
      title: 'Vocabulary & Idioms',
      sub: 'High-value words & expressions with US/UK neural audio',
    },
    {
      id: 'sentences',
      icon: '💬',
      title: 'Key Everyday Sentences',
      sub: 'Casual · Fluent · Native-like levels with US/UK audio',
    },
    {
      id: 'grammar',
      icon: '📐',
      title: 'Grammar Breakdown',
      sub: 'Real structures from the video + natural usage tips',
    },
    {
      id: 'pronunciation',
      icon: '🗣️',
      title: 'Pronunciation & Shadowing',
      sub: 'Tricky sounds, connected speech & shadowing lines with audio',
    },
  ];

  readonly hasTranscript = computed(() => {
    const lec = this.state.activeLecture();
    return lec ? this.transcripts.hasTranscript(lec.id) : false;
  });

  readonly lessonCache = computed(() => {
    const lec = this.state.activeLecture();
    return lec ? this.coach.getLessonCache(lec.id) : {};
  });

  readonly vocabItems = computed(() => this.lessonCache().vocab ?? []);
  readonly sentenceItems = computed(() => this.lessonCache().sentences ?? []);
  readonly grammarHtml = computed(() => this.lessonCache().grammarHtml ?? '');
  readonly pronData = computed(() => this.lessonCache().pronunciation ?? null);

  readonly filteredSentences = computed(() => {
    const f = this.sentenceLevelFilter();
    const list = this.sentenceItems();
    return f === 'all' ? list : list.filter((s) => s.level === f);
  });

  readonly currentError = computed(() => {
    const lec = this.state.activeLecture();
    const mode = this.coach.activeMode();
    if (!lec || !mode) return '';
    return this.coach.getError(lec.id, mode);
  });

  isModeBusy(mode: CoachMode): boolean {
    const lec = this.state.activeLecture();
    return lec ? this.coach.isBusy(lec.id, mode) : false;
  }

  isModeReady(mode: CoachMode): boolean {
    const lec = this.state.activeLecture();
    return lec ? this.coach.hasCached(lec.id, mode) : false;
  }

  hasModeOutput(mode: CoachMode): boolean {
    return this.isModeReady(mode);
  }

  titleForMode(mode: CoachMode): string {
    const map: Record<CoachMode, string> = {
      vocab: 'High-Value Vocabulary & Idioms',
      sentences: 'Key Everyday Sentences',
      grammar: 'Grammar Breakdown',
      pronunciation: 'Pronunciation & Shadowing Practice',
    };
    return map[mode];
  }

  async openMode(mode: CoachMode): Promise<void> {
    const lec = this.state.activeLecture();
    if (!lec) return;
    this.menuOpen.set(false);
    this.sentenceLevelFilter.set('all');
    // If already saved for this lesson, open immediately without requiring AI check
    if (this.coach.hasCached(lec.id, mode)) {
      void this.coach.openOrGenerate(lec.id, lec.title, mode, false);
      return;
    }
    const ready = await this.components.ensureAiReady(() => {
      void this.coach.openOrGenerate(lec.id, lec.title, mode, false);
    });
    if (!ready) return;
    void this.coach.openOrGenerate(lec.id, lec.title, mode, false);
  }

  async regenerateMode(mode: CoachMode): Promise<void> {
    const lec = this.state.activeLecture();
    if (!lec) return;
    const ready = await this.components.ensureAiReady(() => {
      void this.coach.openOrGenerate(lec.id, lec.title, mode, true);
    });
    if (!ready) return;
    void this.coach.openOrGenerate(lec.id, lec.title, mode, true);
  }

  deleteMode(mode: CoachMode): void {
    const lec = this.state.activeLecture();
    if (!lec) return;
    this.coach.deleteMode(lec.id, mode);
  }

  saveSingleVocab(v: CoachVocabItem): void {
    const lec = this.state.activeLecture();
    const r = this.vocab.quickSave({
      term: v.term,
      category: v.category,
      meaningEn: v.meaningEn,
      meaningAr: v.meaningAr || '',
      contextSentence: v.lessonExample || v.everydayExample || '',
      notes: v.everydayExample ? `Everyday: ${v.everydayExample}` : '',
      lectureId: lec?.id || '',
      lectureTitle: lec?.title || '',
      playlistTitle: lec?.moduleTitle || 'English',
      timestampSeconds: this.state.currentVideoTime(),
    });
    if (r.added) {
      this.state.showToast(`✨ Saved "${v.term}" to Vocab Bank!`);
    }
  }
}
