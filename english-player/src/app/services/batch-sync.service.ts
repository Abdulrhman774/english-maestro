import { Injectable, inject, signal } from '@angular/core';
import { Lecture } from '../models/course.model';
import { CourseStateService } from './course-state.service';
import { TranscriptService } from './transcript.service';

export interface BatchSyncState {
  active: boolean;
  courseTitle: string;
  done: number;
  total: number;
  currentLessonTitle: string;
  currentPercent: number;
  statusText: string;
}

interface DesktopWhisperHost {
  StartGenerateTranscript(lectureId: string, expectedRelativePath: string): Promise<string>;
  CancelGenerateTranscript(): Promise<void>;
  GetCachedTranscript(lectureId: string): Promise<string>;
}

@Injectable({ providedIn: 'root' })
export class BatchSyncService {
  private readonly state = inject(CourseStateService);
  private readonly transcripts = inject(TranscriptService);

  readonly status = signal<BatchSyncState>({
    active: false,
    courseTitle: '',
    done: 0,
    total: 0,
    currentLessonTitle: '',
    currentPercent: 0,
    statusText: '',
  });

  private cancelled = false;
  private activeResolver: ((ok: boolean) => void) | null = null;
  private activeLectureId: string | null = null;

  constructor() {
    this.getWebView()?.addEventListener('message', (event: MessageEvent) => {
      if (!this.status().active || !this.activeLectureId) return;
      const data = typeof event.data === 'string' ? this.safeParse(event.data) : event.data;
      if (!data || data.lectureId !== this.activeLectureId) return;

      if (data.type === 'transcript_progress') {
        this.status.set({
          ...this.status(),
          currentPercent: Number(data.percent) || 0,
          statusText: String(data.status || 'Transcribing...'),
        });
      } else if (data.type === 'transcript_done') {
        if (data.vtt) {
          this.transcripts.setFromRawText(data.lectureId, String(data.vtt));
        }
        const resolve = this.activeResolver;
        this.activeResolver = null;
        resolve?.(true);
      } else if (data.type === 'transcript_error') {
        const resolve = this.activeResolver;
        this.activeResolver = null;
        resolve?.(false);
      }
    });
  }

  async syncCurrentCourse(): Promise<void> {
    if (this.status().active) {
      this.state.showToast('Batch Whisper sync is already running.');
      return;
    }

    const host = this.getWebView()?.hostObjects?.englishHost;
    if (!host?.StartGenerateTranscript) {
      this.state.showToast('Offline Whisper GPU sync works inside EnglishDesktop.');
      return;
    }

    const activeLec = this.state.activeLecture();
    const data = this.state.courseData();
    if (!activeLec || !data) return;

    const activeMod = data.modules.find((m) => m.id === activeLec.moduleId);
    const courseId = activeMod?.courseId || activeMod?.id;
    const courseTitle = activeMod?.courseTitle || activeMod?.title || 'Course';

    const courseLessons: Lecture[] = data.modules
      .filter((m) => (m.courseId || m.id) === courseId)
      .flatMap((m) => m.lectures);

    // Pick lessons that do NOT have a synced .vtt/.srt yet
    const toSync: Lecture[] = [];
    for (const lec of courseLessons) {
      if (lec.transcriptKind === 'synced') continue;
      const cached = await host.GetCachedTranscript(lec.id).catch(() => '');
      if (cached && cached.trim()) continue;
      toSync.push(lec);
    }

    if (toSync.length === 0) {
      this.state.showToast(`✓ All lessons in "${courseTitle}" already have synced timestamps!`);
      return;
    }

    this.cancelled = false;
    this.status.set({
      active: true,
      courseTitle,
      done: 0,
      total: toSync.length,
      currentLessonTitle: toSync[0].title,
      currentPercent: 0,
      statusText: 'Starting Whisper GPU...',
    });

    let completed = 0;
    for (let i = 0; i < toSync.length; i++) {
      if (this.cancelled) break;
      const lec = toSync[i];
      this.activeLectureId = lec.id;
      this.status.set({
        ...this.status(),
        done: i,
        currentLessonTitle: lec.title,
        currentPercent: 5,
        statusText: `Syncing ${i + 1}/${toSync.length}...`,
      });

      const ok = await this.runSingleLesson(host, lec);
      if (ok) completed++;
    }

    this.activeLectureId = null;
    this.activeResolver = null;
    this.status.set({
      ...this.status(),
      active: false,
      done: completed,
      currentPercent: 100,
    });

    await this.state.rescanWorkspace();
    this.state.showToast(
      this.cancelled
        ? `Whisper sync stopped (${completed}/${toSync.length} synced)`
        : `⚡ Synced timestamps for ${completed} lesson(s) in "${courseTitle}"!`
    );
  }

  async cancel(): Promise<void> {
    this.cancelled = true;
    await this.getWebView()?.hostObjects?.englishHost?.CancelGenerateTranscript?.();
    const resolve = this.activeResolver;
    this.activeResolver = null;
    resolve?.(false);
  }

  private runSingleLesson(host: DesktopWhisperHost, lec: Lecture): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.activeResolver = resolve;
      host
        .StartGenerateTranscript(lec.id, lec.expectedRelativePath || lec.expectedFilename || '')
        .then((resp) => {
          if (resp !== 'STARTED') {
            this.activeResolver = null;
            resolve(false);
          }
        })
        .catch(() => {
          this.activeResolver = null;
          resolve(false);
        });
    });
  }

  private getWebView(): {
    addEventListener(type: string, listener: (e: MessageEvent) => void): void;
    hostObjects?: { englishHost?: DesktopWhisperHost };
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              addEventListener(type: string, listener: (e: MessageEvent) => void): void;
              hostObjects?: { englishHost?: DesktopWhisperHost };
            };
          };
        }
      ).chrome?.webview ?? null
    );
  }

  private safeParse(s: string): Record<string, unknown> | null {
    try { return JSON.parse(s); } catch { return null; }
  }
}
