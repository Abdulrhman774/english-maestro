import { Injectable, signal } from '@angular/core';

export type AccentType = 'us' | 'uk';

interface DesktopTtsHost {
  IsNeuralTtsReady(): Promise<boolean>;
  SpeakOffline(text: string, accent: string, slow: boolean): Promise<string>;
}

@Injectable({ providedIn: 'root' })
export class PronunciationService {
  readonly speakingText = signal<string | null>(null);
  readonly neuralReady = signal<boolean>(false);
  private activeAudio: HTMLAudioElement | null = null;
  private playSeq = 0;

  constructor() {
    void this.checkNeuralStatus();
  }

  private getHost(): DesktopTtsHost | null {
    return (
      (
        window as unknown as {
          chrome?: { webview?: { hostObjects?: { englishHost?: DesktopTtsHost } } };
        }
      ).chrome?.webview?.hostObjects?.englishHost ?? null
    );
  }

  async checkNeuralStatus(): Promise<boolean> {
    const host = this.getHost();
    if (!host?.IsNeuralTtsReady) {
      this.neuralReady.set(false);
      return false;
    }
    try {
      const ok = await host.IsNeuralTtsReady();
      this.neuralReady.set(!!ok);
      return !!ok;
    } catch {
      this.neuralReady.set(false);
      return false;
    }
  }

  stop(): void {
    this.playSeq++;
    this.stopCurrentPlayback();
    this.speakingText.set(null);
  }

  private stopCurrentPlayback(): void {
    if (this.activeAudio) {
      this.activeAudio.onended = null;
      this.activeAudio.onerror = null;
      this.activeAudio.pause();
      this.activeAudio.currentTime = 0;
      this.activeAudio = null;
    }
    if ('speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  }

  async speak(text: string, accent: AccentType = 'us', slow = false): Promise<void> {
    const clean = text.trim();
    if (!clean) return;

    const token = ++this.playSeq;
    this.stopCurrentPlayback();
    this.speakingText.set(clean);

    // 1. Prefer Offline Piper Neural TTS (high-quality human-like US / UK voices)
    const host = this.getHost();
    if (host?.SpeakOffline) {
      try {
        const url = await host.SpeakOffline(clean, accent, slow);
        // If user clicked another audio button while Piper was synthesizing, discard this stale audio!
        if (token !== this.playSeq) return;
        if (url) {
          this.neuralReady.set(true);
          await this.playAudioUrl(url, token);
          return;
        }
      } catch {
        if (token !== this.playSeq) return;
      }
    }

    if (token !== this.playSeq) return;

    // 2. Fallback: Web Speech API
    if ('speechSynthesis' in window) {
      this.stopCurrentPlayback();
      const utter = new SpeechSynthesisUtterance(clean);
      utter.lang = accent === 'uk' ? 'en-GB' : 'en-US';
      utter.rate = slow ? 0.72 : 0.96;
      const voices = window.speechSynthesis.getVoices();
      const targetLang = accent === 'uk' ? 'en-gb' : 'en-us';
      const preferred = voices.find((v) => v.lang.toLowerCase().startsWith(targetLang));
      if (preferred) utter.voice = preferred;
      utter.onend = () => {
        if (token === this.playSeq) this.speakingText.set(null);
      };
      utter.onerror = () => {
        if (token === this.playSeq) this.speakingText.set(null);
      };
      window.speechSynthesis.speak(utter);
    } else if (token === this.playSeq) {
      this.speakingText.set(null);
    }
  }

  private playAudioUrl(url: string, token: number): Promise<void> {
    return new Promise((resolve) => {
      if (token !== this.playSeq) {
        resolve();
        return;
      }
      this.stopCurrentPlayback();
      const audio = new Audio(url);
      this.activeAudio = audio;
      audio.onended = () => {
        if (this.activeAudio === audio) this.activeAudio = null;
        if (token === this.playSeq) this.speakingText.set(null);
        resolve();
      };
      audio.onerror = () => {
        if (this.activeAudio === audio) this.activeAudio = null;
        if (token === this.playSeq) this.speakingText.set(null);
        resolve();
      };
      audio.play().catch(() => {
        if (token === this.playSeq) this.speakingText.set(null);
        resolve();
      });
    });
  }
}
