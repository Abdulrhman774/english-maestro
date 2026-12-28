import { Injectable, inject, signal } from '@angular/core';
import { CourseStateService } from './course-state.service';
import { GeminiAiService } from './gemini-ai.service';

export type AgyAuthStatus = 'checking' | 'not_installed' | 'not_logged_in' | 'ready';

export interface ComponentsStatus {
  whisperReady: boolean;
  whisperModelName: string;
  agyInstalled: boolean;
  ytDlpReady: boolean;
  ffmpegReady: boolean;
  ttsUsReady: boolean;
  ttsUkReady: boolean;
}

export interface WhisperDownloadState {
  active: boolean;
  percent: number;
  downloadedMb: number;
  totalMb: number;
  status: string;
  ok: boolean;
}

interface ComponentsHostApi {
  GetComponentsStatus?(): Promise<string>;
  StartCheckAgyStatus?(): Promise<string>;
  StartInstallAgy?(): Promise<string>;
  LaunchAgyLogin?(): Promise<string>;
  StartDownloadWhisperModel?(): Promise<string>;
  CancelDownloadWhisperModel?(): Promise<void>;
}

@Injectable({ providedIn: 'root' })
export class ComponentsService {
  private readonly state = inject(CourseStateService);
  private readonly ai = inject(GeminiAiService);

  readonly status = signal<ComponentsStatus>({
    whisperReady: true,
    whisperModelName: 'ggml-large-v3-turbo-q5_0.bin',
    agyInstalled: true,
    ytDlpReady: true,
    ffmpegReady: true,
    ttsUsReady: true,
    ttsUkReady: true,
  });

  readonly agyStatus = signal<AgyAuthStatus>('checking');
  readonly agyDetail = signal<string>('');
  readonly agyInstalling = signal<boolean>(false);

  readonly whisperDownload = signal<WhisperDownloadState>({
    active: false,
    percent: 0,
    downloadedMb: 0,
    totalMb: 547,
    status: '',
    ok: false,
  });

  /** Global on-demand modal trigger: 'none' | 'whisper' | 'agy' */
  readonly modalKind = signal<'none' | 'whisper' | 'agy'>('none');

  private onWhisperReadyCallback: (() => void) | null = null;
  private onAgyReadyCallback: (() => void) | null = null;

  constructor() {
    this.registerWebViewListener();
    void this.refreshStatus();
    void this.checkAgyStatus();
  }

  private registerWebViewListener(): void {
    const wv = this.getWebView();
    if (!wv) return;

    wv.addEventListener('message', (event: MessageEvent) => {
      let data: Record<string, unknown> | null = null;
      try {
        data = typeof event.data === 'string' ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (!data) return;

      const type = String(data['type'] || '');
      if (type === 'whisper_download_progress') {
        this.whisperDownload.set({
          active: true,
          percent: Number(data['percent']) || 0,
          downloadedMb: Number(data['downloadedMb']) || 0,
          totalMb: Number(data['totalMb']) || 547,
          status: String(data['status'] || 'Downloading Whisper model...'),
          ok: false,
        });
      } else if (type === 'whisper_download_done') {
        const ok = !!data['ok'];
        const msg = String(data['message'] || (ok ? 'Whisper model ready!' : 'Download failed.'));
        this.whisperDownload.set({
          ...this.whisperDownload(),
          active: false,
          percent: ok ? 100 : this.whisperDownload().percent,
          status: msg,
          ok,
        });
        void this.refreshStatus();
        if (ok) {
          this.state.showToast('⚡ Whisper model downloaded & ready!');
          const cb = this.onWhisperReadyCallback;
          this.onWhisperReadyCallback = null;
          if (this.modalKind() === 'whisper') {
            this.modalKind.set('none');
          }
          cb?.();
        }
      } else if (type === 'agy_status') {
        const st = String(data['status'] || 'not_installed') as AgyAuthStatus;
        this.agyStatus.set(st);
        this.agyDetail.set(String(data['detail'] || ''));
        if (st === 'ready') {
          this.status.update((s) => ({ ...s, agyInstalled: true }));
          const cb = this.onAgyReadyCallback;
          this.onAgyReadyCallback = null;
          if (this.modalKind() === 'agy' && cb) {
            this.modalKind.set('none');
            cb();
          }
        }
      } else if (type === 'agy_install_progress') {
        this.agyInstalling.set(true);
        this.agyDetail.set(String(data['line'] || 'Installing Antigravity CLI...'));
      } else if (type === 'agy_install_done') {
        this.agyInstalling.set(false);
        const ok = !!data['ok'];
        const st = String(data['status'] || (ok ? 'not_logged_in' : 'not_installed')) as AgyAuthStatus;
        this.agyStatus.set(st);
        this.agyDetail.set(String(data['message'] || data['detail'] || ''));
        void this.refreshStatus();
        if (ok) {
          this.state.showToast('✅ Antigravity CLI installed! Click Sign In with Google.');
        }
      }
    });
  }

  async refreshStatus(): Promise<ComponentsStatus> {
    const host = this.getHost();
    if (!host?.GetComponentsStatus) return this.status();
    try {
      const raw = await host.GetComponentsStatus();
      const parsed = JSON.parse(raw || '{}') as Partial<ComponentsStatus>;
      const next: ComponentsStatus = {
        whisperReady: !!parsed.whisperReady,
        whisperModelName: parsed.whisperModelName || 'ggml-large-v3-turbo-q5_0.bin',
        agyInstalled: !!parsed.agyInstalled,
        ytDlpReady: !!parsed.ytDlpReady,
        ffmpegReady: !!parsed.ffmpegReady,
        ttsUsReady: !!parsed.ttsUsReady,
        ttsUkReady: !!parsed.ttsUkReady,
      };
      this.status.set(next);
      if (!next.agyInstalled) {
        this.agyStatus.set('not_installed');
      }
      return next;
    } catch {
      return this.status();
    }
  }

  async checkAgyStatus(): Promise<void> {
    const host = this.getHost();
    if (!host?.StartCheckAgyStatus) return;
    this.agyStatus.set('checking');
    await host.StartCheckAgyStatus();
  }

  /**
   * Ensures Whisper model is downloaded before starting transcription.
   * Returns true if ready immediately; otherwise opens the Whisper download modal
   * and invokes `onReady` automatically once download finishes.
   */
  async ensureWhisperReady(onReady?: () => void): Promise<boolean> {
    const st = await this.refreshStatus();
    if (st.whisperReady) return true;
    this.onWhisperReadyCallback = onReady ?? null;
    this.modalKind.set('whisper');
    return false;
  }

  /**
   * Ensures AI Coach provider is ready (checks Antigravity CLI if provider === 'agy',
   * or API Key if provider === 'api'). Opens the on-demand setup modal if needed.
   */
  async ensureAiReady(onReady?: () => void): Promise<boolean> {
    const cfg = this.ai.config();
    if (cfg.provider === 'api') {
      if (cfg.hasKey) return true;
      this.ai.modalOpen.set(true);
      return false;
    }

    // Provider === 'agy'
    if (this.agyStatus() === 'ready') return true;
    await this.refreshStatus();
    if (!this.status().agyInstalled) {
      this.agyStatus.set('not_installed');
      this.onAgyReadyCallback = onReady ?? null;
      this.modalKind.set('agy');
      return false;
    }

    // Installed — if we already know it's not logged in, open modal immediately; otherwise kick off check
    if (this.agyStatus() === 'not_logged_in') {
      this.onAgyReadyCallback = onReady ?? null;
      this.modalKind.set('agy');
      return false;
    }

    // Still checking: allow if installed and check in background, or wait briefly
    return true;
  }

  async startDownloadWhisper(): Promise<void> {
    const host = this.getHost();
    if (!host?.StartDownloadWhisperModel) return;
    this.whisperDownload.set({
      active: true,
      percent: 0,
      downloadedMb: 0,
      totalMb: 547,
      status: 'Connecting to Hugging Face...',
      ok: false,
    });
    await host.StartDownloadWhisperModel();
  }

  async cancelDownloadWhisper(): Promise<void> {
    await this.getHost()?.CancelDownloadWhisperModel?.();
  }

  async startInstallAgy(): Promise<void> {
    const host = this.getHost();
    if (!host?.StartInstallAgy) return;
    this.agyInstalling.set(true);
    this.agyDetail.set('Downloading & installing Antigravity CLI (agy)...');
    await host.StartInstallAgy();
  }

  async launchAgyLogin(): Promise<void> {
    const host = this.getHost();
    if (!host?.LaunchAgyLogin) return;
    await host.LaunchAgyLogin();
    this.state.showToast('🔑 Complete Google sign-in in the browser, then click "Check Login".');
  }

  openApiSettingsInstead(): void {
    this.modalKind.set('none');
    this.ai.modalOpen.set(true);
  }

  closeModal(): void {
    this.modalKind.set('none');
    this.onWhisperReadyCallback = null;
    this.onAgyReadyCallback = null;
  }

  private getWebView(): {
    addEventListener(type: string, listener: (e: MessageEvent) => void): void;
    hostObjects?: { englishHost?: ComponentsHostApi };
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              addEventListener(type: string, listener: (e: MessageEvent) => void): void;
              hostObjects?: { englishHost?: ComponentsHostApi };
            };
          };
        }
      ).chrome?.webview ?? null
    );
  }

  private getHost(): ComponentsHostApi | null {
    return this.getWebView()?.hostObjects?.englishHost ?? null;
  }
}
