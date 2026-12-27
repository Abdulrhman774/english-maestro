import {
  AfterViewInit,
  Component,
  ElementRef,
  OnDestroy,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import Placeholder from '@tiptap/extension-placeholder';
import TaskList from '@tiptap/extension-task-list';
import TaskItem from '@tiptap/extension-task-item';
import Highlight from '@tiptap/extension-highlight';
import Link from '@tiptap/extension-link';
import Image from '@tiptap/extension-image';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import { common, createLowlight } from 'lowlight';
import { NotePage, TextDirection } from '../../models/course.model';
import { CourseStateService } from '../../services/course-state.service';
import { TimestampNode } from './timestamp.extension';
import { EnhancedCodeBlock, ToggleBlockNode, WikiLinkNode } from './notion-extensions';
import { cleanPastedHtml, looksLikeMarkdown, markdownToTipTapHtml, needsHtmlCleanup } from '../../utils/markdown-paste.util';

interface SlashCommand {
  id: string;
  icon: string;
  label: string;
  desc: string;
  run: () => void;
}

const ICONS = ['📄', '📝', '💡', '⚡', '🔧', '📚', '🎯', '🔥'];

@Component({
  selector: 'app-notion-notes',
  standalone: true,
  template: `
    <div class="notion-workspace" [class.fullscreen]="isFullscreen()">
      <!-- Top Page Tabs & Breadcrumbs -->
      <div class="workspace-topbar">
        <div class="tabs-scroll">
          @for (p of rootPages(); track p.id) {
            <div
              class="page-tab"
              [class.active]="isTabActive(p.id)"
              (click)="selectPage(p.id)"
            >
              <span class="tab-icon">{{ p.icon }}</span>
              <span class="tab-title">{{ p.title || 'Untitled' }}</span>
              @if (p.locked) {
                <span class="tab-lock" title="Locked page">🔒</span>
              } @else if (rootPages().length > 1) {
                <button
                  class="tab-close"
                  (click)="$event.stopPropagation(); requestDeletePage(p)"
                  title="Delete page"
                >
                  ✕
                </button>
              }
            </div>
          }
          <button class="new-page-btn" (click)="addRootPage()" title="Add a new page to this lecture">
            + New Page
          </button>
        </div>

        <div class="workspace-actions">
          <select
            class="tool-select"
            (change)="applyTemplate($any($event.target))"
            title="Insert a ready-made Notion template"
          >
            <option value="">✨ Templates...</option>
            <option value="summary">📝 Lecture Summary</option>
            <option value="code">💻 Code &amp; Gotchas</option>
            <option value="qa">🎯 Interview Q&amp;A (Toggles)</option>
          </select>

          @if (activePage(); as pg) {
            <button
              class="tool-btn lock-btn"
              [class.locked]="pg.locked"
              (click)="togglePageLock(pg)"
              [title]="pg.locked ? 'Page is Locked (read-only) — click to unlock for editing' : 'Edit Open — click to lock page against accidental edits or deletion'"
            >
              {{ pg.locked ? '🔒 Locked' : '🔓 Edit Open' }}
            </button>
          }

          <button
            class="tool-btn trash-btn"
            [class.has-items]="state.trashedNotes().length > 0"
            (click)="trashOpen.set(true)"
            title="View Trash (deleted pages are kept for 30 days)"
          >
            🗑 Trash
            @if (state.trashedNotes().length > 0) {
              <span class="trash-count">{{ state.trashedNotes().length }}</span>
            }
          </button>

          <button class="tool-btn" (click)="addSubPage()" title="Create a nested sub-page inside this page">
            ↳ Sub-page
          </button>

          <button
            class="tool-btn"
            [class.synced]="state.notesSyncFolderName()"
            (click)="state.connectNotesSyncFolder()"
            title="Auto-sync notes as real .md files into a local folder"
          >
            {{ state.notesSyncFolderName() ? '🔄 Synced: ' + state.notesSyncFolderName() : '🔄 Sync .md' }}
          </button>

          <button class="tool-btn" (click)="exportActivePageMarkdown()" title="Export this page as Markdown (.md)">
            ⬇ Export .md
          </button>
          <button
            class="tool-btn"
            (click)="isFullscreen.set(!isFullscreen())"
            [title]="isFullscreen() ? 'Exit Fullscreen Notes' : 'Expand Notes Fullscreen'"
          >
            {{ isFullscreen() ? '⤡ Exit' : '⤢ Expand' }}
          </button>
        </div>
      </div>

      <!-- Breadcrumbs (when inside a nested sub-page) -->
      @if (breadcrumbs().length > 1) {
        <div class="breadcrumbs-bar">
          @for (crumb of breadcrumbs(); track crumb.id; let last = $last) {
            <button
              class="crumb-btn"
              [class.current]="last"
              (click)="selectPage(crumb.id)"
            >
              {{ crumb.icon }} {{ crumb.title || 'Untitled' }}
            </button>
            @if (!last) {
              <span class="crumb-sep">/</span>
            }
          }
        </div>
      }

      <!-- Clean Formatting Toolbar (hidden when page is locked) -->
      @if (activePage()?.locked) {
        <div class="locked-banner">
          <span>🔒 This page is locked (Read-only). Unlock it to edit or delete.</span>
          <button class="unlock-inline-btn" (click)="togglePageLock(activePage()!)">
            🔓 Unlock Page
          </button>
        </div>
      } @else {
      <div class="format-bar">
        <button class="fmt-btn" (click)="cmd('h1')" title="Heading 1 (# )">H1</button>
        <button class="fmt-btn" (click)="cmd('h2')" title="Heading 2 (## )">H2</button>
        <button class="fmt-btn" (click)="cmd('h3')" title="Heading 3 (### )">H3</button>
        <span class="fmt-sep"></span>
        <button class="fmt-btn" (click)="cmd('bold')" title="Bold (Ctrl+B)"><b>B</b></button>
        <button class="fmt-btn" (click)="cmd('italic')" title="Italic (Ctrl+I)"><i>I</i></button>
        <button class="fmt-btn" (click)="cmd('highlight')" title="Highlight">🖍</button>
        <button class="fmt-btn" (click)="cmd('code')" title="Inline Code">&lt;/&gt;</button>
        <span class="fmt-sep"></span>
        <button class="fmt-btn" (click)="cmd('bullet')" title="Bullet List (- )">• List</button>
        <button class="fmt-btn" (click)="cmd('task')" title="Checklist ([] )">☑ Todo</button>
        <button class="fmt-btn" (click)="cmd('toggle')" title="Collapsible Q&A Toggle">▸ Toggle</button>
        <button class="fmt-btn" (click)="cmd('callout')" title="Callout / Quote (> )">💬 Callout</button>
        <button class="fmt-btn" (click)="cmd('codeblock')" title="Code Block (\`\`\` )">&#123; &#125; Code</button>
        <button class="fmt-btn" (click)="cmd('table')" title="Insert Table">⊞ Table</button>
        <button class="fmt-btn" (click)="imageInput.click()" title="Insert Image (or Ctrl+V paste / drag & drop)">🖼️ Image</button>
        <input #imageInput type="file" accept="image/*" hidden (change)="onImageFileSelected($event)" />
        <button class="fmt-btn" (click)="wikiPickerOpen.set(!wikiPickerOpen())" title="Link another note page ([[)">🔗 Link Note</button>
        <button class="fmt-btn" (click)="cmd('hr')" title="Divider (---)">—</button>
        <span class="fmt-sep"></span>
        <div class="dir-group" title="Text Direction (Auto BiDi / Arabic RTL / English LTR)">
          <button
            class="fmt-btn"
            [class.dir-active]="activeDir() === 'auto'"
            (click)="setDirection('auto')"
          >
            Auto
          </button>
          <button
            class="fmt-btn"
            [class.dir-active]="activeDir() === 'rtl'"
            (click)="setDirection('rtl')"
          >
            RTL عربي
          </button>
          <button
            class="fmt-btn"
            [class.dir-active]="activeDir() === 'ltr'"
            (click)="setDirection('ltr')"
          >
            LTR EN
          </button>
        </div>
        <span class="fmt-sep"></span>
        <button
          class="fmt-btn accent-btn"
          (click)="insertTimestamp(state.currentVideoTime())"
          title="Insert clickable video timestamp (optional)"
        >
          ⏱ Timestamp
        </button>
        <button class="fmt-btn" (click)="toggleSlashMenu()" title="Open Slash Commands (/)">
          / Menu
        </button>
      </div>
      }

      <!-- Editable Page Header + Rich WYSIWYG Body -->
      <div class="page-body" [attr.dir]="activeDir()" (click)="onEditorClick($event)">
        @if (activePage(); as pg) {
          <div class="page-title-row">
            <button
              class="page-icon-btn"
              [disabled]="pg.locked"
              (click)="cycleIcon(pg)"
              [title]="pg.locked ? 'Page is locked' : 'Click to change icon'"
            >
              {{ pg.icon }}
            </button>
            <input
              class="page-title-input"
              type="text"
              dir="auto"
              placeholder="Untitled Page"
              [readOnly]="pg.locked"
              [value]="pg.title"
              (input)="onTitleInput(pg.id, $any($event.target).value)"
            />
            @if (pg.parentPageId && !pg.locked) {
              <button
                class="del-sub-btn"
                (click)="requestDeletePage(pg)"
                title="Delete this sub-page (moves to Trash for 30 days)"
              >
                🗑
              </button>
            }
          </div>
        }

        <!-- TipTap Live WYSIWYG Mount -->
        <div class="editor-shell">
          <div #editorMount class="notion-editor-content"></div>

          <!-- Floating Copy Image Bar (works even when Locked) -->
          @if (selectedImg(); as selImg) {
            <button
              class="img-copy-pill"
              [style.top.px]="selImg.top"
              [style.left.px]="selImg.left"
              (click)="$event.stopPropagation(); copySelectedImage()"
              title="Copy image to clipboard"
            >
              📋 Copy Image
            </button>
          }

          <!-- Wiki Link Picker Popover -->
          @if (wikiPickerOpen()) {
            <div class="slash-menu">
              <div class="slash-header">LINK TO ANY NOTE PAGE ([[)</div>
              @for (p of linkablePages(); track p.id) {
                <button
                  class="slash-item"
                  (mousedown)="$event.preventDefault(); insertWikiLink(p)"
                >
                  <span class="slash-icon">{{ p.icon }}</span>
                  <div class="slash-text">
                    <span class="slash-label">{{ p.title || 'Untitled' }}</span>
                    <span class="slash-desc">{{ lectureTitleFor(p.lectureId) }}</span>
                  </div>
                </button>
              } @empty {
                <div class="slash-header">No other note pages yet.</div>
              }
            </div>
          }

          <!-- Notion Slash Command Popover (floating at cursor, interactive mouse + keyboard) -->
          @if (slashOpen()) {
            <div
              class="slash-menu"
              [style.top.px]="slashPos().top"
              [style.left.px]="slashPos().left"
            >
              <div class="slash-header">INSERT BLOCK (↑↓ / Mouse / Enter)</div>
              @for (item of slashCommands; track item.id; let i = $index) {
                <button
                  class="slash-item"
                  [class.selected]="slashIndex() === i"
                  (mouseenter)="slashIndex.set(i)"
                  (mousedown)="$event.preventDefault(); executeSlash(item, true)"
                >
                  <span class="slash-icon">{{ item.icon }}</span>
                  <div class="slash-text">
                    <span class="slash-label">{{ item.label }}</span>
                    <span class="slash-desc">{{ item.desc }}</span>
                  </div>
                </button>
              }
            </div>
          }
        </div>

        <!-- Nested Sub-pages Cards (Notion Style) -->
        @if (childPages().length > 0) {
          <div class="subpages-section">
            <div class="subpages-label">SUB-PAGES</div>
            <div class="subpages-grid">
              @for (sub of childPages(); track sub.id) {
                <div class="subpage-card" (click)="selectPage(sub.id)">
                  <span class="subpage-icon">{{ sub.icon }}</span>
                  <span class="subpage-title">{{ sub.title || 'Untitled Sub-page' }}</span>
                  <span class="subpage-arrow">→</span>
                </div>
              }
            </div>
          </div>
        }
      </div>

      <!-- Delete Confirmation Modal -->
      @if (pendingDeletePage(); as delPg) {
        <div class="notes-modal-backdrop" (click)="pendingDeletePage.set(null)">
          <div class="notes-modal-card confirm-card" (click)="$event.stopPropagation()">
            <div class="confirm-icon">🗑️</div>
            <h3>Do you want to completely delete this page?</h3>
            <p class="confirm-sub">
              <strong>“{{ delPg.title || 'Untitled' }}”</strong> will be moved to
              <strong>Trash</strong> and kept for <strong>30 days</strong> before permanent deletion.
            </p>
            <div class="confirm-actions">
              <button class="modal-btn" (click)="pendingDeletePage.set(null)">Cancel</button>
              <button class="modal-btn danger" (click)="confirmDeletePage()">
                🗑 Move to Trash
              </button>
            </div>
          </div>
        </div>
      }

      <!-- 30-Day Trash Modal -->
      @if (trashOpen()) {
        <div class="notes-modal-backdrop" (click)="trashOpen.set(false)">
          <div class="notes-modal-card trash-card" (click)="$event.stopPropagation()">
            <div class="trash-header">
              <div>
                <h3>🗑 Trash (30-Day Recovery)</h3>
                <p class="trash-hint">Deleted note pages stay here for 30 days before automatic permanent removal.</p>
              </div>
              <div class="trash-header-actions">
                @if (state.trashedNotes().length > 0) {
                  <button class="modal-btn danger sm" (click)="state.emptyTrash()">
                    Empty Trash
                  </button>
                }
                <button class="modal-btn sm" (click)="trashOpen.set(false)">✕</button>
              </div>
            </div>

            <div class="trash-list">
              @for (tp of state.trashedNotes(); track tp.id) {
                <div class="trash-item">
                  <div class="trash-item-info">
                    <span class="trash-item-title">{{ tp.icon }} {{ tp.title || 'Untitled' }}</span>
                    <span class="trash-item-meta">
                      {{ lectureTitleFor(tp.lectureId) || 'Lecture' }} · ⏳ {{ state.daysRemainingInTrash(tp) }}d left
                    </span>
                  </div>
                  <div class="trash-item-actions">
                    <button class="modal-btn restore sm" (click)="restoreFromTrash(tp)">
                      ♻️ Restore
                    </button>
                    <button
                      class="modal-btn danger sm"
                      (click)="state.permanentlyDeleteNotePage(tp.id)"
                      title="Delete permanently right now"
                    >
                      ✕
                    </button>
                  </div>
                </div>
              } @empty {
                <div class="trash-empty">
                  <span>✨</span>
                  <p>Trash is empty.</p>
                </div>
              }
            </div>
          </div>
        </div>
      }
    </div>
  `,
  styles: [`
    .notion-workspace {
      display: flex;
      flex-direction: column;
      background: var(--bg-surface);

      &.fullscreen {
        position: fixed;
        inset: 0;
        z-index: 80;
        border-radius: 0;

        .page-body {
          max-width: 900px;
          width: 100%;
          margin: 0 auto;
        }
      }
    }

    .workspace-topbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.65rem 1rem;
      border-bottom: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      flex-wrap: wrap;
    }

    .tabs-scroll {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-wrap: wrap;
    }

    .page-tab {
      display: inline-flex;
      align-items: center;
      gap: 0.4rem;
      padding: 0.36rem 0.7rem;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      font-size: 0.8rem;
      font-weight: 600;
      cursor: pointer;
      color: var(--text-secondary);
      transition: all 0.14s;

      &:hover {
        border-color: var(--border-strong);
        color: var(--text-primary);
      }

      &.active {
        background: var(--bg-active);
        border-color: var(--accent);
        color: var(--text-primary);
      }
    }

    .tab-close {
      border: none;
      background: transparent;
      color: var(--text-muted);
      cursor: pointer;
      font-size: 0.7rem;
      padding: 0 2px;
      margin-left: 2px;

      &:hover {
        color: var(--danger);
      }
    }

    .new-page-btn {
      padding: 0.36rem 0.68rem;
      border-radius: 8px;
      border: 1px dashed var(--border-strong);
      background: transparent;
      color: var(--accent-hover);
      font-size: 0.78rem;
      font-weight: 600;
      cursor: pointer;

      &:hover {
        background: var(--bg-hover);
        border-style: solid;
      }
    }

    .workspace-actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-wrap: wrap;
    }

    .tool-btn,
    .tool-select {
      padding: 0.35rem 0.68rem;
      border-radius: 7px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      font-size: 0.76rem;
      font-weight: 700;
      cursor: pointer;
      color: var(--text-secondary);

      &:hover {
        background: var(--bg-hover);
        color: var(--text-primary);
      }

      &.synced {
        border-color: rgba(16, 185, 129, 0.5);
        color: var(--success);
      }
    }

    .breadcrumbs-bar {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      padding: 0.45rem 1.25rem;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 0.78rem;
      background: var(--bg-surface);
      flex-wrap: wrap;
    }

    .crumb-btn {
      border: none;
      background: transparent;
      color: var(--text-secondary);
      cursor: pointer;
      padding: 0.15rem 0.35rem;
      border-radius: 5px;
      font-size: 0.78rem;

      &:hover {
        background: var(--bg-hover);
        color: var(--text-primary);
      }

      &.current {
        color: var(--text-primary);
        font-weight: 600;
      }
    }

    .crumb-sep {
      color: var(--text-muted);
    }

    .format-bar {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.45rem 1rem;
      border-bottom: 1px solid var(--border-subtle);
      flex-wrap: wrap;
      background: var(--bg-surface);
    }

    .fmt-btn {
      padding: 0.26rem 0.52rem;
      border-radius: 6px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.77rem;
      font-weight: 700;
      cursor: pointer;

      &:hover {
        background: var(--bg-hover);
        color: var(--text-primary);
        border-color: var(--border-subtle);
      }

      &.accent-btn {
        color: var(--accent-cyan);
      }

      &.dir-active {
        background: var(--bg-active);
        border-color: var(--accent);
        color: var(--text-primary);
      }
    }

    .dir-group {
      display: inline-flex;
      align-items: center;
      gap: 0.15rem;
      padding: 0.12rem;
      border-radius: 7px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
    }

    .fmt-sep {
      width: 1px;
      height: 16px;
      background: var(--border-subtle);
      margin: 0 0.2rem;
    }

    .page-body {
      padding: 1.25rem 1.75rem 2rem;
      flex: 1;
      overflow-y: auto;
      position: relative;
    }

    .page-title-row {
      display: flex;
      align-items: center;
      gap: 0.6rem;
      margin-bottom: 0.9rem;
    }

    .page-icon-btn {
      width: 38px;
      height: 38px;
      border-radius: 9px;
      border: 1px solid transparent;
      background: transparent;
      font-size: 1.5rem;
      cursor: pointer;
      display: grid;
      place-items: center;

      &:hover {
        background: var(--bg-hover);
        border-color: var(--border-subtle);
      }
    }

    .page-title-input {
      flex: 1;
      border: none;
      outline: none;
      background: transparent;
      font-size: 1.65rem;
      font-weight: 700;
      color: var(--text-primary);
      letter-spacing: -0.02em;
    }

    .del-sub-btn {
      padding: 0.32rem 0.65rem;
      border-radius: 7px;
      border: 1px solid rgba(239, 68, 68, 0.35);
      background: rgba(239, 68, 68, 0.08);
      color: var(--danger);
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;
      white-space: nowrap;
      flex-shrink: 0;
      transition: background 0.14s, border-color 0.14s;

      &:hover {
        background: rgba(239, 68, 68, 0.18);
        border-color: var(--danger);
      }
    }

    .tab-lock {
      font-size: 0.7rem;
      opacity: 0.85;
    }

    .lock-btn.locked {
      border-color: rgba(245, 158, 11, 0.55);
      background: rgba(245, 158, 11, 0.14);
      color: #f59e0b;
    }

    .trash-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.35rem;

      &.has-items {
        border-color: rgba(239, 68, 68, 0.4);
      }
    }

    .trash-count {
      padding: 0.05rem 0.38rem;
      border-radius: 999px;
      background: rgba(239, 68, 68, 0.2);
      color: var(--danger);
      font-size: 0.68rem;
      font-weight: 800;
    }

    .locked-banner {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.5rem 1rem;
      background: rgba(245, 158, 11, 0.1);
      border-bottom: 1px solid rgba(245, 158, 11, 0.25);
      color: #f59e0b;
      font-size: 0.78rem;
      font-weight: 600;
    }

    .unlock-inline-btn {
      padding: 0.26rem 0.65rem;
      border-radius: 6px;
      border: 1px solid rgba(245, 158, 11, 0.5);
      background: rgba(245, 158, 11, 0.15);
      color: #f59e0b;
      font-size: 0.74rem;
      font-weight: 700;
      cursor: pointer;

      &:hover {
        background: rgba(245, 158, 11, 0.26);
      }
    }

    .notes-modal-backdrop {
      position: fixed;
      inset: 0;
      background: rgba(2, 6, 23, 0.68);
      backdrop-filter: blur(4px);
      display: grid;
      place-items: center;
      z-index: 160;
      padding: 1rem;
    }

    .notes-modal-card {
      width: min(440px, 100%);
      border-radius: 14px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      box-shadow: var(--shadow-lg);
      padding: 1.25rem;
      display: flex;
      flex-direction: column;
      gap: 0.85rem;

      &.trash-card {
        width: min(560px, 100%);
        max-height: 75vh;
      }
    }

    .confirm-card {
      text-align: center;

      h3 {
        margin: 0;
        font-size: 1.02rem;
        color: var(--text-primary);
      }
    }

    .confirm-icon {
      font-size: 2rem;
      line-height: 1;
    }

    .confirm-sub {
      margin: 0;
      font-size: 0.83rem;
      line-height: 1.55;
      color: var(--text-secondary);
    }

    .confirm-actions {
      display: flex;
      justify-content: center;
      gap: 0.6rem;
      margin-top: 0.25rem;
    }

    .modal-btn {
      padding: 0.48rem 0.95rem;
      border-radius: 8px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-primary);
      font-size: 0.8rem;
      font-weight: 700;
      cursor: pointer;

      &:hover {
        background: var(--bg-hover);
      }

      &.sm {
        padding: 0.3rem 0.65rem;
        font-size: 0.74rem;
      }

      &.danger {
        background: rgba(239, 68, 68, 0.16);
        border-color: rgba(239, 68, 68, 0.5);
        color: var(--danger);

        &:hover {
          background: rgba(239, 68, 68, 0.28);
        }
      }

      &.restore {
        background: rgba(16, 185, 129, 0.15);
        border-color: rgba(16, 185, 129, 0.45);
        color: var(--success);

        &:hover {
          background: rgba(16, 185, 129, 0.26);
        }
      }
    }

    .trash-header {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 0.75rem;

      h3 {
        margin: 0;
        font-size: 0.98rem;
      }
    }

    .trash-hint {
      margin: 0.2rem 0 0;
      font-size: 0.75rem;
      color: var(--text-muted);
    }

    .trash-header-actions {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      flex-shrink: 0;
    }

    .trash-list {
      display: flex;
      flex-direction: column;
      gap: 0.45rem;
      overflow-y: auto;
      max-height: 52vh;
    }

    .trash-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      padding: 0.65rem 0.8rem;
      border-radius: 10px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
    }

    .trash-item-info {
      display: flex;
      flex-direction: column;
      gap: 0.18rem;
      min-width: 0;
    }

    .trash-item-title {
      font-size: 0.84rem;
      font-weight: 700;
      color: var(--text-primary);
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .trash-item-meta {
      font-size: 0.72rem;
      color: var(--text-muted);
    }

    .trash-item-actions {
      display: flex;
      align-items: center;
      gap: 0.35rem;
      flex-shrink: 0;
    }

    .trash-empty {
      padding: 2rem 1rem;
      text-align: center;
      color: var(--text-muted);
      font-size: 0.84rem;

      span {
        font-size: 1.6rem;
      }

      p {
        margin: 0.4rem 0 0;
      }
    }

    .editor-shell {
      position: relative;
    }

    .img-copy-pill {
      position: absolute;
      z-index: 55;
      padding: 0.34rem 0.72rem;
      border-radius: 8px;
      border: 1px solid var(--border-strong);
      background: rgba(15, 23, 42, 0.92);
      backdrop-filter: blur(8px);
      color: #fff;
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;
      box-shadow: var(--shadow-lg);
      transition: transform 0.12s, background 0.12s;

      &:hover {
        background: var(--accent);
        transform: translateY(-1px);
      }
    }

    .slash-menu {
      position: absolute;
      left: 0;
      top: 0;
      width: 280px;
      max-height: 330px;
      overflow-y: auto;
      background: var(--bg-elevated);
      border: 1px solid var(--border-strong);
      border-radius: 12px;
      box-shadow: var(--shadow-lg);
      padding: 0.4rem;
      z-index: 40;
    }

    .slash-header {
      font-size: 0.68rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      padding: 0.35rem 0.55rem;
    }

    .slash-item {
      width: 100%;
      display: flex;
      align-items: center;
      gap: 0.65rem;
      padding: 0.48rem 0.55rem;
      border-radius: 8px;
      border: none;
      background: transparent;
      text-align: left;
      cursor: pointer;

      &:hover,
      &.selected {
        background: var(--bg-active);
      }
    }

    .slash-icon {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      display: grid;
      place-items: center;
      font-size: 0.85rem;
      flex-shrink: 0;
    }

    .slash-text {
      display: flex;
      flex-direction: column;
    }

    .slash-label {
      font-size: 0.82rem;
      font-weight: 600;
      color: var(--text-primary);
    }

    .slash-desc {
      font-size: 0.7rem;
      color: var(--text-muted);
    }

    .subpages-section {
      margin-top: 1.6rem;
      padding-top: 1rem;
      border-top: 1px solid var(--border-subtle);
    }

    .subpages-label {
      font-size: 0.7rem;
      font-weight: 700;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      margin-bottom: 0.55rem;
    }

    .subpages-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 0.55rem;
    }

    .subpage-card {
      display: flex;
      align-items: center;
      gap: 0.55rem;
      padding: 0.62rem 0.8rem;
      border-radius: 10px;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
      cursor: pointer;
      transition: all 0.15s;

      &:hover {
        border-color: var(--accent);
        background: var(--bg-hover);
      }
    }

    .subpage-title {
      flex: 1;
      font-size: 0.84rem;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .subpage-arrow {
      color: var(--text-muted);
      font-size: 0.85rem;
    }
  `],
})
export class NotionNotesComponent implements AfterViewInit, OnDestroy {
  readonly state = inject(CourseStateService);

  @ViewChild('editorMount') editorMount!: ElementRef<HTMLDivElement>;
  @ViewChild('imageInput') imageInput?: ElementRef<HTMLInputElement>;

  readonly activePageId = signal<string | null>(null);
  readonly isFullscreen = signal<boolean>(false);
  readonly slashOpen = signal<boolean>(false);
  readonly slashIndex = signal<number>(0);
  readonly slashPos = signal<{ top: number; left: number }>({ top: 32, left: 0 });
  readonly wikiPickerOpen = signal<boolean>(false);
  readonly pendingDeletePage = signal<NotePage | null>(null);
  readonly trashOpen = signal<boolean>(false);
  readonly selectedImg = signal<{ el: HTMLImageElement; top: number; left: number } | null>(null);

  private editor: Editor | null = null;
  private suppressUpdate = false;
  private lowlight = createLowlight(common);
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  readonly linkablePages = computed<NotePage[]>(() =>
    this.state.activeNotes().filter((p) => p.id !== this.activePageId()).slice(0, 20)
  );

  readonly rootPages = computed<NotePage[]>(() => {
    const lec = this.state.activeLecture();
    return lec ? this.state.getRootPages(lec.id) : [];
  });

  readonly activePage = computed<NotePage | undefined>(() => {
    const id = this.activePageId();
    return id ? this.state.getPageById(id) : undefined;
  });

  readonly breadcrumbs = computed<NotePage[]>(() => {
    const id = this.activePageId();
    return id ? this.state.getPageBreadcrumbs(id) : [];
  });

  readonly childPages = computed<NotePage[]>(() => {
    const id = this.activePageId();
    return id ? this.state.getChildPages(id) : [];
  });

  readonly activeDir = computed<TextDirection>(() => this.activePage()?.dir ?? 'auto');

  readonly slashCommands: SlashCommand[] = [
    { id: 'h1', icon: 'H1', label: 'Heading 1', desc: 'Large section heading (# )', run: () => this.cmd('h1') },
    { id: 'h2', icon: 'H2', label: 'Heading 2', desc: 'Medium section heading (## )', run: () => this.cmd('h2') },
    { id: 'h3', icon: 'H3', label: 'Heading 3', desc: 'Small heading (### )', run: () => this.cmd('h3') },
    { id: 'bullet', icon: '•', label: 'Bullet List', desc: 'Create a simple bulleted list (- )', run: () => this.cmd('bullet') },
    { id: 'task', icon: '☑', label: 'To-do Checklist', desc: 'Track tasks with checkboxes ([] )', run: () => this.cmd('task') },
    { id: 'toggle', icon: '▸', label: 'Toggle Block (Q&A)', desc: 'Collapsible question & hidden answer', run: () => this.cmd('toggle') },
    { id: 'callout', icon: '💬', label: 'Callout / Quote', desc: 'Highlight an important takeaway (> )', run: () => this.cmd('callout') },
    { id: 'codeblock', icon: '{}', label: 'Code Block', desc: 'Syntax-highlighted C#, SQL, JSON with Copy', run: () => this.cmd('codeblock') },
    { id: 'table', icon: '⊞', label: 'Table', desc: 'Insert a 3x3 table (also supports ChatGPT paste)', run: () => this.cmd('table') },
    { id: 'image', icon: '🖼️', label: 'Image / Screenshot', desc: 'Upload image (or paste with Ctrl+V)', run: () => this.imageInput?.nativeElement.click() },
    { id: 'wikilink', icon: '🔗', label: 'Link Note Page', desc: 'Connect to another lecture note ([[)', run: () => this.wikiPickerOpen.set(true) },
    { id: 'timestamp', icon: '⏱', label: 'Video Timestamp', desc: 'Pin current playback time (optional)', run: () => this.insertTimestamp(this.state.currentVideoTime()) },
    { id: 'subpage', icon: '📄', label: 'Nested Sub-page', desc: 'Create a child page inside this page', run: () => this.addSubPage() },
    { id: 'hr', icon: '—', label: 'Divider', desc: 'Visual horizontal separator (---)', run: () => this.cmd('hr') },
  ];

  constructor() {
    // Switch default page whenever active lecture changes
    effect(() => {
      const lec = this.state.activeLecture();
      if (!lec) return;
      const current = this.activePage();
      if (!current || current.lectureId !== lec.id) {
        const defaultPage = this.state.ensureDefaultPage(lec.id);
        this.activePageId.set(defaultPage.id);
        this.syncEditorFromPage(defaultPage);
      }
    });

    // Respond to Global Search opening a specific note page
    effect(() => {
      const req = this.state.activeNotePageRequest();
      if (!req) return;
      const pg = this.state.getPageById(req.pageId);
      if (pg) {
        this.activePageId.set(pg.id);
        this.syncEditorFromPage(pg);
      }
    });
  }

  ngAfterViewInit(): void {
    this.editor = new Editor({
      element: this.editorMount.nativeElement,
      editable: !this.activePage()?.locked,
      extensions: [
        StarterKit.configure({
          codeBlock: false,
        }),
        EnhancedCodeBlock.configure({
          lowlight: this.lowlight,
          defaultLanguage: 'csharp',
        }),
        Placeholder.configure({
          placeholder: "Start typing in Markdown (#, ##, -, [], >, ```) or press '/' for Notion blocks...",
        }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Highlight,
        Link.configure({ openOnClick: true }),
        Image.configure({ inline: false, allowBase64: true }),
        Table.configure({ resizable: true }),
        TableRow,
        TableHeader,
        TableCell,
        TimestampNode,
        WikiLinkNode,
        ToggleBlockNode,
      ],
      content: this.activePage()?.contentHtml || '',
      onUpdate: ({ editor }) => {
        if (this.suppressUpdate) return;
        const pgId = this.activePageId();
        if (!pgId) return;
        const html = editor.getHTML();
        this.state.updateNotePage(pgId, {
          contentHtml: html,
          plainText: editor.getText(),
        });
        this.scheduleMarkdownSync(pgId, html);
      },
      editorProps: {
        handlePaste: (_view, event) => {
          // 1. Pasted image/screenshot from clipboard
          const items = event.clipboardData?.items;
          if (items) {
            for (const item of Array.from(items)) {
              if (item.type.startsWith('image/')) {
                const file = item.getAsFile();
                if (file) {
                  event.preventDefault();
                  this.insertImageFile(file);
                  return true;
                }
              }
            }
          }

          // 2. Smart ChatGPT / Markdown & Rendered-Diagram paste
          const htmlClip = event.clipboardData?.getData('text/html') || '';
          const plainClip = event.clipboardData?.getData('text/plain') || '';

          // Case A: Clean Markdown from ChatGPT "Copy" button (has ```mermaid, tables, headings)
          if (looksLikeMarkdown(plainClip) && (!htmlClip || /```mermaid|^\|.+\|\s*\n\|[\s:|-]+\|/m.test(plainClip))) {
            event.preventDefault();
            const converted = markdownToTipTapHtml(plainClip);
            this.editor?.chain().focus().insertContent(converted).run();
            this.state.showToast('✨ Formatted pasted Markdown!');
            return true;
          }

          // Case B: Highlighted & copied directly from ChatGPT page (contains <svg id="chatgpt-mermaid-..."> / <style>)
          if (needsHtmlCleanup(htmlClip)) {
            event.preventDefault();
            const cleaned = cleanPastedHtml(htmlClip);
            this.editor?.chain().focus().insertContent(cleaned).run();
            this.state.showToast('✨ Pasted clean content & diagrams!');
            return true;
          }
          return false;
        },
        handleDrop: (_view, event) => {
          const files = event.dataTransfer?.files;
          if (!files?.length) return false;
          const img = Array.from(files).find((f) => f.type.startsWith('image/'));
          if (img) {
            event.preventDefault();
            this.insertImageFile(img);
            return true;
          }
          return false;
        },
        handleKeyDown: (_view, event) => {
          if (this.slashOpen()) {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              this.slashIndex.set((this.slashIndex() + 1) % this.slashCommands.length);
              return true;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              this.slashIndex.set(
                (this.slashIndex() - 1 + this.slashCommands.length) % this.slashCommands.length
              );
              return true;
            }
            if (event.key === 'Enter') {
              event.preventDefault();
              this.executeSlash(this.slashCommands[this.slashIndex()], true);
              return true;
            }
            if (event.key === 'Escape' || event.key === 'Backspace') {
              this.slashOpen.set(false);
              return event.key === 'Escape';
            }
          } else if (event.key === '/') {
            this.slashIndex.set(0);
            this.updateSlashPosition();
            this.slashOpen.set(true);
          }
          return false;
        },
      },
    });
  }

  ngOnDestroy(): void {
    this.editor?.destroy();
  }

  selectPage(pageId: string): void {
    const pg = this.state.getPageById(pageId);
    if (!pg) return;
    this.activePageId.set(pg.id);
    this.slashOpen.set(false);
    this.syncEditorFromPage(pg);
  }

  isTabActive(rootPageId: string): boolean {
    const trail = this.breadcrumbs();
    return trail.length > 0 && trail[0].id === rootPageId;
  }

  addRootPage(): void {
    const lec = this.state.activeLecture();
    if (!lec) return;
    const pg = this.state.createNotePage(lec.id, null);
    this.selectPage(pg.id);
  }

  addSubPage(): void {
    const lec = this.state.activeLecture();
    const current = this.activePage();
    if (!lec || !current) return;
    const sub = this.state.createNotePage(lec.id, current.id);
    this.selectPage(sub.id);
  }

  togglePageLock(pg: NotePage): void {
    const locked = this.state.toggleNotePageLock(pg.id);
    this.editor?.setEditable(!locked);
    if (locked) {
      this.slashOpen.set(false);
      this.wikiPickerOpen.set(false);
    }
  }

  requestDeletePage(pg: NotePage): void {
    if (pg.locked) return;
    this.pendingDeletePage.set(pg);
  }

  confirmDeletePage(): void {
    const pg = this.pendingDeletePage();
    this.pendingDeletePage.set(null);
    if (!pg || pg.locked) return;

    const parentId = pg.parentPageId;
    const lecId = pg.lectureId;
    const deleted = this.state.deleteNotePage(pg.id);
    if (!deleted) return;

    if (parentId && this.state.getPageById(parentId)) {
      this.selectPage(parentId);
    } else {
      const fallback = this.state.ensureDefaultPage(lecId);
      this.selectPage(fallback.id);
    }
  }

  restoreFromTrash(tp: NotePage): void {
    const restored = this.state.restoreNotePage(tp.id);
    if (!restored) return;
    this.trashOpen.set(false);
    if (restored.lectureId === this.state.activeLecture()?.id) {
      this.selectPage(restored.id);
    } else {
      this.state.openNotePage(restored.lectureId, restored.id);
    }
  }

  onTitleInput(pageId: string, title: string): void {
    if (this.activePage()?.locked) return;
    this.state.updateNotePage(pageId, { title });
  }

  cycleIcon(pg: NotePage): void {
    if (pg.locked) return;
    const idx = ICONS.indexOf(pg.icon);
    const next = ICONS[(idx + 1) % ICONS.length];
    this.state.updateNotePage(pg.id, { icon: next });
  }

  setDirection(dir: TextDirection): void {
    const pgId = this.activePageId();
    if (!pgId) return;
    this.state.updateNotePage(pgId, { dir });
  }

  toggleSlashMenu(): void {
    this.slashIndex.set(0);
    this.updateSlashPosition();
    this.slashOpen.set(!this.slashOpen());
  }

  private updateSlashPosition(): void {
    if (!this.editor || !this.editorMount) return;
    try {
      const { from } = this.editor.state.selection;
      const coords = this.editor.view.coordsAtPos(from);
      const containerRect = this.editorMount.nativeElement.getBoundingClientRect();
      const top = Math.max(24, coords.bottom - containerRect.top + 6);
      const maxLeft = Math.max(0, containerRect.width - 290);
      const left = Math.min(maxLeft, Math.max(0, coords.left - containerRect.left));
      this.slashPos.set({ top, left });
    } catch {
      this.slashPos.set({ top: 32, left: 0 });
    }
  }

  onImageFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      this.insertImageFile(file);
    }
    input.value = '';
  }

  private insertImageFile(file: File): void {
    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = reader.result as string;
      const img = new window.Image();
      img.onload = () => {
        const maxW = 1100;
        const scale = Math.min(1, maxW / img.width);
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          this.editor?.chain().focus().setImage({ src: rawUrl, alt: file.name }).run();
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const compressed = canvas.toDataURL('image/jpeg', 0.85);
        const lecId = this.state.activeLecture()?.id ?? 'note';
        this.state.saveNoteImage(compressed, lecId).then((savedSrc) => {
          this.editor?.chain().focus().setImage({ src: savedSrc, alt: file.name }).run();
          this.state.showToast('🖼️ Image saved to UserData/images/!');
        });
      };
      img.src = rawUrl;
    };
    reader.readAsDataURL(file);
  }

  executeSlash(item: SlashCommand, stripLeadingSlash = false): void {
    if (stripLeadingSlash && this.editor) {
      const { from } = this.editor.state.selection;
      const before = this.editor.state.doc.textBetween(Math.max(0, from - 1), from);
      if (before === '/') {
        this.editor.chain().focus().deleteRange({ from: from - 1, to: from }).run();
      }
    }
    this.slashOpen.set(false);
    item.run();
  }

  insertTimestamp(seconds: number): void {
    if (!this.editor) return;
    const s = Math.max(0, Math.floor(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    const label = h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;

    this.editor
      .chain()
      .focus()
      .insertContent([
        { type: 'timestampChip', attrs: { seconds: s, label } },
        { type: 'text', text: ' ' },
      ])
      .run();
  }

  onEditorClick(event: MouseEvent): void {
    const target = event.target as HTMLElement | null;
    if (this.slashOpen() && !target?.closest('.slash-menu')) {
      this.slashOpen.set(false);
    }
    if (this.wikiPickerOpen() && !target?.closest('.slash-menu')) {
      this.wikiPickerOpen.set(false);
    }

    if (target instanceof HTMLImageElement) {
      const shellRect = this.editorMount.nativeElement.getBoundingClientRect();
      const imgRect = target.getBoundingClientRect();
      this.selectedImg.set({
        el: target,
        top: Math.max(4, imgRect.top - shellRect.top + 8),
        left: Math.max(8, imgRect.left - shellRect.left + 8),
      });
    } else if (!target?.closest('.img-copy-pill')) {
      this.selectedImg.set(null);
    }

    const chip = target?.closest('span[data-timestamp]') as HTMLElement | null;
    if (chip) {
      const seconds = Number(chip.getAttribute('data-seconds') || 0);
      const lec = this.state.activeLecture();
      if (lec) {
        this.state.requestSeek(lec.id, seconds);
      }
      return;
    }

    const wiki = target?.closest('span[data-wiki-link]') as HTMLElement | null;
    if (wiki) {
      const pageId = wiki.getAttribute('data-page-id');
      const lectureId = wiki.getAttribute('data-lecture-id');
      if (pageId && lectureId) {
        this.state.openNotePage(lectureId, pageId);
      }
    }
  }

  async copySelectedImage(): Promise<void> {
    const sel = this.selectedImg();
    if (!sel) return;
    try {
      const img = new window.Image();
      img.crossOrigin = 'anonymous';
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = () => reject(new Error('Image load failed'));
        img.src = sel.el.src;
      });
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || sel.el.width;
      canvas.height = img.naturalHeight || sel.el.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');
      ctx.drawImage(img, 0, 0);
      const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/png'));
      if (!blob) throw new Error('PNG conversion failed');
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      this.state.showToast('📋 Image copied to clipboard!');
      this.selectedImg.set(null);
    } catch {
      this.state.showToast('Right-click the image → Copy image');
    }
  }

  async insertSnappedImage(dataUrl: string, timeLabel: string): Promise<void> {
    if (!this.editor) return;
    const lecId = this.state.activeLecture()?.id ?? 'note';
    const src = await this.state.saveNoteImage(dataUrl, lecId);
    this.editor
      .chain()
      .focus()
      .setImage({ src, alt: `Video frame at ${timeLabel}` })
      .run();
  }

  insertQuoteWithTimestamp(seconds: number, text: string): void {
    this.insertTimestamp(seconds);
    this.editor?.chain().focus().insertContent(`${text} `).run();
  }

  insertWikiLink(targetPage: NotePage): void {
    this.wikiPickerOpen.set(false);
    if (!this.editor) return;
    this.editor
      .chain()
      .focus()
      .insertContent([
        {
          type: 'wikiLink',
          attrs: {
            pageId: targetPage.id,
            lectureId: targetPage.lectureId,
            title: targetPage.title || 'Untitled',
          },
        },
        { type: 'text', text: ' ' },
      ])
      .run();
  }

  lectureTitleFor(lectureId: string): string {
    return this.state.allLectures().find((l) => l.id === lectureId)?.title ?? '';
  }

  applyTemplate(selectEl: HTMLSelectElement): void {
    const key = selectEl.value;
    selectEl.value = '';
    if (!key || !this.editor) return;

    const templates: Record<string, string> = {
      summary:
        '<h2>🎯 Key Concepts</h2><ul><li>Main takeaway 1</li><li>Main takeaway 2</li></ul><blockquote><p><strong>Core Rule:</strong> Write the one sentence you never want to forget.</p></blockquote><h2>✅ Action Items</h2><ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Practice this in a sample .NET API</p></li></ul>',
      code:
        '<h2>💻 Code Snippet</h2><pre><code class="language-csharp">// Paste or write your C# example here\n</code></pre><blockquote><p><strong>⚠️ Gotcha / Edge Case:</strong> Note any subtle behavior or pitfall.</p></blockquote>',
      qa:
        '<h2>🎯 Interview Q&amp;A</h2><div data-toggle-block="true" data-summary="Q1: What is the core problem this solves?" data-open="true"><p>Write your concise answer here...</p></div><div data-toggle-block="true" data-summary="Q2: When should I avoid this pattern?" data-open="false"><p>Write trade-offs and alternatives here...</p></div>',
    };

    const html = templates[key];
    if (html) {
      this.editor.chain().focus().insertContent(html).run();
      this.state.showToast('Template inserted');
    }
  }

  private scheduleMarkdownSync(pageId: string, html: string): void {
    if (!this.state.notesSyncFolderName()) return;
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.syncTimer = setTimeout(() => {
      const pg = this.state.getPageById(pageId);
      if (!pg) return;
      const lec = this.lectureTitleFor(pg.lectureId);
      const md = `# ${pg.title || 'Untitled'}\n\n> Lecture: ${lec}\n\n${this.htmlToMarkdown(html)}`;
      this.state.syncMarkdownToFolder(`${pg.lectureId} - ${pg.title || 'note'}.md`, md);
    }, 1200);
  }

  cmd(action: string): void {
    if (!this.editor) return;
    const chain = this.editor.chain().focus();
    switch (action) {
      case 'h1':
        chain.toggleHeading({ level: 1 }).run();
        break;
      case 'h2':
        chain.toggleHeading({ level: 2 }).run();
        break;
      case 'h3':
        chain.toggleHeading({ level: 3 }).run();
        break;
      case 'bold':
        chain.toggleBold().run();
        break;
      case 'italic':
        chain.toggleItalic().run();
        break;
      case 'highlight':
        chain.toggleHighlight().run();
        break;
      case 'code':
        chain.toggleCode().run();
        break;
      case 'bullet':
        chain.toggleBulletList().run();
        break;
      case 'task':
        chain.toggleTaskList().run();
        break;
      case 'toggle':
        chain
          .insertContent({
            type: 'toggleBlock',
            attrs: { summary: 'Toggle Question / Heading...', open: true },
            content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hidden details or answer...' }] }],
          })
          .run();
        break;
      case 'callout':
        chain.toggleBlockquote().run();
        break;
      case 'codeblock':
        chain.toggleCodeBlock().run();
        break;
      case 'table':
        chain.insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run();
        break;
      case 'hr':
        chain.setHorizontalRule().run();
        break;
    }
  }

  exportActivePageMarkdown(): void {
    const pg = this.activePage();
    if (!pg) return;
    const md = `# ${pg.title || 'Untitled'}\n\n${this.htmlToMarkdown(pg.contentHtml)}`;
    const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const safeName = (pg.title || 'notes').replace(/[\\/:*?"<>|]/g, '-');
    a.href = url;
    a.download = `${safeName}.md`;
    a.click();
    URL.revokeObjectURL(url);
    this.state.showToast(`Exported ${safeName}.md`);
  }

  private syncEditorFromPage(pg: NotePage): void {
    if (!this.editor) return;
    this.suppressUpdate = true;
    this.editor.setEditable(!pg.locked);
    this.editor.commands.setContent(pg.contentHtml || '');
    this.suppressUpdate = false;
  }

  private htmlToMarkdown(html: string): string {
    const div = document.createElement('div');
    div.innerHTML = html;

    const walk = (node: globalThis.Node): string => {
      if (node.nodeType === 3) return node.textContent ?? '';
      if (node.nodeType !== 1) return '';
      const el = node as HTMLElement;
      const tag = el.tagName.toLowerCase();
      const children = Array.from(el.childNodes).map(walk).join('');

      switch (tag) {
        case 'h1': return `# ${children}\n\n`;
        case 'h2': return `## ${children}\n\n`;
        case 'h3': return `### ${children}\n\n`;
        case 'p': return `${children}\n\n`;
        case 'strong':
        case 'b': return `**${children}**`;
        case 'em':
        case 'i': return `*${children}*`;
        case 'mark': return `==${children}==`;
        case 'code':
          return el.parentElement?.tagName.toLowerCase() === 'pre' ? children : `\`${children}\``;
        case 'pre': return `\`\`\`\n${el.textContent ?? ''}\n\`\`\`\n\n`;
        case 'blockquote':
          return children.trim().split('\n').map((l) => `> ${l}`).join('\n') + '\n\n';
        case 'ul': return `${children}\n`;
        case 'ol': return `${children}\n`;
        case 'li': {
          const checked = el.getAttribute('data-checked');
          if (checked === 'true') return `- [x] ${children.trim()}\n`;
          if (checked === 'false') return `- [ ] ${children.trim()}\n`;
          return `- ${children.trim()}\n`;
        }
        case 'hr': return `---\n\n`;
        case 'span':
          if (el.hasAttribute('data-timestamp')) return `[${el.textContent?.trim()}]`;
          return children;
        default: return children;
      }
    };

    return walk(div).replace(/\n{3,}/g, '\n\n').trim();
  }
}
