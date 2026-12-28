export type CommandErrorCode = 'invalid-command' | 'not-found' | 'invalid-value' | 'invariant' | 'blocked';

export interface CommandError {
  code: CommandErrorCode;
  message: string;
  /** What is in the way, so that a view can point to it. */
  entityIds: string[];
}

/** Thrown inside a command to abandon it. `execute` turns it into an ordinary result. */
export class Refusal extends Error {
  readonly detail: CommandError;

  constructor(code: CommandErrorCode, message: string, entityIds: string[] = []) {
    super(message);
    this.detail = { code, message, entityIds };
  }
}

export function firstIssue(error: { issues: { path: PropertyKey[]; message: string }[] }): string {
  const issue = error.issues[0];
  if (!issue) return 'Unknown problem.';
  const path = issue.path.map(String).join('.');
  return path ? `${path}: ${issue.message}` : issue.message;
}
