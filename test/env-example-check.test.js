'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scan, parseEnvFile, looksLikeRealSecret, verdictFor } = require('../src/index');

const healthy = path.join(__dirname, '..', 'examples', 'healthy');
const broken = path.join(__dirname, '..', 'examples', 'broken');

function tmpProject(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-example-check-'));
  for (const [name, content] of Object.entries(files)) {
    const p = path.join(dir, name);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, content);
  }
  return dir;
}

test('healthy example scores 100 and SYNCED', () => {
  const r = scan(healthy);
  assert.strictEqual(r.score, 100);
  assert.strictEqual(r.verdict, 'SYNCED');
  assert.strictEqual(r.findings.length, 0);
});

test('broken example is OUT OF SYNC and hits the core rules', () => {
  const r = scan(broken);
  const rules = new Set(r.findings.map(f => f.rule));
  for (const expected of ['EE-01', 'EE-02', 'EE-03', 'EE-04', 'EE-05', 'EE-07', 'EE-08', 'EE-09', 'EE-10']) {
    assert.ok(rules.has(expected), 'expected rule ' + expected + ' in ' + [...rules].join(','));
  }
  assert.ok(r.score < 40, 'score should be low, got ' + r.score);
  assert.strictEqual(r.verdict, 'OUT OF SYNC');
});

test('report never contains a secret value from the example file', () => {
  const r = scan(broken);
  const blob = JSON.stringify(r);
  assert.ok(!blob.includes('X9f2Kq7Lp4Zw8Rt3Ny6Vb1Hd5Ms'), 'stripe fixture value leaked into report');
  assert.ok(!blob.includes('Sup3rSecret99'), 'URL password leaked into report');
});

test('missing example file with env usage fires EE-06 only once', () => {
  const dir = tmpProject({ 'app.js': 'const x = process.env.MY_SERVICE_URL;\n' });
  const r = scan(dir);
  assert.strictEqual(r.findings.filter(f => f.rule === 'EE-06').length, 1);
});

test('python and go usage is detected', () => {
  const dir = tmpProject({
    '.env.example': 'PY_VAR=\nGO_VAR=\n',
    'main.py': 'import os\nv = os.getenv("PY_VAR")\n',
    'main.go': 'package main\nimport "os"\nvar v = os.Getenv("GO_VAR")\n',
  });
  const r = scan(dir);
  assert.strictEqual(r.score, 100);
  assert.deepStrictEqual(r.usedVars, ['GO_VAR', 'PY_VAR']);
});

test('known runtime variables do not need documentation', () => {
  const dir = tmpProject({
    '.env.example': 'APP_NAME=\n',
    'app.js': 'console.log(process.env.NODE_ENV, process.env.APP_NAME);\n',
  });
  const r = scan(dir);
  assert.strictEqual(r.score, 100);
});

test('duplicate keys and non UPPER_SNAKE keys are flagged', () => {
  const dir = tmpProject({
    '.env.example': 'GOOD_KEY=\nGOOD_KEY=\nbad-key=\n',
    'app.js': 'console.log(process.env.GOOD_KEY);\n',
  });
  const rules = new Set(scan(dir).findings.map(f => f.rule));
  assert.ok(rules.has('EE-04'));
  assert.ok(rules.has('EE-07'));
});

test('parseEnvFile handles export prefix, quotes and comments', () => {
  const dir = tmpProject({ '.env.example': '# comment\nexport A="1"\nB=\'2\'\nC=\n' });
  const entries = parseEnvFile(path.join(dir, '.env.example'));
  assert.deepStrictEqual(entries.map(e => [e.key, e.value]), [['A', '1'], ['B', '2'], ['C', '']]);
});

test('looksLikeRealSecret accepts placeholders and rejects synthetic secrets', () => {
  assert.strictEqual(looksLikeRealSecret('API_KEY', 'your-api-key-here'), false);
  assert.strictEqual(looksLikeRealSecret('PORT', '3000'), false);
  assert.strictEqual(looksLikeRealSecret('API_KEY', ''), false);
  assert.strictEqual(looksLikeRealSecret('API_KEY', 'X9f2Kq7Lp4Zw8Rt3Ny6Vb1Hd5Ms'), true);
});

test('verdict bands', () => {
  assert.strictEqual(verdictFor(100), 'SYNCED');
  assert.strictEqual(verdictFor(70), 'MOSTLY SYNCED');
  assert.strictEqual(verdictFor(40), 'DRIFTING');
  assert.strictEqual(verdictFor(39), 'OUT OF SYNC');
});
