import { it } from 'vitest';
import { checkRandomEdits } from './fuzz.ts';

// 1,000 sequences in all, split over eight files so that they run in parallel.
it('AT-160: random edits, part 2 of 8', () => checkRandomEdits(125, 2), 60_000);
