import { Component, Input, OnChanges, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CourseStateService } from '../../services/course-state.service';
import { DictationQuizItem, GeminiAiService } from '../../services/gemini-ai.service';
import { PronunciationService } from '../../services/pronunciation.service';
import { TranscriptService } from '../../services/transcript.service';
import {
  VocabCategory,
  VocabItem,
  VocabStatus,
  VocabularyService,
} from '../../services/vocabulary.service';

type VaultMode = 'list' | 'flashcards' | 'dictation' | 'cloze';

interface TranscriptHit {
  lectureId: string;
  lectureTitle: string;
  playlistTitle: string;
  startSeconds: number;
  sentence: string;
  isSynced: boolean;
}

interface DiffWord {
  word: string;
  correct: boolean;
  expected?: string;
}

@Component({
  selector: 'app-vocab-vault',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="vault-root">
      <!-- Top Mode Bar -->
      <div class="vault-topbar">
        <div class="mode-pills">
          @if (viewContext === 'bank') {
            <button class="m-pill" [class.active]="mode() === 'list'" (click)="mode.set('list')">
              📋 All Vocabulary ({{ vocab.totalCount() }})
            </button>
            <button class="m-pill" [class.active]="mode() === 'flashcards'" (click)="openFlashcards()">
              🃏 Flashcards Review
            </button>
          } @else {
            <button class="m-pill" [class.active]="mode() === 'dictation'" (click)="openDictation()">
              ✍️ Dictation Quiz
            </button>
            <button class="m-pill" [class.active]="mode() === 'cloze'" (click)="openCloze()">
              🧩 Cloze (Fill-in-the-Blank)
            </button>
            <button class="m-pill" [class.active]="mode() === 'flashcards'" (click)="openFlashcards()">
              🃏 Quick Flashcards
            </button>
          }
        </div>

        <div class="vault-top-right">
          @if (tts.neuralReady()) {
            <span class="tts-badge" title="Piper Neural Offline TTS (US & UK) is active">
              🎙️ Neural Voice Ready
            </span>
          }
          @if (viewContext === 'bank') {
            <button class="v-btn primary" (click)="showAddForm.set(!showAddForm())">
              {{ showAddForm() ? '✕ Close' : '+ Add Word / Phrase' }}
            </button>
            @if (vocab.totalCount() > 0) {
              <button class="v-btn" (click)="downloadAnki()" title="Export to Anki (.tsv)">
                ⬇ Anki .tsv
              </button>
              <button class="v-btn" (click)="downloadCsv()" title="Export to Excel / CSV">
                ⬇ CSV
              </button>
            }
          }
        </div>
      </div>

      <!-- Quick Add Form -->
      @if (showAddForm()) {
        <div class="add-card">
          <div class="add-grid">
            <input
              type="text"
              placeholder="Word, idiom, or phrasal verb (e.g. figure out)..."
              [ngModel]="draftTerm()"
              (ngModelChange)="draftTerm.set($event)"
            />
            <select [ngModel]="draftCategory()" (ngModelChange)="draftCategory.set($event)">
              <option value="word">Word</option>
              <option value="phrasal-verb">Phrasal Verb</option>
              <option value="idiom">Idiom</option>
              <option value="collocation">Collocation</option>
              <option value="phrase">Phrase</option>
            </select>
            <input
              type="text"
              dir="rtl"
              placeholder="المعنى بالعربي..."
              [ngModel]="draftMeaningAr()"
              (ngModelChange)="draftMeaningAr.set($event)"
            />
            <input
              type="text"
              placeholder="Simple English meaning (optional)..."
              [ngModel]="draftMeaningEn()"
              (ngModelChange)="draftMeaningEn.set($event)"
            />
          </div>
          <input
            type="text"
            class="full-input"
            placeholder="Context sentence from the lesson (optional)..."
            [ngModel]="draftSentence()"
            (ngModelChange)="draftSentence.set($event)"
          />
          <div class="add-actions">
            <button class="v-btn primary" (click)="saveManualWord()">✓ Save to Vault</button>
            <button class="v-btn" (click)="showAddForm.set(false)">Cancel</button>
          </div>
        </div>
      }

      <!-- ==================== 1. VAULT LIST ==================== -->
      @if (mode() === 'list') {
        <div class="filter-bar">
          <div class="v-search">
            <span>🔍</span>
            <input
              type="text"
              placeholder="Search words, meanings, or sentences..."
              [value]="searchQuery()"
              (input)="searchQuery.set($any($event.target).value)"
            />
          </div>

          <div class="status-pills">
            <button class="s-pill" [class.active]="statusFilter() === 'all'" (click)="statusFilter.set('all')">
              All ({{ vocab.totalCount() }})
            </button>
            <button class="s-pill" [class.active]="statusFilter() === 'new'" (click)="statusFilter.set('new')">
              🆕 New ({{ vocab.newCount() }})
            </button>
            <button class="s-pill" [class.active]="statusFilter() === 'learning'" (click)="statusFilter.set('learning')">
              📖 Learning ({{ vocab.learningCount() }})
            </button>
            <button class="s-pill" [class.active]="statusFilter() === 'mastered'" (click)="statusFilter.set('mastered')">
              ✅ Mastered ({{ vocab.masteredCount() }})
            </button>
            <button
              class="s-pill"
              [class.active]="onlyCurrentLesson()"
              (click)="onlyCurrentLesson.set(!onlyCurrentLesson())"
              title="Show only vocabulary saved from the current video"
            >
              🎬 This Lesson
            </button>
          </div>
        </div>

        <div class="vault-list">
          @for (item of filteredItems(); track item.id) {
            <div class="vocab-card" [class.mastered]="item.status === 'mastered'">
              <div class="vc-head">
                <div class="vc-title-wrap">
                  <strong class="vc-term">{{ item.term }}</strong>
                  <span class="cat-badge">{{ item.category }}</span>
                  <button
                    class="status-badge"
                    [class]="'status-' + item.status"
                    (click)="vocab.cycleStatus(item.id)"
                    title="Click to cycle status: New → Learning → Mastered"
                  >
                    {{ item.status === 'new' ? '🆕 New' : item.status === 'learning' ? '📖 Learning' : '✅ Mastered' }}
                  </button>
                </div>

                <div class="vc-tools">
                  <button
                    class="t-btn"
                    (click)="tts.speak(item.term, 'us', false)"
                    title="Pronounce in American English (US)"
                  >
                    🔊 US
                  </button>
                  <button
                    class="t-btn"
                    (click)="tts.speak(item.term, 'uk', false)"
                    title="Pronounce in British English (UK)"
                  >
                    🔊 UK
                  </button>
                  <button
                    class="t-btn"
                    (click)="tts.speak(item.term, 'us', true)"
                    title="Slow clear pronunciation"
                  >
                    🐢
                  </button>
                  @if (item.lectureId) {
                    <button
                      class="t-btn"
                      (click)="jumpToOriginalClip(item)"
                      [title]="'Jump to ' + formatTime(item.timestampSeconds) + ' in ' + item.lectureTitle"
                    >
                      🎬 {{ formatTime(item.timestampSeconds) }}
                    </button>
                  }
                  <button
                    class="t-btn accent"
                    [disabled]="vocab.aiFillingIds().has(item.id)"
                    (click)="aiFillWord(item)"
                    title="Auto-fill English & Arabic meaning, category, and usage notes with Gemini AI"
                  >
                    {{ vocab.aiFillingIds().has(item.id) ? '⏳ AI...' : '✨ AI Fill' }}
                  </button>
                  <button
                    class="t-btn accent"
                    (click)="findOccurrences(item)"
                    title="Search this word across ALL playlists & videos"
                  >
                    🔎 Appears in...
                  </button>
                  <button
                    class="t-btn"
                    (click)="startEdit(item)"
                    title="Edit meaning & notes"
                  >
                    ✏️
                  </button>
                  <button
                    class="t-btn danger"
                    (click)="vocab.deleteItem(item.id)"
                    title="Delete word"
                  >
                    🗑
                  </button>
                </div>
              </div>

              @if (editingId() === item.id) {
                <div class="edit-inline">
                  <div class="edit-row">
                    <input
                      type="text"
                      placeholder="Term"
                      [ngModel]="editTerm()"
                      (ngModelChange)="editTerm.set($event)"
                    />
                    <select [ngModel]="editCategory()" (ngModelChange)="editCategory.set($event)">
                      <option value="word">Word</option>
                      <option value="phrasal-verb">Phrasal Verb</option>
                      <option value="idiom">Idiom</option>
                      <option value="collocation">Collocation</option>
                      <option value="phrase">Phrase</option>
                    </select>
                    <input
                      type="text"
                      dir="rtl"
                      placeholder="المعنى بالعربي"
                      [ngModel]="editMeaningAr()"
                      (ngModelChange)="editMeaningAr.set($event)"
                    />
                    <input
                      type="text"
                      placeholder="English meaning"
                      [ngModel]="editMeaningEn()"
                      (ngModelChange)="editMeaningEn.set($event)"
                    />
                  </div>
                  <input
                    type="text"
                    class="full-input"
                    placeholder="Context sentence"
                    [ngModel]="editSentence()"
                    (ngModelChange)="editSentence.set($event)"
                  />
                  <input
                    type="text"
                    class="full-input"
                    placeholder="Usage notes..."
                    [ngModel]="editNotes()"
                    (ngModelChange)="editNotes.set($event)"
                  />
                  <div class="add-actions">
                    <button class="v-btn primary" (click)="commitEdit(item.id)">✓ Save</button>
                    <button class="v-btn" (click)="editingId.set(null)">Cancel</button>
                  </div>
                </div>
              } @else {
                @if (item.meaningAr || item.meaningEn) {
                  <div class="vc-meanings">
                    @if (item.meaningAr) {
                      <span class="meaning-ar" dir="rtl">{{ item.meaningAr }}</span>
                    }
                    @if (item.meaningEn) {
                      <span class="meaning-en">{{ item.meaningEn }}</span>
                    }
                  </div>
                }

                @if (item.contextSentence) {
                  <div class="vc-context">
                    <span class="ctx-quote">“{{ item.contextSentence }}”</span>
                    <button
                      class="mini-speak"
                      (click)="tts.speak(item.contextSentence, 'us', false)"
                      title="Listen to full sentence"
                    >
                      🔊
                    </button>
                  </div>
                }

                @if (item.notes) {
                  <div class="vc-notes">💡 {{ item.notes }}</div>
                }

                <div class="vc-meta">
                  <span>{{ item.playlistTitle }}</span>
                  @if (item.lectureTitle) {
                    <span>•</span>
                    <span>{{ item.lectureTitle }}</span>
                  }
                </div>
              }

              <!-- Appears in X Videos Drawer -->
              @if (occurrencesItemId() === item.id) {
                <div class="occ-panel">
                  <div class="occ-head">
                    @if (occurrencesLoading()) {
                      <span>Searching across all playlists...</span>
                    } @else {
                      <strong>
                        Appears in {{ occurrencesVideoCount() }} video(s) ({{ occurrencesHits().length }} mentions)
                      </strong>
                    }
                    <button class="t-btn" (click)="occurrencesItemId.set(null)">✕</button>
                  </div>
                  @if (!occurrencesLoading()) {
                    <div class="occ-list">
                      @for (hit of occurrencesHits(); track $index) {
                        <button class="occ-item" (click)="jumpToHit(hit)">
                          <div class="occ-meta">
                            <span class="occ-pl">{{ hit.playlistTitle }}</span>
                            <span>•</span>
                            <span class="occ-lec">{{ hit.lectureTitle }}</span>
                            @if (hit.isSynced) {
                              <span class="occ-time">{{ formatTime(hit.startSeconds) }}</span>
                            }
                          </div>
                          <div class="occ-sent">“{{ hit.sentence }}”</div>
                        </button>
                      } @empty {
                        <div class="occ-empty">No other occurrences found in scanned transcripts.</div>
                      }
                    </div>
                  }
                </div>
              }
            </div>
          } @empty {
            <div class="empty-vault">
              <div class="empty-icon">📚</div>
              <h4>Your Vocabulary Vault is empty</h4>
              <p>
                Click any word in the floating <strong>CC</strong> subtitles, highlight any phrase in the
                <strong>Transcript</strong> tab, or click <strong>+ Add Word / Phrase</strong> above.
              </p>
            </div>
          }
        </div>
      }

      <!-- ==================== 2. FLASHCARDS ==================== -->
      @if (mode() === 'flashcards') {
        @if (flashcardDeck().length > 0 && currentCard(); as card) {
          <div class="practice-wrap">
            <div class="practice-head">
              <span>Card {{ (cardIndex() % flashcardDeck().length) + 1 }} of {{ flashcardDeck().length }}</span>
              <div class="quiz-head-right">
                <span class="cat-badge">{{ card.category }}</span>
                <button class="v-btn" (click)="prevCard()">← Prev</button>
                <button class="v-btn" (click)="nextCard()">Next →</button>
              </div>
            </div>

            <div class="flashcard" [class.flipped]="cardFlipped()" (click)="cardFlipped.set(!cardFlipped())">
              <div class="fc-front">
                <div class="fc-term">{{ card.term }}</div>
                <div class="fc-audio" (click)="$event.stopPropagation()">
                  <button class="t-btn" (click)="tts.speak(card.term, 'us', false)">🔊 US</button>
                  <button class="t-btn" (click)="tts.speak(card.term, 'uk', false)">🔊 UK</button>
                  <button class="t-btn" (click)="tts.speak(card.term, 'us', true)">🐢 Slow</button>
                </div>
                @if (card.contextSentence) {
                  <p class="fc-sentence">“{{ card.contextSentence }}”</p>
                }
                <span class="fc-hint">Click card to reveal meaning</span>
              </div>

              @if (cardFlipped()) {
                <div class="fc-back">
                  @if (card.meaningAr) {
                    <div class="fc-ar" dir="rtl">{{ card.meaningAr }}</div>
                  }
                  @if (card.meaningEn) {
                    <div class="fc-en">{{ card.meaningEn }}</div>
                  }
                  @if (!card.meaningAr && !card.meaningEn) {
                    <div class="fc-en muted">No meaning added yet — edit this word in My Vault.</div>
                  }
                  @if (card.notes) {
                    <div class="fc-notes">💡 {{ card.notes }}</div>
                  }
                </div>
              }
            </div>

            <div class="fc-rate-row">
              <button class="rate-btn again" (click)="rateCard(card, 'new')">🔁 Again (New)</button>
              <button class="rate-btn good" (click)="rateCard(card, 'learning')">📖 Learning</button>
              <button class="rate-btn easy" (click)="rateCard(card, 'mastered')">✅ Mastered</button>
            </div>
          </div>
        } @else {
          <div class="empty-vault">
            <div class="empty-icon">🃏</div>
            <h4>Save a few words first to practice Flashcards!</h4>
          </div>
        }
      }

      <!-- ==================== 3. DICTATION QUIZ ==================== -->
      @if (mode() === 'dictation') {
        <div class="practice-wrap">
          <div class="practice-head">
            <div class="quiz-head-left">
              <span>✍️ <strong>Video Key-Words Dictation Quiz</strong></span>
              @if (dictationPool().length > 0) {
                <span class="cat-badge">
                  Q {{ (dictationIdx() % dictationPool().length) + 1 }} / {{ dictationPool().length }}
                  · Score: {{ dictationQuizCorrect() }}/{{ dictationQuizAttempted() }}
                </span>
              }
            </div>
            <div class="quiz-head-right">
              <button
                class="v-btn"
                [class.primary]="dictationStyle() === 'word'"
                (click)="setDictationStyle('word')"
                title="Listen & spell the important key word/phrase"
              >
                🔤 Key Word
              </button>
              <button
                class="v-btn"
                [class.primary]="dictationStyle() === 'sentence'"
                (click)="setDictationStyle('sentence')"
                title="Listen & type the full short sentence"
              >
                💬 Sentence
              </button>
              <button
                class="v-btn primary"
                [disabled]="aiQuizLoading()"
                (click)="generateAiVideoQuiz()"
                title="Use Gemini AI to pick the 10 most important words from the current video"
              >
                {{ aiQuizLoading() ? '⏳ Generating...' : '✨ AI Quiz from Video' }}
              </button>
            </div>
          </div>

          @if (dictationTarget(); as target) {
            <div class="cloze-card">
              <div class="dict-controls">
                <button class="v-btn primary" (click)="speakDictationTarget('us', false)">
                  🔊 Play US
                </button>
                <button class="v-btn" (click)="speakDictationTarget('uk', false)">
                  🔊 Play UK
                </button>
                <button class="v-btn" (click)="speakDictationTarget('us', true)">
                  🐢 Slow
                </button>
                @if (dictationStyle() === 'word' && target.sentence) {
                  <button class="v-btn" (click)="tts.speak(target.sentence, 'us', false)">
                    💬 Hear in Sentence
                  </button>
                }
                <button class="v-btn" (click)="nextDictationSentence()">
                  Next →
                </button>
              </div>

              <div class="dict-hint-box">
                @if (dictationStyle() === 'word') {
                  <div class="letter-mask">{{ maskedLetters(target.term) }}</div>
                }
                @if (target.meaningEn) {
                  <div class="cloze-hint">💡 <span>{{ target.meaningEn }}</span></div>
                }
              </div>

              <div class="cloze-input-row">
                <input
                  type="text"
                  [placeholder]="dictationStyle() === 'word' ? 'Type the word or phrase you heard...' : 'Type the full sentence you heard...'"
                  [ngModel]="dictationInput()"
                  (ngModelChange)="dictationInput.set($event)"
                  (keydown.enter)="checkDictation()"
                />
                <button class="v-btn primary" (click)="checkDictation()">✓ Check</button>
                <button class="v-btn" (click)="dictationReveal.set(!dictationReveal())">
                  {{ dictationReveal() ? '🙈' : '👁' }}
                </button>
              </div>

              @if (dictationChecked()) {
                <div class="dict-result" style="margin-top: 0.7rem;">
                  <div class="dict-score">
                    @if (dictationScore() === 100) {
                      <span style="color: var(--success);">✅ Spot on! 100%</span>
                    } @else {
                      <span>Accuracy: <strong>{{ dictationScore() }}%</strong></span>
                    }
                    @if (!vocab.hasTerm(target.term)) {
                      <button class="t-btn accent" style="margin-left: 0.6rem;" (click)="saveQuizWordToVault(target)">
                        + Save "{{ target.term }}" to Vault
                      </button>
                    }
                  </div>
                  <div class="diff-words">
                    @for (d of dictationDiff(); track $index) {
                      <span class="diff-chip" [class.ok]="d.correct" [class.miss]="!d.correct">
                        {{ d.word }}
                      </span>
                    }
                  </div>
                </div>
              }

              @if (dictationReveal()) {
                <div class="reveal-box" style="margin-top: 0.6rem;">
                  <div><strong>Answer:</strong> {{ dictationStyle() === 'word' ? target.term : target.sentence }}</div>
                  @if (target.meaningAr) {
                    <div dir="rtl" style="color: var(--accent-cyan); margin-top: 0.2rem;">{{ target.meaningAr }}</div>
                  }
                  @if (dictationStyle() === 'word' && target.sentence) {
                    <div style="font-style: italic; color: var(--text-secondary); margin-top: 0.2rem;">“{{ target.sentence }}”</div>
                  }
                </div>
              }
            </div>
          } @else {
            <div class="empty-vault">
              <div class="empty-icon">✍️</div>
              <h4>Ready to start your Video Dictation Quiz!</h4>
              <p>Click <strong>✨ AI Quiz from Video</strong> above to extract the most important words from this lesson.</p>
            </div>
          }
        </div>
      }

      <!-- ==================== 4. CLOZE QUIZ ==================== -->
      @if (mode() === 'cloze') {
        <div class="practice-wrap">
          <div class="practice-head">
            <span>🧩 Fill in the missing important word from lesson context</span>
            <div class="quiz-head-right">
              <button
                class="v-btn primary"
                [disabled]="aiQuizLoading()"
                (click)="generateAiVideoQuiz()"
              >
                {{ aiQuizLoading() ? '⏳ Generating...' : '✨ AI Quiz from Video' }}
              </button>
              <button class="v-btn" (click)="nextCloze()">↻ Next Question</button>
            </div>
          </div>

          @if (clozeItem(); as cl) {
            <div class="cloze-card">
              <p class="cloze-sentence">{{ clozeMaskedSentence() }}</p>

              @if (cl.meaningAr || cl.meaningEn) {
                <div class="cloze-hint">
                  <span>💡 Hint:</span>
                  @if (cl.meaningEn) { <span>{{ cl.meaningEn }}</span> }
                  @if (cl.meaningAr) { <span dir="rtl">({{ cl.meaningAr }})</span> }
                </div>
              }

              <div class="cloze-input-row">
                <input
                  type="text"
                  placeholder="Type the missing word or phrase..."
                  [ngModel]="clozeAnswer()"
                  (ngModelChange)="clozeAnswer.set($event)"
                  (keydown.enter)="checkCloze()"
                />
                <button class="v-btn primary" (click)="checkCloze()">Check</button>
                <button class="v-btn" (click)="tts.speak(cl.sentence, 'us', false)" title="Hear full sentence">
                  🔊
                </button>
              </div>

              @if (clozeResult(); as res) {
                <div class="cloze-feedback" [class.ok]="res === 'correct'" [class.miss]="res === 'wrong'">
                  @if (res === 'correct') {
                    ✅ Correct! <strong>{{ cl.term }}</strong>
                  } @else {
                    ❌ Answer: <strong>{{ cl.term }}</strong>
                  }
                </div>
              }
            </div>
          } @else {
            <div class="empty-vault">
              <div class="empty-icon">🧩</div>
              <h4>No Cloze sentences ready yet</h4>
              <p>Click <strong>✨ AI Quiz from Video</strong> above or save words from subtitles.</p>
            </div>
          }
        </div>
      }
    </div>
  `,
  styles: [`
    .vault-root {
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
      padding: 0.9rem 1rem 1.4rem;
    }

    .vault-topbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.6rem;
    }

    .mode-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
    }

    .m-pill {
      padding: 0.38rem 0.78rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover { border-color: var(--accent-indigo); color: var(--text-primary); }
      &.active {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
      }
    }

    .vault-top-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
    }

    .tts-badge {
      padding: 0.25rem 0.55rem;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.14);
      border: 1px solid rgba(16, 185, 129, 0.4);
      color: var(--success);
      font-size: 0.7rem;
      font-weight: 700;
    }

    .v-btn {
      padding: 0.36rem 0.72rem;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.76rem;
      font-weight: 600;
      cursor: pointer;

      &:hover { border-color: var(--accent-indigo); }
      &.primary {
        background: var(--accent-indigo);
        border-color: var(--accent-indigo);
        color: #fff;
      }
    }

    .add-card, .edit-inline {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 0.75rem;
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
    }

    .add-grid, .edit-row {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
      gap: 0.45rem;
    }

    .add-card input, .add-card select, .edit-inline input, .edit-inline select, .cloze-input-row input {
      padding: 0.46rem 0.65rem;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.8rem;
      outline: none;

      &:focus { border-color: var(--accent-indigo); }
    }

    .full-input { width: 100%; }
    .add-actions { display: flex; gap: 0.4rem; }

    .filter-bar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.6rem;
    }

    .v-search {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex: 1;
      min-width: 220px;
      padding: 0.38rem 0.65rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);

      input {
        flex: 1;
        border: none;
        background: transparent;
        color: var(--text-primary);
        font-size: 0.8rem;
        outline: none;
      }
    }

    .status-pills { display: flex; flex-wrap: wrap; gap: 0.3rem; }
    .s-pill {
      padding: 0.28rem 0.6rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.72rem;
      font-weight: 600;
      cursor: pointer;

      &.active {
        border-color: var(--accent-cyan);
        color: var(--text-primary);
        background: rgba(34, 211, 238, 0.14);
      }
    }

    .vault-list {
      display: flex;
      flex-direction: column;
      gap: 0.55rem;
    }

    .vocab-card {
      background: var(--bg-elevated);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 0.72rem 0.88rem;
      display: flex;
      flex-direction: column;
      gap: 0.4rem;

      &.mastered { border-color: rgba(16, 185, 129, 0.38); }
    }

    .vc-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .vc-title-wrap {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.45rem;
    }

    .vc-term {
      font-size: 1.02rem;
      color: var(--text-primary);
    }

    .cat-badge {
      font-size: 0.66rem;
      font-weight: 700;
      text-transform: uppercase;
      padding: 0.14rem 0.45rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.16);
      color: var(--accent-indigo);
    }

    .status-badge {
      font-size: 0.7rem;
      font-weight: 700;
      padding: 0.14rem 0.52rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-secondary);
      cursor: pointer;

      &.status-learning { border-color: rgba(245, 158, 11, 0.5); color: var(--warning); }
      &.status-mastered { border-color: rgba(16, 185, 129, 0.5); color: var(--success); }
    }

    .vc-tools { display: flex; flex-wrap: wrap; gap: 0.28rem; }

    .t-btn {
      padding: 0.24rem 0.48rem;
      border-radius: 7px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.72rem;
      font-weight: 600;
      cursor: pointer;

      &:hover { border-color: var(--accent-indigo); color: var(--text-primary); }
      &.accent { border-color: rgba(34, 211, 238, 0.45); color: var(--accent-cyan); }
      &.danger:hover { border-color: var(--danger); color: var(--danger); }
    }

    .vc-meanings {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.6rem;
    }

    .meaning-ar {
      font-family: 'Cairo', sans-serif;
      font-size: 0.92rem;
      font-weight: 700;
      color: var(--accent-cyan);
    }

    .meaning-en {
      font-size: 0.84rem;
      color: var(--text-secondary);
    }

    .vc-context {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.83rem;
      color: var(--text-secondary);
      font-style: italic;
    }

    .mini-speak {
      border: none;
      background: transparent;
      cursor: pointer;
      font-size: 0.82rem;
    }

    .vc-notes {
      font-size: 0.78rem;
      color: var(--text-muted);
    }

    .vc-meta {
      display: flex;
      gap: 0.4rem;
      font-size: 0.7rem;
      color: var(--text-muted);
    }

    .occ-panel {
      margin-top: 0.35rem;
      padding: 0.6rem 0.7rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid rgba(34, 211, 238, 0.3);
    }

    .occ-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.78rem;
      margin-bottom: 0.45rem;
    }

    .occ-list {
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
      max-height: 220px;
      overflow-y: auto;
    }

    .occ-item {
      text-align: left;
      padding: 0.42rem 0.58rem;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      cursor: pointer;

      &:hover { border-color: var(--accent-cyan); }
    }

    .occ-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 0.35rem;
      font-size: 0.69rem;
      color: var(--text-muted);
      margin-bottom: 0.18rem;
    }

    .occ-time { color: var(--accent-cyan); font-weight: 700; }
    .occ-sent { font-size: 0.8rem; color: var(--text-secondary); }
    .occ-empty { font-size: 0.78rem; color: var(--text-muted); padding: 0.4rem 0; }

    /* Practice Views */
    .practice-wrap {
      display: flex;
      flex-direction: column;
      gap: 0.8rem;
      max-width: 760px;
      margin: 0 auto;
      width: 100%;
    }

    .practice-head {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 0.82rem;
      color: var(--text-secondary);
    }

    .flashcard {
      min-height: 230px;
      padding: 1.5rem;
      border-radius: 16px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.8rem;
      cursor: pointer;
      text-align: center;
    }

    .fc-term { font-size: 1.7rem; font-weight: 800; color: var(--text-primary); }
    .fc-audio { display: flex; gap: 0.4rem; }
    .fc-sentence { font-size: 0.92rem; color: var(--text-secondary); font-style: italic; max-width: 560px; margin: 0; }
    .fc-hint { font-size: 0.72rem; color: var(--text-muted); }

    .fc-back {
      width: 100%;
      padding-top: 0.9rem;
      border-top: 1px dashed var(--border);
      display: flex;
      flex-direction: column;
      gap: 0.4rem;
    }

    .fc-ar { font-family: 'Cairo', sans-serif; font-size: 1.25rem; font-weight: 800; color: var(--accent-cyan); }
    .fc-en { font-size: 0.95rem; color: var(--text-primary); &.muted { color: var(--text-muted); } }
    .fc-notes { font-size: 0.8rem; color: var(--text-muted); }

    .fc-rate-row { display: flex; justify-content: center; gap: 0.55rem; }
    .rate-btn {
      padding: 0.48rem 0.95rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;

      &.again:hover { border-color: var(--danger); color: var(--danger); }
      &.good:hover { border-color: var(--warning); color: var(--warning); }
      &.easy:hover { border-color: var(--success); color: var(--success); }
    }

    .dict-controls, .dict-actions { display: flex; flex-wrap: wrap; gap: 0.45rem; }

    .quiz-head-left, .quiz-head-right {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 0.4rem;
    }

    .dict-hint-box {
      margin: 0.75rem 0;
      display: flex;
      flex-direction: column;
      gap: 0.35rem;
    }

    .letter-mask {
      font-family: 'JetBrains Mono', monospace;
      font-size: 1.25rem;
      font-weight: 800;
      letter-spacing: 0.16em;
      color: var(--accent-cyan);
    }
    .dict-input {
      width: 100%;
      padding: 0.75rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.95rem;
      font-family: inherit;
      resize: vertical;
      outline: none;

      &:focus { border-color: var(--accent-indigo); }
    }

    .dict-result, .reveal-box, .cloze-card {
      padding: 0.9rem 1rem;
      border-radius: 12px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
    }

    .dict-score { font-size: 0.86rem; margin-bottom: 0.5rem; }
    .diff-words { display: flex; flex-wrap: wrap; gap: 0.35rem; }
    .diff-chip {
      padding: 0.2rem 0.48rem;
      border-radius: 6px;
      font-size: 0.85rem;
      font-weight: 700;

      &.ok { background: rgba(16, 185, 129, 0.2); color: var(--success); }
      &.miss { background: rgba(239, 68, 68, 0.22); color: var(--danger); text-decoration: underline wavy; }
    }

    .cloze-sentence { font-size: 1.15rem; font-weight: 600; line-height: 1.65; margin: 0 0 0.6rem; }
    .cloze-hint { display: flex; gap: 0.45rem; font-size: 0.84rem; color: var(--accent-cyan); margin-bottom: 0.75rem; }
    .cloze-input-row { display: flex; gap: 0.45rem; }
    .cloze-input-row input { flex: 1; }
    .cloze-feedback {
      margin-top: 0.7rem;
      padding: 0.5rem 0.75rem;
      border-radius: 8px;
      font-size: 0.88rem;
      &.ok { background: rgba(16, 185, 129, 0.16); color: var(--success); }
      &.miss { background: rgba(239, 68, 68, 0.16); color: var(--danger); }
    }

    .empty-vault {
      text-align: center;
      padding: 2.2rem 1rem;
      color: var(--text-muted);
      .empty-icon { font-size: 2.2rem; margin-bottom: 0.4rem; }
      h4 { margin: 0 0 0.3rem; color: var(--text-primary); }
      p { margin: 0; font-size: 0.84rem; }
    }
  `],
})
export class VocabVaultComponent implements OnChanges {
  @Input() viewContext: 'bank' | 'lesson-quiz' = 'bank';

  readonly vocab = inject(VocabularyService);
  readonly state = inject(CourseStateService);
  readonly tts = inject(PronunciationService);
  readonly ai = inject(GeminiAiService);
  private readonly transcripts = inject(TranscriptService);

  readonly mode = signal<VaultMode>('list');

  ngOnChanges(): void {
    if (this.viewContext === 'lesson-quiz') {
      if (this.mode() === 'list') {
        this.openDictation();
      }
    } else if (this.mode() === 'dictation' || this.mode() === 'cloze') {
      this.mode.set('list');
    }
  }
  readonly searchQuery = signal('');
  readonly statusFilter = signal<'all' | VocabStatus>('all');
  readonly onlyCurrentLesson = signal(false);

  // Add form
  readonly showAddForm = signal(false);
  readonly draftTerm = signal('');
  readonly draftCategory = signal<VocabCategory>('word');
  readonly draftMeaningAr = signal('');
  readonly draftMeaningEn = signal('');
  readonly draftSentence = signal('');

  // Inline edit
  readonly editingId = signal<string | null>(null);
  readonly editTerm = signal('');
  readonly editCategory = signal<VocabCategory>('word');
  readonly editMeaningAr = signal('');
  readonly editMeaningEn = signal('');
  readonly editSentence = signal('');
  readonly editNotes = signal('');

  // Appears in X Videos
  readonly occurrencesItemId = signal<string | null>(null);
  readonly occurrencesLoading = signal(false);
  readonly occurrencesHits = signal<TranscriptHit[]>([]);
  readonly occurrencesVideoCount = computed(() => {
    const ids = new Set(this.occurrencesHits().map((h) => h.lectureId));
    return ids.size;
  });

  // Flashcards
  readonly cardIndex = signal(0);
  readonly cardFlipped = signal(false);

  // Dictation & AI Video Quiz
  readonly aiQuizItems = signal<DictationQuizItem[]>([]);
  readonly aiQuizLoading = signal(false);
  readonly dictationStyle = signal<'word' | 'sentence'>('word');
  readonly dictationIdx = signal(0);
  readonly dictationInput = signal('');
  readonly dictationDiff = signal<DiffWord[]>([]);
  readonly dictationScore = signal(0);
  readonly dictationChecked = signal(false);
  readonly dictationReveal = signal(false);
  readonly dictationQuizCorrect = signal(0);
  readonly dictationQuizAttempted = signal(0);

  // Cloze
  readonly clozeIdx = signal(0);
  readonly clozeAnswer = signal('');
  readonly clozeResult = signal<'correct' | 'wrong' | null>(null);

  readonly filteredItems = computed<VocabItem[]>(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const st = this.statusFilter();
    const onlyCurr = this.onlyCurrentLesson();
    const activeId = this.state.activeLecture()?.id;

    return this.vocab.items().filter((i) => {
      if (st !== 'all' && i.status !== st) return false;
      if (onlyCurr && activeId && i.lectureId !== activeId) return false;
      if (
        q &&
        !i.term.toLowerCase().includes(q) &&
        !i.meaningAr.toLowerCase().includes(q) &&
        !(i.meaningEn || '').toLowerCase().includes(q) &&
        !i.contextSentence.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  });

  readonly flashcardDeck = computed<VocabItem[]>(() => {
    const all = this.vocab.items();
    const notMastered = all.filter((i) => i.status !== 'mastered');
    return notMastered.length > 0 ? notMastered : all;
  });

  readonly currentCard = computed<VocabItem | null>(() => {
    const deck = this.flashcardDeck();
    if (!deck.length) return null;
    return deck[this.cardIndex() % deck.length] ?? deck[0];
  });

  readonly dictationPool = computed<DictationQuizItem[]>(() => {
    // 1. Prefer Gemini AI-generated key words quiz for the current video
    const aiItems = this.aiQuizItems();
    if (aiItems.length > 0) return aiItems;

    // 2. Fallback: Saved Vocabulary Vault items
    const vaultItems = this.vocab.items();
    if (vaultItems.length > 0) {
      return vaultItems.map((i) => ({
        term: i.term,
        meaningEn: i.meaningEn || '',
        meaningAr: i.meaningAr || '',
        sentence: i.contextSentence || i.term,
      }));
    }

    // 3. Offline instant fallback: extract distinctive key words (6+ letters) from current video's transcript
    const lec = this.state.activeLecture();
    const cues = lec ? this.transcripts.getForLecture(lec.id) : [];
    if (!cues.length) return [];

    const stopWords = new Set([
      'really', 'actually', 'because', 'something', 'anything', 'everything', 'everyone',
      'everybody', 'english', 'listening', 'practice', 'video', 'youtube', 'channel',
      'subscribe', 'remember', 'different', 'important', 'people', 'things', 'around',
      'always', 'before', 'without', 'through', 'should', 'would', 'could', 'about', 'their', 'there'
    ]);

    const seen = new Set<string>();
    const extracted: DictationQuizItem[] = [];
    for (const cue of cues) {
      const words = cue.text.match(/\b[a-zA-Z]{6,}\b/g) || [];
      for (const w of words) {
        const lower = w.toLowerCase();
        if (stopWords.has(lower) || seen.has(lower)) continue;
        seen.add(lower);
        extracted.push({
          term: lower,
          meaningEn: 'Key word from this video transcript',
          meaningAr: '',
          sentence: cue.text,
        });
        if (extracted.length >= 12) return extracted;
      }
    }
    return extracted;
  });

  readonly dictationTarget = computed<DictationQuizItem | null>(() => {
    const pool = this.dictationPool();
    if (!pool.length) return null;
    return pool[this.dictationIdx() % pool.length];
  });

  readonly clozePool = computed<DictationQuizItem[]>(() => {
    const aiItems = this.aiQuizItems().filter(
      (i) => i.sentence && i.sentence.toLowerCase().includes(i.term.toLowerCase())
    );
    if (aiItems.length > 0) return aiItems;

    return this.vocab
      .items()
      .filter(
        (i) =>
          i.contextSentence.trim().length > 0 &&
          i.contextSentence.toLowerCase().includes(i.term.toLowerCase())
      )
      .map((i) => ({
        term: i.term,
        meaningEn: i.meaningEn || '',
        meaningAr: i.meaningAr || '',
        sentence: i.contextSentence,
      }));
  });

  readonly clozeItem = computed<DictationQuizItem | null>(() => {
    const pool = this.clozePool();
    if (!pool.length) return null;
    return pool[this.clozeIdx() % pool.length];
  });

  readonly clozeMaskedSentence = computed(() => {
    const item = this.clozeItem();
    if (!item) return '';
    const escaped = item.term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return item.sentence.replace(new RegExp(escaped, 'gi'), '________');
  });

  saveManualWord(): void {
    const term = this.draftTerm().trim();
    if (!term) return;
    const lec = this.state.activeLecture();
    const res = this.vocab.quickSave({
      term,
      category: this.draftCategory(),
      meaningAr: this.draftMeaningAr().trim(),
      meaningEn: this.draftMeaningEn().trim(),
      contextSentence: this.draftSentence().trim(),
      lectureId: lec?.id || '',
      lectureTitle: lec?.title || '',
      playlistTitle: lec?.moduleTitle || 'Manual',
      timestampSeconds: this.state.currentVideoTime(),
    });
    this.draftTerm.set('');
    this.draftMeaningAr.set('');
    this.draftMeaningEn.set('');
    this.draftSentence.set('');
    this.showAddForm.set(false);
    this.state.showToast(res.added ? `✨ Added "${res.item.term}"` : `"${res.item.term}" already exists`);
  }

  startEdit(item: VocabItem): void {
    this.editingId.set(item.id);
    this.editTerm.set(item.term);
    this.editCategory.set(item.category);
    this.editMeaningAr.set(item.meaningAr);
    this.editMeaningEn.set(item.meaningEn || '');
    this.editSentence.set(item.contextSentence);
    this.editNotes.set(item.notes || '');
  }

  commitEdit(id: string): void {
    this.vocab.updateItem(id, {
      term: this.editTerm().trim(),
      category: this.editCategory(),
      meaningAr: this.editMeaningAr().trim(),
      meaningEn: this.editMeaningEn().trim(),
      contextSentence: this.editSentence().trim(),
      notes: this.editNotes().trim(),
    });
    this.editingId.set(null);
    this.state.showToast('✓ Updated vocabulary entry');
  }

  async aiFillWord(item: VocabItem): Promise<void> {
    const ok = await this.vocab.aiFillItem(item.id);
    if (ok) {
      this.state.showToast(`✨ Gemini filled meaning & example for "${item.term}"`);
    }
  }

  jumpToOriginalClip(item: VocabItem): void {
    if (!item.lectureId) return;
    this.state.requestSeek(item.lectureId, item.timestampSeconds);
  }

  async findOccurrences(item: VocabItem): Promise<void> {
    if (this.occurrencesItemId() === item.id) {
      this.occurrencesItemId.set(null);
      return;
    }
    this.occurrencesItemId.set(item.id);
    this.occurrencesLoading.set(true);
    this.occurrencesHits.set([]);
    const hits = await this.state.searchAcrossTranscripts(item.term);
    this.occurrencesHits.set(hits);
    this.occurrencesLoading.set(false);
  }

  jumpToHit(hit: TranscriptHit): void {
    this.state.requestSeek(hit.lectureId, hit.startSeconds);
  }

  openFlashcards(): void {
    this.mode.set('flashcards');
    this.cardIndex.set(0);
    this.cardFlipped.set(false);
  }

  rateCard(card: VocabItem, status: VocabStatus): void {
    this.vocab.updateItem(card.id, { status });
    this.cardFlipped.set(false);
    this.cardIndex.set(this.cardIndex() + 1);
  }

  prevCard(): void {
    const len = this.flashcardDeck().length;
    if (!len) return;
    this.cardFlipped.set(false);
    this.cardIndex.set((this.cardIndex() - 1 + len) % len);
  }

  nextCard(): void {
    const len = this.flashcardDeck().length;
    if (!len) return;
    this.cardFlipped.set(false);
    this.cardIndex.set((this.cardIndex() + 1) % len);
  }

  openDictation(): void {
    this.mode.set('dictation');
    this.dictationInput.set('');
    this.dictationDiff.set([]);
    this.dictationChecked.set(false);
    this.dictationReveal.set(false);
    const lec = this.state.activeLecture();
    if (lec) {
      void this.state.loadTranscriptForLecture(lec);
    }
  }

  setDictationStyle(style: 'word' | 'sentence'): void {
    this.dictationStyle.set(style);
    this.dictationInput.set('');
    this.dictationDiff.set([]);
    this.dictationChecked.set(false);
    this.dictationReveal.set(false);
  }

  async generateAiVideoQuiz(): Promise<void> {
    const lec = this.state.activeLecture();
    if (!lec) return;
    if (!this.ai.config().hasKey) {
      this.ai.modalOpen.set(true);
      this.state.showToast('🔑 Configure Gemini AI in Dashboard Settings first');
      return;
    }

    await this.state.loadTranscriptForLecture(lec);
    const cues = this.transcripts.getForLecture(lec.id);
    if (!cues.length) {
      this.state.showToast('No transcript found for this video yet.');
      return;
    }

    this.aiQuizLoading.set(true);
    const fullText = cues.map((c) => c.text).join(' ');
    const items = await this.ai.generateLessonDictationQuiz(fullText, lec.title);
    this.aiQuizLoading.set(false);

    if (!items.length) {
      this.state.showToast('Could not generate AI quiz. Check your Gemini model in Dashboard Settings.');
      return;
    }

    this.aiQuizItems.set(items);
    this.dictationIdx.set(0);
    this.clozeIdx.set(0);
    this.dictationInput.set('');
    this.dictationDiff.set([]);
    this.dictationChecked.set(false);
    this.dictationReveal.set(false);
    this.dictationQuizCorrect.set(0);
    this.dictationQuizAttempted.set(0);
    this.state.showToast(`✨ Generated ${items.length} key-word quiz questions from this video!`);
    if (items[0]) {
      void this.tts.speak(this.dictationStyle() === 'word' ? items[0].term : items[0].sentence, 'us', false);
    }
  }

  speakDictationTarget(accent: 'us' | 'uk', slow: boolean): void {
    const target = this.dictationTarget();
    if (!target) return;
    const text = this.dictationStyle() === 'word' ? target.term : target.sentence;
    void this.tts.speak(text, accent, slow);
  }

  maskedLetters(term: string): string {
    return term
      .split(' ')
      .map((w) => (w.length <= 2 ? w : w[0] + '_'.repeat(w.length - 1)))
      .join('   ');
  }

  saveQuizWordToVault(target: DictationQuizItem): void {
    const lec = this.state.activeLecture();
    const res = this.vocab.quickSave({
      term: target.term,
      meaningEn: target.meaningEn,
      meaningAr: target.meaningAr,
      contextSentence: target.sentence,
      lectureId: lec?.id || '',
      lectureTitle: lec?.title || '',
      playlistTitle: lec?.moduleTitle || 'English',
      timestampSeconds: this.state.currentVideoTime(),
    });
    if (res.added) {
      this.state.showToast(`✨ Saved "${target.term}" to Vocab Vault!`);
    }
  }

  nextDictationSentence(): void {
    this.dictationIdx.set(this.dictationIdx() + 1);
    this.dictationInput.set('');
    this.dictationDiff.set([]);
    this.dictationChecked.set(false);
    this.dictationReveal.set(false);
    const next = this.dictationTarget();
    if (next) {
      void this.tts.speak(this.dictationStyle() === 'word' ? next.term : next.sentence, 'us', false);
    }
  }

  checkDictation(): void {
    const target = this.dictationTarget();
    if (!target || !this.dictationInput().trim()) return;

    const expectedRaw = this.dictationStyle() === 'word' ? target.term : target.sentence;
    const clean = (s: string) =>
      s
        .toLowerCase()
        .replace(/[^a-z0-9'\s]/g, ' ')
        .split(/\s+/)
        .filter(Boolean);

    const expected = clean(expectedRaw);
    const typed = clean(this.dictationInput());
    let correctCount = 0;

    const diff: DiffWord[] = expected.map((w, idx) => {
      if (typed[idx] === w) {
        correctCount++;
        return { word: w, correct: true };
      }
      const nearIdx = typed.findIndex((tw, ti) => tw === w && Math.abs(ti - idx) <= 2);
      if (nearIdx !== -1) {
        correctCount++;
        return { word: w, correct: true };
      }
      return { word: w, correct: false, expected: w };
    });

    const pct = expected.length ? Math.round((correctCount / expected.length) * 100) : 0;
    this.dictationDiff.set(diff);
    this.dictationScore.set(pct);
    if (!this.dictationChecked()) {
      this.dictationQuizAttempted.set(this.dictationQuizAttempted() + 1);
      if (pct === 100) {
        this.dictationQuizCorrect.set(this.dictationQuizCorrect() + 1);
      }
    }
    this.dictationChecked.set(true);
  }

  openCloze(): void {
    this.mode.set('cloze');
    this.clozeAnswer.set('');
    this.clozeResult.set(null);
  }

  nextCloze(): void {
    this.clozeIdx.set(this.clozeIdx() + 1);
    this.clozeAnswer.set('');
    this.clozeResult.set(null);
  }

  checkCloze(): void {
    const item = this.clozeItem();
    if (!item) return;
    const norm = (s: string) => s.trim().toLowerCase().replace(/[^a-z0-9'\s]/g, '');
    this.clozeResult.set(norm(this.clozeAnswer()) === norm(item.term) ? 'correct' : 'wrong');
  }

  downloadAnki(): void {
    this.triggerDownload('english-mastery-anki.tsv', this.vocab.exportAnkiTsv(), 'text/tab-separated-values');
    this.state.showToast('⬇ Exported Anki deck (.tsv) — import directly into Anki!');
  }

  downloadCsv(): void {
    this.triggerDownload('english-mastery-vocab.csv', this.vocab.exportCsv(), 'text/csv');
    this.state.showToast('⬇ Exported Vocabulary CSV');
  }

  formatTime(totalSeconds: number): string {
    const s = Math.max(0, Math.floor(totalSeconds));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  private triggerDownload(filename: string, content: string, mime: string): void {
    const blob = new Blob([content], { type: `${mime};charset=utf-8` });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
  }
}
