import { Injectable, inject, signal } from '@angular/core';
import { CourseStateService } from './course-state.service';

export interface YouTubeDownloadState {
  active: boolean;
  playlistName: string;
  videosDone: number;
  videosTotal: number;
  transcriptsDone: number;
  percent: number;
  sizeLabel: string;
  speedLabel: string;
  etaLabel: string;
  line: string;
  doneOk: boolean;
  summary: string;
}

@Injectable({ providedIn: 'root' })
export class YouTubeDownloadService {
  private readonly state = inject(CourseStateService);

  readonly status = signal<YouTubeDownloadState>({
    active: false,
    playlistName: '',
    videosDone: 0,
    videosTotal: 0,
    transcriptsDone: 0,
    percent: 0,
    sizeLabel: '',
    speedLabel: '',
    etaLabel: '',
    line: '',
    doneOk: false,
    summary: '',
  });

  constructor() {
    this.getWebView()?.addEventListener('message', (event: MessageEvent) => {
      const data = typeof event.data === 'string' ? this.safeParse(event.data) : event.data;
      if (!data) return;

      if (data.type === 'youtube_progress') {
        this.status.set({
          active: true,
          playlistName: String(data.playlistName || this.status().playlistName || 'Playlist'),
          videosDone: Number(data.videosDone) || 0,
          videosTotal: Number(data.videosTotal) || 0,
          transcriptsDone: Number(data.transcriptsDone) || 0,
          percent: Number(data.percent) || 0,
          sizeLabel: String(data.sizeLabel || ''),
          speedLabel: String(data.speedLabel || ''),
          etaLabel: String(data.etaLabel || ''),
          line: String(data.line || ''),
          doneOk: false,
          summary: '',
        });
      } else if (data.type === 'youtube_done') {
        const ok = !!data.ok;
        const summary = String(data.summary || (ok ? 'Download completed!' : 'Download failed.'));
        this.status.set({
          ...this.status(),
          active: false,
          doneOk: ok,
          summary,
          line: summary,
          percent: ok ? 100 : this.status().percent,
        });
        if (ok) {
          void this.state.rescanWorkspace();
          this.state.showToast(
            data.isSingle
              ? '🎬 Video downloaded & added to Singles!'
              : '📺 Playlist downloaded & linked to your Library!'
          );
        }
      }
    });
  }

  detectUrlKind(url: string): 'playlist' | 'single' {
    const u = (url || '').trim().toLowerCase();
    if (!u) return 'playlist';
    if (u.includes('/playlist?') || (u.includes('list=') && !u.includes('watch?v=') && !u.includes('youtu.be/'))) {
      return 'playlist';
    }
    if (u.includes('watch?v=') || u.includes('youtu.be/') || u.includes('/shorts/')) {
      return 'single';
    }
    return 'playlist';
  }

  async startSingle(url: string, categoryName: string): Promise<boolean> {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      this.state.showToast('Paste a YouTube video URL first');
      return false;
    }
    const host = this.getWebView()?.hostObjects?.englishHost;
    if (!host?.StartYouTubeSingleDownload) {
      this.state.showToast('YouTube downloader works inside English Maestro desktop app.');
      return false;
    }

    const cat = categoryName.trim() || 'General';
    this.status.set({
      active: true,
      playlistName: `Singles / ${cat}`,
      videosDone: 0,
      videosTotal: 1,
      transcriptsDone: 0,
      percent: 0,
      sizeLabel: '',
      speedLabel: '',
      etaLabel: '',
      line: 'Starting single video download...',
      doneOk: false,
      summary: '',
    });

    const res = await host.StartYouTubeSingleDownload(cleanUrl, cat);
    if (res !== 'STARTED') {
      this.status.set({
        ...this.status(),
        active: false,
        doneOk: false,
        summary: res,
        line: `❌ ${res}`,
      });
      return false;
    }
    return true;
  }

  async start(url: string, playlistName: string): Promise<boolean> {
    const cleanUrl = url.trim();
    if (!cleanUrl) {
      this.state.showToast('Paste a YouTube playlist or video URL first');
      return false;
    }
    const host = this.getWebView()?.hostObjects?.englishHost;
    if (!host?.StartYouTubeDownload) {
      this.state.showToast('YouTube downloader works inside EnglishDesktop app.');
      return false;
    }

    const name = playlistName.trim() || 'YouTube Playlist';
    this.status.set({
      active: true,
      playlistName: name,
      videosDone: 0,
      videosTotal: 0,
      transcriptsDone: 0,
      percent: 0,
      sizeLabel: '',
      speedLabel: '',
      etaLabel: '',
      line: 'Starting yt-dlp...',
      doneOk: false,
      summary: '',
    });

    const res = await host.StartYouTubeDownload(cleanUrl, name);
    if (res !== 'STARTED') {
      this.status.set({
        ...this.status(),
        active: false,
        doneOk: false,
        summary: res,
        line: `❌ ${res}`,
      });
      return false;
    }
    return true;
  }

  async cancel(): Promise<void> {
    await this.getWebView()?.hostObjects?.englishHost?.CancelYouTubeDownload?.();
    this.status.set({
      ...this.status(),
      active: false,
      doneOk: false,
      summary: 'Download cancelled.',
      line: 'Download cancelled.',
    });
  }

  private getWebView(): {
    addEventListener(type: string, listener: (e: MessageEvent) => void): void;
    hostObjects?: {
      englishHost?: {
        StartYouTubeDownload(url: string, name: string): Promise<string>;
        StartYouTubeSingleDownload(url: string, categoryName: string): Promise<string>;
        CancelYouTubeDownload(): Promise<void>;
      };
    };
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              addEventListener(type: string, listener: (e: MessageEvent) => void): void;
              hostObjects?: {
                englishHost?: {
                  StartYouTubeDownload(url: string, name: string): Promise<string>;
                  StartYouTubeSingleDownload(url: string, categoryName: string): Promise<string>;
                  CancelYouTubeDownload(): Promise<void>;
                };
              };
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
