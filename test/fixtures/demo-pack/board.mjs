// The made-up pack's board CLI, the way a pack ships one.
import { run } from '../../../engine/board.mjs';

await run(process.argv.slice(2), { workflow: new URL('./workflow.json', import.meta.url) });
