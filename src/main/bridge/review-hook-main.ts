import { runReviewHook } from './review-hook.js';

/** Exit 2 is the one failure code both CLIs treat as "block". */
const BLOCK = 2;

async function main(): Promise<void> {
  const channel = process.argv[2];
  if (channel !== 'claude' && channel !== 'cursor') process.exit(BLOCK);
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  const out = await runReviewHook({ channel, stdin: Buffer.concat(chunks).toString('utf8'), env: process.env });
  process.stdout.write(out, () => process.exit(0));
}

process.on('uncaughtException', () => process.exit(BLOCK));
main().catch(() => process.exit(BLOCK));
