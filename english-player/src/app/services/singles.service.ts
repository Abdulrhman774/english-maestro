import { Injectable, computed, inject, signal } from '@angular/core';
import { CourseModule, Lecture } from '../models/course.model';
import { CourseStateService } from './course-state.service';

export type SinglesVideoSortMode = 'custom' | 'unwatched' | 'az';

export interface SinglesConfig {
  categoryOrder: string[];
  pinnedCategories: string[];
  categoryIcons: Record<string, string>;
  videoSortMode: SinglesVideoSortMode;
  videoOrderByCategory: Record<string, string[]>;
}

const DEFAULT_CONFIG: SinglesConfig = {
  categoryOrder: ['General'],
  pinnedCategories: [],
  categoryIcons: { General: '🎬' },
  videoSortMode: 'custom',
  videoOrderByCategory: {},
};

const STORAGE_FILE = 'singles-order.json';
const LOCAL_KEY = 'english_maestro_singles_config_v1';

interface SinglesHostApi {
  GetSinglesCategories?(): Promise<string>;
  CreateSinglesCategory?(name: string): Promise<string>;
  RenameSinglesCategory?(oldName: string, newName: string): Promise<string>;
  ImportSingleFilesToCategory?(categoryName: string): Promise<string>;
  MoveSingleVideoToCategory?(mediaRel: string, transcriptRel: string, targetCategory: string): Promise<string>;
  DeleteSingleVideo?(mediaRel: string, transcriptRel: string): Promise<string>;
  ReadUserData?(fileName: string): Promise<string>;
  WriteUserData?(fileName: string, content: string): Promise<boolean>;
}

@Injectable({ providedIn: 'root' })
export class SinglesService {
  private readonly state = inject(CourseStateService);

  readonly config = signal<SinglesConfig>({ ...DEFAULT_CONFIG });
  readonly diskCategories = signal<string[]>(['General']);

  readonly singlesModules = computed<CourseModule[]>(() => {
    const mods = this.state.courseData()?.modules ?? [];
    return mods.filter(
      (m) => m.collectionKind === 'singles' || (m.courseTitle || '').toLowerCase() === 'singles'
    );
  });

  readonly allCategoryNames = computed<string[]>(() => {
    const set = new Set<string>(['General']);
    for (const c of this.diskCategories()) {
      if (c.trim()) set.add(c.trim());
    }
    for (const m of this.singlesModules()) {
      if (m.title.trim()) set.add(m.title.trim());
    }
    return Array.from(set);
  });

  readonly orderedCategoryNames = computed<string[]>(() => {
    const names = this.allCategoryNames();
    const cfg = this.config();
    const pinnedSet = new Set(cfg.pinnedCategories);
    const orderMap = new Map<string, number>();
    cfg.categoryOrder.forEach((n, i) => orderMap.set(n.toLowerCase(), i));

    return [...names].sort((a, b) => {
      const aPin = pinnedSet.has(a) ? 0 : 1;
      const bPin = pinnedSet.has(b) ? 0 : 1;
      if (aPin !== bPin) return aPin - bPin;

      const aIdx = orderMap.get(a.toLowerCase()) ?? 9999;
      const bIdx = orderMap.get(b.toLowerCase()) ?? 9999;
      if (aIdx !== bIdx) return aIdx - bIdx;

      return a.localeCompare(b, undefined, { sensitivity: 'base' });
    });
  });

  readonly totalSinglesLessons = computed<number>(() =>
    this.singlesModules().reduce((sum, m) => sum + m.lectures.length, 0)
  );

  constructor() {
    void this.init();
  }

  async init(): Promise<void> {
    await this.loadConfig();
    await this.refreshDiskCategories();
  }

  async refreshDiskCategories(): Promise<void> {
    const host = this.getHost();
    if (!host?.GetSinglesCategories) return;
    try {
      const raw = await host.GetSinglesCategories();
      const parsed = JSON.parse(raw || '[]');
      if (Array.isArray(parsed) && parsed.length > 0) {
        this.diskCategories.set(parsed.map((x) => String(x)));
      }
    } catch {
      // ignore
    }
  }

  getIcon(categoryName: string): string {
    return this.config().categoryIcons[categoryName] || '🎬';
  }

  isPinned(categoryName: string): boolean {
    return this.config().pinnedCategories.includes(categoryName);
  }

  async createCategory(name: string, icon = '🎬'): Promise<string | null> {
    const clean = name.trim();
    if (!clean) return null;

    const host = this.getHost();
    if (host?.CreateSinglesCategory) {
      try {
        const raw = await host.CreateSinglesCategory(clean);
        const parsed = JSON.parse(raw || '[]');
        if (Array.isArray(parsed)) {
          this.diskCategories.set(parsed.map((x) => String(x)));
        }
      } catch {
        // ignore
      }
    } else if (!this.diskCategories().includes(clean)) {
      this.diskCategories.set([...this.diskCategories(), clean]);
    }

    const cur = this.config();
    const order = cur.categoryOrder.includes(clean)
      ? cur.categoryOrder
      : [...cur.categoryOrder, clean];
    this.updateConfig({
      ...cur,
      categoryOrder: order,
      categoryIcons: { ...cur.categoryIcons, [clean]: icon || '🎬' },
    });
    this.state.showToast(`Created Singles category "${clean}"`);
    return clean;
  }

  async renameCategory(oldName: string, newName: string): Promise<void> {
    const cleanNew = newName.trim();
    if (!cleanNew || cleanNew === oldName) return;

    const host = this.getHost();
    if (host?.RenameSinglesCategory) {
      await host.RenameSinglesCategory(oldName, cleanNew);
      await this.refreshDiskCategories();
      await this.state.rescanWorkspace();
    }

    const cur = this.config();
    const icons = { ...cur.categoryIcons };
    if (icons[oldName]) {
      icons[cleanNew] = icons[oldName];
      delete icons[oldName];
    }
    const vidOrder = { ...cur.videoOrderByCategory };
    if (vidOrder[oldName]) {
      vidOrder[cleanNew] = vidOrder[oldName];
      delete vidOrder[oldName];
    }

    this.updateConfig({
      ...cur,
      categoryOrder: cur.categoryOrder.map((c) => (c === oldName ? cleanNew : c)),
      pinnedCategories: cur.pinnedCategories.map((c) => (c === oldName ? cleanNew : c)),
      categoryIcons: icons,
      videoOrderByCategory: vidOrder,
    });
    this.state.showToast(`Renamed "${oldName}" → "${cleanNew}"`);
  }

  togglePin(categoryName: string): void {
    const cur = this.config();
    const exists = cur.pinnedCategories.includes(categoryName);
    const nextPinned = exists
      ? cur.pinnedCategories.filter((c) => c !== categoryName)
      : [...cur.pinnedCategories, categoryName];
    this.updateConfig({ ...cur, pinnedCategories: nextPinned });
  }

  setCategoryIcon(categoryName: string, icon: string): void {
    const cur = this.config();
    this.updateConfig({
      ...cur,
      categoryIcons: { ...cur.categoryIcons, [categoryName]: icon },
    });
  }

  moveCategory(categoryName: string, delta: -1 | 1): void {
    const ordered = [...this.orderedCategoryNames()];
    const idx = ordered.indexOf(categoryName);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= ordered.length) return;
    [ordered[idx], ordered[nextIdx]] = [ordered[nextIdx], ordered[idx]];
    this.updateConfig({ ...this.config(), categoryOrder: ordered });
  }

  setVideoSortMode(mode: SinglesVideoSortMode): void {
    this.updateConfig({ ...this.config(), videoSortMode: mode });
  }

  moveVideoInCategory(categoryName: string, lessonId: string, currentIds: string[], delta: -1 | 1): void {
    const list = [...currentIds];
    const idx = list.indexOf(lessonId);
    const nextIdx = idx + delta;
    if (idx < 0 || nextIdx < 0 || nextIdx >= list.length) return;
    [list[idx], list[nextIdx]] = [list[nextIdx], list[idx]];
    const cur = this.config();
    this.updateConfig({
      ...cur,
      videoSortMode: 'custom',
      videoOrderByCategory: {
        ...cur.videoOrderByCategory,
        [categoryName]: list,
      },
    });
  }

  sortLecturesForCategory(categoryName: string, lectures: Lecture[]): Lecture[] {
    const cfg = this.config();
    const progress = this.state.progressMap();

    if (cfg.videoSortMode === 'az') {
      return [...lectures].sort((a, b) => a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }));
    }

    if (cfg.videoSortMode === 'unwatched') {
      return [...lectures].sort((a, b) => {
        const aDone = progress[a.id]?.completed ? 1 : 0;
        const bDone = progress[b.id]?.completed ? 1 : 0;
        if (aDone !== bDone) return aDone - bDone;
        return a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' });
      });
    }

    // Custom order
    const order = cfg.videoOrderByCategory[categoryName] ?? [];
    if (order.length === 0) return lectures;
    const rank = new Map<string, number>();
    order.forEach((id, i) => rank.set(id, i));
    return [...lectures].sort((a, b) => {
      const ra = rank.get(a.id) ?? 99999;
      const rb = rank.get(b.id) ?? 99999;
      if (ra !== rb) return ra - rb;
      return a.globalIndex - b.globalIndex;
    });
  }

  async importLocalFiles(categoryName: string): Promise<void> {
    const host = this.getHost();
    if (!host?.ImportSingleFilesToCategory) {
      this.state.showToast('File import works inside English Maestro desktop app.');
      return;
    }
    const res = await host.ImportSingleFilesToCategory(categoryName || 'General');
    if (res) {
      await this.refreshDiskCategories();
      await this.state.rescanWorkspace();
      this.state.showToast(`Imported files into Singles / ${categoryName || 'General'}`);
    }
  }

  async moveVideoToCategory(lec: Lecture, targetCategory: string): Promise<void> {
    await this.moveVideosToCategory([lec], targetCategory);
  }

  async moveVideosToCategory(lectures: Lecture[], targetCategory: string): Promise<void> {
    const host = this.getHost();
    const cleanTarget = targetCategory.trim();
    if (!host?.MoveSingleVideoToCategory || !cleanTarget || lectures.length === 0) return;

    const activeId = this.state.activeLectureId();
    const wasInPlayer = this.state.activeView() === 'player';
    const movedActiveLec = lectures.find((l) => l.id === activeId) ?? null;

    let moved = 0;
    for (const lec of lectures) {
      if (!lec.expectedRelativePath) continue;
      await host.MoveSingleVideoToCategory(
        lec.expectedRelativePath,
        lec.transcriptRelativePath ?? '',
        cleanTarget
      );
      moved++;
    }

    if (moved > 0) {
      // If the currently playing video was moved in the Player, follow it into the new category!
      if (wasInPlayer && movedActiveLec) {
        this.state.selectedCourseId.set('course_singles');
        this.state.selectedSinglesCategory.set(cleanTarget);
      }

      await this.refreshDiskCategories();
      await this.state.rescanWorkspace();

      if (wasInPlayer && movedActiveLec) {
        const targetMod = this.singlesModules().find(
          (m) => m.title.toLowerCase() === cleanTarget.toLowerCase()
        );
        const matched = targetMod?.lectures.find(
          (l) =>
            (movedActiveLec.expectedFilename && l.expectedFilename === movedActiveLec.expectedFilename) ||
            l.title === movedActiveLec.title
        );
        if (matched) {
          this.state.selectLecture(matched.id);
        }
      }

      this.state.showToast(
        moved === 1
          ? `Moved "${lectures[0].title}" → Singles / ${cleanTarget}`
          : `Moved ${moved} videos → Singles / ${cleanTarget}`
      );
    }
  }

  async deleteSingleVideo(lec: Lecture): Promise<void> {
    const host = this.getHost();
    if (!host?.DeleteSingleVideo || !lec.expectedRelativePath) return;

    await host.DeleteSingleVideo(lec.expectedRelativePath, lec.transcriptRelativePath ?? '');
    await this.refreshDiskCategories();
    await this.state.rescanWorkspace();
    this.state.showToast(`Deleted "${lec.title}"`);
  }

  private async loadConfig(): Promise<void> {
    try {
      const host = this.getHost();
      let raw = '';
      if (host?.ReadUserData) {
        raw = await host.ReadUserData(STORAGE_FILE);
      } else {
        raw = localStorage.getItem(LOCAL_KEY) || '';
      }
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SinglesConfig>;
        this.config.set({
          categoryOrder: Array.isArray(parsed.categoryOrder) ? parsed.categoryOrder : ['General'],
          pinnedCategories: Array.isArray(parsed.pinnedCategories) ? parsed.pinnedCategories : [],
          categoryIcons: parsed.categoryIcons ?? { General: '🎬' },
          videoSortMode: parsed.videoSortMode ?? 'custom',
          videoOrderByCategory: parsed.videoOrderByCategory ?? {},
        });
      }
    } catch {
      // keep default
    }
  }

  private updateConfig(next: SinglesConfig): void {
    this.config.set(next);
    const json = JSON.stringify(next, null, 2);
    try {
      localStorage.setItem(LOCAL_KEY, json);
    } catch {
      // ignore
    }
    const host = this.getHost();
    if (host?.WriteUserData) {
      void host.WriteUserData(STORAGE_FILE, json);
    }
  }

  private getHost(): SinglesHostApi | null {
    return (
      (
        window as unknown as {
          chrome?: { webview?: { hostObjects?: { englishHost?: SinglesHostApi } } };
        }
      ).chrome?.webview?.hostObjects?.englishHost ?? null
    );
  }
}
