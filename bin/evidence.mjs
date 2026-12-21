#!/usr/bin/env node
// The kit's evidence CLI, for any pack: evidence.mjs --workflow <workflow.json> stamp|write|verify ...
import { cli } from './cli.mjs';
import { run } from '../engine/evidence.mjs';

await cli(run, 'evidence.mjs');
