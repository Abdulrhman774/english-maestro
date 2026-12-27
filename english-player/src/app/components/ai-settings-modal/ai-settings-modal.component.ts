import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { CourseStateService } from '../../services/course-state.service';
import { GeminiAiService } from '../../services/gemini-ai.service';

@Component({
  selector: 'app-ai-settings-modal',
  standalone: true,
  imports: [FormsModule],
  template: `
    @if (ai.modalOpen()) {
      <div class="ai-backdrop" (click)="ai.modalOpen.set(false)">
        <div class="ai-modal" (click)="$event.stopPropagation()">
          <div class="ai-head">
            <div class="ai-title">
              <span class="ai-dot" [class.on]="ai.config().isReady"></span>
              <h3>Gemini AI</h3>
            </div>
            <button class="close-btn" (click)="ai.modalOpen.set(false)" title="Close">✕</button>
          </div>

          <div class="ai-body">
            <!-- Provider Switcher -->
            <div class="sec">
              <span class="sec-label">Connection Mode</span>
              <div class="prov-grid">
                <button
                  type="button"
                  class="prov-btn"
                  [class.active]="providerDraft() === 'agy'"
                  (click)="selectProvider('agy')"
                >
                  <strong>🚀 Antigravity CLI (agy)</strong>
                  <span>Google AI Pro · No API key</span>
                </button>
                <button
                  type="button"
                  class="prov-btn"
                  [class.active]="providerDraft() === 'api'"
                  (click)="selectProvider('api')"
                >
                  <strong>🔑 REST API Key</strong>
                  <span>Direct HTTP key</span>
                </button>
              </div>
            </div>

            @if (providerDraft() === 'agy') {
              <div class="cli-box" [class.ok]="ai.config().agyInstalled">
                @if (ai.config().agyInstalled) {
                  <span>✅ <strong>Antigravity CLI (agy)</strong> is installed and ready.</span>
                  <small>Uses your authenticated Google AI Pro account directly (zero API key, zero 20 req/day limit).</small>
                } @else {
                  <span>⚠️ <strong>agy</strong> is not installed yet.</span>
                  <small>Run <code>irm https://antigravity.google/cli/install.ps1 | iex</code> in PowerShell, then run <code>agy</code> once to sign in with Google AI Pro.</small>
                }
              </div>
            } @else {
              <!-- API Key Section -->
              <div class="sec">
                <div class="sec-head">
                  <span class="sec-label">API Key</span>
                  @if (ai.config().hasKey && !editingKey()) {
                    <div class="key-saved-row">
                      <span class="saved-chip">● Saved ({{ ai.config().maskedKey }})</span>
                      <button class="link-btn" (click)="editingKey.set(true)">Change</button>
                      <button class="link-btn danger" (click)="clearKey()">Remove</button>
                    </div>
                  }
                </div>

                @if (!ai.config().hasKey || editingKey()) {
                  <div class="key-input-row">
                    <input
                      type="password"
                      placeholder="Paste your Gemini API Key (AIza...)"
                      [ngModel]="apiKeyDraft()"
                      (ngModelChange)="apiKeyDraft.set($event)"
                      (keydown.enter)="save()"
                    />
                    @if (editingKey()) {
                      <button class="mini-btn" (click)="editingKey.set(false); apiKeyDraft.set('')">Cancel</button>
                    }
                  </div>
                }
              </div>
            }

            <!-- Model Selector -->
            <div class="sec">
              <div class="sec-head">
                <span class="sec-label">Model</span>
                @if (providerDraft() === 'api') {
                  <button
                    class="link-btn"
                    [disabled]="fetchingModels()"
                    (click)="refreshModels()"
                  >
                    {{ fetchingModels() ? 'Loading...' : '↻ Refresh list' }}
                  </button>
                }
              </div>

              <div class="model-grid">
                @for (m of displayModels(); track m) {
                  <button
                    type="button"
                    class="model-pill"
                    [class.selected]="modelDraft() === m"
                    (click)="modelDraft.set(m)"
                  >
                    <span class="m-check">{{ modelDraft() === m ? '●' : '○' }}</span>
                    <span>{{ m === 'auto' ? 'auto (Pro Default)' : m }}</span>
                  </button>
                }
              </div>
            </div>

            @if (statusMsg()) {
              <div class="status-line" [class.ok]="statusOk()" [class.err]="!statusOk()">
                {{ statusMsg() }}
              </div>
            }
          </div>

          <div class="ai-footer">
            <button class="btn ghost" [disabled]="testing()" (click)="testNow()">
              {{ testing() ? 'Testing...' : 'Test Connection' }}
            </button>
            <button class="btn primary" (click)="save()">Save</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [`
    .ai-backdrop {
      position: fixed;
      inset: 0;
      z-index: 950;
      background: rgba(2, 6, 23, 0.7);
      backdrop-filter: blur(8px);
      display: flex;
      align-items: center;
      justify-content: center;
      padding: 1rem;
    }

    .ai-modal {
      width: 100%;
      max-width: 480px;
      border-radius: 16px;
      background: var(--bg-surface);
      border: 1px solid var(--border);
      box-shadow: 0 24px 64px rgba(0, 0, 0, 0.6);
      overflow: hidden;
    }

    .ai-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.9rem 1.1rem;
      border-bottom: 1px solid var(--border);
    }

    .ai-title {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      h3 { margin: 0; font-size: 0.96rem; font-weight: 700; }
    }

    .ai-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--text-muted);
      &.on { background: var(--success); box-shadow: 0 0 8px rgba(16, 185, 129, 0.7); }
    }

    .close-btn {
      border: none;
      background: transparent;
      color: var(--text-muted);
      font-size: 0.95rem;
      cursor: pointer;
      padding: 0.2rem 0.4rem;
      border-radius: 6px;
      &:hover { color: var(--text-primary); background: var(--bg-elevated); }
    }

    .ai-body {
      padding: 1.05rem 1.1rem;
      display: flex;
      flex-direction: column;
      gap: 1rem;
    }

    .sec {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
    }

    .sec-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
    }

    .sec-label {
      font-size: 0.74rem;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
    }

    .prov-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 0.5rem;
    }

    .prov-btn {
      display: flex;
      flex-direction: column;
      gap: 0.18rem;
      padding: 0.65rem 0.75rem;
      border-radius: 10px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      text-align: left;
      cursor: pointer;
      transition: all 0.14s ease;

      strong { font-size: 0.8rem; color: var(--text-primary); }
      span { font-size: 0.7rem; color: var(--text-muted); }

      &.active {
        border-color: var(--accent-cyan);
        background: rgba(34, 211, 238, 0.1);
      }
    }

    .cli-box {
      padding: 0.7rem 0.85rem;
      border-radius: 10px;
      background: rgba(245, 158, 11, 0.12);
      border: 1px solid rgba(245, 158, 11, 0.35);
      display: flex;
      flex-direction: column;
      gap: 0.25rem;
      font-size: 0.8rem;

      &.ok {
        background: rgba(16, 185, 129, 0.1);
        border-color: rgba(16, 185, 129, 0.38);
      }

      small { font-size: 0.73rem; color: var(--text-secondary); line-height: 1.45; }
      code {
        padding: 0.05rem 0.3rem;
        border-radius: 4px;
        background: rgba(0, 0, 0, 0.25);
        font-family: 'JetBrains Mono', monospace;
      }
    }

    .key-saved-row { display: inline-flex; align-items: center; gap: 0.55rem; }
    .saved-chip { font-size: 0.74rem; font-weight: 700; color: var(--success); font-family: 'JetBrains Mono', monospace; }

    .link-btn {
      border: none;
      background: transparent;
      color: var(--accent-cyan);
      font-size: 0.74rem;
      font-weight: 600;
      cursor: pointer;
      padding: 0;
      &:hover { text-decoration: underline; }
      &.danger { color: var(--danger); }
      &:disabled { opacity: 0.5; cursor: wait; }
    }

    .key-input-row {
      display: flex;
      gap: 0.4rem;

      input {
        flex: 1;
        padding: 0.52rem 0.72rem;
        border-radius: 9px;
        border: 1px solid var(--border);
        background: var(--bg-elevated);
        color: var(--text-primary);
        font-size: 0.84rem;
        outline: none;
        &:focus { border-color: var(--accent-indigo); }
      }
    }

    .mini-btn {
      padding: 0.4rem 0.65rem;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.75rem;
      cursor: pointer;
    }

    .model-grid {
      display: flex;
      flex-wrap: wrap;
      gap: 0.4rem;
      max-height: 155px;
      overflow-y: auto;
    }

    .model-pill {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.38rem 0.72rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.78rem;
      font-weight: 600;
      font-family: 'JetBrains Mono', monospace;
      cursor: pointer;

      &:hover { border-color: var(--accent-indigo); color: var(--text-primary); }
      &.selected {
        background: rgba(99, 102, 241, 0.18);
        border-color: var(--accent-cyan);
        color: var(--text-primary);
      }
    }

    .m-check { font-size: 0.65rem; color: var(--accent-cyan); }

    .status-line {
      font-size: 0.78rem;
      font-weight: 600;
      padding: 0.48rem 0.7rem;
      border-radius: 8px;
      &.ok { background: rgba(16, 185, 129, 0.14); color: var(--success); }
      &.err { background: rgba(239, 68, 68, 0.14); color: var(--danger); }
    }

    .ai-footer {
      display: flex;
      align-items: center;
      justify-content: flex-end;
      gap: 0.45rem;
      padding: 0.8rem 1.1rem;
      border-top: 1px solid var(--border);
      background: var(--bg-elevated);
    }

    .btn {
      padding: 0.42rem 0.9rem;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--bg-surface);
      color: var(--text-primary);
      font-size: 0.78rem;
      font-weight: 700;
      cursor: pointer;
      &.ghost:hover { border-color: var(--accent-indigo); }
      &.primary {
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
      }
      &:disabled { opacity: 0.55; cursor: wait; }
    }
  `],
})
export class AiSettingsModalComponent {
  readonly ai = inject(GeminiAiService);
  private readonly state = inject(CourseStateService);

  readonly providerDraft = signal<'agy' | 'api'>('agy');
  readonly apiKeyDraft = signal('');
  readonly editingKey = signal(false);
  readonly modelDraft = signal('auto');
  readonly testing = signal(false);
  readonly fetchingModels = signal(false);
  readonly statusMsg = signal('');
  readonly statusOk = signal(false);

  readonly displayModels = computed<string[]>(() => {
    if (this.providerDraft() === 'agy') {
      const agyList = [
        'auto',
        'gemini-4-neon-medium',
        'gemini-4-neon-high',
        'gemini-helium-medium',
        'gemini-helium-high',
      ];
      const cur = this.modelDraft();
      if (cur && !agyList.includes(cur)) agyList.splice(1, 0, cur);
      return agyList;
    }
    const base = ['gemini-helium', 'gemini-neon', 'gemini-3.5-flash-lite', ...this.ai.availableModels()];
    const cur = this.modelDraft();
    if (cur && cur !== 'auto') base.unshift(cur);
    return Array.from(new Set(base));
  });

  constructor() {
    effect(() => {
      if (this.ai.modalOpen()) {
        this.statusMsg.set('');
        this.apiKeyDraft.set('');
        void this.ai.refreshConfig().then(() => {
          const cfg = this.ai.config();
          this.providerDraft.set(cfg.provider || 'agy');
          this.editingKey.set(!cfg.hasKey);
          this.modelDraft.set(cfg.model || 'auto');
        });
      }
    });
  }

  selectProvider(p: 'agy' | 'api'): void {
    this.providerDraft.set(p);
    if (p === 'agy') {
      this.modelDraft.set('auto');
    } else if (this.modelDraft() === 'auto') {
      this.modelDraft.set('gemini-helium');
    }
  }

  async save(): Promise<void> {
    await this.ai.saveConfig(this.providerDraft(), this.apiKeyDraft(), this.modelDraft(), true);
    this.apiKeyDraft.set('');
    this.editingKey.set(false);
    this.state.showToast(
      this.providerDraft() === 'agy'
        ? `🚀 Antigravity CLI (agy) active (${this.modelDraft()})`
        : `✨ Saved Gemini API (${this.modelDraft()})`
    );
    this.ai.modalOpen.set(false);
  }

  async testNow(): Promise<void> {
    this.testing.set(true);
    this.statusMsg.set('');
    await this.ai.saveConfig(this.providerDraft(), this.apiKeyDraft(), this.modelDraft(), true);
    this.apiKeyDraft.set('');
    this.editingKey.set(false);

    const res = await this.ai.testConnection();
    this.testing.set(false);
    this.statusOk.set(res.ok);
    this.statusMsg.set(res.ok ? `✓ ${res.text}` : `✕ ${res.error}`);
  }

  async refreshModels(): Promise<void> {
    this.fetchingModels.set(true);
    const res = await this.ai.fetchModels(this.apiKeyDraft());
    this.fetchingModels.set(false);
    if (res.ok) {
      this.statusOk.set(true);
      this.statusMsg.set(`✓ Loaded ${res.models.length} models`);
    } else {
      this.statusOk.set(false);
      this.statusMsg.set(`✕ ${res.error}`);
    }
  }

  async clearKey(): Promise<void> {
    await this.ai.clearKey();
    this.editingKey.set(true);
    this.statusOk.set(false);
    this.statusMsg.set('API key removed.');
  }
}
