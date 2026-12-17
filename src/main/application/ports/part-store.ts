export interface InstructionPartFile {
  name: string;
  content: string;
  absPath: string;
}

/**
 * The part files of one data dir. Reads are empty for a folder that has no
 * instructions yet, and throw when the folder itself cannot be read.
 */
export interface InstructionPartStore {
  list(dataDir: string): Promise<InstructionPartFile[]>;
  readMain(dataDir: string): Promise<string | null>;
  /** Atomic. `file` carries its extension, so the main file can be written too. */
  write(dataDir: string, file: string, content: string): Promise<void>;
  rename(dataDir: string, from: string, to: string): Promise<void>;
  remove(dataDir: string, name: string): Promise<void>;
}
