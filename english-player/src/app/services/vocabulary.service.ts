import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { CourseStateService } from './course-state.service';
import { GeminiAiService } from './gemini-ai.service';

export type VocabCategory = 'word' | 'idiom' | 'phrasal-verb' | 'collocation' | 'phrase';
export type VocabStatus = 'new' | 'learning' | 'mastered';

export interface VocabItem {
  id: string;
  term: string;
  category: VocabCategory;
  meaningAr: string;
  meaningEn?: string;
  notes?: string;
  contextSentence: string;
  lectureId: string;
  lectureTitle: string;
  playlistTitle: string;
  timestampSeconds: number;
  status: VocabStatus;
  createdAt: number;
  updatedAt: number;
}

const STORAGE_KEY = 'english_studio_vocab_v1';

@Injectable({ providedIn: 'root' })
export class VocabularyService {
  private readonly state = inject(CourseStateService);
  private readonly ai = inject(GeminiAiService);

  readonly items = signal<VocabItem[]>([]);
  readonly aiFillingIds = signal<Set<string>>(new Set());
  private hydrated = false;

  readonly totalCount = computed(() => this.items().length);
  readonly newCount = computed(() => this.items().filter((i) => i.status === 'new').length);
  readonly learningCount = computed(() => this.items().filter((i) => i.status === 'learning').length);
  readonly masteredCount = computed(() => this.items().filter((i) => i.status === 'mastered').length);
  readonly addedTodayCount = computed(() => {
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const ts = startOfToday.getTime();
    return this.items().filter((i) => i.createdAt >= ts).length;
  });

  constructor() {
    effect(() => {
      const list = this.items();
      if (!this.hydrated) return;
      if (this.state.isDesktopHost()) {
        this.state.writeUserFile('vocab.json', JSON.stringify(list, null, 2));
      } else {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
        } catch {
          // ignore quota
        }
      }
    });

    void this.hydrate();
  }

  private async hydrate(): Promise<void> {
    if (this.state.isDesktopHost()) {
      try {
        const raw = await this.state.readUserFile('vocab.json');
        if (raw) {
          this.items.set(JSON.parse(raw) as VocabItem[]);
        }
      } catch {
        // ignore corrupted file
      }
    } else {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) this.items.set(JSON.parse(raw) as VocabItem[]);
      } catch {
        // ignore
      }
    }
    this.hydrated = true;
  }

  hasTerm(term: string): boolean {
    const clean = this.normalizeTerm(term);
    return this.items().some((i) => this.normalizeTerm(i.term) === clean);
  }

  quickSave(payload: {
    term: string;
    contextSentence: string;
    lectureId: string;
    lectureTitle: string;
    playlistTitle: string;
    timestampSeconds: number;
    category?: VocabCategory;
    meaningAr?: string;
    meaningEn?: string;
    notes?: string;
  }): { added: boolean; item: VocabItem } {
    const cleanTerm = payload.term.replace(/^[^a-zA-Z0-9']+|[^a-zA-Z0-9']+$/g, '').trim();
    const norm = this.normalizeTerm(cleanTerm);
    const existing = this.items().find((i) => this.normalizeTerm(i.term) === norm);
    if (existing) {
      return { added: false, item: existing };
    }

    const now = Date.now();
    const item: VocabItem = {
      id: `v_${now}_${Math.random().toString(36).slice(2, 7)}`,
      term: cleanTerm || payload.term.trim(),
      category: payload.category ?? (cleanTerm.includes(' ') ? 'phrase' : 'word'),
      meaningAr: payload.meaningAr ?? '',
      meaningEn: payload.meaningEn ?? '',
      notes: payload.notes ?? '',
      contextSentence: payload.contextSentence.trim(),
      lectureId: payload.lectureId,
      lectureTitle: payload.lectureTitle,
      playlistTitle: payload.playlistTitle,
      timestampSeconds: Math.max(0, Math.floor(payload.timestampSeconds)),
      status: 'new',
      createdAt: now,
      updatedAt: now,
    };

    this.items.set([item, ...this.items()]);

    // Automatically enrich new words using Gemini AI if configured & enabled!
    if (!item.meaningAr && !item.meaningEn && this.ai.config().isReady && this.ai.config().autoFillVocab) {
      void this.aiFillItem(item.id);
    }

    return { added: true, item };
  }

  async aiFillItem(id: string): Promise<boolean> {
    const item = this.items().find((i) => i.id === id);
    if (!item) return false;
    if (!this.ai.config().isReady) {
      this.ai.modalOpen.set(true);
      return false;
    }

    const nextSet = new Set(this.aiFillingIds());
    nextSet.add(id);
    this.aiFillingIds.set(nextSet);

    try {
      const enriched = await this.ai.explainVocab(item.term, item.contextSentence || item.term);
      if (enriched) {
        this.updateItem(id, {
          category: enriched.category || item.category,
          meaningEn: enriched.meaningEn || item.meaningEn,
          meaningAr: enriched.meaningAr || item.meaningAr,
          contextSentence: enriched.contextSentence || item.contextSentence,
          notes: enriched.notes || item.notes,
        });
        return true;
      }
      return false;
    } finally {
      const doneSet = new Set(this.aiFillingIds());
      doneSet.delete(id);
      this.aiFillingIds.set(doneSet);
    }
  }

  updateItem(id: string, patch: Partial<VocabItem>): void {
    this.items.set(
      this.items().map((i) => (i.id === id ? { ...i, ...patch, updatedAt: Date.now() } : i))
    );
  }

  deleteItem(id: string): void {
    this.items.set(this.items().filter((i) => i.id !== id));
  }

  cycleStatus(id: string): void {
    const order: VocabStatus[] = ['new', 'learning', 'mastered'];
    this.items.set(
      this.items().map((i) => {
        if (i.id !== id) return i;
        const next = order[(order.indexOf(i.status) + 1) % order.length];
        return { ...i, status: next, updatedAt: Date.now() };
      })
    );
  }

  exportAnkiTsv(): string {
    const esc = (s: string) => (s || '').replace(/\t/g, ' ').replace(/\r?\n/g, '<br>');
    const rows = this.items().map((i) => {
      const front = `${esc(i.term)} <small>[${i.category}]</small>${i.contextSentence ? `<br><i>"${esc(i.contextSentence)}"</i>` : ''}`;
      const backParts = [
        i.meaningAr ? `<b>${esc(i.meaningAr)}</b>` : '',
        i.meaningEn ? esc(i.meaningEn) : '',
        i.notes ? `<small>${esc(i.notes)}</small>` : '',
        `<small style="opacity:0.7">${esc(i.playlistTitle)} · ${esc(i.lectureTitle)}</small>`,
      ].filter(Boolean);
      const tags = `english_mastery ${i.category.replace(/\s+/g, '_')} ${i.status}`;
      return `${front}\t${backParts.join('<br>')}\t${tags}`;
    });
    return rows.join('\n');
  }

  exportCsv(): string {
    const q = (s: string) => `"${(s || '').replace(/"/g, '""')}"`;
    const header = 'Term,Category,Status,Arabic Meaning,English Meaning,Context Sentence,Notes,Playlist,Lesson,Timestamp(s)';
    const rows = this.items().map((i) =>
      [
        q(i.term),
        q(i.category),
        q(i.status),
        q(i.meaningAr),
        q(i.meaningEn || ''),
        q(i.contextSentence),
        q(i.notes || ''),
        q(i.playlistTitle),
        q(i.lectureTitle),
        i.timestampSeconds,
      ].join(',')
    );
    return [header, ...rows].join('\n');
  }

  private normalizeTerm(term: string): string {
    return term.toLowerCase().replace(/^[^a-z0-9']+|[^a-z0-9']+$/g, '').trim();
  }
}
