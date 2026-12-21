#!/usr/bin/env node
// The kit's board CLI, for any pack: board.mjs --workflow <workflow.json> [--terminal [--once] | --html <file>] [...]
import { cli } from './cli.mjs';
import { run } from '../engine/board.mjs';

await cli(run, 'board.mjs');
