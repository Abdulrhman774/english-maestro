import { Injectable, effect, inject, signal } from '@angular/core';
import { marked } from 'marked';
import { CourseStateService } from './course-state.service';
import { GeminiAiService } from './gemini-ai.service';
import { TranscriptService } from './transcript.service';
import { VocabCategory } from './vocabulary.service';

export type CoachMode = 'vocab' | 'sentences' | 'grammar' | 'pronunciation';

export interface CoachVocabItem {
  term: string;
  category: VocabCategory;
  meaningEn: string;
  meaningAr?: string;
  lessonExample: string;
  everydayExample: string;
}

export interface CoachSentenceItem {
  level: 'casual' | 'fluent' | 'native';
  sentence: string;
  whenToUse: string;
  naturalAlternative: string;
}

export interface CoachPronunciationWord {
  word: string;
  ipa: string;
  soundGuide: string;
  tip: string;
}

export interface CoachShadowLine {
  sentence: string;
  stressHint: string;
}

export interface CoachPronunciationData {
  words: CoachPronunciationWord[];
  connectedSpeech: Array<{ written: string; spoken: string; example: string }>;
  shadowingLines: CoachShadowLine[];
}

export interface LessonCoachCache {
  vocab?: CoachVocabItem[];
  sentences?: CoachSentenceItem[];
  grammarHtml?: string;
  grammarMarkdown?: string;
  pronunciation?: CoachPronunciationData;
}

const STORAGE_KEY = 'english_studio_ai_coach_v1';

/**
 * Root singleton service that runs Gemini AI Coach jobs in the background (surviving tab navigation)
 * and automatically persists all generated results per-lesson inside UserData/ai-coach.json.
 */
@Injectable({ providedIn: 'root' })
export class AiCoachStateService {
  private readonly state = inject(CourseStateService);
  private readonly ai = inject(GeminiAiService);
  private readonly transcripts = inject(TranscriptService);

  // lectureId -> cached modes
  readonly cache = signal<Record<string, LessonCoachCache>>({});
  // currently running jobs: key = `${lectureId}::${mode}`
  readonly busyKeys = signal<Set<string>>(new Set());
  // errors per job key
  readonly errors = signal<Record<string, string>>({});
  // remember active selected mode across tab switches
  readonly activeMode = signal<CoachMode | null>(null);

  private hydrated = false;

  constructor() {
    effect(() => {
      const data = this.cache();
      if (!this.hydrated) return;
      if (this.state.isDesktopHost()) {
        this.state.writeUserFile('ai-coach.json', JSON.stringify(data, null, 2));
      } else {
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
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
        const raw = await this.state.readUserFile('ai-coach.json');
        if (raw) this.cache.set(JSON.parse(raw) as Record<string, LessonCoachCache>);
      } catch {
        // ignore
      }
    } else {
      try {
        const raw = localStorage.getItem(STORAGE_KEY);
        if (raw) this.cache.set(JSON.parse(raw) as Record<string, LessonCoachCache>);
      } catch {
        // ignore
      }
    }
    this.hydrated = true;
  }

  private jobKey(lectureId: string, mode: CoachMode): string {
    return `${lectureId}::${mode}`;
  }

  isBusy(lectureId: string, mode: CoachMode): boolean {
    return this.busyKeys().has(this.jobKey(lectureId, mode));
  }

  getError(lectureId: string, mode: CoachMode): string {
    return this.errors()[this.jobKey(lectureId, mode)] || '';
  }

  hasCached(lectureId: string, mode: CoachMode): boolean {
    const entry = this.cache()[lectureId];
    if (!entry) return false;
    if (mode === 'vocab') return (entry.vocab?.length ?? 0) > 0;
    if (mode === 'sentences') return (entry.sentences?.length ?? 0) > 0;
    if (mode === 'grammar') return !!entry.grammarHtml;
    if (mode === 'pronunciation') return !!entry.pronunciation;
    return false;
  }

  getLessonCache(lectureId: string): LessonCoachCache {
    return this.cache()[lectureId] ?? {};
  }

  deleteMode(lectureId: string, mode: CoachMode): void {
    const cur = this.cache()[lectureId];
    if (!cur) return;
    const updated: LessonCoachCache = { ...cur };
    if (mode === 'vocab') delete updated.vocab;
    if (mode === 'sentences') delete updated.sentences;
    if (mode === 'grammar') {
      delete updated.grammarHtml;
      delete updated.grammarMarkdown;
    }
    if (mode === 'pronunciation') delete updated.pronunciation;

    this.cache.set({ ...this.cache(), [lectureId]: updated });
    this.clearError(lectureId, mode);
    this.state.showToast('🗑 Deleted saved AI Coach result');
  }

  /**
   * Opens a mode: if already cached, displays instantly without calling Gemini.
   * Otherwise launches a background generation job that persists automatically!
   */
  async openOrGenerate(lectureId: string, lectureTitle: string, mode: CoachMode, forceRegenerate = false): Promise<void> {
    this.activeMode.set(mode);

    if (!forceRegenerate && this.hasCached(lectureId, mode)) {
      return;
    }

    const key = this.jobKey(lectureId, mode);
    if (this.busyKeys().has(key)) {
      // Already generating in the background — just show its loading state!
      return;
    }

    if (!this.ai.config().isReady) {
      this.ai.modalOpen.set(true);
      this.state.showToast('🔑 Configure Gemini AI in Dashboard Settings first');
      return;
    }

    const transcript = this.transcripts
      .getForLecture(lectureId)
      .map((c) => c.text)
      .join(' ')
      .slice(0, 14000);

    if (!transcript.trim()) {
      this.setError(lectureId, mode, 'No transcript available for this video yet.');
      return;
    }

    this.clearError(lectureId, mode);
    this.setBusy(key, true);

    try {
      if (mode === 'grammar') {
        const prompt = [
          `You are an expert English language coach. Write your ENTIRE response in clear, natural ENGLISH ONLY (no Arabic).`,
          `Lesson: "${lectureTitle}"`,
          `IMPORTANT: Do NOT include quizzes, tests, or school exercises. Keep it practical, relaxed, and focused on real-life English usage.`,
          ``,
          `Structure your response in clean Markdown:`,
          `## 📐 Key Grammar Patterns in This Lesson`,
          `Explain the 3–4 most useful grammar patterns or verb tenses actually used in the transcript (short simple explanation + 2 quotes from the video + 2 natural everyday examples).`,
          `---`,
          `## ⚠️ Subtle Mistakes to Avoid`,
          `Show 3–4 real mistakes learners make with these patterns (❌ vs ✅).`,
          ``,
          `Transcript:`,
          transcript,
        ].join('\n');

        const res = await this.ai.ask(prompt, false);
        if (!res.ok) {
          this.setError(lectureId, mode, res.error || 'Gemini request failed.');
          return;
        }
        const html = await Promise.resolve(marked.parse(res.text));
        this.patchLessonCache(lectureId, { grammarMarkdown: res.text, grammarHtml: html });
        this.state.showToast('✨ Grammar Breakdown ready & auto-saved!');
        return;
      }

      const jsonPrompt = this.buildJsonPrompt(mode, lectureTitle, transcript);
      const res = await this.ai.ask(jsonPrompt, true);
      if (!res.ok) {
        this.setError(lectureId, mode, res.error || 'Gemini request failed.');
        return;
      }

      const parsed = JSON.parse(this.extractJsonPayload(res.text));

      if (mode === 'vocab' && Array.isArray(parsed)) {
        this.patchLessonCache(lectureId, { vocab: parsed as CoachVocabItem[] });
        this.state.showToast('✨ Vocabulary & Idioms ready & auto-saved!');
      } else if (mode === 'sentences' && Array.isArray(parsed)) {
        this.patchLessonCache(lectureId, { sentences: parsed as CoachSentenceItem[] });
        this.state.showToast('✨ Key Everyday Sentences ready & auto-saved!');
      } else if (mode === 'pronunciation' && parsed && typeof parsed === 'object') {
        this.patchLessonCache(lectureId, {
          pronunciation: {
            words: Array.isArray(parsed.words) ? parsed.words : [],
            connectedSpeech: Array.isArray(parsed.connectedSpeech) ? parsed.connectedSpeech : [],
            shadowingLines: Array.isArray(parsed.shadowingLines) ? parsed.shadowingLines : [],
          },
        });
        this.state.showToast('✨ Pronunciation & Shadowing ready & auto-saved!');
      } else {
        this.setError(lectureId, mode, 'Gemini returned an unexpected format. Please try again.');
      }
    } catch {
      this.setError(lectureId, mode, 'Could not parse Gemini response. Please try again.');
    } finally {
      this.setBusy(key, false);
    }
  }

  private extractJsonPayload(raw: string): string {
    const stripped = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
    const firstArr = stripped.indexOf('[');
    const firstObj = stripped.indexOf('{');
    let start = -1;
    let end = -1;
    if (firstArr >= 0 && (firstObj === -1 || firstArr < firstObj)) {
      start = firstArr;
      end = stripped.lastIndexOf(']');
    } else if (firstObj >= 0) {
      start = firstObj;
      end = stripped.lastIndexOf('}');
    }
    return start >= 0 && end > start ? stripped.slice(start, end + 1) : stripped;
  }

  private patchLessonCache(lectureId: string, patch: Partial<LessonCoachCache>): void {
    const cur = this.cache()[lectureId] ?? {};
    this.cache.set({
      ...this.cache(),
      [lectureId]: { ...cur, ...patch },
    });
  }

  private setBusy(key: string, busy: boolean): void {
    const next = new Set(this.busyKeys());
    if (busy) next.add(key);
    else next.delete(key);
    this.busyKeys.set(next);
  }

  private setError(lectureId: string, mode: CoachMode, msg: string): void {
    this.errors.set({ ...this.errors(), [this.jobKey(lectureId, mode)]: msg });
  }

  private clearError(lectureId: string, mode: CoachMode): void {
    const copy = { ...this.errors() };
    delete copy[this.jobKey(lectureId, mode)];
    this.errors.set(copy);
  }

  private buildJsonPrompt(mode: 'vocab' | 'sentences' | 'pronunciation', lectureTitle: string, transcript: string): string {
    if (mode === 'vocab') {
      return [
        `You are an expert English coach helping an adult learner build REAL, rich vocabulary.`,
        `Lesson: "${lectureTitle}"`,
        `STRICT FILTERING RULES:`,
        `- SKIP obvious/elementary words everyone already knows (e.g., sunny, rain, hot, cold, happy, good, bad, people, today, video, channel, friend, family, house, food, work, like, love).`,
        `- ONLY select 10–14 genuinely valuable words, phrasal verbs, idioms, collocations, or nuanced expressions from the transcript that truly expand vocabulary.`,
        `- Do NOT include any quizzes. English meanings only.`,
        ``,
        `Return ONLY a valid JSON array with this exact schema:`,
        `[`,
        `  {`,
        `    "term": "word, phrasal verb, idiom, or collocation",`,
        `    "category": "word" | "phrasal-verb" | "idiom" | "collocation" | "phrase",`,
        `    "meaningEn": "clear, concise English meaning",`,
        `    "lessonExample": "clean sentence from the transcript using this term",`,
        `    "everydayExample": "fresh natural real-life sentence using this term"`,
        `  }`,
        `]`,
        ``,
        `Transcript:`,
        transcript,
      ].join('\n');
    }

    if (mode === 'sentences') {
      return [
        `You are an expert spoken-English coach. Write in natural ENGLISH ONLY (no Arabic, no quizzes).`,
        `Lesson: "${lectureTitle}"`,
        `Extract 9–12 practical everyday sentences inspired by the transcript, grouped evenly across 3 natural fluency levels:`,
        `- "casual": relaxed everyday spoken English`,
        `- "fluent": smooth, natural intermediate-to-upper conversational English`,
        `- "native": expressive, idiomatic, native-like phrasing`,
        ``,
        `Return ONLY a valid JSON array with this exact schema:`,
        `[`,
        `  {`,
        `    "level": "casual" | "fluent" | "native",`,
        `    "sentence": "clean natural English sentence",`,
        `    "whenToUse": "short explanation of the real-life situation when to say it",`,
        `    "naturalAlternative": "another natural way native speakers express the same idea"`,
        `  }`,
        `]`,
        ``,
        `Transcript:`,
        transcript,
      ].join('\n');
    }

    return [
      `You are an expert English pronunciation & shadowing coach. Write in clear ENGLISH ONLY (no Arabic, no quizzes).`,
      `Lesson: "${lectureTitle}"`,
      `Return ONLY valid JSON with this exact schema:`,
      `{`,
      `  "words": [`,
      `    { "word": "tricky word from transcript (skip trivial words)", "ipa": "/.../", "soundGuide": "simple guide with STRESSED syllable in CAPS", "tip": "short pronunciation tip" }`,
      `  ],`,
      `  "connectedSpeech": [`,
      `    { "written": "phrase from transcript", "spoken": "how it sounds naturally linked/reduced", "example": "short spoken sentence using it" }`,
      `  ],`,
      `  "shadowingLines": [`,
      `    { "sentence": "natural 7-14 word sentence from the transcript great for shadowing", "stressHint": "which words to stress & where to pause" }`,
      `  ]`,
      `}`,
      `Provide 6-8 words, 4-5 connectedSpeech items, and 6 shadowingLines.`,
      ``,
      `Transcript:`,
      transcript,
    ].join('\n');
  }
}
