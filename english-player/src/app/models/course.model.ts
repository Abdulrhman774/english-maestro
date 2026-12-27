export type LectureType = 'video' | 'audio' | 'text' | 'quiz';
export type CollectionKind = 'course' | 'audio' | 'free' | 'singles';

export interface BuiltInResource {
  id: string;
  name: string;
  kind: 'folder' | 'zip' | 'pdf' | 'file';
  tag?: string; // e.g. '.NET 11', '.NET 9', 'Solution'
  relativePath: string; // Portable relative path from Course Root!
  preferredApp?: 'vscode' | 'vs' | 'explorer' | 'rider' | 'terminal' | 'default';
}

export interface Lecture {
  id: string;
  globalIndex: number;
  title: string;
  duration: string;
  durationSeconds: number;
  type: LectureType;
  expectedFilename: string | null;
  expectedRelativePath?: string | null;
  transcriptRelativePath?: string | null;
  transcriptKind?: 'synced' | 'plain' | 'none';
  embeddedPdfPath?: string | null;
  builtInResources?: BuiltInResource[];
  moduleId?: string;
  moduleTitle?: string;
}

export interface CourseModule {
  id: string;
  index: number;
  title: string;
  courseId?: string;
  courseTitle?: string;
  collectionKind?: CollectionKind;
  lectures: Lecture[];
}

export interface CourseGroupSummary {
  id: string;
  title: string;
  playlistCount: number;
  lessonCount: number;
  completedCount: number;
}

export interface CourseStats {
  moduleCount: number;
  totalLectures: number;
  totalVideos: number;
  totalTextLectures: number;
  totalDurationSeconds: number;
}

export interface CourseData {
  schoolName: string;
  courseTitle: string;
  extractedAt: string;
  stats: CourseStats;
  modules: CourseModule[];
}

export interface LessonSteps {
  listened: boolean;
  vocabDone: boolean;
  shadowed: boolean;
}

export interface LectureProgress {
  completed: boolean;
  bookmarked: boolean;
  lastTimeSeconds: number;
  updatedAt: number;
  steps?: LessonSteps;
}

export type TextDirection = 'auto' | 'rtl' | 'ltr';

export interface NotePage {
  id: string;
  lectureId: string;
  parentPageId: string | null;
  title: string;
  icon: string;
  dir?: TextDirection;
  locked?: boolean;
  deletedAt?: number | null;
  contentHtml: string;
  plainText: string;
  createdAt: number;
  updatedAt: number;
}

export type SidebarFilter = 'all' | 'completed' | 'remaining' | 'bookmarked' | 'noted';

export type AppTheme =
  | 'dark'
  | 'obsidian-gold'
  | 'crimson-light'
  | 'emerald-dark'
  | 'cyber-violet'
  | 'light';

export interface WorkspaceBackup {
  version: 1;
  exportedAt: string;
  progress: Record<string, LectureProgress>;
  notes: NotePage[];
  lessonContents?: Record<string, string>;
  playbackSpeed: number;
  autoPlayNext: boolean;
  theme: AppTheme;
}

export interface GlobalSearchResult {
  page: NotePage;
  lecture: Lecture;
  snippet: string;
}
