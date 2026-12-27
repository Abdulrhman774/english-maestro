import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { CourseModule, Lecture, SidebarFilter } from '../../models/course.model';
import { CourseStateService } from '../../services/course-state.service';
import { SinglesService, SinglesVideoSortMode } from '../../services/singles.service';

@Component({
  selector: 'app-sidebar',
  standalone: true,
  template: `
    <aside class="sidebar">
      <div class="sidebar-top">
        <!-- Back to Library (or Singles) + Current Course Title -->
        <div class="course-back-bar">
          @if (state.selectedSinglesCategory(); as sCat) {
            <button
              class="back-lib-btn"
              (click)="state.activeView.set('singles')"
              title="Back to Singles Categories"
            >
              ← Singles
            </button>
            <span class="active-course-name" [title]="sCat">
              {{ singles.getIcon(sCat) }} {{ sCat }}
            </span>
          } @else {
            <button
              class="back-lib-btn"
              (click)="state.activeView.set('home')"
              title="Back to All Courses &amp; Library"
            >
              ← Library
            </button>
            <span class="active-course-name" [title]="activeCourseTitle()">
              {{ activeCourseTitle() }}
            </span>
          }
          @if (state.isDesktopHost()) {
            <button
              class="rescan-btn"
              (click)="state.rescanWorkspace()"
              title="Rescan folders"
            >
              🔄
            </button>
          }
        </div>

        @if (state.selectedSinglesCategory()) {
          <div class="singles-sort-bar">
            <span class="ss-lbl">Order:</span>
            <button
              class="ss-btn"
              [class.active]="singles.config().videoSortMode === 'custom'"
              (click)="setSinglesSort('custom')"
            >Custom</button>
            <button
              class="ss-btn"
              [class.active]="singles.config().videoSortMode === 'unwatched'"
              (click)="setSinglesSort('unwatched')"
            >Unwatched</button>
            <button
              class="ss-btn"
              [class.active]="singles.config().videoSortMode === 'az'"
              (click)="setSinglesSort('az')"
            >A→Z</button>
          </div>
        }

        <div class="search-box">
          <span class="search-icon">🔍</span>
          <input
            type="text"
            placeholder="Search in this course..."
            [value]="state.sidebarSearch()"
            (input)="state.sidebarSearch.set($any($event.target).value)"
          />
          @if (state.sidebarSearch()) {
            <button class="clear-btn" (click)="state.sidebarSearch.set('')">✕</button>
          }
        </div>

        <div class="filter-row">
          <div class="filter-pills">
            @for (f of filters; track f.id) {
              <button
                class="pill"
                [class.active]="state.sidebarFilter() === f.id"
                (click)="state.sidebarFilter.set(f.id)"
              >
                {{ f.label }}
              </button>
            }
          </div>

          <button
            class="collapse-all-btn"
            (click)="collapseAll()"
            title="Collapse all open modules"
          >
            ⊟
          </button>
        </div>
      </div>

      <div class="sidebar-body-wrap">
        <div class="modules-scroll">
        @for (mod of filteredModules(); track mod.id) {
          <section class="module-group" [id]="'sb-' + mod.id" [class.expanded]="isModuleExpanded(mod.id)">
            <button class="module-header" (click)="toggleModule(mod.id)">
              <span class="chevron" [class.open]="isModuleExpanded(mod.id)">▸</span>

              <!-- Distinct Module Circular Gauge (with % inside) -->
              <span
                class="ring-wrap"
                [class.complete]="modulePercent(mod) === 100"
                [title]="completedInModule(mod) + ' of ' + mod.lectures.length + ' completed (' + modulePercent(mod) + '%)'"
              >
                <svg class="progress-ring" width="28" height="28" viewBox="0 0 32 32">
                  <circle class="ring-bg" cx="16" cy="16" r="12.5" />
                  <circle
                    class="ring-fg"
                    cx="16"
                    cy="16"
                    r="12.5"
                    [attr.stroke-dasharray]="ringCircumference"
                    [attr.stroke-dashoffset]="ringOffset(mod)"
                  />
                </svg>
                @if (modulePercent(mod) === 100) {
                  <span class="ring-check">★</span>
                } @else {
                  <span class="ring-num">{{ modulePercent(mod) }}</span>
                }
              </span>

              <span class="module-title">{{ mod.title }}</span>
              <span class="module-count">
                {{ completedInModule(mod) }}/{{ mod.lectures.length }}
              </span>
            </button>

            @if (isModuleExpanded(mod.id)) {
              <ul class="lecture-list">
                @for (lec of mod.lectures; track lec.id; let li = $index; let lLast = $last) {
                  <li
                    class="lecture-item"
                    [class.active]="state.activeLecture()?.id === lec.id"
                    [class.completed]="state.getProgress(lec.id).completed"
                    (click)="state.selectLecture(lec.id)"
                  >
                    <button
                      class="check-dot"
                      [class.done]="state.getProgress(lec.id).completed"
                      (click)="$event.stopPropagation(); state.toggleCompleted(lec.id)"
                      title="Toggle completed"
                    >
                      @if (state.getProgress(lec.id).completed) {
                        ✓
                      }
                    </button>

                    <div class="lecture-meta">
                      <span class="lecture-title">{{ lec.title }}</span>
                      <div class="lecture-sub">
                        <span class="type-tag" [class.text-tag]="lec.type === 'audio'">
                          {{ lec.type === 'audio' ? '🎧' : '▶' }}
                        </span>
                        @if (lec.duration) {
                          <span>{{ lec.duration }}</span>
                        }
                        <span class="step-dots" title="3-Step Mastery: Listen → Vocab → Shadow">
                          <span class="s-dot" [class.on]="state.getProgress(lec.id).steps?.listened">🎧</span>
                          <span class="s-dot" [class.on]="state.getProgress(lec.id).steps?.vocabDone">📝</span>
                          <span class="s-dot" [class.on]="state.getProgress(lec.id).steps?.shadowed">🗣️</span>
                        </span>
                        @if (state.notedLectureIds().has(lec.id)) {
                          <span class="mini-badge" title="Has Notes">📒</span>
                        }
                        @if (state.getProgress(lec.id).bookmarked) {
                          <span class="mini-badge" title="Bookmarked">★</span>
                        }
                      </div>

                      @if (state.selectedSinglesCategory(); as curCat) {
                        <div class="singles-item-tools" (click)="$event.stopPropagation()">
                          @if (singles.config().videoSortMode === 'custom') {
                            <button
                              class="sit-btn"
                              [disabled]="li === 0"
                              (click)="moveSingleVideo(curCat, lec.id, mod.lectures, -1)"
                              title="Move up"
                            >▲</button>
                            <button
                              class="sit-btn"
                              [disabled]="lLast"
                              (click)="moveSingleVideo(curCat, lec.id, mod.lectures, 1)"
                              title="Move down"
                            >▼</button>
                          }
                          @if (singles.orderedCategoryNames().length > 1) {
                            <div class="move-pop-wrap">
                              <button
                                class="move-pill-btn"
                                [class.open]="openMoveMenuId() === lec.id"
                                (click)="toggleMoveMenu(lec.id)"
                                title="Move video to another Singles category"
                              >
                                <span class="mp-ico">⇄</span>
                                <span>Move</span>
                              </button>
                              @if (openMoveMenuId() === lec.id) {
                                <div class="move-popover">
                                  <div class="mp-head">Move to category</div>
                                  @for (c of singles.orderedCategoryNames(); track c) {
                                    @if (c.toLowerCase() !== curCat.toLowerCase()) {
                                      <button class="mp-item" (click)="onMoveVideoCategory(lec, c)">
                                        <span>{{ singles.getIcon(c) }}</span>
                                        <span>{{ c }}</span>
                                        <span class="mp-arr">→</span>
                                      </button>
                                    }
                                  }
                                </div>
                              }
                            </div>
                          }
                          <button
                            class="sit-btn danger"
                            (click)="onDeleteSingleVideo(lec)"
                            title="Delete video from Singles"
                          >🗑️</button>
                        </div>
                      }
                    </div>
                  </li>
                }
              </ul>
            }
          </section>
        } @empty {
          <div class="empty-state">
            No lectures match your current search or filter.
          </div>
        }
        </div>

        <!-- Notion-style Stacked Lines Quick Module Navigator (dedicated right gutter) -->
        @if (filteredModules().length > 1) {
          <div
            class="toc-rail"
            [class.open]="tocOpen()"
            (mouseenter)="openToc()"
            (mouseleave)="scheduleCloseToc()"
          >
            <div class="toc-lines" (click)="tocOpen.set(!tocOpen())" title="Quick jump to any module">
              @for (mod of filteredModules(); track mod.id) {
                <span
                  class="toc-line"
                  [class.active]="state.activeLecture()?.moduleId === mod.id"
                  [class.done]="modulePercent(mod) === 100"
                ></span>
              }
            </div>
            <div
              class="toc-popover"
              (mouseenter)="openToc()"
              (mouseleave)="scheduleCloseToc()"
            >
              <div class="toc-pop-title">JUMP TO MODULE</div>
              @for (mod of filteredModules(); track mod.id) {
                <button
                  class="toc-pop-item"
                  [class.active]="state.activeLecture()?.moduleId === mod.id"
                  (click)="jumpToModule(mod.id)"
                >
                  <span class="toc-pop-name">{{ mod.title }}</span>
                  <span class="toc-pop-pct">{{ modulePercent(mod) }}%</span>
                </button>
              }
            </div>
          </div>
        }
      </div>
    </aside>
  `,
  styles: [`
    .sidebar {
      width: 358px;
      height: 100%;
      background: var(--bg-surface);
      border-right: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      flex-shrink: 0;
    }

    .sidebar-top {
      padding: 0.85rem;
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      flex-direction: column;
      gap: 0.65rem;
    }

    .search-box {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      background: var(--bg-elevated);
      border: 1px solid var(--border-subtle);
      border-radius: 9px;
      padding: 0.45rem 0.65rem;

      &:focus-within {
        border-color: var(--accent);
      }

      input {
        flex: 1;
        border: none;
        outline: none;
        background: transparent;
        font-size: 0.84rem;
        color: var(--text-primary);
      }
    }

    .search-icon {
      font-size: 0.8rem;
      opacity: 0.65;
    }

    .clear-btn {
      border: none;
      background: transparent;
      cursor: pointer;
      color: var(--text-muted);
      font-size: 0.78rem;
    }

    .filter-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.35rem;
    }

    .filter-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 0.3rem;
      flex: 1;
    }

    .collapse-all-btn {
      width: 28px;
      height: 26px;
      border-radius: 7px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      display: grid;
      place-items: center;
      flex-shrink: 0;

      &:hover {
        border-color: var(--accent);
        color: var(--text-primary);
        background: var(--bg-hover);
      }
    }

    .sidebar-body-wrap {
      position: relative;
      flex: 1;
      min-height: 0;
      display: flex;
    }

    /* Notion-style Stacked Horizontal Lines Quick Module Navigator (dedicated right strip) */
    .toc-rail {
      position: relative;
      width: 28px;
      flex-shrink: 0;
      z-index: 40;
      display: flex;
      align-items: center;
      justify-content: flex-end;
      padding: 6px 4px 6px 2px;

      &.open .toc-popover {
        opacity: 1;
        pointer-events: auto;
        transform: translateY(-50%) translateX(0);
      }
    }

    .toc-lines {
      display: flex;
      flex-direction: column;
      gap: 3px;
      align-items: flex-end;
      padding: 6px 4px;
      border-radius: 8px;
      background: rgba(15, 23, 42, 0.55);
      backdrop-filter: blur(6px);
      cursor: pointer;
    }

    .toc-line {
      width: 10px;
      height: 2px;
      border-radius: 2px;
      background: var(--text-muted);
      opacity: 0.45;
      transition: all 0.14s;

      &.done {
        background: var(--success);
        opacity: 0.85;
      }

      &.active {
        width: 16px;
        background: var(--accent-cyan);
        opacity: 1;
      }
    }

    .toc-popover {
      position: absolute;
      left: calc(100% - 2px);
      top: 50%;
      transform: translateY(-50%) translateX(-6px);
      width: 310px;
      max-height: 70vh;
      overflow-y: auto;
      padding: 0.5rem;
      border-radius: 12px;
      background: var(--bg-surface);
      border: 1px solid var(--border-strong);
      box-shadow: var(--shadow-lg);
      opacity: 0;
      pointer-events: none;
      transition: opacity 0.16s ease, transform 0.16s ease;
      display: flex;
      flex-direction: column;
      gap: 2px;
      z-index: 95;
    }

    .toc-pop-title {
      font-size: 0.68rem;
      font-weight: 800;
      letter-spacing: 0.06em;
      color: var(--text-muted);
      padding: 0.25rem 0.5rem 0.4rem;
    }

    .toc-pop-item {
      width: 100%;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.5rem;
      padding: 0.42rem 0.55rem;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.76rem;
      font-weight: 600;
      text-align: left;
      cursor: pointer;

      &:hover {
        background: var(--bg-hover);
        color: var(--text-primary);
      }

      &.active {
        background: var(--bg-active);
        color: var(--accent-hover);
        font-weight: 800;
      }
    }

    .toc-pop-name {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .toc-pop-pct {
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.68rem;
      color: var(--success);
      flex-shrink: 0;
    }

    .pill {
      padding: 0.24rem 0.56rem;
      border-radius: 999px;
      border: 1px solid var(--border-subtle);
      background: transparent;
      color: var(--text-secondary);
      font-size: 0.72rem;
      font-weight: 500;
      cursor: pointer;
      transition: all 0.15s;

      &:hover {
        background: var(--bg-hover);
      }

      &.active {
        background: var(--accent);
        border-color: var(--accent);
        color: #fff;
      }
    }

    .modules-scroll {
      flex: 1;
      min-width: 0;
      overflow-y: auto;
      padding: 0.5rem 0.65rem 1.5rem 0.65rem;
    }

    .module-group {
      padding: 0.3rem 0 0.65rem;
      margin: 0.25rem 0 0.55rem;
      border-bottom: 1px solid var(--border-subtle);
      transition: background 0.18s ease, box-shadow 0.18s ease, border-color 0.18s ease;

      &.expanded {
        background: var(--bg-elevated);
        border: 1px solid var(--border-subtle);
        border-radius: 12px;
        padding: 0.35rem 0.3rem 0.45rem;
        margin: 0.65rem 0.1rem;
        box-shadow: 0 10px 26px rgba(0, 0, 0, 0.28);
      }

      &:last-child {
        border-bottom: none;
        margin-bottom: 0;
      }
    }

    .module-header {
      width: 100%;
      text-align: left;
      display: flex;
      align-items: center;
      gap: 0.45rem;
      padding: 0.58rem 0.55rem;
      border-radius: 8px;
      border: none;
      background: transparent;
      cursor: pointer;
      font-size: 0.82rem;
      font-weight: 700;
      color: var(--text-primary);
      transition: background 0.14s;

      &:hover {
        background: var(--bg-hover);
      }
    }

    .chevron {
      display: inline-block;
      font-size: 0.72rem;
      color: var(--text-muted);
      transition: transform 0.16s ease;
      flex-shrink: 0;

      &.open {
        transform: rotate(90deg);
      }
    }

    .ring-wrap {
      position: relative;
      width: 28px;
      height: 28px;
      display: grid;
      place-items: center;
      flex-shrink: 0;

      &.complete .ring-fg {
        filter: drop-shadow(0 0 4px rgba(16, 185, 129, 0.65));
      }
    }

    .progress-ring {
      transform: rotate(-90deg);
      display: block;
    }

    .ring-bg {
      fill: none;
      stroke: var(--border-strong);
      stroke-width: 3;
      opacity: 0.4;
    }

    .ring-fg {
      fill: none;
      stroke: var(--success);
      stroke-width: 3.2;
      stroke-linecap: round;
      transition: stroke-dashoffset 0.3s ease;
    }

    .ring-num {
      position: absolute;
      font-size: 0.54rem;
      font-weight: 800;
      color: var(--text-secondary);
      line-height: 1;
    }

    .ring-check {
      position: absolute;
      font-size: 0.7rem;
      font-weight: 800;
      color: var(--success);
      line-height: 1;
    }

    .module-title {
      flex: 1;
      line-height: 1.3;
    }

    .module-count {
      font-size: 0.7rem;
      color: var(--text-muted);
      background: var(--bg-elevated);
      padding: 0.12rem 0.42rem;
      border-radius: 999px;
      flex-shrink: 0;
    }

    .lecture-list {
      list-style: none;
      margin: 0.15rem 0 0.45rem;
      padding: 0 0 0 0.35rem;
      display: flex;
      flex-direction: column;
      gap: 0.18rem;
    }

    .lecture-item {
      display: flex;
      align-items: flex-start;
      gap: 0.55rem;
      padding: 0.5rem 0.55rem;
      border-radius: 8px;
      cursor: pointer;
      border: 1px solid transparent;
      transition: background 0.14s, border-color 0.14s;

      &:hover {
        background: var(--bg-hover);
      }

      &.active {
        background: var(--bg-active);
        border-color: rgba(99, 102, 241, 0.45);
      }
    }

    .check-dot {
      width: 17px;
      height: 17px;
      border-radius: 5px;
      border: 1.8px solid var(--border-strong);
      background: transparent;
      display: grid;
      place-items: center;
      font-size: 0.68rem;
      font-weight: 800;
      color: #fff;
      cursor: pointer;
      flex-shrink: 0;
      margin-top: 2px;
      transition: background 0.14s, border-color 0.14s;

      &:hover {
        border-color: var(--accent);
      }

      &.done {
        background: var(--accent);
        border-color: var(--accent);
      }
    }

    .lecture-meta {
      flex: 1;
      min-width: 0;
    }

    .lecture-title {
      display: block;
      font-size: 0.82rem;
      font-weight: 600;
      line-height: 1.35;
      color: var(--text-primary);
    }

    .lecture-sub {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin-top: 0.2rem;
      font-size: 0.7rem;
      color: var(--text-muted);
    }

    .type-tag {
      font-size: 0.66rem;
      color: var(--accent-cyan);

      &.text-tag {
        color: var(--warning);
      }
    }

    .mini-badge {
      font-size: 0.72rem;
      color: var(--warning);
    }

    .step-dots {
      display: inline-flex;
      align-items: center;
      gap: 0.14rem;
      margin-left: 0.15rem;
    }

    .s-dot {
      font-size: 0.65rem;
      opacity: 0.24;
      filter: grayscale(1);
      transition: opacity 0.15s ease, filter 0.15s ease;

      &.on {
        opacity: 1;
        filter: none;
      }
    }

    .empty-state {
      padding: 2rem 1rem;
      text-align: center;
      font-size: 0.84rem;
      color: var(--text-muted);
    }

    .course-back-bar {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      margin-bottom: 0.55rem;
    }

    .back-lib-btn {
      flex-shrink: 0;
      padding: 0.28rem 0.58rem;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--accent-cyan);
      font-size: 0.72rem;
      font-weight: 800;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover {
        border-color: var(--accent-cyan);
        background: rgba(34, 211, 238, 0.12);
      }
    }

    .active-course-name {
      flex: 1;
      min-width: 0;
      font-size: 0.8rem;
      font-weight: 800;
      color: var(--text-primary);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .rescan-btn {
      flex-shrink: 0;
      width: 26px;
      height: 26px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.75rem;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: all 0.15s ease;

      &:hover {
        border-color: var(--accent-cyan);
        color: var(--text-primary);
        transform: rotate(35deg);
      }
    }

    .singles-sort-bar {
      display: flex;
      align-items: center;
      gap: 0.3rem;
      margin-bottom: 0.5rem;
      .ss-lbl { font-size: 0.68rem; color: var(--text-muted); font-weight: 700; }
    }

    .ss-btn {
      padding: 0.16rem 0.48rem;
      border-radius: 6px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      color: var(--text-secondary);
      font-size: 0.68rem;
      font-weight: 700;
      cursor: pointer;
      &.active {
        border-color: var(--accent-cyan);
        color: var(--accent-cyan);
        background: rgba(34, 211, 238, 0.12);
      }
    }

    .singles-item-tools {
      display: flex;
      align-items: center;
      gap: 0.25rem;
      margin-top: 0.28rem;
    }

    .sit-btn {
      padding: 0.08rem 0.32rem;
      border-radius: 5px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      color: var(--text-secondary);
      font-size: 0.62rem;
      cursor: pointer;
      transition: all 0.15s ease;
      &:disabled { opacity: 0.3; cursor: not-allowed; }
      &:hover:not(:disabled) { border-color: var(--accent-cyan); color: var(--text-primary); }
      &.danger:hover { border-color: rgba(239, 68, 68, 0.6); color: #f87171; background: rgba(239, 68, 68, 0.1); }
    }

    .move-pop-wrap {
      position: relative;
      margin-left: auto;
    }

    .move-pill-btn {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;
      padding: 0.16rem 0.52rem;
      border-radius: 999px;
      border: 1px solid rgba(34, 211, 238, 0.4);
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.16), rgba(34, 211, 238, 0.14));
      color: var(--accent-cyan);
      font-size: 0.64rem;
      font-weight: 800;
      cursor: pointer;
      transition: transform 0.18s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.18s ease, background 0.18s ease;

      .mp-ico {
        display: inline-block;
        transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1);
      }

      &:hover, &.open {
        transform: translateY(-1px);
        background: linear-gradient(135deg, var(--accent-indigo), var(--accent-cyan));
        border-color: transparent;
        color: #fff;
        box-shadow: 0 4px 12px rgba(34, 211, 238, 0.3);

        .mp-ico {
          transform: translateX(2px) scale(1.12);
        }
      }
    }

    .move-popover {
      position: absolute;
      right: 0;
      top: calc(100% + 5px);
      min-width: 155px;
      padding: 0.35rem;
      border-radius: 11px;
      background: var(--bg-elevated);
      border: 1px solid rgba(34, 211, 238, 0.45);
      box-shadow: 0 12px 28px rgba(0, 0, 0, 0.45);
      z-index: 40;
      display: flex;
      flex-direction: column;
      gap: 0.18rem;
      animation: movePopIn 0.16s cubic-bezier(0.22, 1, 0.36, 1);
    }

    .mp-head {
      font-size: 0.62rem;
      font-weight: 800;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      padding: 0.15rem 0.4rem 0.25rem;
    }

    .mp-item {
      display: flex;
      align-items: center;
      gap: 0.4rem;
      width: 100%;
      padding: 0.36rem 0.5rem;
      border-radius: 7px;
      border: none;
      background: transparent;
      color: var(--text-primary);
      font-size: 0.72rem;
      font-weight: 700;
      text-align: left;
      cursor: pointer;
      transition: background 0.14s ease, transform 0.14s ease;

      .mp-arr {
        margin-left: auto;
        opacity: 0;
        color: var(--accent-cyan);
        transform: translateX(-4px);
        transition: all 0.16s ease;
      }

      &:hover {
        background: rgba(34, 211, 238, 0.14);
        transform: translateX(2px);
        .mp-arr { opacity: 1; transform: translateX(0); }
      }
    }

    @keyframes movePopIn {
      from { opacity: 0; transform: translateY(-6px) scale(0.95); }
      to { opacity: 1; transform: translateY(0) scale(1); }
    }
  `],
})
export class SidebarComponent {
  readonly state = inject(CourseStateService);
  readonly singles = inject(SinglesService);

  readonly filters: { id: SidebarFilter; label: string }[] = [
    { id: 'all', label: 'All' },
    { id: 'remaining', label: 'Remaining' },
    { id: 'completed', label: 'Done' },
    { id: 'bookmarked', label: '★ Saved' },
    { id: 'noted', label: '📝 Notes' },
  ];

  private readonly expandedModules = signal<Set<string>>(new Set());
  private lastAutoExpandedModuleId: string | null = null;

  constructor() {
    // Only auto-expand when switching to a lecture in a DIFFERENT module,
    // so the user can freely collapse/expand the active module anytime!
    effect(() => {
      const modId = this.state.activeLecture()?.moduleId ?? null;
      if (modId && modId !== this.lastAutoExpandedModuleId) {
        this.lastAutoExpandedModuleId = modId;
        const current = untracked(() => this.expandedModules());
        if (!current.has(modId)) {
          const next = new Set(current);
          next.add(modId);
          this.expandedModules.set(next);
        }
      }
    });
  }

  readonly activeCourseTitle = computed<string>(() => {
    const sel = this.state.selectedCourseId();
    const courses = this.state.courses();
    if (sel !== 'all') {
      const match = courses.find((c) => c.id === sel);
      if (match) return match.title;
    }
    const activeModId = this.state.activeLecture()?.moduleId;
    const activeMod = this.state.courseData()?.modules.find((m) => m.id === activeModId);
    return activeMod?.courseTitle || activeMod?.title || 'Course';
  });

  readonly filteredModules = computed<CourseModule[]>(() => {
    const data = this.state.courseData();
    if (!data) return [];
    const q = this.state.sidebarSearch().trim().toLowerCase();
    const filter = this.state.sidebarFilter();
    const selectedCourse = this.state.selectedCourseId();
    const selectedSinglesCat = this.state.selectedSinglesCategory();
    const progress = this.state.progressMap();
    const noted = this.state.notedLectureIds();

    const result: CourseModule[] = [];
    for (const mod of data.modules) {
      if (selectedSinglesCat) {
        const isSinglesMod =
          mod.collectionKind === 'singles' || (mod.courseTitle || '').toLowerCase() === 'singles';
        if (!isSinglesMod || mod.title.toLowerCase() !== selectedSinglesCat.toLowerCase()) {
          continue;
        }
      } else if (selectedCourse !== 'all' && (mod.courseId || mod.id) !== selectedCourse) {
        continue;
      }

      const baseLectures = selectedSinglesCat
        ? this.singles.sortLecturesForCategory(mod.title, mod.lectures)
        : mod.lectures;

      const modMatches = q && mod.title.toLowerCase().includes(q);
      const lectures = baseLectures.filter((lec) => {
        if (q && !modMatches && !lec.title.toLowerCase().includes(q)) return false;
        const p = progress[lec.id];
        if (filter === 'completed' && !p?.completed) return false;
        if (filter === 'remaining' && p?.completed) return false;
        if (filter === 'bookmarked' && !p?.bookmarked) return false;
        if (filter === 'noted' && !noted.has(lec.id)) return false;
        return true;
      });
      if (lectures.length > 0) {
        result.push({ ...mod, lectures });
      }
    }
    return result;
  });

  setSinglesSort(mode: SinglesVideoSortMode): void {
    this.singles.setVideoSortMode(mode);
  }

  moveSingleVideo(categoryName: string, lessonId: string, lectures: Lecture[], delta: -1 | 1): void {
    this.singles.moveVideoInCategory(
      categoryName,
      lessonId,
      lectures.map((l) => l.id),
      delta
    );
  }

  readonly openMoveMenuId = signal<string | null>(null);

  toggleMoveMenu(lectureId: string): void {
    this.openMoveMenuId.set(this.openMoveMenuId() === lectureId ? null : lectureId);
  }

  onMoveVideoCategory(lec: Lecture, targetCategory: string): void {
    this.openMoveMenuId.set(null);
    if (!targetCategory || targetCategory === this.state.selectedSinglesCategory()) return;
    void this.singles.moveVideoToCategory(lec, targetCategory);
  }

  onDeleteSingleVideo(lec: Lecture): void {
    this.openMoveMenuId.set(null);
    if (!confirm(`Delete "${lec.title}" from this category?`)) return;
    void this.singles.deleteSingleVideo(lec);
  }

  isModuleExpanded(modId: string): boolean {
    if (this.state.sidebarSearch().trim().length > 0 || this.state.sidebarFilter() !== 'all') {
      return true;
    }
    return this.expandedModules().has(modId);
  }

  toggleModule(modId: string): void {
    const next = new Set(this.expandedModules());
    if (next.has(modId)) next.delete(modId);
    else next.add(modId);
    this.expandedModules.set(next);
  }

  collapseAll(): void {
    this.expandedModules.set(new Set());
    this.state.showToast('Collapsed all modules');
  }

  readonly tocOpen = signal<boolean>(false);
  private tocCloseTimer: ReturnType<typeof setTimeout> | null = null;

  openToc(): void {
    if (this.tocCloseTimer) clearTimeout(this.tocCloseTimer);
    this.tocOpen.set(true);
  }

  scheduleCloseToc(): void {
    if (this.tocCloseTimer) clearTimeout(this.tocCloseTimer);
    this.tocCloseTimer = setTimeout(() => this.tocOpen.set(false), 240);
  }

  jumpToModule(modId: string): void {
    this.tocOpen.set(false);
    const next = new Set(this.expandedModules());
    next.add(modId);
    this.expandedModules.set(next);
    setTimeout(() => {
      document.getElementById(`sb-${modId}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 30);
  }

  readonly ringCircumference = 2 * Math.PI * 12.5;

  completedInModule(mod: CourseModule): number {
    const map = this.state.progressMap();
    return mod.lectures.filter((l: Lecture) => map[l.id]?.completed).length;
  }

  modulePercent(mod: CourseModule): number {
    if (!mod.lectures.length) return 0;
    return Math.round((this.completedInModule(mod) / mod.lectures.length) * 100);
  }

  ringOffset(mod: CourseModule): number {
    const pct = this.modulePercent(mod);
    return this.ringCircumference * (1 - pct / 100);
  }
}
