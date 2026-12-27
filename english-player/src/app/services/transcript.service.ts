import { Injectable, effect, signal } from '@angular/core';

export interface TranscriptCue {
  id: number;
  start: number; // seconds
  end: number;   // seconds
  text: string;
  isSynthetic?: boolean; // true when parsed from plain .txt without real timestamps
}

const STORAGE_KEY = 'english_studio_transcripts_v1';

@Injectable({ providedIn: 'root' })
export class TranscriptService {
  readonly transcripts = signal<Record<string, TranscriptCue[]>>(this.load());

  constructor() {
    effect(() => {
      // In Desktop mode, transcripts are saved as real .vtt files in <CourseRoot>/UserData/transcripts/
      const isDesktop = !!(window as unknown as { chrome?: { webview?: { hostObjects?: { englishHost?: unknown } } } })
        .chrome?.webview?.hostObjects?.englishHost;
      if (isDesktop) return;
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.transcripts()));
      } catch {
        // Ignore quota exceeded
      }
    });
  }

  getForLecture(lectureId: string): TranscriptCue[] {
    return this.transcripts()[lectureId] ?? [];
  }

  hasTranscript(lectureId: string): boolean {
    return (this.transcripts()[lectureId]?.length ?? 0) > 0;
  }

  setFromRawText(lectureId: string, raw: string): number {
    const cues = this.parseTranscript(raw);
    this.transcripts.set({
      ...this.transcripts(),
      [lectureId]: cues,
    });
    return cues.length;
  }

  clearForLecture(lectureId: string): void {
    const copy = { ...this.transcripts() };
    delete copy[lectureId];
    this.transcripts.set(copy);
  }

  updateCueText(lectureId: string, cueId: number, text: string): void {
    const list = this.getForLecture(lectureId);
    if (!list.length) return;
    this.transcripts.set({
      ...this.transcripts(),
      [lectureId]: list.map((c) => (c.id === cueId ? { ...c, text: text.trim() || c.text } : c)),
    });
  }

  parseTranscript(raw: string): TranscriptCue[] {
    const normalized = raw.replace(/\r\n/g, '\n').replace(/\r/g, '\n').trim();
    if (!normalized) return [];

    // Try VTT / SRT timestamp blocks first
    const timeRegex =
      /(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})\s*-->\s*(?:(\d{1,2}):)?(\d{2}):(\d{2})[.,](\d{3})/;
    const blocks = normalized.split(/\n\s*\n/);
    const cues: TranscriptCue[] = [];

    let idx = 1;
    for (const block of blocks) {
      const lines = block.split('\n').map((l) => l.trim()).filter(Boolean);
      const timeLineIdx = lines.findIndex((l) => timeRegex.test(l));
      if (timeLineIdx === -1) continue;

      const match = lines[timeLineIdx].match(timeRegex)!;
      const start =
        (Number(match[1] || 0) * 3600) +
        (Number(match[2]) * 60) +
        Number(match[3]) +
        Number(match[4]) / 1000;
      const end =
        (Number(match[5] || 0) * 3600) +
        (Number(match[6]) * 60) +
        Number(match[7]) +
        Number(match[8]) / 1000;

      const text = lines
        .slice(timeLineIdx + 1)
        .join(' ')
        .replace(/<[^>]+>/g, '')
        .trim();

      if (text) {
        cues.push({ id: idx++, start, end, text });
      }
    }

    if (cues.length > 0) return cues;

    // Fallback: lines with optional [MM:SS] prefix or plain paragraphs
    const simpleLines = normalized.split('\n').map((l) => l.trim()).filter(Boolean);
    return simpleLines.map((line, i) => {
      const tsMatch = line.match(/^\[?(?:(\d{1,2}):)?(\d{2}):(\d{2})\]?\s*[-–:]?\s*(.+)$/);
      if (tsMatch) {
        const start =
          Number(tsMatch[1] || 0) * 3600 + Number(tsMatch[2]) * 60 + Number(tsMatch[3]);
        return { id: i + 1, start, end: start + 5, text: tsMatch[4].trim() };
      }
      return { id: i + 1, start: i * 10, end: (i + 1) * 10, text: line, isSynthetic: true };
    });
  }

  formatTime(seconds: number): string {
    const s = Math.max(0, Math.floor(seconds));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${String(m).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
  }

  private load(): Record<string, TranscriptCue[]> {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? (JSON.parse(raw) as Record<string, TranscriptCue[]>) : {};
    } catch {
      return {};
    }
  }
}
