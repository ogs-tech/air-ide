import type { PartOwner } from '../../../shared/parts.js';

/** One Markdown text of a data dir. */
export interface PartDocument {
  owner: PartOwner;
  /** `null` for the owner's own file (instruction, `SKILL.md` or agent file). */
  name: string | null;
  content: string;
  absPath: string;
}

/**
 * The texts that can hold or receive links. Reads are empty for a folder that
 * has none yet, and throw when the folder itself cannot be read.
 */
export interface PartStore {
  list(dataDir: string): Promise<PartDocument[]>;
  exists(path: string): Promise<boolean>;
  /** Atomic; creates the folders around `path`. */
  write(path: string, content: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
}
