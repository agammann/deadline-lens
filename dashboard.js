'use strict';

const { parseLog, summarize, sampleLog } = globalThis.DeadlineLens;
const demoCapture = parseLog(sampleLog);
const demoUrl = URL.createObjectURL(new Blob([sampleLog], { type: 'text/plain;charset=utf-8' }));
const byId = (id) => document.getElementById(id);
const integer = new Intl.NumberFormat('en-US');
const milliseconds = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 3,
  maximumFractionDigits: 6,
});
const narrow = window.matchMedia('(max-width: 640px)');
const importDialog = byId('import-dialog');
const importForm = byId('import-form');
const fileInput = byId('capture-file');
const textInput = byId('capture-text');
const runSelect = byId('run-select');
const chart = byId('chart');
const rowContainer = byId('cycle-rows');
const tableScroller = rowContainer.closest('.table-scroll');
const maxCaptureBytes = 12 * 1024 * 1024;

const state = {
  capture: null,
  source: '',
  run: null,
  selected: null,
  missesOnly: false,
  page: 0,
};

function element(tag, name, content) {
  const node = document.createElement(tag);
  if (name) node.className = name;
  if (content !== undefined) node.textContent = content;
  return node;
}

function formatMs(value, signed = false) {
  if (value === null) return '–';
  const sign = value < 0 ? '−' : signed && value > 0 ? '+' : '';
  return sign + milliseconds.format(Math.abs(value)) + ' ms';
}

function status(cycle, concise = false) {
  const label = cycle.late ? (concise ? 'Missed' : 'Missed deadline') : 'On time';
  return element('span', cycle.late ? 'status missed' : 'status', label);
}

function visibleCycles() {
  const cycles = state.run.cycles;
  return state.missesOnly ? cycles.filter((cycle) => cycle.late) : cycles;
}

function pageSize() {
  return narrow.matches ? 24 : 48;
}

function loadCapture(capture, name) {
  state.capture = capture;
  state.source = name;
  byId('source-name').textContent = name;
  byId('source-name').title = name;
  runSelect.replaceChildren(...capture.runs.map((run) => new Option(run.label, run.id)));
  runSelect.disabled = capture.runs.length === 1;
  runSelect.value = capture.runs[0].id;
  selectRun(capture.runs[0]);
}

function selectRun(run) {
  state.run = run;
  state.missesOnly = false;
  state.page = 0;
  state.selected = run.cycles.slice(0, pageSize()).find((cycle) => cycle.late) ?? run.cycles[0];
  renderSummary();
  renderView();
  byId('announcement').textContent = state.source + '. ' + run.cycles.length + ' cycles loaded.';
}

function renderSummary() {
  const summary = summarize(state.run.cycles);
  byId('stat-count').textContent = integer.format(summary.count);
  byId('stat-misses').textContent = integer.format(summary.misses);
  const rate = (summary.missRate * 100).toFixed(1) + '%';
  byId('stat-rate').textContent = rate;
  byId('stat-misses-summary').textContent = integer.format(summary.misses) +
    (summary.misses === 1 ? ' missed cycle of ' : ' missed cycles of ') +
    integer.format(summary.count) + ' (' + rate + ')';
  byId('stat-p95').textContent = formatMs(summary.p95ResponseMs);
  byId('stat-slack').textContent = formatMs(summary.worstSlackMs, true);

  const issues = state.capture.issues;
  const messages = issues.slice(0, 12).map(({ line, message }) => 'Line ' + line + ' — ' + message);
  if (issues.length > messages.length) {
    messages.push((issues.length - messages.length) + ' additional line issues.');
  }
  if (state.run.missingCycles) {
    const missing = state.run.missingCycles;
    messages.unshift(integer.format(missing) + (missing === 1 ? ' cycle ID is' : ' cycle IDs are') +
      ' absent between cycle 1 and the last observed cycle. Only observed cycles are included in the metrics.');
  }
  byId('capture-notes').hidden = messages.length === 0;
  byId('capture-notes').open = issues.length > 0;
  byId('capture-summary').textContent = 'Capture notes (' + (issues.length + Number(state.run.missingCycles > 0)) + ')';
  byId('capture-messages').replaceChildren(...messages.map((message) => element('li', '', message)));
}

function renderView() {
  const cycles = visibleCycles();
  const size = pageSize();
  const pageCount = Math.max(1, Math.ceil(cycles.length / size));
  state.page = Math.min(state.page, pageCount - 1);
  const start = state.page * size;
  const page = cycles.slice(start, start + size);
  if (!page.includes(state.selected)) state.selected = page[0] ?? null;

  byId('all-cycles').setAttribute('aria-pressed', String(!state.missesOnly));
  byId('misses-only').setAttribute('aria-pressed', String(state.missesOnly));
  byId('previous-page').disabled = state.page === 0;
  byId('next-page').disabled = state.page >= pageCount - 1;
  byId('page-current').textContent = (state.page + 1) + ' / ' + pageCount;
  byId('page-range').textContent = cycles.length
    ? integer.format(start + 1) + '–' + integer.format(start + page.length) + ' of ' + integer.format(cycles.length) + (state.missesOnly ? ' misses' : ' cycles')
    : '0 misses';
  byId('export').disabled = cycles.length === 0;

  renderChart(page);
  renderRows(page);
  revealSelectedRow();
  renderInspector();
}

function chartScale(cycles) {
  const maximum = cycles.reduce((limit, cycle) => Math.max(limit, cycle.responseMs, cycle.budgetMs), 0);
  const target = maximum / 5;
  const magnitude = 10 ** Math.floor(Math.log10(target));
  const multiple = [1, 2, 2.5, 5, 10].find((candidate) => candidate * magnitude >= target);
  const step = multiple * magnitude;
  const tickCount = Math.ceil(maximum / step);
  return { step, tickCount, top: step * tickCount };
}

function chartSegment(kind, start, end, scale) {
  const segment = element('span', 'bar-segment ' + kind);
  segment.style.bottom = (100 * start / scale) + '%';
  segment.style.height = (100 * (end - start) / scale) + '%';
  return segment;
}

function renderChart(cycles) {
  byId('deadline-label').textContent = 'Deadline';
  if (!cycles.length) {
    chart.replaceChildren(element('p', 'empty-chart', 'No deadline misses in this run.'));
    return;
  }

  const plot = element('div', 'plot');
  plot.append(element('span', 'y-title', 'Time (ms)'));
  const scale = chartScale(cycles);
  const tickFormat = new Intl.NumberFormat('en-US', {
    maximumSignificantDigits: 4,
    notation: scale.top >= 1e6 ? 'compact' : 'standard',
  });
  for (let index = 0; index <= scale.tickCount; index++) {
    const tick = element('div', 'y-tick');
    tick.style.bottom = (100 * index / scale.tickCount) + '%';
    tick.append(element('span', '', tickFormat.format(index * scale.step)));
    plot.append(tick);
  }

  const bars = element('div', 'bars');
  bars.setAttribute('role', 'group');
  bars.setAttribute('aria-label', 'Select a cycle to inspect its timing');
  const labelStep = Math.max(1, Math.ceil(cycles.length / (narrow.matches ? 6 : 13)));
  for (const [index, cycle] of cycles.entries()) {
    const bar = element('button', 'bar');
    bar.type = 'button';
    bar.dataset.cycle = cycle.cycle;
    bar.style.setProperty('--response-height', (100 * cycle.responseMs / scale.top) + '%');
    bar.setAttribute('aria-pressed', String(cycle === state.selected));
    const label = 'Cycle ' + cycle.cycle + ', ' + formatMs(cycle.responseMs) + ' response, ' + (cycle.late ? 'missed deadline' : 'on time');
    bar.setAttribute('aria-label', label);
    bar.title = label;
    const wake = chartSegment('wake', 0, cycle.wakeMs, scale.top);
    const work = chartSegment('run', cycle.wakeMs, cycle.responseMs, scale.top);
    bar.append(wake, work);
    if (cycle.late) bar.append(chartSegment('over', cycle.budgetMs, cycle.responseMs, scale.top));
    const tick = element('span', index % labelStep === 0 ? 'x-tick regular-tick' : 'x-tick', cycle.cycle);
    tick.setAttribute('aria-hidden', 'true');
    bar.append(tick);
    bar.addEventListener('click', () => selectCycle(cycle));
    bars.append(bar);
  }
  plot.append(bars);

  for (let start = 0; start < cycles.length;) {
    const budget = cycles[start].budgetMs;
    let end = start + 1;
    while (end < cycles.length && cycles[end].budgetMs === budget) end++;
    const line = element('span', 'budget-line');
    line.style.bottom = (100 * budget / scale.top) + '%';
    line.style.left = (100 * start / cycles.length) + '%';
    line.style.width = (100 * (end - start) / cycles.length) + '%';
    plot.append(line);
    if (start === 0 && end === cycles.length) byId('deadline-label').textContent = 'Deadline (' + formatMs(budget) + ')';
    start = end;
  }
  chart.replaceChildren(plot);
}

function renderRows(cycles) {
  const rows = cycles.map((cycle) => {
    const row = element('tr');
    const cycleCell = element('td');
    const button = element('button', 'cycle-select', integer.format(cycle.cycle));
    button.type = 'button';
    button.dataset.cycle = cycle.cycle;
    button.setAttribute('aria-label', 'Inspect cycle ' + cycle.cycle);
    button.setAttribute('aria-pressed', String(cycle === state.selected));
    button.addEventListener('click', () => selectCycle(cycle));
    cycleCell.append(button);
    const statusCell = element('td');
    statusCell.append(status(cycle, true));
    row.append(cycleCell, element('td', '', formatMs(cycle.wakeMs)),
      element('td', '', formatMs(cycle.runMs)), element('td', '', formatMs(cycle.responseMs)),
      element('td', '', formatMs(cycle.slackMs, true)), statusCell);
    return row;
  });
  if (!rows.length) {
    const row = element('tr');
    const cell = element('td', 'empty-table', 'No matching cycles.');
    cell.colSpan = 6;
    row.append(cell);
    rows.push(row);
  }
  rowContainer.replaceChildren(...rows);
  tableScroller.scrollTop = 0;
}

function inspectorDescription(cycle) {
  switch (cycle.cause) {
    case 'late-start':
      return ['Late start', 'The deadline was reached before work began.'];
    case 'long-work':
      return ['Long execution', 'Execution alone exceeded the full time budget.'];
    case 'combined':
      return ['Combined timing', 'Wake delay and execution together exceeded the time budget.'];
    default:
      return ['Within budget', 'The cycle finished within its deadline.'];
  }
}

function renderInspector() {
  const content = byId('inspector-content');
  const cycle = state.selected;
  if (!cycle) {
    content.replaceChildren(element('p', 'inspector-empty', 'Select a cycle to see its timing.'));
    return;
  }

  const metrics = element('dl', 'cycle-metrics');
  const measurements = [
    ['Wake delay', formatMs(cycle.wakeMs)], ['Execution', formatMs(cycle.runMs)],
    ['Response (total)', formatMs(cycle.responseMs)], ['Slack', formatMs(cycle.slackMs, true)],
    ['Deadline budget', formatMs(cycle.budgetMs)],
  ];
  for (const [label, value] of measurements) {
    const item = element('div');
    item.append(element('dt', '', label), element('dd', '', value));
    metrics.append(item);
  }
  const [title, explanation] = inspectorDescription(cycle);
  const diagnosis = element('div', 'diagnosis');
  diagnosis.append(element('strong', '', title), element('p', '', explanation));
  if (state.capture === demoCapture) {
    const link = element('a', 'link-button', 'Raw demo log (new tab)');
    link.href = demoUrl;
    link.target = '_blank';
    link.rel = 'noopener';
    diagnosis.append(link, ' · line ' + cycle.line);
  }
  content.replaceChildren(element('h3', '', 'Cycle ' + integer.format(cycle.cycle)), status(cycle), metrics, diagnosis);
}

function revealSelectedRow() {
  const row = rowContainer.querySelector('[aria-pressed="true"]')?.closest('tr');
  if (!row) return;
  const bounds = tableScroller.getBoundingClientRect();
  const rowBounds = row.getBoundingClientRect();
  const headerBottom = bounds.top + rowContainer.parentElement.tHead.offsetHeight;
  if (rowBounds.top < headerBottom) tableScroller.scrollTop -= headerBottom - rowBounds.top;
  if (rowBounds.bottom > bounds.bottom) tableScroller.scrollTop += rowBounds.bottom - bounds.bottom;
}

function selectCycle(cycle) {
  state.selected = cycle;
  for (const node of document.querySelectorAll('[data-cycle]')) {
    node.setAttribute('aria-pressed', String(node.dataset.cycle === String(cycle.cycle)));
  }
  revealSelectedRow();
  renderInspector();
  byId('announcement').textContent = 'Selected cycle ' + cycle.cycle + '. ' + (cycle.late ? 'Missed deadline.' : 'On time.');
}

function setFilter(missesOnly) {
  if (state.missesOnly === missesOnly) return;
  state.missesOnly = missesOnly;
  state.page = 0;
  renderView();
}

function exportCsv() {
  const header = 'cycle,release_ns,start_ns,finish_ns,deadline_ns,wake_ns,execution_ns,response_ns,slack_ns,status,classification';
  const records = visibleCycles().map((cycle) => [
    cycle.cycle, cycle.releaseNs, cycle.startNs, cycle.finishNs, cycle.deadlineNs,
    cycle.startNs - cycle.releaseNs, cycle.finishNs - cycle.startNs,
    cycle.finishNs - cycle.releaseNs, cycle.deadlineNs - cycle.finishNs,
    cycle.late ? 'missed' : 'on-time', cycle.cause,
  ].join(','));
  const url = URL.createObjectURL(new Blob([[header, ...records].join('\r\n') + '\r\n'], { type: 'text/csv;charset=utf-8' }));
  const download = element('a');
  download.href = url;
  download.download = 'deadline-lens-' + state.run.id + (state.missesOnly ? '-misses' : '') + '.csv';
  document.body.append(download);
  download.click();
  download.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function readCapture(file) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const utf16 = (bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff);
  const encoding = utf16 ? (bytes[0] === 0xff ? 'utf-16le' : 'utf-16be') : 'utf-8';
  return new TextDecoder(encoding).decode(bytes);
}

function importError(message) {
  const notice = byId('import-error');
  notice.textContent = message;
  notice.hidden = false;
}

byId('load-demo').addEventListener('click', () => loadCapture(demoCapture, 'Synthetic demo'));
byId('open-import').addEventListener('click', () => {
  importForm.reset();
  byId('import-error').hidden = true;
  importDialog.showModal();
});
byId('close-import').addEventListener('click', () => importDialog.close());
fileInput.addEventListener('change', () => {
  if (fileInput.files.length) textInput.value = '';
});
textInput.addEventListener('input', () => {
  if (textInput.value.trim()) fileInput.value = '';
});
importForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const file = fileInput.files[0];
  const pasted = textInput.value;
  const submit = importForm.querySelector('[type=submit]');
  if (submit.disabled) return;
  if (!file && !pasted.trim()) {
    importError('Choose a capture file or paste the log text.');
    return;
  }
  if ((file?.size ?? new Blob([pasted]).size) > maxCaptureBytes) {
    importError('Choose a capture of 12 MB or less.');
    return;
  }

  submit.disabled = true;
  byId('import-error').hidden = true;
  try {
    const raw = file ? await readCapture(file) : pasted;
    if (!importDialog.open || (file && fileInput.files[0] !== file)) return;
    const capture = parseLog(raw);
    if (!capture.runs.length) {
      const issue = capture.issues[0];
      importError(issue ? 'Line ' + issue.line + ' — ' + issue.message : 'No DL1 cycle records were found in this capture.');
      return;
    }
    loadCapture(capture, file?.name ?? 'Pasted capture');
    importDialog.close();
  } catch {
    if (importDialog.open) importError('The capture could not be read. Open a text export or paste its contents.');
  } finally {
    submit.disabled = false;
  }
});

runSelect.addEventListener('change', () => {
  selectRun(state.capture.runs.find((run) => run.id === runSelect.value));
});
byId('all-cycles').addEventListener('click', () => setFilter(false));
byId('misses-only').addEventListener('click', () => setFilter(true));
byId('previous-page').addEventListener('click', () => { state.page--; renderView(); });
byId('next-page').addEventListener('click', () => { state.page++; renderView(); });
byId('export').addEventListener('click', exportCsv);
narrow.addEventListener('change', () => {
  const index = visibleCycles().indexOf(state.selected);
  state.page = Math.max(0, Math.floor(index / pageSize()));
  renderView();
});

loadCapture(demoCapture, 'Synthetic demo');
