#!/usr/bin/env node
// The kit's state machine CLI, for any pack: govern.mjs --workflow <workflow.json> <command> [...]
import { cli } from './cli.mjs';
import { run } from '../engine/govern.mjs';

await cli(run, 'govern.mjs');
