import { Injectable, signal } from '@angular/core';
import { VocabCategory } from './vocabulary.service';

export interface AiConfigState {
  provider: 'agy' | 'api';
  agyInstalled: boolean;
  hasKey: boolean;
  isReady: boolean;
  maskedKey: string;
  model: string;
  autoFillVocab: boolean;
}

export interface GeminiResult {
  ok: boolean;
  text: string;
  error: string;
}

export interface ExtractedVocabEntry {
  term: string;
  category: VocabCategory;
  meaningEn: string;
  meaningAr: string;
  contextSentence: string;
  notes?: string;
}

export interface DictationQuizItem {
  term: string;
  meaningEn: string;
  meaningAr: string;
  sentence: string;
}

interface DesktopAiHost {
  GetAiConfig(): Promise<string>;
  SaveAiConfig(provider: string, apiKey: string, model: string, autoFillVocab: boolean): Promise<boolean>;
  ClearAiKey(): Promise<boolean>;
  StartAskGemini(requestId: string, prompt: string, expectJson: boolean): Promise<string>;
  StartListGeminiModels(requestId: string, apiKeyOverride: string): Promise<string>;
}

@Injectable({ providedIn: 'root' })
export class GeminiAiService {
  readonly modalOpen = signal<boolean>(false);
  readonly config = signal<AiConfigState>({
    provider: 'agy',
    agyInstalled: false,
    hasKey: false,
    isReady: false,
    maskedKey: '',
    model: 'auto',
    autoFillVocab: true,
  });
  readonly availableModels = signal<string[]>([
    'gemini-3.5-flash-lite',
    'gemini-3.5-flash',
    'gemini-3.5-pro',
    'gemini-2.5-pro',
  ]);

  private readonly pending = new Map<string, (res: GeminiResult) => void>();
  private readonly pendingModels = new Map<
    string,
    (res: { ok: boolean; models: string[]; error: string }) => void
  >();

  constructor() {
    const wv = this.getWebView();
    wv?.addEventListener('message', (event: MessageEvent) => {
      const data = typeof event.data === 'string' ? this.safeParse(event.data) : event.data;
      if (data?.type === 'gemini_response' && data.requestId) {
        const resolve = this.pending.get(data.requestId);
        if (resolve) {
          this.pending.delete(data.requestId);
          resolve({
            ok: !!data.ok,
            text: data.text || '',
            error: data.error || '',
          });
        }
      } else if (data?.type === 'gemini_models_response' && data.requestId) {
        const resolve = this.pendingModels.get(data.requestId);
        if (resolve) {
          this.pendingModels.delete(data.requestId);
          const list = Array.isArray(data.models) ? (data.models as string[]) : [];
          if (list.length > 0) this.availableModels.set(list);
          resolve({
            ok: !!data.ok,
            models: list,
            error: data.error || '',
          });
        }
      }
    });

    void this.refreshConfig();
  }

  private getWebView(): {
    addEventListener(type: string, listener: (e: MessageEvent) => void): void;
    hostObjects?: { englishHost?: DesktopAiHost };
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              addEventListener(type: string, listener: (e: MessageEvent) => void): void;
              hostObjects?: { englishHost?: DesktopAiHost };
            };
          };
        }
      ).chrome?.webview ?? null
    );
  }

  private getHost(): DesktopAiHost | null {
    return this.getWebView()?.hostObjects?.englishHost ?? null;
  }

  isDesktop(): boolean {
    return !!this.getHost();
  }

  async refreshConfig(): Promise<void> {
    const host = this.getHost();
    if (!host?.GetAiConfig) return;
    try {
      const raw = await host.GetAiConfig();
      if (raw) {
        this.config.set(JSON.parse(raw) as AiConfigState);
      }
    } catch {
      // ignore
    }
  }

  async saveConfig(
    provider: 'agy' | 'api',
    apiKey: string,
    model: string,
    autoFillVocab: boolean
  ): Promise<boolean> {
    const host = this.getHost();
    if (!host?.SaveAiConfig) return false;
    const ok = await host.SaveAiConfig(provider, apiKey, model, autoFillVocab);
    await this.refreshConfig();
    return ok;
  }

  async clearKey(): Promise<void> {
    const host = this.getHost();
    if (!host?.ClearAiKey) return;
    await host.ClearAiKey();
    await this.refreshConfig();
  }

  async ask(prompt: string, expectJson = false): Promise<GeminiResult> {
    const host = this.getHost();
    if (!host?.StartAskGemini) {
      return { ok: false, text: '', error: 'Gemini direct API works inside EnglishDesktop app.' };
    }
    if (!this.config().isReady) {
      this.modalOpen.set(true);
      return {
        ok: false,
        text: '',
        error:
          this.config().provider === 'agy'
            ? "Antigravity CLI ('agy') is not installed yet."
            : 'Add your Gemini API Key first.',
      };
    }

    const requestId = `req_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    return new Promise<GeminiResult>((resolve) => {
      const timer = setTimeout(() => {
        if (this.pending.has(requestId)) {
          this.pending.delete(requestId);
          resolve({ ok: false, text: '', error: 'Gemini request timed out.' });
        }
      }, 125_000);

      this.pending.set(requestId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });

      host.StartAskGemini(requestId, prompt, expectJson).catch((err) => {
        clearTimeout(timer);
        this.pending.delete(requestId);
        resolve({ ok: false, text: '', error: String(err) });
      });
    });
  }

  async testConnection(): Promise<GeminiResult> {
    return this.ask('Reply with exactly: OK — Gemini connected!', false);
  }

  async fetchModels(apiKeyOverride = ''): Promise<{ ok: boolean; models: string[]; error: string }> {
    const host = this.getHost();
    if (!host?.StartListGeminiModels) {
      return { ok: false, models: [], error: 'Desktop host unavailable.' };
    }
    const requestId = `models_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        if (this.pendingModels.has(requestId)) {
          this.pendingModels.delete(requestId);
          resolve({ ok: false, models: [], error: 'Timed out fetching models.' });
        }
      }, 25_000);

      this.pendingModels.set(requestId, (res) => {
        clearTimeout(timer);
        resolve(res);
      });

      host.StartListGeminiModels(requestId, apiKeyOverride).catch((err) => {
        clearTimeout(timer);
        this.pendingModels.delete(requestId);
        resolve({ ok: false, models: [], error: String(err) });
      });
    });
  }

  async explainVocab(term: string, contextSentence: string): Promise<ExtractedVocabEntry | null> {
    const prompt = [
      `You are an expert English dictionary & ESL coach.`,
      `Explain the English word/phrase "${term}" based on this context sentence: "${contextSentence}".`,
      `Return ONLY valid JSON with this exact schema:`,
      `{`,
      `  "term": "${term}",`,
      `  "category": "word" | "phrasal-verb" | "idiom" | "collocation" | "phrase",`,
      `  "meaningEn": "short, clear, simple English definition (max 15 words)",`,
      `  "meaningAr": "accurate concise Arabic meaning (2-5 words)",`,
      `  "contextSentence": "the original context sentence cleaned with punctuation",`,
      `  "notes": "1 short English usage tip + 1 new everyday English example sentence"`,
      `}`,
    ].join('\n');

    const res = await this.ask(prompt, true);
    if (!res.ok || !res.text) return null;
    try {
      const parsed = JSON.parse(this.stripJsonFences(res.text)) as ExtractedVocabEntry;
      return parsed;
    } catch {
      return null;
    }
  }

  async extractVocabList(transcriptText: string, lessonTitle: string): Promise<ExtractedVocabEntry[]> {
    const prompt = [
      `You are an expert ESL vocabulary coach.`,
      `From the English lesson "${lessonTitle}" transcript below, extract the 10 most useful vocabulary words, phrasal verbs, idioms, or collocations.`,
      `Return ONLY a JSON array where each element has this exact schema:`,
      `{`,
      `  "term": "the exact English word or phrase",`,
      `  "category": "word" | "phrasal-verb" | "idiom" | "collocation" | "phrase",`,
      `  "meaningEn": "short, clear English definition",`,
      `  "meaningAr": "concise Arabic meaning",`,
      `  "contextSentence": "exact sentence from the transcript (with clean punctuation)",`,
      `  "notes": "1 fresh everyday English example sentence"`,
      `}`,
      ``,
      `Transcript:`,
      transcriptText.slice(0, 12000),
    ].join('\n');

    const res = await this.ask(prompt, true);
    if (!res.ok || !res.text) return [];
    try {
      const parsed = JSON.parse(this.stripJsonFences(res.text));
      return Array.isArray(parsed) ? (parsed as ExtractedVocabEntry[]) : [];
    } catch {
      return [];
    }
  }

  async generateLessonDictationQuiz(
    transcriptText: string,
    lessonTitle: string
  ): Promise<DictationQuizItem[]> {
    const prompt = [
      `You are an expert English listening & spelling coach.`,
      `Pick 10 important, high-value vocabulary words or short phrases (1-3 words) from the lesson "${lessonTitle}" transcript below.`,
      `Return ONLY a valid JSON array where each item has this exact schema:`,
      `{`,
      `  "term": "the important English word or short phrase (1-3 words)",`,
      `  "meaningEn": "short clear English hint/definition (do NOT include the word itself)",`,
      `  "meaningAr": "short Arabic meaning",`,
      `  "sentence": "a short natural sentence (6-12 words) from or based on the lesson that contains the exact term"`,
      `}`,
      ``,
      `Transcript:`,
      transcriptText.slice(0, 12000),
    ].join('\n');

    const res = await this.ask(prompt, true);
    if (!res.ok || !res.text) return [];
    try {
      const parsed = JSON.parse(this.stripJsonFences(res.text));
      return Array.isArray(parsed) ? (parsed as DictationQuizItem[]) : [];
    } catch {
      return [];
    }
  }

  private stripJsonFences(raw: string): string {
    const stripped = raw
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, '')
      .trim();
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

  private safeParse(s: string): Record<string, unknown> | null {
    try {
      return JSON.parse(s);
    } catch {
      return null;
    }
  }
}
