// The made-up pack's state machine CLI, the way a pack ships one.
import { run } from '../../../engine/govern.mjs';

await run(process.argv.slice(2), { workflow: new URL('./workflow.json', import.meta.url) });
