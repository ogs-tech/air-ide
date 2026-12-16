import type { GitFileDiff } from '../../../shared/git.js';

export interface ReviewFilesPort {
  /** `null` = the file does not exist; any other failure throws. */
  read(absPath: string): Promise<Buffer | null>;
  diff(before: Buffer | null, after: Buffer, path: string): Promise<GitFileDiff>;
}
