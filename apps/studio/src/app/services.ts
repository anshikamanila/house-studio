import { IndexedDbLibrary, IndexedDbRepository, type LibraryRepository, type ProjectRepository, type SaveResult } from '@house/persistence';

export const repository: ProjectRepository = new IndexedDbRepository();
export const library: LibraryRepository = new IndexedDbLibrary();
export const unique = () => crypto.randomUUID();

export function describeSaveProblem(result: Exclude<SaveResult, { status: 'ok' }>): string {
  switch (result.status) {
    case 'quota':
      return 'This browser has no storage space left. Free some space, then try again.';
    case 'conflict':
      return 'This project was changed in another tab. Reload the page, then try again.';
    case 'failed':
      return `The browser could not save the project (${result.reason}).`;
  }
}

export const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));
