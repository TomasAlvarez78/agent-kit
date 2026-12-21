// The made-up pack's evidence CLI, the way a pack ships one.
import { run } from '../../../engine/evidence.mjs';

await run(process.argv.slice(2), { workflow: new URL('./workflow.json', import.meta.url) });
