import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  AppTheme,
  CourseData,
  CourseGroupSummary,
  GlobalSearchResult,
  Lecture,
  LectureProgress,
  NotePage,
  SidebarFilter,
  WorkspaceBackup,
} from '../models/course.model';
import { FolderHandleService } from './folder-handle.service';
import { TranscriptService } from './transcript.service';
import { fireModuleConfetti } from '../utils/confetti.util';

const KEYS = {
  PROGRESS: 'english_studio_progress_v1',
  NOTES: 'english_studio_notes_v1',
  ACTIVE_LECTURE: 'english_studio_active_lecture_v1',
  THEME: 'english_studio_theme_v1',
  SPEED: 'english_studio_speed_v1',
  AUTOPLAY: 'english_studio_autoplay_v1',
  STREAK: 'english_studio_streak_v1',
  LESSON_CONTENT: 'english_studio_lesson_content_v1',
};

interface StreakState {
  days: number;
  lastDate: string; // YYYY-MM-DD
}

export interface ListeningStats {
  totalSeconds: number;
  todayDate: string; // YYYY-MM-DD
  todaySeconds: number;
  dailyListeningGoalMin: number;
  dailyWordsGoal: number;
}

@Injectable({ providedIn: 'root' })
export class CourseStateService {
  private readonly folderHandles = inject(FolderHandleService);
  private readonly transcriptService = inject(TranscriptService);

  readonly courseData = signal<CourseData | null>(null);
  readonly loading = signal<boolean>(true);
  readonly error = signal<string | null>(null);

  readonly activeView = signal<'home' | 'singles' | 'player' | 'vocab' | 'settings'>('home');
  readonly streak = signal<StreakState>(this.loadJson(KEYS.STREAK, { days: 0, lastDate: '' }));
  readonly listeningStats = signal<ListeningStats>({
    totalSeconds: 0,
    todayDate: new Date().toISOString().slice(0, 10),
    todaySeconds: 0,
    dailyListeningGoalMin: 30,
    dailyWordsGoal: 10,
  });

  readonly todayListeningMinutes = computed<number>(() => {
    const s = this.listeningStats();
    const today = new Date().toISOString().slice(0, 10);
    return s.todayDate === today ? Math.floor(s.todaySeconds / 60) : 0;
  });

  readonly totalListeningLabel = computed<string>(() => {
    const total = this.listeningStats().totalSeconds;
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    return h > 0 ? `${h}h ${m}m` : `${m}m`;
  });

  readonly progressMap = signal<Record<string, LectureProgress>>({});
  readonly notes = signal<NotePage[]>([]);
  readonly lessonContentMap = signal<Record<string, string>>({});
  readonly activeLectureId = signal<string | null>(null);
  readonly theme = signal<AppTheme>('dark');
  readonly playbackSpeed = signal<number>(1);
  readonly autoPlayNext = signal<boolean>(true);
  private storageReady = false;

  readonly focusMode = signal<boolean>(false);
  readonly selectedCourseId = signal<string>('all');
  readonly selectedSinglesCategory = signal<string | null>(null);
  readonly sidebarSearch = signal<string>('');
  readonly sidebarFilter = signal<SidebarFilter>('all');
  readonly globalSearchOpen = signal<boolean>(false);
  readonly navigatingLecture = signal<boolean>(false);
  private navTimer: ReturnType<typeof setTimeout> | null = null;

  // Playback bridge between VideoPlayer and NotionNotes
  readonly currentVideoTime = signal<number>(0);
  readonly seekRequest = signal<{ lectureId: string; seconds: number; nonce: number } | null>(null);
  readonly activeNotePageRequest = signal<{ pageId: string; nonce: number } | null>(null);

  // Connected local video files (zero-copy via File System Access API / webkitdirectory / WPF Virtual Host)
  readonly connectedFiles = signal<Map<string, File>>(new Map());
  readonly desktopVideoUrls = signal<Map<string, string>>(new Map());
  readonly desktopCourseBaseUrl = signal<string | null>(null);
  readonly workspaceRoot = signal<string>('');
  readonly connectedFolderName = signal<string | null>(null);
  readonly savedVideosFolderName = signal<string | null>(null);
  readonly notesSyncFolderName = signal<string | null>(null);
  private notesSyncHandle: FileSystemDirectoryHandle | null = null;
  private activeObjectUrl: string | null = null;

  readonly courses = computed<CourseGroupSummary[]>(() => {
    const data = this.courseData();
    if (!data) return [];
    const progress = this.progressMap();
    const map = new Map<string, CourseGroupSummary>();
    for (const mod of data.modules) {
      const cId = mod.courseId || mod.id;
      const cTitle = mod.courseTitle || mod.title;
      const completed = mod.lectures.filter((l) => progress[l.id]?.completed).length;
      const existing = map.get(cId);
      if (existing) {
        existing.playlistCount += 1;
        existing.lessonCount += mod.lectures.length;
        existing.completedCount += completed;
      } else {
        map.set(cId, {
          id: cId,
          title: cTitle,
          playlistCount: 1,
          lessonCount: mod.lectures.length,
          completedCount: completed,
        });
      }
    }
    return Array.from(map.values());
  });

  readonly allLectures = computed<Lecture[]>(() => {
    const data = this.courseData();
    if (!data) return [];
    const list: Lecture[] = [];
    for (const mod of data.modules) {
      for (const lec of mod.lectures) {
        list.push({ ...lec, moduleId: mod.id, moduleTitle: mod.title });
      }
    }
    return list;
  });

  readonly activeLecture = computed<Lecture | null>(() => {
    const id = this.activeLectureId();
    const list = this.allLectures();
    if (!list.length || !id) return null;
    return list.find((l) => l.id === id) ?? null;
  });

  readonly activeLectureIndex = computed<number>(() => {
    const active = this.activeLecture();
    if (!active) return -1;
    return this.allLectures().findIndex((l) => l.id === active.id);
  });

  readonly prevLecture = computed<Lecture | null>(() => {
    const idx = this.activeLectureIndex();
    const list = this.allLectures();
    return idx > 0 ? list[idx - 1] : null;
  });

  readonly nextLecture = computed<Lecture | null>(() => {
    const idx = this.activeLectureIndex();
    const list = this.allLectures();
    return idx >= 0 && idx < list.length - 1 ? list[idx + 1] : null;
  });

  readonly completedCount = computed<number>(() => {
    const map = this.progressMap();
    return this.allLectures().filter((l) => map[l.id]?.completed).length;
  });

  readonly completionPercent = computed<number>(() => {
    const total = this.allLectures().length;
    if (!total) return 0;
    return Math.round((this.completedCount() / total) * 100);
  });

  readonly remainingCourseEta = computed<string>(() => {
    const map = this.progressMap();
    const speed = Math.max(0.5, this.playbackSpeed());
    const remSec = this.allLectures()
      .filter((l) => !map[l.id]?.completed)
      .reduce((sum, l) => sum + (l.durationSeconds || 0), 0);
    return this.formatHoursMinutes(remSec / speed);
  });

  readonly remainingModuleEta = computed<string>(() => {
    const active = this.activeLecture();
    const data = this.courseData();
    if (!active || !data) return '';
    const mod = data.modules.find((m) => m.id === active.moduleId);
    if (!mod) return '';
    const map = this.progressMap();
    const speed = Math.max(0.5, this.playbackSpeed());
    const remSec = mod.lectures
      .filter((l) => !map[l.id]?.completed)
      .reduce((sum, l) => sum + (l.durationSeconds || 0), 0);
    return this.formatHoursMinutes(remSec / speed);
  });

  readonly activeNotes = computed<NotePage[]>(() =>
    this.notes().filter((p) => !p.deletedAt)
  );

  readonly trashedNotes = computed<NotePage[]>(() =>
    this.notes()
      .filter((p) => !!p.deletedAt)
      .sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0))
  );

  readonly notedLectureIds = computed<Set<string>>(() => {
    const set = new Set<string>();
    for (const page of this.activeNotes()) {
      if (page.plainText.trim().length > 0 || page.title.trim() !== 'Page 1') {
        set.add(page.lectureId);
      }
    }
    return set;
  });

  readonly activePdfUrl = computed<string | null>(() => {
    const lec = this.activeLecture();
    const base = this.desktopCourseBaseUrl();
    if (!lec?.embeddedPdfPath || !base) return null;
    return `${base}${encodeURIComponent(lec.embeddedPdfPath)}`;
  });

  readonly activeVideoUrl = computed<string | null>(() => {
    const lec = this.activeLecture();
    const desktopUrls = this.desktopVideoUrls();
    const files = this.connectedFiles();
    if (this.activeObjectUrl) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (!lec || (lec.type !== 'video' && lec.type !== 'audio')) return null;

    // 1. Native WPF WebView2 virtual host URL (prefer exact module/file relative path!)
    const desktopUrl =
      (lec.expectedRelativePath ? desktopUrls.get(lec.expectedRelativePath.toLowerCase()) : undefined) ||
      desktopUrls.get(lec.id) ||
      (lec.expectedFilename ? desktopUrls.get(lec.expectedFilename.toLowerCase()) : undefined);
    if (desktopUrl) return desktopUrl;

    // 2. Browser File System Access API fallback
    const matchedFile =
      (lec.expectedRelativePath ? files.get(lec.expectedRelativePath.toLowerCase()) : undefined) ||
      files.get(lec.id) ||
      (lec.expectedFilename ? files.get(lec.expectedFilename.toLowerCase()) : undefined);
    if (!matchedFile) return null;

    this.activeObjectUrl = URL.createObjectURL(matchedFile);
    return this.activeObjectUrl;
  });

  readonly toastMessage = signal<string | null>(null);
  private toastTimer: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    // Persist changes to <CourseRoot>/UserData/ in Desktop mode (ZERO localStorage!),
    // or fallback to localStorage only when running in a plain browser.
    effect(() => {
      const progress = this.progressMap();
      const activeId = this.activeLectureId();
      const theme = this.theme();
      const speed = this.playbackSpeed();
      const autoPlay = this.autoPlayNext();
      const streak = this.streak();
      const listeningStats = this.listeningStats();
      document.documentElement.setAttribute('data-theme', theme);
      if (!this.storageReady) return;

      const host = this.getDesktopHost();
      if (host) {
        host.WriteUserData(
          'state.json',
          JSON.stringify({ progress, activeId, theme, speed, autoPlay, streak, listeningStats }, null, 2)
        ).catch(() => {});
      } else {
        localStorage.setItem(KEYS.PROGRESS, JSON.stringify(progress));
        if (activeId) localStorage.setItem(KEYS.ACTIVE_LECTURE, activeId);
        localStorage.setItem(KEYS.THEME, theme);
        localStorage.setItem(KEYS.SPEED, String(speed));
        localStorage.setItem(KEYS.AUTOPLAY, String(autoPlay));
        localStorage.setItem(KEYS.STREAK, JSON.stringify(streak));
      }
    });

    effect(() => {
      const notes = this.notes();
      if (!this.storageReady) return;
      const host = this.getDesktopHost();
      if (host) {
        host.WriteUserData('notes.json', JSON.stringify(notes, null, 2)).catch(() => {});
      } else {
        localStorage.setItem(KEYS.NOTES, JSON.stringify(notes));
      }
    });

    effect(() => {
      const lessons = this.lessonContentMap();
      if (!this.storageReady) return;
      const host = this.getDesktopHost();
      if (host) {
        host.WriteUserData('lessons.json', JSON.stringify(lessons, null, 2)).catch(() => {});
      } else {
        localStorage.setItem(KEYS.LESSON_CONTENT, JSON.stringify(lessons));
      }
    });

    this.initWorkspace();
  }

  private async initWorkspace(): Promise<void> {
    await this.checkSavedHandles();
    await this.hydrateStorage();
    await this.loadCourseData();
  }

  private async hydrateStorage(): Promise<void> {
    const host = this.getDesktopHost();
    if (host) {
      try {
        const stateRaw = await host.ReadUserData('state.json');
        if (stateRaw) {
          const s = JSON.parse(stateRaw);
          if (s.progress) this.progressMap.set(s.progress);
          if (s.activeId) this.activeLectureId.set(s.activeId);
          if (s.theme) this.theme.set(this.parseTheme(s.theme));
          if (s.speed) this.playbackSpeed.set(Number(s.speed) || 1);
          if (typeof s.autoPlay === 'boolean') this.autoPlayNext.set(s.autoPlay);
          if (s.streak) this.streak.set(s.streak);
          if (s.listeningStats) {
            this.listeningStats.set({
              totalSeconds: Number(s.listeningStats.totalSeconds) || 0,
              todayDate: s.listeningStats.todayDate || new Date().toISOString().slice(0, 10),
              todaySeconds: Number(s.listeningStats.todaySeconds) || 0,
              dailyListeningGoalMin: Number(s.listeningStats.dailyListeningGoalMin) || 30,
              dailyWordsGoal: Number(s.listeningStats.dailyWordsGoal) || 10,
            });
          }
        } else {
          // One-time migration from legacy localStorage into UserData/ folder
          const legacyProgress = this.loadJson<Record<string, LectureProgress>>(KEYS.PROGRESS, {});
          if (Object.keys(legacyProgress).length > 0) this.progressMap.set(legacyProgress);
          const legacyActive = this.loadString(KEYS.ACTIVE_LECTURE);
          if (legacyActive) this.activeLectureId.set(legacyActive);
          this.theme.set(this.parseTheme(this.loadString(KEYS.THEME)));
        }

        const notesRaw = await host.ReadUserData('notes.json');
        const base = this.desktopCourseBaseUrl();
        if (notesRaw) {
          const parsedNotes = JSON.parse(notesRaw) as NotePage[];
          // Rewrite saved image port URLs to current session's LocalMediaServer port!
          this.notes.set(this.remapNoteImageUrls(parsedNotes, base));
        } else {
          const legacyNotes = this.loadJson<NotePage[]>(KEYS.NOTES, []);
          if (legacyNotes.length > 0) this.notes.set(legacyNotes);
        }

        const lessonsRaw = await host.ReadUserData('lessons.json');
        if (lessonsRaw) {
          this.lessonContentMap.set(
            this.remapLessonImageUrls(JSON.parse(lessonsRaw) as Record<string, string>, base)
          );
        } else {
          const legacyLessons = this.loadJson<Record<string, string>>(KEYS.LESSON_CONTENT, {});
          if (Object.keys(legacyLessons).length > 0) this.lessonContentMap.set(legacyLessons);
        }

        // Clear legacy localStorage keys so nothing stays in browser storage!
        Object.values(KEYS).forEach((k) => localStorage.removeItem(k));
        localStorage.removeItem('english_studio_transcripts_v1');
      } catch {
        // fallback cleanly
      }
    } else {
      this.progressMap.set(this.loadJson(KEYS.PROGRESS, {}));
      this.notes.set(this.loadJson(KEYS.NOTES, []));
      this.lessonContentMap.set(this.loadJson(KEYS.LESSON_CONTENT, {}));
      this.activeLectureId.set(this.loadString(KEYS.ACTIVE_LECTURE));
      this.theme.set(this.parseTheme(this.loadString(KEYS.THEME)));
      this.playbackSpeed.set(Number(this.loadString(KEYS.SPEED)) || 1);
      this.autoPlayNext.set(this.loadString(KEYS.AUTOPLAY) !== 'false');
    }

    this.purgeExpiredTrash();
    this.storageReady = true;
  }

  private remapNoteImageUrls(pages: NotePage[], currentCourseBaseUrl: string | null): NotePage[] {
    if (!currentCourseBaseUrl) return pages;
    return pages.map((p) => ({
      ...p,
      contentHtml: p.contentHtml.replace(
        /http:\/\/127\.0\.0\.1:\d+\/course\?p=/g,
        currentCourseBaseUrl
      ),
    }));
  }

  private remapLessonImageUrls(
    lessons: Record<string, string>,
    currentCourseBaseUrl: string | null
  ): Record<string, string> {
    if (!currentCourseBaseUrl) return lessons;
    const out: Record<string, string> = {};
    for (const [id, html] of Object.entries(lessons)) {
      out[id] = (html || '').replace(/http:\/\/127\.0\.0\.1:\d+\/course\?p=/g, currentCourseBaseUrl);
    }
    return out;
  }

  /** True when running inside the English Maestro WPF host. */
  isDesktopHost(): boolean {
    return !!this.getDesktopHost();
  }

  /** Reads a JSON file from <CourseRoot>/UserData/ (Desktop only). */
  async readUserFile(fileName: string): Promise<string> {
    const host = this.getDesktopHost();
    if (!host) return '';
    try {
      return (await host.ReadUserData(fileName)) || '';
    } catch {
      return '';
    }
  }

  /** Writes a JSON file into <CourseRoot>/UserData/ (Desktop only). */
  writeUserFile(fileName: string, content: string): void {
    this.getDesktopHost()?.WriteUserData(fileName, content).catch(() => {});
  }

  async saveNoteImage(dataUrl: string, lectureId: string): Promise<string> {
    const host = this.getDesktopHost();
    if (host?.SaveNoteImage) {
      try {
        const savedUrl = await host.SaveNoteImage(dataUrl, lectureId);
        if (savedUrl) return savedUrl;
      } catch {
        // fall back
      }
    }
    return dataUrl;
  }

  async openUserDataFolder(): Promise<void> {
    const host = this.getDesktopHost();
    if (host?.OpenUserDataFolder) {
      await host.OpenUserDataFolder();
    }
  }

  private async checkSavedHandles(): Promise<void> {
    // Auto-reconnect saved folder natively when running inside WPF English Maestro host
    const host = this.getDesktopHost();
    if (host) {
      try {
        const json = await host.GetSavedVideosFolder();
        if (json) {
          await this.applyDesktopFolderPayload(json);
          return;
        }
      } catch {
        // ignore
      }
    }

    const vidHandle = await this.folderHandles.getHandle('videos');
    if (vidHandle) {
      this.savedVideosFolderName.set(vidHandle.name);
    }
    const syncHandle = await this.folderHandles.getHandle('notesSync');
    if (syncHandle) {
      this.notesSyncHandle = syncHandle;
      this.notesSyncFolderName.set(syncHandle.name);
    }
  }

  private getDesktopHost(): {
    ScanWorkspace(): Promise<string>;
    GetLinkedFolders(): Promise<string>;
    AddLinkedCourseFolder(): Promise<string>;
    RemoveLinkedCourseFolder(key: string): Promise<string>;
    ReadTranscriptFile(relativePath: string): Promise<string>;
    SearchAcrossTranscripts(query: string): Promise<string>;
    GetCachedTranscript(lectureId: string): Promise<string>;
    PickVideosFolder(): Promise<string>;
    GetSavedVideosFolder(): Promise<string>;
    ReadUserData(fileName: string): Promise<string>;
    WriteUserData(fileName: string, content: string): Promise<boolean>;
    SaveNoteImage(dataUrl: string, lectureId: string): Promise<string>;
    OpenUserDataFolder(): Promise<string>;
  } | null {
    return (
      (
        window as unknown as {
          chrome?: {
            webview?: {
              hostObjects?: {
                englishHost?: {
                  ScanWorkspace(): Promise<string>;
                  GetLinkedFolders(): Promise<string>;
                  AddLinkedCourseFolder(): Promise<string>;
                  RemoveLinkedCourseFolder(key: string): Promise<string>;
                  ReadTranscriptFile(relativePath: string): Promise<string>;
                  SearchAcrossTranscripts(query: string): Promise<string>;
                  GetCachedTranscript(lectureId: string): Promise<string>;
                  PickVideosFolder(): Promise<string>;
                  GetSavedVideosFolder(): Promise<string>;
                  ReadUserData(fileName: string): Promise<string>;
                  WriteUserData(fileName: string, content: string): Promise<boolean>;
                  SaveNoteImage(dataUrl: string, lectureId: string): Promise<string>;
                  OpenUserDataFolder(): Promise<string>;
                };
              };
            };
          };
        }
      ).chrome?.webview?.hostObjects?.englishHost ?? null
    );
  }

  readonly linkedFolders = signal<Array<{ key: string; name: string; path: string }>>([]);

  async refreshLinkedFolders(): Promise<void> {
    const host = this.getDesktopHost();
    if (!host?.GetLinkedFolders) return;
    try {
      const raw = await host.GetLinkedFolders();
      this.linkedFolders.set(raw ? JSON.parse(raw) : []);
    } catch {
      // ignore
    }
  }

  async addLinkedCourseFolder(): Promise<void> {
    const host = this.getDesktopHost();
    if (!host?.AddLinkedCourseFolder) {
      this.showToast('Linking external course folders works inside EnglishDesktop.');
      return;
    }
    const json = await host.AddLinkedCourseFolder();
    if (json) {
      await this.applyDesktopFolderPayload(json);
      await this.refreshLinkedFolders();
    }
  }

  async removeLinkedCourseFolder(key: string): Promise<void> {
    const host = this.getDesktopHost();
    if (!host?.RemoveLinkedCourseFolder) return;
    const json = await host.RemoveLinkedCourseFolder(key);
    if (json) {
      await this.applyDesktopFolderPayload(json);
      await this.refreshLinkedFolders();
    }
  }

  async rescanWorkspace(): Promise<void> {
    const host = this.getDesktopHost();
    if (!host) return;
    try {
      const json = await host.ScanWorkspace();
      if (json) {
        await this.applyDesktopFolderPayload(json);
      }
    } catch (err) {
      this.error.set(`Failed to scan workspace: ${String(err)}`);
    }
  }

  async loadTranscriptForLecture(lecture: Lecture): Promise<void> {
    if (this.transcriptService.hasTranscript(lecture.id)) return;
    const host = this.getDesktopHost();
    if (!host) return;
    try {
      // 1. Prefer Whisper/UserData synced .vtt
      const cached = await host.GetCachedTranscript(lecture.id);
      if (cached && cached.trim()) {
        this.transcriptService.setFromRawText(lecture.id, cached);
        return;
      }
      // 2. Auto-discovered transcript (.vtt / .srt / normalized .txt)
      if (lecture.transcriptRelativePath) {
        const raw = await host.ReadTranscriptFile(lecture.transcriptRelativePath);
        if (raw && raw.trim()) {
          this.transcriptService.setFromRawText(lecture.id, raw);
        }
      }
    } catch {
      // ignore
    }
  }

  async searchAcrossTranscripts(query: string): Promise<
    Array<{
      lectureId: string;
      lectureTitle: string;
      playlistTitle: string;
      startSeconds: number;
      sentence: string;
      isSynced: boolean;
    }>
  > {
    const host = this.getDesktopHost();
    if (!host || !query.trim()) return [];
    try {
      const raw = await host.SearchAcrossTranscripts(query.trim());
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private async applyDesktopFolderPayload(json: string): Promise<void> {
    const data = JSON.parse(json) as {
      workspaceName?: string;
      workspaceRoot?: string;
      mediaBaseUrl?: string;
      courseBaseUrl?: string;
      externalBaseUrls?: Record<string, string>;
      playlists?: Array<{
        id: string;
        index: number;
        title: string;
        courseId?: string;
        courseTitle?: string;
        collectionKind?: 'course' | 'audio' | 'free' | 'singles';
        folderRelativePath: string;
        lessons: Array<{
          id: string;
          globalIndex: number;
          title: string;
          mediaKind?: 'video' | 'audio';
          expectedFilename: string;
          expectedRelativePath: string;
          externalRootKey?: string | null;
          transcriptRelativePath?: string | null;
          transcriptKind?: 'synced' | 'plain' | 'none';
          playlistId: string;
          playlistTitle: string;
        }>;
      }>;
    };

    if (data.workspaceRoot) {
      this.workspaceRoot.set(data.workspaceRoot);
    }
    if (data.courseBaseUrl) {
      this.desktopCourseBaseUrl.set(data.courseBaseUrl);
    }

    const baseUrl = data.mediaBaseUrl || data.courseBaseUrl || '';
    const extUrls = data.externalBaseUrls || {};
    const urlMap = new Map<string, string>();
    const modules = (data.playlists || []).map((pl) => ({
      id: pl.id,
      index: pl.index,
      title: pl.title,
      courseId: pl.courseId || pl.id,
      courseTitle: pl.courseTitle || pl.title,
      collectionKind: pl.collectionKind || 'course',
      lectures: pl.lessons.map((l) => {
        const effectiveBase =
          l.externalRootKey && extUrls[l.externalRootKey] ? extUrls[l.externalRootKey] : baseUrl;
        const url = `${effectiveBase}${encodeURIComponent(l.expectedRelativePath)}`;
        urlMap.set(l.expectedRelativePath.toLowerCase(), url);
        urlMap.set(l.id, url);
        if (!urlMap.has(l.expectedFilename.toLowerCase())) {
          urlMap.set(l.expectedFilename.toLowerCase(), url);
        }
        return {
          id: l.id,
          globalIndex: l.globalIndex,
          title: l.title,
          duration: '',
          durationSeconds: 0,
          type: (l.mediaKind === 'audio' ? 'audio' : 'video') as 'video' | 'audio',
          expectedFilename: l.expectedFilename,
          expectedRelativePath: l.expectedRelativePath,
          transcriptRelativePath: l.transcriptRelativePath ?? null,
          transcriptKind: l.transcriptKind ?? 'none',
          moduleId: pl.id,
          moduleTitle: pl.title,
        };
      }),
    }));

    const totalVideos = modules.reduce((sum, m) => sum + m.lectures.length, 0);
    const courseData: CourseData = {
      schoolName: 'English Maestro',
      courseTitle: data.workspaceName || 'English Playlists',
      extractedAt: new Date().toISOString(),
      stats: {
        moduleCount: modules.length,
        totalLectures: totalVideos,
        totalVideos,
        totalTextLectures: 0,
        totalDurationSeconds: 0,
      },
      modules,
    };

    this.desktopVideoUrls.set(urlMap);
    this.courseData.set(courseData);
    this.connectedFolderName.set(
      `${data.workspaceName || 'Workspace'} (${modules.length} playlists · ${totalVideos} videos)`
    );

    // Ensure active lecture stays scoped to current course / Singles category (never jump to A1!)
    const all = modules.flatMap((m) => m.lectures);
    const currentId = this.activeLectureId();
    const sCat = this.selectedSinglesCategory();
    const selCourse = this.selectedCourseId();

    let chosen: Lecture | null = null;
    if (sCat) {
      const catLectures = modules
        .filter(
          (m) =>
            (m.collectionKind === 'singles' || (m.courseTitle || '').toLowerCase() === 'singles') &&
            m.title.toLowerCase() === sCat.toLowerCase()
        )
        .flatMap((m) => m.lectures);
      chosen = catLectures.find((l) => l.id === currentId) ?? catLectures[0] ?? null;
    } else if (selCourse !== 'all' && this.activeView() === 'player') {
      const courseLectures = modules
        .filter((m) => (m.courseId || m.id) === selCourse)
        .flatMap((m) => m.lectures);
      chosen = courseLectures.find((l) => l.id === currentId) ?? courseLectures[0] ?? null;
    } else {
      chosen = all.find((l) => l.id === currentId) ?? all[0] ?? null;
    }

    this.activeLectureId.set(chosen?.id ?? null);
    if (chosen) {
      void this.loadTranscriptForLecture(chosen);
    }
    this.loading.set(false);
    this.showToast(`Loaded ${modules.length} playlist(s) · ${totalVideos} lessons`);
  }

  recordStudyActivity(): void {
    const today = new Date().toISOString().slice(0, 10);
    const cur = this.streak();
    if (cur.lastDate === today) return;
    const yesterday = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    const nextDays = cur.lastDate === yesterday ? cur.days + 1 : 1;
    this.streak.set({ days: nextDays, lastDate: today });
  }

  addListeningSeconds(deltaSeconds: number): void {
    if (deltaSeconds <= 0) return;
    const today = new Date().toISOString().slice(0, 10);
    const cur = this.listeningStats();
    const todaySec = cur.todayDate === today ? cur.todaySeconds + deltaSeconds : deltaSeconds;
    this.listeningStats.set({
      ...cur,
      totalSeconds: cur.totalSeconds + deltaSeconds,
      todayDate: today,
      todaySeconds: todaySec,
    });
  }

  updateDailyGoals(listeningMin: number, wordsGoal: number): void {
    const cur = this.listeningStats();
    this.listeningStats.set({
      ...cur,
      dailyListeningGoalMin: Math.max(5, Math.min(300, Math.round(listeningMin))),
      dailyWordsGoal: Math.max(1, Math.min(100, Math.round(wordsGoal))),
    });
  }

  formatHoursMinutes(seconds: number): string {
    const s = Math.max(0, Math.round(seconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
  }

  async loadCourseData(): Promise<void> {
    // In Desktop mode, playlists are auto-discovered by HostBridge.ScanWorkspace()!
    if (this.courseData()) {
      this.loading.set(false);
      return;
    }

    const host = this.getDesktopHost();
    if (host) {
      this.loading.set(true);
      await this.rescanWorkspace();
      this.loading.set(false);
      return;
    }

    // Browser dev fallback: empty state prompting to select workspace folder
    this.courseData.set({
      schoolName: 'English Maestro',
      courseTitle: 'English Playlists',
      extractedAt: new Date().toISOString(),
      stats: {
        moduleCount: 0,
        totalLectures: 0,
        totalVideos: 0,
        totalTextLectures: 0,
        totalDurationSeconds: 0,
      },
      modules: [],
    });
    this.loading.set(false);
  }

  showToast(message: string): void {
    this.toastMessage.set(message);
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => this.toastMessage.set(null), 3000);
  }

  selectLecture(lectureId: string): void {
    this.activeView.set('player');
    if (this.activeLectureId() === lectureId) return;
    if (this.navTimer) clearTimeout(this.navTimer);
    this.navigatingLecture.set(true);

    // Smooth ~420ms browser-like navigation transition (snappy, zero freeze!)
    this.navTimer = setTimeout(() => {
      this.activeLectureId.set(lectureId);
      this.currentVideoTime.set(this.getProgress(lectureId).lastTimeSeconds || 0);
      this.navigatingLecture.set(false);
      const lec = this.allLectures().find((l) => l.id === lectureId);
      if (lec) {
        void this.loadTranscriptForLecture(lec);
      }
    }, 420);
  }

  getProgress(lectureId: string): LectureProgress {
    return (
      this.progressMap()[lectureId] ?? {
        completed: false,
        bookmarked: false,
        lastTimeSeconds: 0,
        updatedAt: 0,
        steps: { listened: false, vocabDone: false, shadowed: false },
      }
    );
  }

  toggleLessonStep(lectureId: string, step: 'listened' | 'vocabDone' | 'shadowed'): void {
    const cur = this.getProgress(lectureId);
    const curSteps = cur.steps ?? { listened: false, vocabDone: false, shadowed: false };
    const nextSteps = { ...curSteps, [step]: !curSteps[step] };
    const allDone = nextSteps.listened && nextSteps.vocabDone && nextSteps.shadowed;
    this.progressMap.set({
      ...this.progressMap(),
      [lectureId]: {
        ...cur,
        steps: nextSteps,
        completed: allDone ? true : cur.completed,
        updatedAt: Date.now(),
      },
    });
    this.recordStudyActivity();
  }

  updateLectureDuration(lectureId: string, durationSeconds: number): void {
    const secs = Math.round(durationSeconds);
    if (!secs || secs <= 0) return;
    const data = this.courseData();
    if (!data) return;

    let changed = false;
    const formatted = this.formatDurationClock(secs);
    const modules = data.modules.map((mod) => ({
      ...mod,
      lectures: mod.lectures.map((lec) => {
        if (lec.id === lectureId && Math.abs((lec.durationSeconds || 0) - secs) >= 2) {
          changed = true;
          return { ...lec, durationSeconds: secs, duration: formatted };
        }
        return lec;
      }),
    }));

    if (changed) {
      const totalDurationSeconds = modules
        .flatMap((m) => m.lectures)
        .reduce((sum, l) => sum + (l.durationSeconds || 0), 0);
      this.courseData.set({
        ...data,
        modules,
        stats: { ...data.stats, totalDurationSeconds },
      });
    }
  }

  private formatDurationClock(totalSeconds: number): string {
    const s = Math.max(0, Math.floor(totalSeconds));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const rem = s % 60;
    const pad = (n: number) => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${pad(m)}:${pad(rem)}` : `${pad(m)}:${pad(rem)}`;
  }

  toggleCompleted(lectureId: string): void {
    const current = this.getProgress(lectureId);
    this.markCompleted(lectureId, !current.completed);
  }

  markCompleted(lectureId: string, completed = true): void {
    const wasCompleted = this.getProgress(lectureId).completed;
    this.updateProgress(lectureId, { completed });
    if (completed && !wasCompleted) {
      this.recordStudyActivity();
      this.checkModuleCelebration(lectureId);
    }
  }

  private checkModuleCelebration(lectureId: string): void {
    const data = this.courseData();
    if (!data) return;
    const mod = data.modules.find((m) => m.lectures.some((l) => l.id === lectureId));
    if (!mod) return;
    const map = this.progressMap();
    const allDone = mod.lectures.every((l) => map[l.id]?.completed);
    if (allDone) {
      fireModuleConfetti();
      this.showToast(`🎉 Module completed 100%: ${mod.title}`);
    }
  }

  toggleBookmark(lectureId: string): void {
    const current = this.getProgress(lectureId);
    this.updateProgress(lectureId, { bookmarked: !current.bookmarked });
  }

  savePlaybackTime(lectureId: string, seconds: number): void {
    this.currentVideoTime.set(seconds);
    this.updateProgress(lectureId, { lastTimeSeconds: Math.floor(seconds) });
  }

  requestSeek(lectureId: string, seconds: number): void {
    if (this.activeLectureId() !== lectureId) {
      this.selectLecture(lectureId);
    }
    this.seekRequest.set({ lectureId, seconds, nonce: Date.now() });
  }

  toggleTheme(): void {
    const order: AppTheme[] = [
      'dark',
      'obsidian-gold',
      'crimson-light',
      'emerald-dark',
      'cyber-violet',
      'light',
    ];
    const idx = order.indexOf(this.theme());
    this.theme.set(order[(idx + 1) % order.length]);
  }

  setTheme(theme: AppTheme): void {
    this.theme.set(theme);
  }

  private parseTheme(raw: string | null): AppTheme {
    const valid: AppTheme[] = [
      'dark',
      'obsidian-gold',
      'crimson-light',
      'emerald-dark',
      'cyber-violet',
      'light',
    ];
    return raw && valid.includes(raw as AppTheme) ? (raw as AppTheme) : 'dark';
  }

  toggleFocusMode(): void {
    this.focusMode.set(!this.focusMode());
  }

  hasLocalVideo(lecture: Lecture): boolean {
    if (lecture.type !== 'video') return false;
    const files = this.connectedFiles();
    return (
      files.has(lecture.id) ||
      (lecture.expectedFilename ? files.has(lecture.expectedFilename.toLowerCase()) : false)
    );
  }

  connectVideoFileList(fileList: FileList | File[], folderName = 'Videos Folder'): void {
    const map = new Map<string, File>();
    let count = 0;
    for (const file of Array.from(fileList)) {
      if (!file.name.toLowerCase().endsWith('.mp4')) continue;
      count += 1;
      map.set(file.name.toLowerCase(), file);
      const idPrefix = file.name.match(/^(\d+)\s*-/);
      if (idPrefix) {
        map.set(idPrefix[1], file);
      }
    }
    this.connectedFiles.set(map);
    this.connectedFolderName.set(`${folderName} (${count} videos)`);
    this.showToast(`Connected ${count} local videos from ${folderName}`);
  }

  async pickLocalVideosFolder(): Promise<void> {
    // Use native Windows Folder Dialog when running inside WPF English Maestro host
    const host = this.getDesktopHost();
    if (host) {
      const json = await host.PickVideosFolder();
      if (json) {
        await this.applyDesktopFolderPayload(json);
      }
      return;
    }

    const win = window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
    };
    if (!win.showDirectoryPicker) {
      throw new Error('UNSUPPORTED_PICKER');
    }
    const dirHandle = await win.showDirectoryPicker({ mode: 'read' });
    await this.folderHandles.saveHandle('videos', dirHandle).catch(() => {});
    this.savedVideosFolderName.set(dirHandle.name);
    await this.loadFromDirectoryHandle(dirHandle);
  }

  async resumeSavedVideosFolder(): Promise<boolean> {
    const handle = await this.folderHandles.getHandle('videos');
    if (!handle) return false;
    const ok = await this.folderHandles.verifyPermission(handle, 'read');
    if (!ok) return false;
    await this.loadFromDirectoryHandle(handle);
    return true;
  }

  private async loadFromDirectoryHandle(dirHandle: FileSystemDirectoryHandle): Promise<void> {
    const map = new Map<string, File>();
    let videoCount = 0;
    let transcriptCount = 0;

    const scanDir = async (handleToScan: FileSystemDirectoryHandle, prefix = '') => {
      for await (const [, handle] of (handleToScan as unknown as AsyncIterable<[string, FileSystemHandle]>)) {
        const rel = prefix ? `${prefix}/${handle.name}` : handle.name;
        if (handle.kind === 'directory') {
          await scanDir(handle as FileSystemDirectoryHandle, rel);
          continue;
        }
        if (handle.kind !== 'file') continue;
        const lower = handle.name.toLowerCase();
        if (lower.endsWith('.mp4')) {
          const f = await (handle as FileSystemFileHandle).getFile();
          videoCount += 1;
          map.set(rel.toLowerCase(), f);
          if (!map.has(lower)) map.set(lower, f);
          const idPrefix = handle.name.match(/^(\d+)\s*-/);
          if (idPrefix) map.set(idPrefix[1], f);
        } else if (lower.endsWith('.vtt') || lower.endsWith('.srt')) {
          const idPrefix = handle.name.match(/^(\d+)\s*-/);
          if (idPrefix) {
            const f = await (handle as FileSystemFileHandle).getFile();
            const raw = await f.text();
            if (this.transcriptService.setFromRawText(idPrefix[1], raw) > 0) {
              transcriptCount += 1;
            }
          }
        }
      }
    };

    await scanDir(dirHandle);
    this.connectedFiles.set(map);
    this.connectedFolderName.set(`${dirHandle.name} (${videoCount} videos)`);
    this.showToast(
      transcriptCount > 0
        ? `Loaded ${videoCount} videos & ${transcriptCount} transcripts`
        : `Connected ${videoCount} local videos from ${dirHandle.name}`
    );
  }

  async connectNotesSyncFolder(): Promise<void> {
    const win = window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: string }) => Promise<FileSystemDirectoryHandle>;
    };
    if (!win.showDirectoryPicker) {
      this.showToast('Folder sync requires Chrome / Edge desktop browser');
      return;
    }
    const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
    this.notesSyncHandle = dirHandle;
    this.notesSyncFolderName.set(dirHandle.name);
    await this.folderHandles.saveHandle('notesSync', dirHandle).catch(() => {});
    this.showToast(`Notes will auto-sync as .md into "${dirHandle.name}"`);
  }

  async syncMarkdownToFolder(filename: string, markdown: string): Promise<void> {
    if (!this.notesSyncHandle) return;
    try {
      const ok = await this.folderHandles.verifyPermission(this.notesSyncHandle, 'readwrite');
      if (ok) {
        await this.folderHandles.writeMarkdownFile(this.notesSyncHandle, filename, markdown);
      }
    } catch {
      // ignore background sync errors
    }
  }

  // --- Notion Multi-Page Notes CRUD + Lock + 30-Day Trash ---

  private readonly TRASH_RETENTION_MS = 30 * 24 * 60 * 60 * 1000;

  private purgeExpiredTrash(): void {
    const cutoff = Date.now() - this.TRASH_RETENTION_MS;
    const current = this.notes();
    const cleaned = current.filter((p) => !p.deletedAt || p.deletedAt > cutoff);
    if (cleaned.length !== current.length) {
      this.notes.set(cleaned);
    }
  }

  daysRemainingInTrash(page: NotePage): number {
    if (!page.deletedAt) return 30;
    const remainingMs = page.deletedAt + this.TRASH_RETENTION_MS - Date.now();
    return Math.max(1, Math.ceil(remainingMs / (24 * 60 * 60 * 1000)));
  }

  getRootPages(lectureId: string): NotePage[] {
    return this.activeNotes()
      .filter((p) => p.lectureId === lectureId && p.parentPageId === null)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  getChildPages(parentPageId: string): NotePage[] {
    return this.activeNotes()
      .filter((p) => p.parentPageId === parentPageId)
      .sort((a, b) => a.createdAt - b.createdAt);
  }

  getPageById(pageId: string): NotePage | undefined {
    return this.activeNotes().find((p) => p.id === pageId);
  }

  getPageBreadcrumbs(pageId: string): NotePage[] {
    const trail: NotePage[] = [];
    let current = this.getPageById(pageId);
    const guard = new Set<string>();
    while (current && !guard.has(current.id)) {
      guard.add(current.id);
      trail.unshift(current);
      current = current.parentPageId ? this.getPageById(current.parentPageId) : undefined;
    }
    return trail;
  }

  ensureDefaultPage(lectureId: string): NotePage {
    const roots = this.getRootPages(lectureId);
    if (roots.length > 0) return roots[0];
    return this.createNotePage(lectureId, null, 'Page 1', '📄');
  }

  createNotePage(
    lectureId: string,
    parentPageId: string | null = null,
    title?: string,
    icon = '📄'
  ): NotePage {
    const siblings = parentPageId
      ? this.getChildPages(parentPageId)
      : this.getRootPages(lectureId);
    const defaultTitle =
      title ?? (parentPageId ? `Sub-page ${siblings.length + 1}` : `Page ${siblings.length + 1}`);
    const now = Date.now();
    const page: NotePage = {
      id: `pg_${now}_${Math.random().toString(36).slice(2, 7)}`,
      lectureId,
      parentPageId,
      title: defaultTitle,
      icon,
      locked: false,
      deletedAt: null,
      contentHtml: '',
      plainText: '',
      createdAt: now,
      updatedAt: now,
    };
    this.notes.set([...this.notes(), page]);
    return page;
  }

  updateNotePage(
    pageId: string,
    patch: Partial<Pick<NotePage, 'title' | 'icon' | 'dir' | 'locked' | 'contentHtml' | 'plainText'>>
  ): void {
    this.notes.set(
      this.notes().map((p) =>
        p.id === pageId ? { ...p, ...patch, updatedAt: Date.now() } : p
      )
    );
  }

  toggleNotePageLock(pageId: string): boolean {
    const target = this.getPageById(pageId);
    if (!target) return false;
    const nextLocked = !target.locked;
    this.updateNotePage(pageId, { locked: nextLocked });
    this.showToast(nextLocked ? '🔒 Page locked (read-only)' : '🔓 Page unlocked (edit open)');
    return nextLocked;
  }

  deleteNotePage(pageId: string): boolean {
    const target = this.getPageById(pageId);
    if (!target) return false;
    if (target.locked) {
      this.showToast('🔒 Unlock this page first before deleting');
      return false;
    }

    const toTrash = new Set<string>();
    const collect = (id: string) => {
      toTrash.add(id);
      for (const child of this.activeNotes().filter((p) => p.parentPageId === id)) {
        collect(child.id);
      }
    };
    collect(pageId);

    const now = Date.now();
    this.notes.set(
      this.notes().map((p) => (toTrash.has(p.id) ? { ...p, deletedAt: now } : p))
    );
    this.showToast('🗑 Moved to Trash (kept for 30 days)');
    return true;
  }

  restoreNotePage(pageId: string): NotePage | null {
    const all = this.notes();
    const target = all.find((p) => p.id === pageId && !!p.deletedAt);
    if (!target) return null;

    const deletedStamp = target.deletedAt;
    const toRestore = new Set<string>([pageId]);
    const collectChildren = (id: string) => {
      for (const child of all.filter((p) => p.parentPageId === id && p.deletedAt === deletedStamp)) {
        toRestore.add(child.id);
        collectChildren(child.id);
      }
    };
    collectChildren(pageId);

    const parentIsActive =
      target.parentPageId !== null &&
      all.some((p) => p.id === target.parentPageId && !p.deletedAt);

    let restoredPage: NotePage | null = null;
    this.notes.set(
      all.map((p) => {
        if (!toRestore.has(p.id)) return p;
        const next: NotePage = {
          ...p,
          deletedAt: null,
          parentPageId: p.id === pageId && !parentIsActive ? null : p.parentPageId,
          updatedAt: Date.now(),
        };
        if (p.id === pageId) restoredPage = next;
        return next;
      })
    );
    this.showToast(`♻️ Restored "${target.title || 'Untitled'}"`);
    return restoredPage;
  }

  permanentlyDeleteNotePage(pageId: string): void {
    this.notes.set(this.notes().filter((p) => p.id !== pageId));
    this.showToast('Permanently deleted from Trash');
  }

  emptyTrash(): void {
    const count = this.trashedNotes().length;
    if (!count) return;
    this.notes.set(this.notes().filter((p) => !p.deletedAt));
    this.showToast(`Emptied Trash (${count} page${count === 1 ? '' : 's'})`);
  }

  openNotePage(lectureId: string, pageId: string): void {
    this.selectLecture(lectureId);
    this.activeNotePageRequest.set({ pageId, nonce: Date.now() });
  }

  searchAllNotes(query: string): GlobalSearchResult[] {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    const lectureMap = new Map(this.allLectures().map((l) => [l.id, l]));
    const results: GlobalSearchResult[] = [];
    for (const page of this.activeNotes()) {
      const lecture = lectureMap.get(page.lectureId);
      if (!lecture) continue;
      const inTitle = page.title.toLowerCase().includes(q);
      const textLower = page.plainText.toLowerCase();
      const idx = textLower.indexOf(q);
      if (inTitle || idx !== -1) {
        const start = Math.max(0, idx - 45);
        const end = Math.min(page.plainText.length, (idx === -1 ? 0 : idx) + 110);
        const snippet =
          page.plainText.slice(start, end).trim() || '(Empty page — matched title)';
        results.push({ page, lecture, snippet });
      }
    }
    return results.sort((a, b) => b.page.updatedAt - a.page.updatedAt);
  }

  getLessonContent(lectureId: string): string {
    return this.lessonContentMap()[lectureId] ?? '';
  }

  hasLessonContent(lectureId: string): boolean {
    const html = this.getLessonContent(lectureId).replace(/<[^>]+>/g, '').trim();
    return html.length > 0;
  }

  setLessonContent(lectureId: string, html: string): void {
    this.lessonContentMap.set({
      ...this.lessonContentMap(),
      [lectureId]: html,
    });
  }

  // --- Backup / Restore ---

  exportNotesBackupJson(): void {
    const payload = {
      version: 1,
      kind: 'notes-only',
      exportedAt: new Date().toISOString(),
      totalPages: this.activeNotes().length,
      notes: this.notes(),
    };
    const json = JSON.stringify(payload, null, 2);

    // Also save a local snapshot inside UserData/ when running on Desktop
    const host = this.getDesktopHost();
    if (host) {
      host.WriteUserData(`notes-backup-${new Date().toISOString().slice(0, 10)}.json`, json).catch(() => {});
    }

    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `english-maestro-notes-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast(`📝 Backed up ${this.activeNotes().length} note pages!`);
  }

  async importNotesBackupJson(file: File): Promise<void> {
    const text = await file.text();
    const parsed = JSON.parse(text) as { notes?: NotePage[] } | NotePage[];
    const importedNotes = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.notes)
        ? parsed.notes
        : null;

    if (!importedNotes) {
      throw new Error('Invalid notes backup file format');
    }

    const remapped = this.remapNoteImageUrls(importedNotes, this.desktopCourseBaseUrl());
    this.notes.set(remapped);
    this.purgeExpiredTrash();
    this.showToast(`📥 Restored ${this.activeNotes().length} note pages!`);
  }

  exportWorkspaceJson(): void {
    const payload: WorkspaceBackup = {
      version: 1,
      exportedAt: new Date().toISOString(),
      progress: this.progressMap(),
      notes: this.notes(),
      lessonContents: this.lessonContentMap(),
      playbackSpeed: this.playbackSpeed(),
      autoPlayNext: this.autoPlayNext(),
      theme: this.theme(),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `english-maestro-workspace-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.showToast('Workspace backup exported!');
  }

  async importWorkspaceJson(file: File): Promise<void> {
    const text = await file.text();
    const parsed = JSON.parse(text) as WorkspaceBackup;
    if (!parsed || typeof parsed !== 'object' || !parsed.progress || !Array.isArray(parsed.notes)) {
      throw new Error('Invalid backup file format');
    }
    const base = this.desktopCourseBaseUrl();
    this.progressMap.set(parsed.progress);
    this.notes.set(this.remapNoteImageUrls(parsed.notes, base));
    this.purgeExpiredTrash();
    if (parsed.lessonContents && typeof parsed.lessonContents === 'object') {
      this.lessonContentMap.set(this.remapLessonImageUrls(parsed.lessonContents, base));
    }
    if (parsed.playbackSpeed) this.playbackSpeed.set(parsed.playbackSpeed);
    if (typeof parsed.autoPlayNext === 'boolean') this.autoPlayNext.set(parsed.autoPlayNext);
    if (parsed.theme) this.theme.set(this.parseTheme(parsed.theme));
    this.showToast(`Restored ${parsed.notes.length} note pages & progress!`);
  }

  private updateProgress(lectureId: string, patch: Partial<LectureProgress>): void {
    const current = this.getProgress(lectureId);
    this.progressMap.set({
      ...this.progressMap(),
      [lectureId]: {
        ...current,
        ...patch,
        updatedAt: Date.now(),
      },
    });
  }

  private loadJson<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw ? (JSON.parse(raw) as T) : fallback;
    } catch {
      return fallback;
    }
  }

  private loadString(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
}
