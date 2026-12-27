import { redo, run, startHistory, undo, type Command, type CommandError, type History, type Project } from '@house/model';
import type { ProjectRepository } from '@house/persistence';
import { createStore, type StoreApi } from 'zustand';
import { Autosave, type SaveStatus } from './autosave.ts';

export interface SessionState {
  history: History;
  save: SaveStatus;
  /** Runs a command. Returns the reason if it was refused. */
  run: (command: Command) => CommandError | null;
  undo: () => void;
  redo: () => void;
}

export interface Session {
  store: StoreApi<SessionState>;
  autosave: Autosave;
}

/** One open project: its undo history and its saving. */
export function openSession(
  repository: Pick<ProjectRepository, 'save'>,
  initial: { project: Project; revision: number },
): Session {
  const store = createStore<SessionState>((set, get) => {
    const change = (history: History) => {
      if (history === get().history) return;
      set({ history });
      autosave.update(history.project);
    };
    return {
      history: startHistory(initial.project),
      save: { state: 'saved' },
      run: (command) => {
        const result = run(get().history, command);
        if (!result.ok) return result.error;
        change(result.history);
        return null;
      },
      undo: () => { change(undo(get().history)); },
      redo: () => { change(redo(get().history)); },
    };
  });
  const autosave = new Autosave(repository, initial, (save) => { store.setState({ save }); });
  return { store, autosave };
}
