'use strict';

const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const assert = require('node:assert/strict');
const test = require('node:test');
const { parseLog, summarize, sampleLog } = require('../analysis');

function record(cycle, release, start, finish, deadline) {
  return `DL1 cycle=${cycle} release_ns=${release} start_ns=${start} finish_ns=${finish} deadline_ns=${deadline}`;
}

function prefixed(payload, pid = '1200', buffer = 'cycles') {
  return `Dec  5 12:00:00.029 deadline-lens.${pid} ${buffer} 42 ${payload}`;
}

test('the built-in sample matches the standalone fixture and reproduces both miss patterns', () => {
  const fixture = readFileSync(join(__dirname, '../samples/demo-slog2info.txt'), 'utf8');
  assert.equal(sampleLog, fixture.replaceAll('\r\n', '\n'));
  const { runs, issues, ignoredLineCount } = parseLog(sampleLog);
  assert.equal(issues.length, 0);
  assert.equal(ignoredLineCount, 1);
  assert.equal(runs.length, 1);
  const [run] = runs;
  assert.equal(run.pid, '4104');
  assert.equal(run.buffer, 'cycles');
  assert.equal(run.missingCycles, 0);
  assert.equal(run.cycles.length, 48);
  assert.equal(run.cycles.at(-1).offsetMs, 1175);
  const misses = run.cycles.filter((cycle) => cycle.late);
  assert.deepEqual(misses.map((cycle) => cycle.cycle), [8, 9, 16, 17, 32, 33, 40, 41]);
  assert.equal(misses.filter((cycle) => cycle.cause === 'late-start').length, 4);
  assert.equal(misses.filter((cycle) => cycle.cause === 'long-work').length, 4);
  assert.deepEqual(summarize(run.cycles), {
    count: 48, misses: 8, missRate: 8 / 48, p95ResponseMs: 13.7,
    worstSlackMs: -7.612, maxWakeMs: 10.59, maxRunMs: 15.159,
  });
});

test('subtracts 64-bit timestamps before conversion and treats exact deadline as on time', () => {
  const base = 18_446_744_073_709_551_600n;
  const result = parseLog([
    record(1, base, base + 2n, base + 4n, base + 4n),
    record(2, base + 8n, base + 11n, base + 14n, base + 13n),
  ].join('\n'));
  assert.equal(result.issues.length, 0);
  const [exact, missed] = result.runs[0].cycles;
  assert.equal(exact.releaseNs, base);
  assert.equal(exact.wakeMs, 0.000002);
  assert.equal(exact.slackMs, 0);
  assert.equal(exact.late, false);
  assert.equal(missed.offsetMs, 0.000008);
  assert.equal(missed.slackMs, -0.000001);
  assert.equal(missed.late, true);
  assert.equal(missed.cause, 'combined');
});

test('accepts documented slog2info prefixes with starred buffer, colors and optional columns', () => {
  const result = parseLog([
    'buffer_set_name=deadline-lens, num_buffers=1',
    '  buffer_name=cycles',
    '1764950400.029 deadline-lens.104 cycles* 42 ' + record(1, 10, 11, 12, 14),
    '\x1b[31mDec  5 12:00:01.030 deadline-lens.104 cycles 1 42 5 ' + record(2, 20, 21, 22, 25) + '\x1b[0m',
    'Dec  5 12:00:02.030 deadline-lens.104 cycles 42 SLOG2_WARNING ' + record(3, 30, 31, 36, 34),
    'Dec  5 12:00:03.030 deadline-lens.104 cycles 42 message references DL1 in normal log text',
  ].join('\r\n'));
  assert.equal(result.ignoredLineCount, 3);
  assert.equal(result.issues.length, 0);
  assert.equal(result.runs.length, 1);
  assert.deepEqual(result.runs[0].cycles.map((cycle) => cycle.cycle), [1, 2, 3]);
});

test('warns about an unsupported prefix without importing the record or flagging prose', () => {
  const result = parseLog([
    prefixed(record(1, 10, 11, 12, 14)),
    'logger mentions DL1 in passing',
    'otherDL1 cycle=2',
    '[worker] ' + record(2, 20, 21, 27, 24),
    prefixed(record(3, 30, 31, 36, 34)),
  ].join('\r\n'));
  assert.deepEqual(result.issues.map(issue => issue.line), [4]);
  assert.match(result.issues[0].message, /DL1 record skipped.*unsupported prefix/i);
  assert.equal(result.ignoredLineCount, 2);
  assert.equal(result.runs.length, 1);
  assert.deepEqual(result.runs[0].cycles.map(cycle => cycle.cycle), [1, 3]);
  assert.equal(result.runs[0].missingCycles, 1);
});

test('groups interleaved PIDs and buffers and starts a new run when a cycle counter resets', () => {
  const result = parseLog([
    prefixed(record(4, 10, 11, 12, 14), '1200', 'cycles*'),
    prefixed(record(1, 11, 12, 13, 15), '1201'),
    prefixed(record(1, 12, 13, 14, 16), '1200', 'other-cycles'),
    prefixed(record(6, 20, 21, 22, 25), '1200'),
    prefixed(record(4, 10, 11, 12, 14), '1200'),
    prefixed(record(1, 30, 31, 32, 35), '1200'),
  ].join('\n'));
  assert.deepEqual(result.runs.map((run) => [run.pid, run.buffer, run.firstCycle, run.lastCycle, run.missingCycles]), [
    ['1200', 'cycles', 4, 6, 4], ['1201', 'cycles', 1, 1, 0],
    ['1200', 'other-cycles', 1, 1, 0], ['1200', 'cycles', 1, 1, 0],
  ]);
  assert.deepEqual(result.issues.map((issue) => issue.line), [5]);
  assert.match(result.issues[0].message, /Duplicate/);
});

test('invalid events report the input line while unrelated stderr or header text is ignored', () => {
  const result = parseLog([
    'slog2info: buffer does not exist',
    'DL1 incomplete line',
    prefixed(record(1, 10, 9, 12, 14)),
    record(2, 10, 11, 9, 14),
    record(3, 10, 11, 12, 10),
    record(0, 10, 11, 12, 14),
    record('9007199254740992', 10, 11, 12, 14),
    record(7, '18446744073709551616', 11, 12, 14),
    record(8, '184467440737095516160', 11, 12, 14),
    prefixed(record(9, 10, 11, 12, 14)),
    '',
  ].join('\n'));
  assert.equal(result.ignoredLineCount, 1);
  assert.deepEqual(result.issues.map((issue) => issue.line), [2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(result.runs.length, 1);
  assert.equal(result.runs[0].cycles[0].line, 10);
});

test('empty input yields no runs and empty summaries expose unavailable measurements', () => {
  assert.deepEqual(parseLog('\r\n  \r'), { runs: [], issues: [], ignoredLineCount: 0 });
  assert.deepEqual(summarize([]), {
    count: 0, misses: 0, missRate: 0, p95ResponseMs: null,
    worstSlackMs: null, maxWakeMs: null, maxRunMs: null,
  });
});

test('the bundled comparison explains why P95 can rise with the same miss count', () => {
  const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
  const comparison = html.split(/<\/?details\b/).find(section => section.includes('Bundled capture timings'));
  assert.match(comparison, /finish even later.*P95 response time can rise.*miss count stays the same/);
});

test('comparison rows match the bundled captures in column order', () => {
  const html = readFileSync(join(__dirname, '../index.html'), 'utf8');
  const runs = ['demo', 'qnx-8-guest'].map(name =>
    parseLog(readFileSync(join(__dirname, '../samples', name + '-slog2info.txt'), 'utf8')).runs[0]);
  for (const [cycle, field] of [[9, 'runMs'], [16, 'wakeMs']]) {
    const cells = runs.map(run => run.cycles.find(c => c.cycle === cycle)[field].toFixed(3));
    assert.ok(html.includes(cells.map(ms => `<td>${ms} ms</td>`).join('')));
  }
});

test('both dashboards expose distinct count and percentage as one accessible summary', () => {
  const { runInNewContext } = require('node:vm');
  const variants = [
    [readFileSync(join(__dirname, '../index.html'), 'utf8'), readFileSync(join(__dirname, '../dashboard.js'), 'utf8')],
    [readFileSync(join(__dirname, '../docs/try-it.html'), 'utf8'), readFileSync(join(__dirname, '../docs/try-it.html'), 'utf8')],
  ];
  for (const [html, source] of variants) {
    assert.match(html, /id="stat-misses" aria-hidden="true"/);
    assert.match(html, /id="stat-rate" aria-hidden="true"/);
    assert.match(html, /id="stat-misses-summary" class="sr-only"/);
    const render = source.slice(source.indexOf('function renderSummary()'), source.indexOf('function renderView()'));
    for (const [log, expected, count, rate] of [
      [sampleLog, '8 missed cycles of 48 (16.7%)', '8', '16.7%'],
      [record(1, 10, 11, 15, 14), '1 missed cycle of 1 (100.0%)', '1', '100.0%'],
      [record(1, 10, 11, 12, 14), '0 missed cycles of 1 (0.0%)', '0', '0.0%'],
    ]) {
      const elements = new Map();
      const run = parseLog(log).runs[0];
      runInNewContext(render + '\nrenderSummary();', {
        state: { run, capture: { issues: [] } },
        summarize, integer: new Intl.NumberFormat('en-US'), formatMs: String,
        byId: id => {
          if (!elements.has(id)) elements.set(id, { replaceChildren() {} });
          return elements.get(id);
        },
      });
      assert.equal(elements.get('stat-misses-summary').textContent, expected);
      assert.equal(elements.get('stat-misses').textContent, count);
      assert.equal(elements.get('stat-rate').textContent, rate);
    }
  }
});
