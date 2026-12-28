import { Component, inject } from '@angular/core';
import { ComponentsService } from '../../services/components.service';

@Component({
  selector: 'app-component-setup-modal',
  standalone: true,
  template: `
    @if (comp.modalKind() !== 'none') {
      <div class="cs-backdrop" (click)="comp.closeModal()">
        <div class="cs-dialog" (click)="$event.stopPropagation()">
          @if (comp.modalKind() === 'whisper') {
            <div class="cs-head">
              <div class="cs-title-row">
                <span class="cs-ico">⚡</span>
                <div>
                  <h3>Download Whisper Offline Model</h3>
                  <p>One-time download (~547 MB) for local GPU/CPU synced captions &amp; transcripts.</p>
                </div>
              </div>
              <button class="cs-close" (click)="comp.closeModal()">✕</button>
            </div>

            <div class="cs-body">
              <div class="cs-info-box">
                <span>Model: <code>{{ comp.status().whisperModelName }}</code></span>
                <span>Supports Resume if interrupted — stored once for all courses.</span>
              </div>

              @if (comp.whisperDownload().active || comp.whisperDownload().status) {
                <div class="cs-prog-card" [class.done]="comp.whisperDownload().ok">
                  <div class="cs-prog-top">
                    <strong>{{ comp.whisperDownload().status }}</strong>
                    <span>{{ comp.whisperDownload().percent }}%</span>
                  </div>
                  <div class="cs-bar">
                    <div class="cs-fill" [style.width.%]="comp.whisperDownload().percent"></div>
                  </div>
                </div>
              }
            </div>

            <div class="cs-footer">
              @if (comp.whisperDownload().active) {
                <button class="cs-btn danger" (click)="comp.cancelDownloadWhisper()">⏸ Pause / Cancel</button>
              } @else {
                <button class="cs-btn" (click)="comp.closeModal()">Later</button>
                <button class="cs-btn primary" (click)="comp.startDownloadWhisper()">
                  ⬇ Download Whisper (~547 MB)
                </button>
              }
            </div>
          } @else if (comp.modalKind() === 'agy') {
            <div class="cs-head">
              <div class="cs-title-row">
                <span class="cs-ico">✨</span>
                <div>
                  <h3>Enable AI English Coach</h3>
                  <p>Connect Antigravity CLI (Google AI Pro / Free Google account) or use a Gemini API Key.</p>
                </div>
              </div>
              <button class="cs-close" (click)="comp.closeModal()">✕</button>
            </div>

            <div class="cs-body">
              <div class="cs-steps">
                <div class="cs-step" [class.done]="comp.status().agyInstalled">
                  <span class="st-num">{{ comp.status().agyInstalled ? '✓' : '1' }}</span>
                  <div class="st-text">
                    <strong>Install Antigravity CLI (<code>agy</code>)</strong>
                    <span>One-click official installer — zero manual commands.</span>
                  </div>
                  @if (!comp.status().agyInstalled) {
                    <button
                      class="cs-btn primary"
                      [disabled]="comp.agyInstalling()"
                      (click)="comp.startInstallAgy()"
                    >
                      {{ comp.agyInstalling() ? '⏳ Installing...' : '⬇ Install agy' }}
                    </button>
                  } @else {
                    <span class="st-badge ok">Installed</span>
                  }
                </div>

                <div class="cs-step" [class.done]="comp.agyStatus() === 'ready'">
                  <span class="st-num">{{ comp.agyStatus() === 'ready' ? '✓' : '2' }}</span>
                  <div class="st-text">
                    <strong>Sign In with Google (Once)</strong>
                    <span>Opens your browser for official Google OAuth — never asks for a password inside this app.</span>
                  </div>
                  @if (comp.status().agyInstalled && comp.agyStatus() !== 'ready') {
                    <div class="st-btns">
                      <button class="cs-btn primary" (click)="comp.launchAgyLogin()">🔑 Sign In</button>
                      <button class="cs-btn" (click)="comp.checkAgyStatus()">🔄 Check</button>
                    </div>
                  } @else if (comp.agyStatus() === 'ready') {
                    <span class="st-badge ok">Signed In</span>
                  }
                </div>
              </div>

              @if (comp.agyDetail()) {
                <div class="cs-detail">{{ comp.agyDetail() }}</div>
              }
            </div>

            <div class="cs-footer">
              <button class="cs-btn" (click)="comp.openApiSettingsInstead()">
                🔑 Use Gemini API Key instead
              </button>
              <button class="cs-btn" (click)="comp.closeModal()">Close</button>
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .cs-backdrop {
      position: fixed;
      inset: 0;
      z-index: 1200;
      background: rgba(5, 8, 22, 0.72);
      backdrop-filter: blur(6px);
      display: grid;
      place-items: center;
      padding: 1rem;
    }

    .cs-dialog {
      width: min(560px, 100%);
      border-radius: 16px;
      background: var(--bg-elevated);
      border: 1px solid rgba(99, 102, 241, 0.45);
      box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
      overflow: hidden;
      animation: csPop 0.18s cubic-bezier(0.22, 1, 0.36, 1);
    }

    @keyframes csPop {
      from { opacity: 0; transform: translateY(10px) scale(0.97); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }

    .cs-head {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 1.15rem 1.25rem;
      border-bottom: 1px solid var(--border);
    }

    .cs-title-row {
      display: flex;
      align-items: flex-start;
      gap: 0.75rem;
      h3 { margin: 0; font-size: 1.05rem; }
      p { margin: 0.2rem 0 0; font-size: 0.78rem; color: var(--text-secondary); }
    }

    .cs-ico { font-size: 1.5rem; line-height: 1.1; }

    .cs-close {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 1rem;
      cursor: pointer;
      &:hover { color: var(--text-primary); }
    }

    .cs-body {
      padding: 1.15rem 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;
    }

    .cs-info-box {
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      padding: 0.75rem 0.9rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      font-size: 0.78rem;
      color: var(--text-secondary);
      code { font-family: var(--font-mono); color: var(--accent-cyan); }
    }

    .cs-prog-card {
      padding: 0.8rem 0.95rem;
      border-radius: 10px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      &.done { border-color: rgba(16, 185, 129, 0.55); }
    }

    .cs-prog-top {
      display: flex;
      justify-content: space-between;
      gap: 0.5rem;
      font-size: 0.78rem;
    }

    .cs-bar {
      height: 8px;
      border-radius: 999px;
      background: var(--bg-hover);
      overflow: hidden;
    }

    .cs-fill {
      height: 100%;
      background: linear-gradient(90deg, var(--accent-indigo), var(--accent-cyan));
      transition: width 0.2s ease;
    }

    .cs-steps {
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .cs-step {
      display: flex;
      align-items: center;
      gap: 0.75rem;
      padding: 0.8rem 0.9rem;
      border-radius: 11px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      &.done { border-color: rgba(16, 185, 129, 0.45); }
    }

    .st-num {
      width: 28px;
      height: 28px;
      border-radius: 50%;
      display: grid;
      place-items: center;
      flex-shrink: 0;
      font-size: 0.78rem;
      font-weight: 800;
      background: rgba(99, 102, 241, 0.2);
      color: var(--accent-cyan);
    }

    .cs-step.done .st-num {
      background: rgba(16, 185, 129, 0.22);
      color: #34d399;
    }

    .st-text {
      flex: 1;
      display: flex;
      flex-direction: column;
      gap: 0.15rem;
      strong { font-size: 0.84rem; }
      span { font-size: 0.74rem; color: var(--text-muted); }
      code { font-family: var(--font-mono); color: var(--accent-cyan); }
    }

    .st-btns {
      display: flex;
      gap: 0.35rem;
      flex-shrink: 0;
    }

    .st-badge.ok {
      padding: 0.22rem 0.6rem;
      border-radius: 999px;
      font-size: 0.72rem;
      font-weight: 800;
      background: rgba(16, 185, 129, 0.16);
      color: #34d399;
    }

    .cs-detail {
      font-size: 0.75rem;
      color: var(--text-muted);
      padding: 0.5rem 0.75rem;
      border-radius: 8px;
      background: var(--bg-surface);
    }

    .cs-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.5rem;
      padding: 0.9rem 1.25rem;
      border-top: 1px solid var(--border);
      background: var(--bg-surface);
    }

    .cs-btn {
      padding: 0.46rem 0.9rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      &:hover:not(:disabled) { border-color: var(--accent-cyan); }
      &:disabled { opacity: 0.5; cursor: not-allowed; }
      &.primary {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
      }
      &.danger {
        border-color: rgba(239, 68, 68, 0.5);
        color: #f87171;
      }
    }
  `],
})
export class ComponentSetupModalComponent {
  readonly comp = inject(ComponentsService);
}
