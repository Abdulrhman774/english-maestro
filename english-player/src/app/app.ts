import { Component, HostListener, ViewChild, computed, inject, signal } from '@angular/core';
import { HeaderComponent } from './components/header/header.component';
import { SidebarComponent } from './components/sidebar/sidebar.component';
import { VideoPlayerComponent } from './components/video-player/video-player.component';
import { NotionNotesComponent } from './components/notion-notes/notion-notes.component';
import { TranscriptPanelComponent } from './components/transcript-panel/transcript-panel.component';
import { AiCoachComponent } from './components/ai-coach/ai-coach.component';
import { VocabVaultComponent } from './components/vocab-vault/vocab-vault.component';
import { DashboardComponent } from './components/dashboard/dashboard.component';
import { SinglesViewComponent } from './components/singles-view/singles-view.component';
import { SettingsComponent } from './components/settings/settings.component';
import { GlobalSearchComponent } from './components/global-search/global-search.component';
import { PomodoroModalComponent } from './components/pomodoro-modal/pomodoro-modal.component';
import { AiSettingsModalComponent } from './components/ai-settings-modal/ai-settings-modal.component';
import { ComponentSetupModalComponent } from './components/component-setup-modal/component-setup-modal.component';
import { CourseStateService } from './services/course-state.service';
import { TranscriptCue, TranscriptService } from './services/transcript.service';
import { VocabularyService } from './services/vocabulary.service';
import { YouTubeDownloadService } from './services/youtube-download.service';
import { BatchSyncService } from './services/batch-sync.service';

export type LowerWorkspaceTab = 'transcript' | 'ai-coach' | 'notes';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [
    HeaderComponent,
    SidebarComponent,
    VideoPlayerComponent,
    NotionNotesComponent,
    TranscriptPanelComponent,
    AiCoachComponent,
    VocabVaultComponent,
    DashboardComponent,
    SinglesViewComponent,
    SettingsComponent,
    GlobalSearchComponent,
    PomodoroModalComponent,
    AiSettingsModalComponent,
    ComponentSetupModalComponent,
  ],
  templateUrl: './app.html',
  styleUrl: './app.scss',
})
export class App {
  readonly state = inject(CourseStateService);
  readonly transcriptService = inject(TranscriptService);
  readonly vocab = inject(VocabularyService);
  readonly yt = inject(YouTubeDownloadService);
  readonly batchSync = inject(BatchSyncService);

  readonly lowerTab = signal<LowerWorkspaceTab>('transcript');

  @ViewChild(NotionNotesComponent) notesComp?: NotionNotesComponent;
  @ViewChild(HeaderComponent) headerComp?: HeaderComponent;

  readonly activeTranscriptCount = computed(() => {
    const lec = this.state.activeLecture();
    return lec ? this.transcriptService.getForLecture(lec.id).length : 0;
  });

  onPinTimestamp(seconds: number): void {
    this.lowerTab.set('notes');
    setTimeout(() => this.notesComp?.insertTimestamp(seconds), 0);
  }

  onSnapFrame(payload: { dataUrl: string; timeLabel: string }): void {
    this.lowerTab.set('notes');
    setTimeout(() => this.notesComp?.insertSnappedImage(payload.dataUrl, payload.timeLabel), 0);
  }

  onSendTranscriptCueToNote(cue: TranscriptCue): void {
    this.lowerTab.set('notes');
    setTimeout(() => {
      this.notesComp?.insertQuoteWithTimestamp(cue.start, cue.text);
      this.state.showToast('Added transcript quote + timestamp to note!');
    }, 0);
  }

  onConnectFolder(): void {
    this.headerComp?.onConnectFolder();
  }

  @HostListener('window:keydown', ['$event'])
  onGlobalShortcut(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      this.state.globalSearchOpen.set(!this.state.globalSearchOpen());
    }
  }
}
