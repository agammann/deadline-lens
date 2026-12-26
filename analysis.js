(function exposeDeadlineLens() {
  'use strict';

  const payloadPattern = /^DL1[ \t]+cycle=(\d+)[ \t]+release_ns=(\d+)[ \t]+start_ns=(\d+)[ \t]+finish_ns=(\d+)[ \t]+deadline_ns=(\d+)$/;
  const slogPattern = /^(?:[A-Z][a-z]{2}[ \t]+\d{1,2}[ \t]+\d{2}:\d{2}:\d{2}\.\d{3}|-?\d+\.\d{3})[ \t]+(?<set>[^\s]+)\.(?<pid>\d+)[ \t]+(?<buffer>[^\s*]+)\*?[ \t]+\d+(?:[ \t]+\d+)?(?:[ \t]+(?:[0-7]|SLOG2_[A-Z0-9]+))?[ \t]+(?<payload>DL1(?:[ \t]+.*)?)$/;
  const controlSequence = /\x1b\[[0-?]*[ -/]*[@-~]/g;
  const uint64Max = (1n << 64n) - 1n;

  function toMilliseconds(nanoseconds) {
    return Number(nanoseconds) / 1_000_000;
  }

  function interpretCycle(payload, line) {
    const match = payloadPattern.exec(payload);
    if (!match) {
      return 'Expected a DL1 record with cycle, release_ns, start_ns, finish_ns and deadline_ns.';
    }
    const fields = match.slice(1);
    if (fields.some((value) => value.length > 20)) {
      return 'A DL1 field is outside the supported integer range.';
    }

    const [cycleId, releaseNs, startNs, finishNs, deadlineNs] = fields.map(BigInt);
    if (cycleId < 1n || cycleId > BigInt(Number.MAX_SAFE_INTEGER)
        || [releaseNs, startNs, finishNs, deadlineNs].some((value) => value > uint64Max)) {
      return 'A DL1 field is outside the supported integer range.';
    }
    if (startNs < releaseNs || finishNs < startNs || deadlineNs <= releaseNs) {
      return 'Timestamps must satisfy release ≤ start ≤ finish and release < deadline.';
    }

    const wakeNs = startNs - releaseNs;
    const runNs = finishNs - startNs;
    const responseNs = finishNs - releaseNs;
    const budgetNs = deadlineNs - releaseNs;
    const slackNs = deadlineNs - finishNs;
    const late = slackNs < 0n;
    let cause = 'on-time';
    if (late) {
      if (startNs >= deadlineNs) cause = 'late-start';
      else if (runNs > budgetNs) cause = 'long-work';
      else cause = 'combined';
    }
    return {
      cycle: Number(cycleId), releaseNs, startNs, finishNs, deadlineNs, line,
      wakeMs: toMilliseconds(wakeNs), runMs: toMilliseconds(runNs),
      responseMs: toMilliseconds(responseNs), budgetMs: toMilliseconds(budgetNs),
      slackMs: toMilliseconds(slackNs), late, cause,
    };
  }

  function parseLog(text) {
    const runs = [];
    const issues = [];
    const streams = new Map();
    let ignoredLineCount = 0;

    for (const [index, rawLine] of text.split(/\r\n|\r|\n/).entries()) {
      const line = index + 1;
      const clean = rawLine.replace(controlSequence, '').trim();
      if (!clean) continue;

      const prefix = slogPattern.exec(clean)?.groups;
      const payload = prefix?.payload ?? clean;
      if (!/^DL1(?:[ \t]|$)/.test(payload)) {
        if (/\bDL1[ \t]+cycle=/.test(clean)) {
          issues.push({ line, message: 'DL1 record skipped due to an unsupported prefix. Check the slog2info format or paste the raw record.' });
        } else {
          ignoredLineCount++;
        }
        continue;
      }

      const cycle = interpretCycle(payload, line);
      if (typeof cycle === 'string') {
        issues.push({ line, message: cycle });
        continue;
      }

      const key = prefix ? JSON.stringify([prefix.set, prefix.pid, prefix.buffer]) : '';
      if (!streams.has(key)) streams.set(key, { current: null, number: 0, seen: new Set() });
      const stream = streams.get(key);
      const signature = [cycle.cycle, cycle.releaseNs, cycle.startNs, cycle.finishNs, cycle.deadlineNs].join('/');
      if (stream.seen.has(signature)) {
        issues.push({ line, message: 'Duplicate DL1 record skipped.' });
        continue;
      }
      stream.seen.add(signature);

      let run = stream.current;
      const previous = run?.cycles.at(-1);
      if (!previous || cycle.cycle <= previous.cycle || cycle.releaseNs <= previous.releaseNs) {
        stream.number++;
        run = {
          id: `run-${runs.length + 1}`,
          label: `${prefix ? `${prefix.set}.${prefix.pid}/${prefix.buffer}` : 'Raw records'} · Run ${stream.number}`,
          pid: prefix ? prefix.pid : null,
          bufferSet: prefix?.set ?? null,
          buffer: prefix?.buffer ?? null,
          firstCycle: cycle.cycle,
          lastCycle: cycle.cycle,
          missingCycles: 0,
          cycles: [],
        };
        stream.current = run;
        runs.push(run);
      }

      cycle.offsetMs = toMilliseconds(cycle.releaseNs - (run.cycles[0]?.releaseNs ?? cycle.releaseNs));
      run.cycles.push(cycle);
      run.lastCycle = cycle.cycle;
      run.missingCycles = run.lastCycle - run.cycles.length;
    }

    return { runs, issues, ignoredLineCount };
  }

  function summarize(cycles) {
    const responses = [];
    let misses = 0;
    let worstSlackMs = null;
    let maxWakeMs = null;
    let maxRunMs = null;
    for (const cycle of cycles) {
      responses.push(cycle.responseMs);
      if (cycle.late) misses++;
      worstSlackMs = Math.min(worstSlackMs ?? Infinity, cycle.slackMs);
      maxWakeMs = Math.max(maxWakeMs ?? 0, cycle.wakeMs);
      maxRunMs = Math.max(maxRunMs ?? 0, cycle.runMs);
    }
    responses.sort((a, b) => a - b);
    const count = responses.length;
    return {
      count,
      misses,
      missRate: count ? misses / count : 0,
      p95ResponseMs: count ? responses[Math.ceil(count * 0.95) - 1] : null,
      worstSlackMs, maxWakeMs, maxRunMs,
    };
  }

  function buildSampleLog() {
    const lines = ['# Synthetic Deadline Lens sample in QNX 8.0 slog2info format'];
    const elapsedBase = 91_000_000_000;
    const wallClockBase = Date.UTC(2026, 11, 5, 20, 0, 0);
    const extraWorkUs = new Map([[8, 9_000], [9, 12_000]]);
    const extraWakeUs = new Map([[16, 10_000], [17, 8_000]]);
    for (let cycle = 1; cycle <= 48; cycle++) {
      const phase = (cycle - 1) % 24 + 1;
      const release = elapsedBase + (cycle - 1) * 25_000_000;
      const wakeUs = 120 + (cycle * 73) % 490 + (extraWakeUs.get(phase) ?? 0);
      const workUs = 3_010 + (cycle * 41) % 220 + (extraWorkUs.get(phase) ?? 0);
      const start = release + wakeUs * 1_000;
      const finish = start + workUs * 1_000;
      const deadline = release + 8_000_000;
      const clock = new Date(wallClockBase + Math.floor((finish - elapsedBase) / 1_000_000))
        .toISOString().slice(11, 23);
      const buffer = cycle === 1 ? 'cycles*' : 'cycles ';
      lines.push(`Dec  5 ${clock}   deadline-lens.4104   ${buffer}   42   DL1 cycle=${cycle} release_ns=${release} start_ns=${start} finish_ns=${finish} deadline_ns=${deadline}`);
    }
    return lines.join('\n') + '\n';
  }

  const api = Object.freeze({ parseLog, summarize, sampleLog: buildSampleLog() });
  if (typeof module === 'object' && module.exports) module.exports = api;
  else globalThis.DeadlineLens = api;
})();
