import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TEXTS, messages, format } from '../../engine/messages.mjs';

const placeholders = (text) => [...text.matchAll(/\{([A-Za-z0-9_]+)\}/g)].map((m) => m[1]).sort();

test('both languages', () => {
  const es = messages('es')('file.missing', { file: 'openspec/changes/x/proposal.md' });
  const en = messages('en')('file.missing', { file: 'openspec/changes/x/proposal.md' });
  assert.notEqual(es, en);
  for (const text of [es, en]) assert.ok(text.includes('openspec/changes/x/proposal.md'), text);
  assert.equal(messages('pt').lang, 'en');
  assert.throws(() => messages('es')('no.such.key'), /no\.such\.key/);
});

test('no missing text', () => {
  for (const [key, texts] of Object.entries(TEXTS)) {
    assert.deepEqual(Object.keys(texts).sort(), ['en', 'es'], key);
    for (const lang of ['es', 'en']) assert.ok(typeof texts[lang] === 'string' && texts[lang].length > 0, `${key}.${lang}`);
    assert.deepEqual(placeholders(texts.es), placeholders(texts.en), `${key}: es and en must have the same placeholders`);
  }
});

test('format leaves other braces alone', () => {
  assert.equal(format('Evidencia escrita en {path}.{json,md}', { path: 'runs/x/dev' }), 'Evidencia escrita en runs/x/dev.{json,md}');
  assert.equal(format('{a} and {b}', { a: 1 }), '1 and {b}');
  assert.deepEqual(Object.keys(messages('en').table('status.')).sort(), ['status.closed', 'status.closing', 'status.in-progress', 'status.ready-to-close']);
});
