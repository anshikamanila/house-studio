import type { Project } from '@house/model';
import type { ProjectRepository, SaveResult } from '@house/persistence';

export type SaveStatus =
  | { state: 'saved' | 'pending' | 'saving' }
  | { state: 'failed'; problem: Exclude<SaveResult, { status: 'ok' | 'conflict' }> }
  | { state: 'conflict'; current: number | null };

export const AUTOSAVE_DELAY = 500;

/** Saves the latest project shortly after it changes. "saved" always means the write has completed. */
export class Autosave {
  private readonly repository: Pick<ProjectRepository, 'save'>;
  private readonly onStatus: (status: SaveStatus) => void;
  private latest: Project;
  private stored: Project;
  private revision: number;
  private status: SaveStatus = { state: 'saved' };
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running: Promise<void> | null = null;

  constructor(
    repository: Pick<ProjectRepository, 'save'>,
    initial: { project: Project; revision: number },
    onStatus: (status: SaveStatus) => void,
  ) {
    this.repository = repository;
    this.latest = this.stored = initial.project;
    this.revision = initial.revision;
    this.onStatus = onStatus;
  }

  get hasUnsavedChanges(): boolean {
    return this.latest !== this.stored;
  }

  update(project: Project) {
    this.latest = project;
    // After a conflict nothing is written until the user has chosen what to do.
    if (this.status.state === 'conflict') return;
    if (this.status.state === 'saved') this.setStatus({ state: 'pending' });
    this.schedule();
  }

  /** Saves now. Resolves when there is nothing left to save, or when saving fails. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    while (this.running) await this.running;
    if (!this.hasUnsavedChanges || this.status.state === 'conflict') return;
    this.running = this.write();
    await this.running;
    if (this.status.state === 'pending') await this.flush();
  }

  dispose() {
    clearTimeout(this.timer);
  }

  private schedule() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), AUTOSAVE_DELAY);
  }

  private async write() {
    const project = this.latest;
    this.setStatus({ state: 'saving' });
    let result: SaveResult;
    try {
      result = await this.repository.save(project, this.revision);
    } catch (error) {
      result = { status: 'failed', reason: error instanceof Error ? error.message : String(error) };
    }
    this.running = null;
    if (result.status === 'ok') {
      this.revision = result.revision;
      this.stored = project;
      this.setStatus({ state: this.hasUnsavedChanges ? 'pending' : 'saved' });
    } else if (result.status === 'conflict') {
      this.setStatus({ state: 'conflict', current: result.current });
    } else {
      this.setStatus({ state: 'failed', problem: result });
    }
  }

  private setStatus(status: SaveStatus) {
    this.status = status;
    this.onStatus(status);
  }
}
