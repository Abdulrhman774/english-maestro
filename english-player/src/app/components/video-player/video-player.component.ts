import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  HostListener,
  OnDestroy,
  Output,
  ViewChild,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
import { CourseStateService } from '../../services/course-state.service';
import { TranscriptCue, TranscriptService } from '../../services/transcript.service';
import { VocabularyService } from '../../services/vocabulary.service';

@Component({
  selector: 'app-video-player',
  standalone: true,
  template: `
    @if (state.activeLecture(); as lec) {
      <div class="player-wrapper" #playerSentinel>
        <!-- Lecture Header & Quick Actions ABOVE the Video -->
        <div class="lecture-bar">
          <div class="lecture-info">
            <div class="lecture-kicker">
              <span class="kicker-mod">{{ lec.moduleTitle }}</span>
              @if (lec.duration) {
                <span>•</span>
                <span>{{ lec.duration }}</span>
              }
              @if (state.remainingModuleEta()) {
                <span>•</span>
                <span class="eta-chip" title="Remaining time in this module at current speed">
                  ⏳ {{ state.remainingModuleEta() }} left &#64; {{ state.playbackSpeed() }}x
                </span>
              }
            </div>
            <h1 class="lecture-heading">{{ lec.title }}</h1>
            <!-- 3-Step English Mastery Flow: Listen → Vocab → Shadow -->
            <div class="mastery-steps" role="group" aria-label="Lesson mastery steps">
              <button
                class="step-chip"
                [class.done]="state.getProgress(lec.id).steps?.listened"
                (click)="state.toggleLessonStep(lec.id, 'listened')"
                title="Step 1: Blind Listening (watch/listen without subtitles)"
              >
                <span>🎧</span> 1. Listen
              </button>
              <span class="step-arrow">→</span>
              <button
                class="step-chip"
                [class.done]="state.getProgress(lec.id).steps?.vocabDone"
                (click)="state.toggleLessonStep(lec.id, 'vocabDone')"
                title="Step 2: Extract & save new vocabulary and idioms"
              >
                <span>📝</span> 2. Vocab
              </button>
              <span class="step-arrow">→</span>
              <button
                class="step-chip"
                [class.done]="state.getProgress(lec.id).steps?.shadowed"
                (click)="state.toggleLessonStep(lec.id, 'shadowed')"
                title="Step 3: Shadow the speaker aloud (use R & Auto-Pause)"
              >
                <span>🗣️</span> 3. Shadow
              </button>
            </div>
          </div>

          <div class="lecture-controls">
            <button
              class="ctrl-btn"
              [class.completed]="state.autoPlayNext()"
              (click)="state.autoPlayNext.set(!state.autoPlayNext())"
              title="Auto-play next lecture when video ends"
            >
              Auto-Next: {{ state.autoPlayNext() ? 'ON' : 'OFF' }}
            </button>

            <button
              class="ctrl-btn"
              [class.bookmarked]="state.getProgress(lec.id).bookmarked"
              (click)="state.toggleBookmark(lec.id)"
              title="Bookmark this lecture"
            >
              {{ state.getProgress(lec.id).bookmarked ? '★ Saved' : '☆ Save' }}
            </button>

            <button
              class="ctrl-btn"
              [class.completed]="state.getProgress(lec.id).completed"
              (click)="state.toggleCompleted(lec.id)"
            >
              {{ state.getProgress(lec.id).completed ? '✓ Completed' : 'Mark Completed' }}
            </button>

            <div class="nav-group">
              <button
                class="ctrl-btn"
                [disabled]="!state.prevLecture()"
                (click)="state.prevLecture() && state.selectLecture(state.prevLecture()!.id)"
                title="Previous Lecture (Shift+P)"
              >
                ← Prev
              </button>
              <button
                class="ctrl-btn"
                [disabled]="!state.nextLecture()"
                (click)="state.nextLecture() && state.selectLecture(state.nextLecture()!.id)"
                title="Next Lecture (Shift+N)"
              >
                Next →
              </button>
            </div>
          </div>
        </div>

        <div
          #stageEl
          class="video-stage"
          [class.floating]="isFloating() && !!state.activeVideoUrl()"
          [class.cinema]="cinemaMode()"
          [class.controls-visible]="controlsVisible() || isPaused() || speedMenuOpen()"
          (mousemove)="onStageMouseMove()"
          (mouseleave)="onStageMouseLeave()"
        >
          @if (state.navigatingLecture()) {
            <div class="nav-loading-overlay">
              <div class="nav-spinner"></div>
              <span>Loading lecture...</span>
            </div>
          }

          @if (isFloating() && state.activeVideoUrl()) {
            <div class="floating-bar">
              <span>{{ lec.title }}</span>
              <button (click)="scrollBackToVideo()" title="Return to top">⤢</button>
            </div>
          }

          @if (lec.embeddedPdfPath && safePdfUrl(); as pdfUrl) {
            <div class="pdf-reader-stage">
              <div class="pdf-toolbar">
                <span>📕 {{ lec.title }}</span>
                <button
                  class="pdf-ext-btn"
                  (click)="openPdfExternal(lec.embeddedPdfPath!)"
                  title="Open PDF in external reader"
                >
                  ↗ Open External
                </button>
              </div>
              <iframe class="pdf-iframe" [src]="pdfUrl" title="PRD PDF Reader"></iframe>
            </div>
          } @else if (lec.type !== 'video' && lec.type !== 'audio') {
            <div class="non-video-card">
              <div class="non-video-icon">📄</div>
              <h3>{{ lec.title }}</h3>
              <p>This is a text / Sandbox lecture. Check <strong>Lesson Content</strong> or <strong>Files</strong> below for the source code and study material.</p>
              <div class="non-video-actions">
                <button class="btn-primary" (click)="state.markCompleted(lec.id, true)">
                  ✓ Mark as Completed
                </button>
                @if (state.nextLecture(); as next) {
                  <button class="btn-ghost" (click)="state.selectLecture(next.id)">
                    Next Lecture →
                  </button>
                }
              </div>
            </div>
          } @else if (state.activeVideoUrl(); as videoSrc) {
            @for (src of [videoSrc]; track src) {
              <video
                #videoEl
                class="video-el"
                [class.audio-mode]="lec.type === 'audio'"
                [src]="src"
                crossorigin="anonymous"
                playsinline
                preload="metadata"
                (click)="togglePlay()"
                (dblclick)="toggleFullscreen()"
                (loadedmetadata)="onVideoLoaded()"
                (play)="onVideoPlay($event)"
                (pause)="isPaused.set(true); persistCurrentPosition()"
                (timeupdate)="onTimeUpdate()"
                (progress)="onBufferProgress()"
                (seeked)="persistCurrentPosition()"
                (volumechange)="onVolumeSync()"
                (ended)="onVideoEnded()"
              ></video>
            }

            <!-- Sleek Podcast / Audio Studio Backdrop for MP3 / WAV / M4A Lessons -->
            @if (lec.type === 'audio') {
              <div class="audio-studio-backdrop" (click)="togglePlay()">
                <div class="audio-orb" [class.playing]="!isPaused()">
                  <span>🎧</span>
                </div>
                <div class="audio-meta">
                  <span class="audio-kicker">{{ lec.moduleTitle }}</span>
                  <h2>{{ lec.title }}</h2>
                  <p>Audio Listening Studio • Press <strong>C</strong> for CC · <strong>R</strong> to Repeat · <strong>A</strong> for Auto-Pause</p>
                </div>
              </div>
            }

            <!-- Compact Single-Line Top Title Overlay (fades in on hover/pause) -->
            @if (!isFloating()) {
              <div class="top-vignette">
                <div class="top-meta">
                  <span class="top-mod">{{ lec.moduleTitle }}</span>
                  <span class="top-dot">•</span>
                  <span class="top-title">{{ lec.title }}</span>
                </div>
                <div class="top-badges">
                  @if (loopA() !== null && loopB() !== null) {
                    <span class="top-pill">🔁 {{ formatTime(loopA()!) }}–{{ formatTime(loopB()!) }}</span>
                  }
                  <span class="top-pill">{{ state.playbackSpeed() }}x</span>
                </div>
              </div>
            }

            <!-- Center Big Play Orb when Paused -->
            @if (isPaused() && !state.navigatingLecture()) {
              <button class="center-play-orb" (click)="togglePlay()" aria-label="Play video">
                <svg width="34" height="34" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M8 5.14v14l11-7-11-7z" />
                </svg>
              </button>
            }

            <!-- Seek Feedback Ripple Badge (-10s / +10s) -->
            @if (seekFeedback(); as fb) {
              <div class="seek-badge" [class.left]="fb.dir === 'back'" [class.right]="fb.dir === 'fwd'">
                {{ fb.label }}
              </div>
            }

            <!-- Auto-Pause Shadowing Indicator -->
            @if (shadowingCountdown() > 0) {
              <div class="shadow-banner" (click)="$event.stopPropagation(); resumeFromShadowPause()">
                <span>🗣️ Repeat aloud! Resuming in {{ shadowingCountdown().toFixed(1) }}s</span>
                <span class="shadow-hint">(Click or press Space)</span>
              </div>
            }

            <!-- Floating Interactive CC Subtitle Overlay (Toggle with 'C') -->
            @if (ccEnabled() && activeCue(); as cue) {
              <div
                class="cc-overlay"
                [class.lifted]="controlsVisible() || isPaused() || speedMenuOpen()"
                (click)="$event.stopPropagation()"
                title="Click any word to save it to your Vocabulary Vault"
              >
                <div class="cc-line">
                  @for (w of activeCueWords(); track $index) {
                    <button
                      type="button"
                      class="cc-word"
                      [class.saved]="isWordSaved(w)"
                      (click)="onClickSubtitleWord(w, cue)"
                      [title]="isWordSaved(w) ? 'Already in Vocabulary Vault' : 'Click to save word to Vocabulary Vault'"
                    >{{ w }}</button>
                  }
                </div>
              </div>
            }

            <!-- Bottom Glassmorphic Pro Control Deck -->
            <div class="pro-controls" (click)="$event.stopPropagation()">
              <!-- Interactive Scrubbing Timeline -->
              <div
                #timelineEl
                class="timeline-hit"
                (pointerdown)="onTimelinePointerDown($event)"
                (pointermove)="onTimelineHover($event)"
                (pointerleave)="hoverPercent.set(null)"
              >
                @if (hoverPercent() !== null && duration() > 0) {
                  <div class="hover-tooltip" [style.left.%]="hoverPercent()">
                    {{ formatTime((hoverPercent()! / 100) * duration()) }}
                  </div>
                }

                <div class="timeline-track">
                  <!-- Buffered -->
                  <div class="timeline-buffered" [style.width.%]="bufferedPercent()"></div>

                  <!-- A-B Loop Highlighted Segment -->
                  @if (loopA() !== null && duration() > 0) {
                    <div
                      class="timeline-loop"
                      [style.left.%]="(loopA()! / duration()) * 100"
                      [style.width.%]="loopB() !== null ? ((loopB()! - loopA()!) / duration()) * 100 : 1.2"
                    ></div>
                  }

                  <!-- Played Fill + Glowing Thumb -->
                  <div class="timeline-played" [style.width.%]="playedPercent()">
                    <span class="timeline-thumb"></span>
                  </div>
                </div>
              </div>

              <!-- Controls Row -->
              <div class="ctrl-row">
                <div class="ctrl-left">
                  <button class="p-btn primary-play" (click)="togglePlay()" [title]="isPaused() ? 'Play (Space)' : 'Pause (Space)'">
                    @if (isPaused()) {
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.14v14l11-7-11-7z"/></svg>
                    } @else {
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="currentColor"><path d="M6 5h4v14H6zm8 0h4v14h-4z"/></svg>
                    }
                  </button>

                  <button class="p-btn skip-btn" (click)="skip(-10)" title="Rewind 10s (J / ←)">
                    ↺<span>10</span>
                  </button>
                  <button class="p-btn skip-btn" (click)="skip(10)" title="Forward 10s (L / →)">
                    ↻<span>10</span>
                  </button>

                  <!-- Volume + Expandable Slider -->
                  <div class="vol-group">
                    <button class="p-btn" (click)="toggleMute()" title="Mute / Unmute (M)">
                      @if (isMuted() || volume() === 0) {
                        🔇
                      } @else if (volume() < 0.5) {
                        🔉
                      } @else {
                        🔊
                      }
                    </button>
                    <input
                      type="range"
                      class="vol-slider"
                      min="0"
                      max="1"
                      step="0.02"
                      [value]="isMuted() ? 0 : volume()"
                      (input)="setVolume(+$any($event.target).value)"
                    />
                  </div>

                  <span class="timecode">
                    {{ formatTime(currentTime()) }}
                    <span class="time-sep">/</span>
                    <span class="time-dur">{{ formatTime(duration()) }}</span>
                  </span>
                </div>

                <div class="ctrl-right">
                  <button
                    class="p-pill"
                    [class.active]="ccEnabled()"
                    (click)="toggleCC()"
                    title="Toggle Floating Subtitles CC (C) — Hide for Blind Listening"
                  >
                    CC
                  </button>

                  <button
                    class="p-pill"
                    (click)="repeatCurrentSentence()"
                    title="Repeat Current Sentence (R)"
                  >
                    ↺ R
                  </button>

                  <button
                    class="p-pill"
                    [class.active]="autoPauseEnabled()"
                    (click)="toggleAutoPause()"
                    title="Auto-Pause After Each Sentence for Shadowing (A)"
                  >
                    🗣️ {{ autoPauseEnabled() ? 'Auto-Pause ON' : 'Auto-Pause' }}
                  </button>

                  <!-- Speed Pill + Floating Menu -->
                  <div class="speed-wrap">
                    <button
                      class="p-pill"
                      [class.active]="speedMenuOpen()"
                      (click)="speedMenuOpen.set(!speedMenuOpen())"
                      title="Playback Speed ([ / ])"
                    >
                      {{ state.playbackSpeed() }}x
                    </button>

                    @if (speedMenuOpen()) {
                      <div class="speed-menu">
                        @for (s of speeds; track s) {
                          <button
                            class="speed-opt"
                            [class.selected]="state.playbackSpeed() === s"
                            (click)="pickSpeed(s)"
                          >
                            {{ s }}x
                          </button>
                        }
                      </div>
                    }
                  </div>

                  <button
                    class="p-btn"
                    [class.active]="loopA() !== null"
                    (click)="cycleABLoop()"
                    title="A-B Loop"
                  >
                    🔁
                  </button>

                  <button
                    class="p-btn"
                    (click)="pinTimestamp.emit(currentTime())"
                    title="Pin Timestamp to Notion Note"
                  >
                    ⏱
                  </button>

                  <button
                    class="p-btn"
                    [class.active]="cinemaMode()"
                    (click)="cinemaMode.set(!cinemaMode())"
                    title="Cinema Mode"
                  >
                    ▭
                  </button>

                  <button class="p-btn" (click)="togglePiP()" title="Picture-in-Picture">
                    ⧉
                  </button>

                  <button class="p-btn" (click)="toggleFullscreen()" title="Fullscreen (F)">
                    {{ isFullscreen() ? '⤡' : '⛶' }}
                  </button>
                </div>
              </div>
            </div>
          } @else {
            <div class="placeholder-stage">
              <div class="stage-content">
                <span class="module-pill">{{ lec.moduleTitle }}</span>
                <h2>{{ lec.title }}</h2>
                <p class="expected-file">
                  Expected file: <code>{{ lec.expectedFilename }}</code>
                </p>
                <p class="hint">
                  Click <strong>Connect Videos</strong> in the header to link your local videos folder for instant zero-copy playback.
                </p>
                <div class="stage-actions">
                  @if (state.savedVideosFolderName(); as savedName) {
                    <button class="btn-primary" (click)="onResumeSavedFolder()">
                      ⚡ Resume "{{ savedName }}"
                    </button>
                    <button class="btn-ghost" (click)="connectFolder.emit()">
                      📁 Choose Different Folder
                    </button>
                  } @else {
                    <button class="btn-primary" (click)="connectFolder.emit()">
                      📁 Connect Local Videos Folder
                    </button>
                  }
                </div>
              </div>
            </div>
          }
        </div>
      </div>
    }
  `,
  styles: [`
    .player-wrapper {
      display: flex;
      flex-direction: column;
      gap: 0.9rem;
    }

    .video-stage {
      position: relative;
      width: 100%;
      aspect-ratio: 16 / 9;
      max-height: 68vh;
      background: #03050c;
      border-radius: 16px;
      overflow: hidden;
      border: 1px solid var(--border-subtle);
      box-shadow: 0 24px 54px rgba(0, 0, 0, 0.52);
      user-select: none;

      &.cinema {
        max-height: 82vh;
      }

      &:fullscreen {
        max-height: none;
        border-radius: 0;
        border: none;
      }

      &.floating {
        position: fixed;
        right: 22px;
        bottom: 22px;
        width: 380px;
        max-height: 235px;
        z-index: 60;
        border-color: var(--accent);
        box-shadow: 0 24px 48px rgba(0, 0, 0, 0.7);
      }
    }

    .floating-bar {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      z-index: 15;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.35rem 0.65rem;
      background: linear-gradient(to bottom, rgba(5, 8, 20, 0.92), transparent);
      font-size: 0.74rem;
      font-weight: 700;
      color: #f1f5f9;

      span {
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }

      button {
        border: none;
        background: transparent;
        color: var(--accent-cyan);
        cursor: pointer;
        font-size: 0.9rem;
      }
    }

    .video-el {
      width: 100%;
      height: 100%;
      display: block;
      background: #000;
      cursor: pointer;
    }

    .pdf-reader-stage {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      background: #111827;
    }

    .pdf-toolbar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0.45rem 0.9rem;
      background: var(--bg-elevated);
      border-bottom: 1px solid var(--border-subtle);
      font-size: 0.82rem;
      font-weight: 700;
    }

    .pdf-ext-btn {
      padding: 0.28rem 0.65rem;
      border-radius: 7px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-surface);
      font-size: 0.75rem;
      font-weight: 700;
      cursor: pointer;

      &:hover {
        border-color: var(--accent);
      }
    }

    .pdf-iframe {
      flex: 1;
      width: 100%;
      border: none;
      background: #fff;
    }

    /* Compact Single-Line Top Gradient Overlay */
    .top-vignette {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      padding: 0.6rem 1rem 1.35rem;
      background: linear-gradient(to bottom, rgba(3, 6, 18, 0.78), rgba(3, 6, 18, 0.22) 65%, transparent);
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
      pointer-events: none;
      opacity: 0;
      transition: opacity 0.22s ease;
      z-index: 8;

      .video-stage.controls-visible & {
        opacity: 1;
      }
    }

    .top-meta {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      min-width: 0;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .top-mod {
      font-size: 0.74rem;
      font-weight: 600;
      color: rgba(255, 255, 255, 0.68);
      flex-shrink: 0;
    }

    .top-dot {
      color: rgba(255, 255, 255, 0.45);
      font-size: 0.72rem;
    }

    .top-title {
      font-size: 0.8rem;
      font-weight: 700;
      color: rgba(255, 255, 255, 0.94);
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .top-badges {
      display: flex;
      gap: 0.4rem;
    }

    .top-pill {
      padding: 0.2rem 0.55rem;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.65);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.16);
      color: #f8fafc;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem;
      font-weight: 700;
    }

    /* Center Glass Play Orb */
    .center-play-orb {
      position: absolute;
      top: 50%;
      left: 50%;
      transform: translate(-50%, -50%);
      width: 84px;
      height: 84px;
      border-radius: 50%;
      border: 1.5px solid rgba(255, 255, 255, 0.35);
      background: rgba(15, 23, 42, 0.58);
      backdrop-filter: blur(12px);
      color: #ffffff;
      display: grid;
      place-items: center;
      padding-left: 4px;
      cursor: pointer;
      z-index: 9;
      box-shadow: 0 14px 36px rgba(0, 0, 0, 0.5), 0 0 0 8px rgba(99, 102, 241, 0.16);
      transition: transform 0.16s ease, background 0.16s ease;

      &:hover {
        transform: translate(-50%, -50%) scale(1.09);
        background: var(--accent);
      }
    }

    /* Seek Ripple Feedback */
    .seek-badge {
      position: absolute;
      top: 50%;
      transform: translateY(-50%);
      padding: 0.55rem 1.05rem;
      border-radius: 999px;
      background: rgba(15, 23, 42, 0.78);
      backdrop-filter: blur(8px);
      border: 1px solid rgba(255, 255, 255, 0.22);
      color: #fff;
      font-weight: 800;
      font-size: 0.92rem;
      z-index: 12;
      pointer-events: none;
      animation: seekPop 0.55s ease forwards;

      &.left { left: 14%; }
      &.right { right: 14%; }
    }

    @keyframes seekPop {
      0% { opacity: 0; transform: translateY(-50%) scale(0.85); }
      25% { opacity: 1; transform: translateY(-50%) scale(1.04); }
      100% { opacity: 0; transform: translateY(-50%) scale(1); }
    }

    /* Bottom Glass Control Deck */
    .pro-controls {
      position: absolute;
      left: 0;
      right: 0;
      bottom: 0;
      padding: 1.8rem 1rem 0.75rem;
      background: linear-gradient(to top, rgba(3, 6, 18, 0.94) 0%, rgba(3, 6, 18, 0.62) 60%, transparent 100%);
      display: flex;
      flex-direction: column;
      gap: 0.5rem;
      z-index: 10;
      opacity: 0;
      transform: translateY(6px);
      transition: opacity 0.22s ease, transform 0.22s ease;

      .video-stage.controls-visible & {
        opacity: 1;
        transform: translateY(0);
      }
    }

    /* Timeline Scrubber */
    .timeline-hit {
      position: relative;
      height: 18px;
      display: flex;
      align-items: center;
      cursor: pointer;
    }

    .hover-tooltip {
      position: absolute;
      bottom: 22px;
      transform: translateX(-50%);
      padding: 0.22rem 0.5rem;
      border-radius: 6px;
      background: rgba(15, 23, 42, 0.92);
      border: 1px solid rgba(255, 255, 255, 0.18);
      color: #ffffff;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.72rem;
      font-weight: 700;
      pointer-events: none;
      white-space: nowrap;
    }

    .timeline-track {
      position: relative;
      width: 100%;
      height: 5px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.22);
      transition: height 0.14s ease;

      .timeline-hit:hover & {
        height: 8px;
      }
    }

    .timeline-buffered {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.34);
    }

    .timeline-loop {
      position: absolute;
      top: -1px;
      height: calc(100% + 2px);
      border-radius: 999px;
      background: rgba(245, 158, 11, 0.75);
      z-index: 2;
    }

    .timeline-played {
      position: absolute;
      top: 0;
      left: 0;
      height: 100%;
      border-radius: 999px;
      background: linear-gradient(90deg, var(--accent), var(--accent-cyan));
      z-index: 3;
    }

    .timeline-thumb {
      position: absolute;
      right: -7px;
      top: 50%;
      transform: translateY(-50%) scale(0);
      width: 14px;
      height: 14px;
      border-radius: 50%;
      background: #ffffff;
      box-shadow: 0 0 10px var(--accent-cyan), 0 2px 6px rgba(0, 0, 0, 0.5);
      transition: transform 0.14s ease;

      .timeline-hit:hover & {
        transform: translateY(-50%) scale(1);
      }
    }

    /* Controls Row */
    .ctrl-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 0.75rem;
    }

    .ctrl-left,
    .ctrl-right {
      display: flex;
      align-items: center;
      gap: 0.35rem;
    }

    .p-btn,
    .p-pill {
      height: 42px;
      min-width: 42px;
      padding: 0 0.6rem;
      border-radius: 10px;
      border: none;
      background: transparent;
      color: rgba(255, 255, 255, 0.94);
      font-size: 1.08rem;
      font-weight: 700;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 3px;
      cursor: pointer;
      transition: background 0.14s, color 0.14s, transform 0.1s;

      &:hover {
        background: rgba(255, 255, 255, 0.18);
        color: #ffffff;
      }

      &.active {
        background: rgba(99, 102, 241, 0.42);
        color: #ffffff;
      }
    }

    .primary-play {
      min-width: 46px;
      background: rgba(255, 255, 255, 0.16);
      border-radius: 11px;

      &:hover {
        background: var(--accent);
      }
    }

    .skip-btn span {
      font-size: 0.72rem;
      font-family: 'JetBrains Mono', monospace;
    }

    .p-pill {
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.86rem;
      padding: 0 0.75rem;
      background: rgba(255, 255, 255, 0.14);
    }

    .vol-group {
      display: inline-flex;
      align-items: center;
      gap: 0.25rem;

      .vol-slider {
        width: 0;
        opacity: 0;
        transition: width 0.2s ease, opacity 0.2s ease;
        accent-color: var(--accent-cyan);
        cursor: pointer;
      }

      &:hover .vol-slider {
        width: 72px;
        opacity: 1;
      }
    }

    .timecode {
      margin-left: 0.35rem;
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.78rem;
      font-weight: 700;
      color: #ffffff;
      white-space: nowrap;

      .time-sep {
        margin: 0 0.22rem;
        opacity: 0.5;
      }

      .time-dur {
        opacity: 0.72;
      }
    }

    .speed-wrap {
      position: relative;
    }

    .speed-menu {
      position: absolute;
      bottom: 42px;
      right: 0;
      padding: 0.3rem;
      border-radius: 10px;
      background: rgba(15, 23, 42, 0.95);
      backdrop-filter: blur(12px);
      border: 1px solid rgba(255, 255, 255, 0.16);
      box-shadow: 0 14px 30px rgba(0, 0, 0, 0.55);
      display: flex;
      flex-direction: column;
      gap: 2px;
      min-width: 76px;
      z-index: 20;
    }

    .speed-opt {
      border: none;
      background: transparent;
      color: rgba(255, 255, 255, 0.85);
      font-family: 'JetBrains Mono', monospace;
      font-size: 0.78rem;
      font-weight: 700;
      padding: 0.34rem 0.6rem;
      border-radius: 6px;
      cursor: pointer;
      text-align: center;

      &:hover {
        background: rgba(255, 255, 255, 0.12);
      }

      &.selected {
        background: var(--accent);
        color: #ffffff;
      }
    }

    .nav-loading-overlay {
      position: absolute;
      inset: 0;
      z-index: 25;
      background: rgba(5, 8, 20, 0.82);
      backdrop-filter: blur(6px);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.75rem;
      color: #e2e8f0;
      font-size: 0.88rem;
      font-weight: 700;
    }

    .nav-spinner {
      width: 34px;
      height: 34px;
      border-radius: 50%;
      border: 3px solid rgba(99, 102, 241, 0.25);
      border-top-color: var(--accent-cyan);
      animation: spin 0.75s linear infinite;
    }

    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    .placeholder-stage,
    .non-video-card {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      text-align: center;
      padding: 2rem;
      background: radial-gradient(circle at top right, rgba(99, 102, 241, 0.18), transparent 55%),
                  radial-gradient(circle at bottom left, rgba(6, 182, 212, 0.14), transparent 55%),
                  #090f1f;
      color: #f1f5f9;
    }

    .stage-content { max-width: 620px; }

    .module-pill {
      display: inline-block;
      padding: 0.25rem 0.7rem;
      border-radius: 999px;
      background: rgba(99, 102, 241, 0.2);
      border: 1px solid rgba(99, 102, 241, 0.4);
      color: #a5b4fc;
      font-size: 0.76rem;
      font-weight: 700;
      margin-bottom: 0.8rem;
    }

    .stage-content h2,
    .non-video-card h3 {
      margin: 0 0 0.6rem;
      font-size: 1.45rem;
      line-height: 1.3;
    }

    .expected-file {
      font-size: 0.82rem;
      color: #94a3b8;
      margin: 0 0 0.6rem;

      code {
        background: rgba(255, 255, 255, 0.08);
        padding: 0.16rem 0.45rem;
        border-radius: 6px;
        color: #38bdf8;
        font-family: 'JetBrains Mono', monospace;
      }
    }

    .hint,
    .non-video-card p {
      font-size: 0.88rem;
      color: #94a3b8;
      max-width: 520px;
      line-height: 1.6;
      margin: 0 auto 1.25rem;
    }

    .non-video-icon { font-size: 2.5rem; margin-bottom: 0.5rem; }

    .stage-actions,
    .non-video-actions {
      display: flex;
      justify-content: center;
      gap: 0.6rem;
      flex-wrap: wrap;
    }

    .btn-primary {
      padding: 0.58rem 1.1rem;
      border-radius: 9px;
      border: none;
      background: var(--accent);
      color: #fff;
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;

      &:hover { background: var(--accent-hover); }
    }

    .btn-ghost {
      padding: 0.58rem 1.05rem;
      border-radius: 9px;
      border: 1px solid rgba(255, 255, 255, 0.2);
      background: rgba(255, 255, 255, 0.06);
      color: #f1f5f9;
      font-weight: 700;
      font-size: 0.85rem;
      cursor: pointer;

      &:hover { background: rgba(255, 255, 255, 0.12); }
    }

    .lecture-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 1rem;
      flex-wrap: wrap;
      padding: 0.85rem 1.1rem;
      background: var(--bg-surface);
      border: 1px solid var(--border-subtle);
      border-radius: 13px;
    }

    .lecture-kicker {
      display: flex;
      align-items: center;
      gap: 0.45rem;
      font-size: 0.76rem;
      color: var(--text-muted);
      margin-bottom: 0.2rem;
      flex-wrap: wrap;
    }

    .eta-chip {
      color: var(--accent-cyan);
      font-weight: 700;
    }

    .lecture-heading {
      margin: 0;
      font-size: 1.25rem;
      font-weight: 800;
    }

    .lecture-controls {
      display: flex;
      align-items: center;
      gap: 0.5rem;
      flex-wrap: wrap;
    }

    .ctrl-btn {
      padding: 0.52rem 0.9rem;
      border-radius: 9px;
      border: 1px solid var(--border-subtle);
      background: var(--bg-elevated);
      font-size: 0.85rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s;

      &:hover:not(:disabled) {
        background: var(--bg-hover);
        border-color: var(--border-strong);
      }

      &:disabled {
        opacity: 0.45;
        cursor: not-allowed;
      }
    }

    .bookmarked {
      color: var(--warning);
      border-color: rgba(245, 158, 11, 0.45);
    }

    .completed {
      background: rgba(16, 185, 129, 0.15);
      border-color: rgba(16, 185, 129, 0.5);
      color: var(--success);
    }

    .nav-group { display: flex; gap: 0.3rem; }

    /* 3-Step Mastery Flow Bar */
    .mastery-steps {
      display: inline-flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 0.32rem;
      margin-top: 0.38rem;
    }

    .step-chip {
      display: inline-flex;
      align-items: center;
      gap: 0.28rem;
      padding: 0.2rem 0.58rem;
      border-radius: 999px;
      border: 1px solid var(--border);
      background: var(--bg-elevated);
      color: var(--text-muted);
      font-size: 0.72rem;
      font-weight: 700;
      cursor: pointer;
      transition: all 0.15s ease;

      &:hover {
        border-color: var(--accent-indigo);
        color: var(--text-primary);
      }

      &.done {
        background: rgba(16, 185, 129, 0.16);
        border-color: rgba(16, 185, 129, 0.55);
        color: var(--success);
      }
    }

    .step-arrow {
      font-size: 0.72rem;
      color: var(--text-muted);
      opacity: 0.55;
    }

    /* Floating Interactive CC Overlay */
    .cc-overlay {
      position: absolute;
      left: 50%;
      bottom: 24px;
      transform: translateX(-50%);
      z-index: 6;
      max-width: min(86%, 820px);
      padding: 0.45rem 0.9rem;
      border-radius: 12px;
      background: rgba(10, 15, 28, 0.82);
      border: 1px solid rgba(148, 163, 184, 0.24);
      backdrop-filter: blur(8px);
      text-align: center;
      transition: bottom 0.2s ease;
      pointer-events: auto;

      &.lifted {
        bottom: 92px;
      }
    }

    .cc-line {
      display: flex;
      flex-wrap: wrap;
      justify-content: center;
      gap: 0.22rem 0.3rem;
      line-height: 1.5;
    }

    .cc-word {
      background: transparent;
      border: none;
      padding: 0.05rem 0.2rem;
      border-radius: 5px;
      color: #f8fafc;
      font-size: clamp(0.96rem, 1.45vw, 1.25rem);
      font-weight: 600;
      font-family: 'Inter', system-ui, sans-serif;
      cursor: pointer;
      transition: background 0.12s ease, color 0.12s ease, transform 0.12s ease;

      &:hover {
        background: rgba(99, 102, 241, 0.45);
        color: #fff;
        transform: translateY(-1px);
      }

      &.saved {
        background: rgba(16, 185, 129, 0.28);
        color: #6ee7b7;
        box-shadow: inset 0 -2px 0 rgba(16, 185, 129, 0.85);
      }
    }

    .shadow-banner {
      position: absolute;
      top: 56px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 7;
      display: inline-flex;
      align-items: center;
      gap: 0.5rem;
      padding: 0.45rem 0.95rem;
      border-radius: 999px;
      background: rgba(16, 185, 129, 0.92);
      color: #052e16;
      font-size: 0.82rem;
      font-weight: 800;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      cursor: pointer;
    }

    .shadow-hint {
      font-weight: 600;
      opacity: 0.82;
      font-size: 0.74rem;
    }

    .video-el.audio-mode {
      opacity: 0;
      pointer-events: none;
    }

    .audio-studio-backdrop {
      position: absolute;
      inset: 0;
      z-index: 2;
      background:
        radial-gradient(circle at 30% 35%, rgba(99, 102, 241, 0.28), transparent 55%),
        radial-gradient(circle at 75% 65%, rgba(34, 211, 238, 0.22), transparent 55%),
        linear-gradient(135deg, #0b1120 0%, #111827 100%);
      display: flex;
      flex-direction: column;
      align-items: center;
      justify-content: center;
      gap: 0.9rem;
      padding: 2rem 2rem 5.5rem;
      text-align: center;
      cursor: pointer;
    }

    .audio-orb {
      width: 92px;
      height: 92px;
      border-radius: 50%;
      background: linear-gradient(135deg, rgba(99, 102, 241, 0.35), rgba(34, 211, 238, 0.35));
      border: 2px solid rgba(34, 211, 238, 0.55);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 2.3rem;
      box-shadow: 0 0 36px rgba(99, 102, 241, 0.35);
      transition: transform 0.25s ease;

      &.playing {
        animation: audioPulse 1.8s ease-in-out infinite;
      }
    }

    @keyframes audioPulse {
      0%, 100% { transform: scale(1); box-shadow: 0 0 28px rgba(34, 211, 238, 0.35); }
      50% { transform: scale(1.06); box-shadow: 0 0 52px rgba(99, 102, 241, 0.65); }
    }

    .audio-meta {
      max-width: 640px;
      .audio-kicker {
        font-size: 0.72rem;
        font-weight: 800;
        text-transform: uppercase;
        letter-spacing: 0.08em;
        color: var(--accent-cyan);
      }
      h2 { margin: 0.25rem 0 0.35rem; font-size: 1.25rem; color: #f8fafc; }
      p { margin: 0; font-size: 0.78rem; color: #94a3b8; }
    }
  `],
})
export class VideoPlayerComponent implements AfterViewInit, OnDestroy {
  readonly state = inject(CourseStateService);
  private readonly sanitizer = inject(DomSanitizer);
  private readonly transcriptService = inject(TranscriptService);
  private readonly vocabService = inject(VocabularyService);

  readonly safePdfUrl = computed<SafeResourceUrl | null>(() => {
    const url = this.state.activePdfUrl();
    return url ? this.sanitizer.bypassSecurityTrustResourceUrl(url) : null;
  });

  async openPdfExternal(_relPath: string): Promise<void> {
    this.state.showToast('External file launcher is disabled in English Studio');
  }

  @Output() pinTimestamp = new EventEmitter<number>();
  @Output() snapFrame = new EventEmitter<{ dataUrl: string; timeLabel: string }>();
  @Output() connectFolder = new EventEmitter<void>();

  @ViewChild('videoEl') videoEl?: ElementRef<HTMLVideoElement>;
  @ViewChild('stageEl') stageEl?: ElementRef<HTMLDivElement>;
  @ViewChild('timelineEl') timelineEl?: ElementRef<HTMLDivElement>;
  @ViewChild('playerSentinel') playerSentinel?: ElementRef<HTMLDivElement>;

  readonly speeds = [0.5, 0.75, 0.85, 1, 1.15, 1.25, 1.5, 1.75, 2];
  readonly isFloating = signal(false);
  readonly cinemaMode = signal(false);
  readonly isPaused = signal(true);
  readonly isMuted = signal(false);
  readonly isFullscreen = signal(false);
  readonly volume = signal(1);
  readonly currentTime = signal(0);
  readonly duration = signal(0);
  readonly bufferedPercent = signal(0);
  readonly hoverPercent = signal<number | null>(null);
  readonly controlsVisible = signal(true);
  readonly speedMenuOpen = signal(false);
  readonly loopA = signal<number | null>(null);
  readonly loopB = signal<number | null>(null);
  readonly seekFeedback = signal<{ dir: 'back' | 'fwd'; label: string } | null>(null);

  // Listening & Shadowing Controls
  readonly ccEnabled = signal<boolean>(true);
  readonly autoPauseEnabled = signal<boolean>(false);
  readonly shadowingCountdown = signal<number>(0);

  readonly activeCue = computed<TranscriptCue | null>(() => {
    const lec = this.state.activeLecture();
    if (!lec) return null;
    const cues = this.transcriptService.getForLecture(lec.id);
    if (!cues.length || cues[0].isSynthetic) return null;
    const t = this.currentTime();
    return cues.find((c) => t >= c.start && t <= c.end) ?? null;
  });

  readonly activeCueWords = computed<string[]>(() => {
    const cue = this.activeCue();
    if (!cue) return [];
    return cue.text.split(/\s+/).filter(Boolean);
  });

  readonly playedPercent = computed(() => {
    const d = this.duration();
    return d > 0 ? Math.min(100, (this.currentTime() / d) * 100) : 0;
  });

  private observer?: IntersectionObserver;
  private hideControlsTimer?: ReturnType<typeof setTimeout>;
  private seekBadgeTimer?: ReturnType<typeof setTimeout>;
  private shadowResumeTimer?: ReturnType<typeof setInterval>;
  private lastAutoPausedCueId: number | null = null;
  private lastSavedSecond = -1;
  private scrubbing = false;
  private appliedSeekNonce = 0;

  constructor() {
    effect(() => {
      const req = this.state.seekRequest();
      if (!req) return;
      const navigating = this.state.navigatingLecture();
      const vid = this.videoEl?.nativeElement;
      // Only seek when the CURRENT (already loaded) video belongs to the requested lecture.
      // Cross-lecture seeks are applied in onVideoLoaded() once the new video's metadata is ready.
      if (
        vid &&
        !navigating &&
        req.nonce !== this.appliedSeekNonce &&
        this.state.activeLecture()?.id === req.lectureId &&
        vid.readyState >= 1 &&
        vid.src === this.state.activeVideoUrl()
      ) {
        this.appliedSeekNonce = req.nonce;
        vid.currentTime = req.seconds;
        this.currentTime.set(req.seconds);
        vid.play().catch(() => {});
      }
    });

    effect(() => {
      const speed = this.state.playbackSpeed();
      if (this.videoEl?.nativeElement) {
        this.videoEl.nativeElement.playbackRate = speed;
      }
    });

    // Immediately stop & silence any active video the instant lecture navigation starts
    effect(() => {
      if (this.state.navigatingLecture()) {
        this.stopAllVideos();
      }
    });
  }

  onVideoPlay(event: Event): void {
    this.isPaused.set(false);
    const current = event.target as HTMLVideoElement | null;
    // Guarantee strictly ONE video can ever play at a time across the entire DOM
    document.querySelectorAll('video').forEach((v) => {
      if (v !== current && !v.paused) {
        v.pause();
      }
    });
  }

  private stopAllVideos(unload = false): void {
    document.querySelectorAll('video').forEach((v) => {
      try {
        v.pause();
        if (unload) {
          v.removeAttribute('src');
          v.load();
        }
      } catch {
        // ignore
      }
    });
    this.isPaused.set(true);
  }

  ngAfterViewInit(): void {
    // Auto-floating on scroll intentionally disabled to prevent scroll jumps;
    // users can still trigger native OS Picture-in-Picture via the PiP (⧉) button anytime.
  }

  ngOnDestroy(): void {
    this.persistCurrentPosition();
    this.stopAllVideos(true);
    this.observer?.disconnect();
    if (this.hideControlsTimer) clearTimeout(this.hideControlsTimer);
  }

  onStageMouseMove(): void {
    this.controlsVisible.set(true);
    if (this.hideControlsTimer) clearTimeout(this.hideControlsTimer);
    this.hideControlsTimer = setTimeout(() => {
      if (!this.isPaused() && !this.speedMenuOpen() && !this.scrubbing) {
        this.controlsVisible.set(false);
      }
    }, 2400);
  }

  onStageMouseLeave(): void {
    if (!this.isPaused() && !this.speedMenuOpen() && !this.scrubbing) {
      this.controlsVisible.set(false);
    }
  }

  togglePlay(): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    this.speedMenuOpen.set(false);
    if (vid.paused) vid.play().catch(() => {});
    else vid.pause();
    this.onStageMouseMove();
  }

  skip(deltaSec: number): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    const next = Math.max(0, Math.min(vid.duration || 0, vid.currentTime + deltaSec));
    vid.currentTime = next;
    this.currentTime.set(next);
    this.showSeekFeedback(deltaSec < 0 ? 'back' : 'fwd', `${deltaSec > 0 ? '+' : ''}${deltaSec}s`);
  }

  private showSeekFeedback(dir: 'back' | 'fwd', label: string): void {
    this.seekFeedback.set({ dir, label });
    if (this.seekBadgeTimer) clearTimeout(this.seekBadgeTimer);
    this.seekBadgeTimer = setTimeout(() => this.seekFeedback.set(null), 560);
  }

  toggleMute(): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    vid.muted = !vid.muted;
    this.isMuted.set(vid.muted);
  }

  setVolume(val: number): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    vid.volume = val;
    vid.muted = val === 0;
    this.volume.set(val);
    this.isMuted.set(vid.muted);
  }

  onVolumeSync(): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    this.volume.set(vid.volume);
    this.isMuted.set(vid.muted);
  }

  pickSpeed(s: number): void {
    this.state.playbackSpeed.set(s);
    this.speedMenuOpen.set(false);
    this.state.showToast(`Speed: ${s}x`);
  }

  async togglePiP(): Promise<void> {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    try {
      if (document.pictureInPictureElement) {
        await document.exitPictureInPicture();
      } else if (vid.requestPictureInPicture) {
        await vid.requestPictureInPicture();
      }
    } catch {
      this.state.showToast('Picture-in-Picture unavailable');
    }
  }

  toggleFullscreen(): void {
    const stage = this.stageEl?.nativeElement;
    if (!stage) return;
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {});
    } else {
      stage.requestFullscreen().catch(() => {});
    }
  }

  @HostListener('document:fullscreenchange')
  onFullscreenChange(): void {
    this.isFullscreen.set(!!document.fullscreenElement);
  }

  onTimelinePointerDown(event: PointerEvent): void {
    this.scrubbing = true;
    this.seekFromPointer(event);
  }

  onTimelineHover(event: PointerEvent): void {
    const el = this.timelineEl?.nativeElement;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pct = Math.max(0, Math.min(100, ((event.clientX - rect.left) / rect.width) * 100));
    this.hoverPercent.set(pct);
    if (this.scrubbing) {
      this.seekFromPointer(event);
    }
  }

  @HostListener('window:pointerup')
  onWindowPointerUp(): void {
    this.scrubbing = false;
  }

  private seekFromPointer(event: PointerEvent): void {
    const el = this.timelineEl?.nativeElement;
    const vid = this.videoEl?.nativeElement;
    if (!el || !vid || !vid.duration) return;
    const rect = el.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    vid.currentTime = ratio * vid.duration;
    this.currentTime.set(vid.currentTime);
  }

  onVideoLoaded(): void {
    this.loopA.set(null);
    this.loopB.set(null);
    const vid = this.videoEl?.nativeElement;
    const lec = this.state.activeLecture();
    if (!vid || !lec) return;
    vid.playbackRate = this.state.playbackSpeed();
    this.duration.set(vid.duration || 0);
    if (vid.duration && vid.duration > 0) {
      this.state.updateLectureDuration(lec.id, vid.duration);
    }
    this.lastAutoPausedCueId = null;
    this.clearShadowPauseTimer();
    this.isPaused.set(vid.paused);

    // Pending cross-lecture seek (from search result / timestamp chip in another lecture)
    const req = this.state.seekRequest();
    if (req && req.lectureId === lec.id && req.nonce !== this.appliedSeekNonce) {
      this.appliedSeekNonce = req.nonce;
      vid.currentTime = req.seconds;
      this.currentTime.set(req.seconds);
      vid.play().catch(() => {});
      return;
    }

    const saved = this.state.getProgress(lec.id).lastTimeSeconds;
    if (saved >= 1 && (!vid.duration || saved < vid.duration - 2)) {
      vid.currentTime = saved;
      this.currentTime.set(saved);
      this.state.showToast(`Resumed at ${this.formatTime(saved)}`);
    } else {
      this.currentTime.set(0);
    }
  }

  onBufferProgress(): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid || !vid.duration || vid.buffered.length === 0) return;
    const end = vid.buffered.end(vid.buffered.length - 1);
    this.bufferedPercent.set(Math.min(100, (end / vid.duration) * 100));
  }

  onTimeUpdate(): void {
    const vid = this.videoEl?.nativeElement;
    const lec = this.state.activeLecture();
    if (!vid || !lec) return;

    this.currentTime.set(vid.currentTime);
    if (vid.duration) this.duration.set(vid.duration);

    const a = this.loopA();
    const b = this.loopB();
    if (a !== null && b !== null && vid.currentTime >= b) {
      vid.currentTime = a;
    }

    // Auto-Pause After Current Sentence (Shadowing Mode)
    if (this.autoPauseEnabled() && !vid.paused) {
      const cue = this.activeCue();
      if (cue && cue.id !== this.lastAutoPausedCueId && vid.currentTime >= cue.end - 0.12) {
        this.lastAutoPausedCueId = cue.id;
        this.triggerShadowPause(vid);
      }
    }

    const sec = Math.floor(vid.currentTime);
    if (sec !== this.lastSavedSecond) {
      this.lastSavedSecond = sec;
      this.state.savePlaybackTime(lec.id, sec);
      if (!vid.paused) {
        this.state.addListeningSeconds(1);
      }
      if (sec > 0 && sec % 30 === 0) {
        this.state.recordStudyActivity();
      }
    }
  }

  persistCurrentPosition(): void {
    const vid = this.videoEl?.nativeElement;
    const lec = this.state.activeLecture();
    if (!vid || !lec || Number.isNaN(vid.currentTime)) return;
    const sec = Math.floor(vid.currentTime);
    if (sec >= 0) {
      this.lastSavedSecond = sec;
      this.state.savePlaybackTime(lec.id, sec);
    }
  }

  onVideoEnded(): void {
    const lec = this.state.activeLecture();
    if (!lec) return;
    this.isPaused.set(true);
    this.state.markCompleted(lec.id, true);
    if (this.state.autoPlayNext() && this.state.nextLecture()) {
      this.state.selectLecture(this.state.nextLecture()!.id);
    }
  }

  async onResumeSavedFolder(): Promise<void> {
    const ok = await this.state.resumeSavedVideosFolder();
    if (!ok) this.connectFolder.emit();
  }

  captureFrame(): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid || vid.videoWidth === 0) {
      this.state.showToast('Play or load a video frame first to snap a screenshot');
      return;
    }
    try {
      const maxW = 960;
      const scale = Math.min(1, maxW / vid.videoWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(vid.videoWidth * scale);
      canvas.height = Math.round(vid.videoHeight * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(vid, 0, 0, canvas.width, canvas.height);
      const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
      this.snapFrame.emit({ dataUrl, timeLabel: this.formatTime(vid.currentTime) });
      this.state.showToast(`📸 Snapped frame at ${this.formatTime(vid.currentTime)} into notes!`);
    } catch (err) {
      this.state.showToast(`Screenshot failed: ${(err as Error).message}`);
    }
  }

  cycleABLoop(): void {
    const vid = this.videoEl?.nativeElement;
    if (!vid) return;
    const a = this.loopA();
    const b = this.loopB();
    if (a === null) {
      this.loopA.set(vid.currentTime);
      this.state.showToast(`Loop start A set at ${this.formatTime(vid.currentTime)}`);
    } else if (b === null) {
      const end = vid.currentTime > a + 0.5 ? vid.currentTime : a + 5;
      this.loopB.set(end);
      vid.currentTime = a;
      this.state.showToast(`Looping ${this.formatTime(a)} → ${this.formatTime(end)}`);
    } else {
      this.loopA.set(null);
      this.loopB.set(null);
      this.state.showToast('A-B Loop cleared');
    }
  }

  toggleCC(): void {
    const next = !this.ccEnabled();
    this.ccEnabled.set(next);
    this.state.showToast(next ? 'CC Subtitles ON (click any word to save)' : 'CC Subtitles OFF (Blind Listening Mode)');
  }

  toggleAutoPause(): void {
    const next = !this.autoPauseEnabled();
    this.autoPauseEnabled.set(next);
    if (!next) {
      this.clearShadowPauseTimer();
    }
    this.state.showToast(next ? '🗣️ Auto-Pause ON — pauses after each sentence for shadowing' : 'Auto-Pause OFF');
  }

  repeatCurrentSentence(): void {
    const vid = this.videoEl?.nativeElement;
    const lec = this.state.activeLecture();
    if (!vid || !lec) return;

    this.clearShadowPauseTimer();
    const cues = this.transcriptService.getForLecture(lec.id);
    const t = vid.currentTime;
    const currentOrPrev =
      cues.find((c) => t >= c.start && t <= c.end) ??
      [...cues].reverse().find((c) => c.start <= t);

    if (currentOrPrev && cues.length > 0 && currentOrPrev.end - currentOrPrev.start < 30) {
      this.lastAutoPausedCueId = null;
      vid.currentTime = Math.max(0, currentOrPrev.start - 0.05);
      this.currentTime.set(vid.currentTime);
      vid.play().catch(() => {});
      this.showSeekBadge('back', '↺ Repeat Sentence');
    } else {
      // Fallback when video has no synced timestamps yet
      vid.currentTime = Math.max(0, t - 4);
      this.currentTime.set(vid.currentTime);
      vid.play().catch(() => {});
      this.showSeekBadge('back', '↺ -4s');
    }
  }

  isWordSaved(word: string): boolean {
    return this.vocabService.hasTerm(word);
  }

  onClickSubtitleWord(word: string, cue: TranscriptCue): void {
    const lec = this.state.activeLecture();
    if (!lec) return;
    const vid = this.videoEl?.nativeElement;
    if (vid && !vid.paused) {
      vid.pause();
    }

    const res = this.vocabService.quickSave({
      term: word,
      contextSentence: cue.text,
      lectureId: lec.id,
      lectureTitle: lec.title,
      playlistTitle: lec.moduleTitle || 'English',
      timestampSeconds: cue.start,
    });

    if (res.added) {
      this.state.showToast(`✨ Saved "${res.item.term}" to Vocabulary Vault!`);
    } else {
      this.state.showToast(`✓ "${res.item.term}" is already in your Vocabulary Vault`);
    }
  }

  private triggerShadowPause(vid: HTMLVideoElement): void {
    this.clearShadowPauseTimer();
    vid.pause();
    let remaining = 2.5;
    this.shadowingCountdown.set(remaining);
    this.shadowResumeTimer = setInterval(() => {
      remaining = Math.max(0, Math.round((remaining - 0.1) * 10) / 10);
      this.shadowingCountdown.set(remaining);
      if (remaining <= 0) {
        this.resumeFromShadowPause();
      }
    }, 100);
  }

  resumeFromShadowPause(): void {
    this.clearShadowPauseTimer();
    const vid = this.videoEl?.nativeElement;
    if (vid && vid.paused) {
      vid.play().catch(() => {});
    }
  }

  private clearShadowPauseTimer(): void {
    if (this.shadowResumeTimer) {
      clearInterval(this.shadowResumeTimer);
      this.shadowResumeTimer = undefined;
    }
    this.shadowingCountdown.set(0);
  }

  private showSeekBadge(dir: 'back' | 'fwd', label: string): void {
    this.seekFeedback.set({ dir, label });
    if (this.seekBadgeTimer) clearTimeout(this.seekBadgeTimer);
    this.seekBadgeTimer = setTimeout(() => this.seekFeedback.set(null), 650);
  }

  scrollBackToVideo(): void {
    this.playerSentinel?.nativeElement.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  formatTime(totalSeconds: number): string {
    const s = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
  }

  @HostListener('window:beforeunload')
  onBeforeUnload(): void {
    this.persistCurrentPosition();
  }

  @HostListener('window:keydown', ['$event'])
  onKeyDown(event: KeyboardEvent): void {
    const target = event.target as HTMLElement | null;
    const isTyping =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable);
    if (isTyping) return;

    if (event.shiftKey && event.key.toLowerCase() === 'n') {
      event.preventDefault();
      if (this.state.nextLecture()) this.state.selectLecture(this.state.nextLecture()!.id);
      return;
    }
    if (event.shiftKey && event.key.toLowerCase() === 'p') {
      event.preventDefault();
      if (this.state.prevLecture()) this.state.selectLecture(this.state.prevLecture()!.id);
      return;
    }
    if (event.key === ']') {
      event.preventDefault();
      const next = Math.min(2.5, Math.round((this.state.playbackSpeed() + 0.25) * 100) / 100);
      this.pickSpeed(next);
      return;
    }
    if (event.key === '[') {
      event.preventDefault();
      const next = Math.max(0.5, Math.round((this.state.playbackSpeed() - 0.25) * 100) / 100);
      this.pickSpeed(next);
      return;
    }

    if (!this.videoEl?.nativeElement) return;

    if (event.code === 'Space' || event.key.toLowerCase() === 'k') {
      event.preventDefault();
      if (this.shadowingCountdown() > 0) {
        this.resumeFromShadowPause();
      } else {
        this.togglePlay();
      }
    } else if (event.key.toLowerCase() === 'c') {
      event.preventDefault();
      this.toggleCC();
    } else if (event.key.toLowerCase() === 'r') {
      event.preventDefault();
      this.repeatCurrentSentence();
    } else if (event.key.toLowerCase() === 'a') {
      event.preventDefault();
      this.toggleAutoPause();
    } else if (event.code === 'ArrowRight') {
      this.skip(5);
    } else if (event.code === 'ArrowLeft') {
      this.skip(-5);
    } else if (event.key.toLowerCase() === 'l') {
      this.skip(10);
    } else if (event.key.toLowerCase() === 'j') {
      this.skip(-10);
    } else if (event.key.toLowerCase() === 'm') {
      this.toggleMute();
    } else if (event.key.toLowerCase() === 'f') {
      this.toggleFullscreen();
    }
  }
}
