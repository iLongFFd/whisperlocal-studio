const state = {
  jobs: [],
  selected: null,
  pendingView: null,
  checkedJobIds: new Set(),
  view: 'txt',
  queueRunning: false
};

let nextJobId = 1;
const $ = (selector) => document.querySelector(selector);
const supported = /\.(m4a|mp3|wav|mp4|mov|aac|flac|ogg)$/i;

const languageNames = {
  '': '自动识别', zh: '中文', yue: '粤语', en: '英文', ja: '日语',
  ko: '韩语', fr: '法语', de: '德语', es: '西班牙语'
};
const channelNames = {
  auto: '自动音轨', left: '左声道', right: '右声道', mix: '普通混音', mono: '单声道'
};

async function checkService() {
  try {
    const response = await fetch('/api/health', { cache: 'no-store' });
    if (!response.ok) throw new Error();
    $('#status').className = 'status ready';
    $('#status').lastElementChild.textContent = '服务已就绪';
  } catch {
    $('#status').className = 'status error';
    $('#status').lastElementChild.textContent = '服务未就绪';
  }
}

function currentSettings() {
  const backend = $('#backend').value;
  return {
    backend,
    model: backend === 'local' ? $('#local-model').value : $('#remote-model').value.trim(),
    apiUrl: backend === 'remote' ? $('#api-url').value.trim() : '',
    apiKey: backend === 'remote' ? $('#api-key').value : '',
    inputLanguage: $('#input-language').value,
    outputLanguage: $('#output-language').value,
    audioChannel: $('#audio-channel').value
  };
}

function backendLabel(settings) {
  return settings.backend === 'local' ? `本地 ${settings.model}` : `第三方 ${settings.model}`;
}

function outputFileName(job, format = $('#export-format').value) {
  const base = job.file.name.replace(/\.[^.]+$/, '');
  return `${base}.${format}`;
}

function updateStartButton() {
  const count = state.jobs.filter((job) =>
    job.status === 'waiting' && !job.approvedToRun && !job.removed
  ).length;
  const button = $('#start-transcription');
  button.disabled = count === 0;
  button.textContent = count ? `开始转录（${count}）` : '开始转录';
}

function renderQueue() {
  const list = $('#queue-list');
  if (!state.jobs.length) {
    list.innerHTML = '<p class="empty">批量选择文件后，点击“开始转录”</p>';
    updateStartButton();
    return;
  }

  list.innerHTML = state.jobs.map((job, index) => `
    <div class="job ${job.status}" data-i="${index}">
      <div class="job-row">
        <span>♫</span>
        <span class="note">${escapeHtml(job.file.name)}<small>${backendLabel(job.settings)} · ${languageNames[job.settings.inputLanguage]} → ${job.settings.outputLanguage === 'en' ? '英文' : '原语言'} · ${channelNames[job.settings.audioChannel]}</small></span>
        <span class="job-status">${statusLabel(job)}</span>
        ${['waiting', 'working'].includes(job.status) ? `<button class="cancel-job" type="button" data-cancel="${index}">取消</button>` : ''}
      </div>
      ${job.status === 'working' ? `<div class="progress"><i style="width:${job.progress || 5}%"></i></div><div class="progress-meta">已用 ${formatElapsed(job.elapsed || 0)} · 进度为估算值</div>` : ''}
      ${job.status === 'failed' && job.error ? `<p class="job-error">${escapeHtml(job.error)}</p>` : ''}
    </div>`).join('');

  list.querySelectorAll('.cancel-job').forEach((button) => {
    button.onclick = () => cancelJob(state.jobs[Number(button.dataset.cancel)]);
  });
  updateStartButton();
}

function statusLabel(job) {
  if (job.status === 'working') return `${Math.round(job.progress || 5)}%`;
  if (job.status === 'waiting') return job.approvedToRun ? '排队中' : '待开始';
  return ({ done: '已完成', failed: '失败', canceled: '已取消' })[job.status] || job.status;
}

function completedJobs() {
  return state.jobs.filter((job) => job.status === 'done' && job.formats && !job.removed);
}

function updateResultSelection(completed = completedJobs()) {
  const completedIds = new Set(completed.map((job) => job.id));
  [...state.checkedJobIds].forEach((id) => {
    if (!completedIds.has(id)) state.checkedJobIds.delete(id);
  });

  const total = completed.length;
  const checked = state.checkedJobIds.size;
  const selectAll = $('#select-all-results');
  selectAll.disabled = total === 0;
  selectAll.checked = total > 0 && checked === total;
  selectAll.indeterminate = checked > 0 && checked < total;

  const downloadButton = $('#download-checked');
  downloadButton.disabled = checked === 0;
  downloadButton.textContent = checked ? `下载所选（${checked}）` : '下载所选';
}

function renderResults() {
  const format = $('#export-format').value;
  const completed = completedJobs();
  $('#result-count').textContent = `${completed.length} 个文件`;
  const list = $('#result-files');

  if (!completed.length) {
    list.innerHTML = '<p class="empty">转录完成后，结果文件会显示在这里</p>';
    updateResultSelection(completed);
    return;
  }

  list.innerHTML = completed.map((job) => `
    <div class="result-file${state.checkedJobIds.has(job.id) ? ' selected' : ''}" data-job-id="${job.id}">
      <input class="result-checkbox" type="checkbox" aria-label="选择 ${escapeHtml(outputFileName(job, format))}" ${state.checkedJobIds.has(job.id) ? 'checked' : ''} />
      <span class="file-icon">${format.toUpperCase()}</span>
      <span class="result-file-info">
        <span class="result-file-name">${escapeHtml(outputFileName(job, format))}</span>
        <span class="result-file-meta">${escapeHtml(job.modelUsed || job.settings.model)} · ${escapeHtml(job.detectedLanguage || '语言未知')} · ${formatBytes(job.file.size)}</span>
      </span>
      <span class="result-file-actions">
        <button class="view-file-button" type="button">查看内容</button>
        <button class="download-file-button" type="button">下载 ${format.toUpperCase()}</button>
      </span>
    </div>`).join('');

  list.querySelectorAll('.result-file').forEach((row) => {
    const job = state.jobs.find((item) => item.id === Number(row.dataset.jobId));
    row.querySelector('.result-checkbox').onchange = (event) => {
      if (event.target.checked) state.checkedJobIds.add(job.id);
      else state.checkedJobIds.delete(job.id);
      row.classList.toggle('selected', event.target.checked);
      updateResultSelection(completed);
    };
    row.querySelector('.view-file-button').onclick = () => requestView(job);
    row.querySelector('.download-file-button').onclick = () => downloadJob(job);
  });
  updateResultSelection(completed);
}

function escapeHtml(text) {
  const element = document.createElement('div');
  element.textContent = text;
  return element.innerHTML;
}

function formatElapsed(seconds) {
  const value = Math.max(0, Math.floor(seconds));
  const minutes = Math.floor(value / 60);
  const rest = value % 60;
  return minutes ? `${minutes}分${String(rest).padStart(2, '0')}秒` : `${rest}秒`;
}

function requestView(job) {
  if (!job?.formats || job.status !== 'done') return;
  state.pendingView = job;
  $('#confirm-file-name').textContent = outputFileName(job);
  const dialog = $('#view-confirm');
  if (typeof dialog.showModal === 'function') {
    dialog.returnValue = '';
    dialog.showModal();
  } else if (window.confirm(`确认查看 ${outputFileName(job)} 的内容吗？`)) {
    showJob(job);
    state.pendingView = null;
  }
}

function showJob(job) {
  if (!job?.formats || job.removed) return;
  state.selected = job;
  const selectedFormat = $('#export-format').value;
  state.view = selectedFormat === 'srt' ? 'srt' : 'txt';
  $('#result-viewer').hidden = false;
  $('#result-name').textContent = outputFileName(job, selectedFormat);
  const details = [];
  if (job.detectedLanguage) details.push(`识别语言：${job.detectedLanguage}`);
  if (job.modelUsed) details.push(`模型：${job.modelUsed}`);
  if (job.audioChannelUsed) details.push(`音轨：${channelNames[job.audioChannelUsed] || job.audioChannelUsed}`);
  $('#result-language').textContent = details.join(' · ');
  updateResult();
}

function closeViewer() {
  state.selected = null;
  $('#result-viewer').hidden = true;
  $('#result-name').textContent = '文件内容';
  $('#result-language').textContent = '';
  $('#output').value = '';
  updateDownloadButton();
}

function updateResult() {
  const job = state.selected;
  $('#output').value = job?.formats ? job.formats[state.view] : '';
  document.querySelectorAll('.tab').forEach((button) => {
    button.classList.toggle('active', button.dataset.kind === state.view);
  });
  updateDownloadButton();
}

function updateDownloadButton() {
  const format = $('#export-format').value;
  const button = $('#download-selected');
  button.textContent = `下载 ${format.toUpperCase()}`;
  button.disabled = !state.selected?.formats?.[format];
}

function startProgress(job) {
  job.startedAt = Date.now();
  job.progress = 5;
  job.elapsed = 0;
  const rate = job.settings.backend === 'remote' ? 1.1 : job.settings.model === 'small' ? 0.45 : 0.22;
  job.timer = setInterval(() => {
    job.elapsed = (Date.now() - job.startedAt) / 1000;
    job.progress = Math.min(92, Math.max(job.progress, 5 + job.elapsed * rate));
    renderQueue();
  }, 1000);
}

async function transcribe(job) {
  job.status = 'working';
  job.controller = new AbortController();
  startProgress(job);
  renderQueue();
  try {
    const result = await request(job.file, job.settings, job.controller.signal);
    const text = (result.text || '').trim();
    if (!text) {
      throw new Error(`模型没有识别到文字。文件大小：${formatBytes(job.file.size)}。请检查人声、输入语言或音轨设置。`);
    }
    job.detectedLanguage = languageNames[result.language] || result.language || '未知';
    job.audioChannelUsed = result.audio_channel_used;
    job.modelUsed = result.model_used || job.settings.model;
    job.formats = buildFormats(result);
    job.progress = 100;
    job.status = 'done';
  } catch (error) {
    if (error?.name === 'AbortError') {
      job.status = 'canceled';
      job.error = '任务已取消。';
    } else {
      job.status = 'failed';
      job.error = error instanceof Error ? error.message : String(error);
    }
  } finally {
    clearInterval(job.timer);
    job.controller = null;
  }

  if (!job.removed) {
    renderQueue();
    renderResults();
  }
}

async function pumpQueue() {
  if (state.queueRunning) return;
  state.queueRunning = true;
  try {
    let next;
    while ((next = state.jobs.find((job) =>
      job.status === 'waiting' && job.approvedToRun && !job.removed
    ))) {
      await transcribe(next);
    }
  } finally {
    state.queueRunning = false;
    renderQueue();
  }
}

function startTranscription() {
  const pending = state.jobs.filter((job) =>
    job.status === 'waiting' && !job.approvedToRun && !job.removed
  );
  if (!pending.length) return;
  pending.forEach((job) => { job.approvedToRun = true; });
  renderQueue();
  pumpQueue();
}

function cancelJob(job) {
  if (!job) return;
  if (job.status === 'waiting') {
    job.status = 'canceled';
    job.error = '任务已取消。';
    renderQueue();
    return;
  }
  if (job.status === 'working') job.controller?.abort();
}

function formatBytes(bytes) {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function formatTime(seconds, separator = ',') {
  const milliseconds = Math.max(0, Math.round(Number(seconds || 0) * 1000));
  const hours = String(Math.floor(milliseconds / 3600000)).padStart(2, '0');
  const minutes = String(Math.floor((milliseconds % 3600000) / 60000)).padStart(2, '0');
  const secs = String(Math.floor((milliseconds % 60000) / 1000)).padStart(2, '0');
  const millis = String(milliseconds % 1000).padStart(3, '0');
  return `${hours}:${minutes}:${secs}${separator}${millis}`;
}

function joinSegmentText(current, next) {
  if (!current) return next;
  const needsSpace = /[A-Za-z0-9]$/.test(current) && /^[A-Za-z0-9]/.test(next);
  return `${current}${needsSpace ? ' ' : ''}${next}`;
}

function buildReadableText(result) {
  const segments = (result.segments || []).filter((segment) => segment.text?.trim());
  if (!segments.length) return (result.text || '').trim();

  const paragraphs = [];
  let paragraph = '';
  let segmentCount = 0;

  segments.forEach((segment, index) => {
    const text = segment.text.trim();
    const next = segments[index + 1];
    const pauseAfter = next ? Math.max(0, Number(next.start || 0) - Number(segment.end || 0)) : 0;
    paragraph = joinSegmentText(paragraph, text);
    segmentCount += 1;

    const endsSentence = /[。！？!?；;.]$/.test(text);
    const reachedNaturalLength = paragraph.length >= 100 && endsSentence;
    const reachedHardLimit = paragraph.length >= 220 || segmentCount >= 6;
    const hasClearPause = pauseAfter >= 2 && segmentCount >= 3;
    const isLast = index === segments.length - 1;

    if (reachedNaturalLength || reachedHardLimit || hasClearPause || isLast) {
      paragraphs.push(paragraph);
      paragraph = '';
      segmentCount = 0;
    }
  });

  return paragraphs.join('\n\n');
}

function buildFormats(result) {
  const segments = result.segments || [];
  const txt = buildReadableText(result);
  const srt = segments.map((segment, index) =>
    `${index + 1}\n${formatTime(segment.start)} --> ${formatTime(segment.end)}\n${segment.text.trim()}\n`
  ).join('\n');
  const vtt = `WEBVTT\n\n${segments.map((segment) =>
    `${formatTime(segment.start, '.')} --> ${formatTime(segment.end, '.')}\n${segment.text.trim()}\n`
  ).join('\n')}`;
  const tsv = `start\tend\ttext\n${segments.map((segment) =>
    `${Math.round(segment.start * 1000)}\t${Math.round(segment.end * 1000)}\t${segment.text.trim().replaceAll('\t', ' ')}`
  ).join('\n')}`;
  return { txt, srt, vtt, tsv, json: JSON.stringify(result, null, 2) };
}

async function request(file, settings, signal) {
  const params = new URLSearchParams({
    task: settings.outputLanguage === 'en' ? 'translate' : 'transcribe',
    output: 'json', encode: 'true', vad_filter: 'false', audio_channel: settings.audioChannel
  });
  if (settings.inputLanguage) params.set('language', settings.inputLanguage);
  const form = new FormData();
  form.append('audio_file', file);
  form.append('backend', settings.backend);
  form.append('model', settings.model);
  form.append('api_url', settings.apiUrl);
  form.append('api_key', settings.apiKey);
  const response = await fetch(`/api/asr?${params}`, { method: 'POST', body: form, signal });
  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`转写服务返回 ${response.status}：${detail.slice(0, 280)}`);
  }
  return response.json();
}

async function addFiles(files) {
  const valid = [...files].filter((file) => supported.test(file.name));
  if (!valid.length) {
    alert('请选择支持的音频或视频文件。');
    return;
  }
  const settings = currentSettings();
  if (settings.backend === 'remote' && (!settings.apiUrl || !settings.apiKey || !settings.model)) {
    alert('第三方模式需要填写 API 地址、模型名称和 API Key。');
    return;
  }
  const jobs = valid.map((file) => ({
    id: nextJobId++,
    file,
    settings: { ...settings },
    status: 'waiting',
    approvedToRun: false,
    progress: 0
  }));
  state.jobs.push(...jobs);
  renderQueue();
}

function downloadJob(job) {
  const format = $('#export-format').value;
  if (!job?.formats?.[format]) return;
  const blob = new Blob([job.formats[format]], { type: 'text/plain;charset=utf-8' });
  const anchor = document.createElement('a');
  anchor.href = URL.createObjectURL(blob);
  anchor.download = outputFileName(job, format);
  anchor.click();
  URL.revokeObjectURL(anchor.href);
}

function downloadSelected() {
  downloadJob(state.selected);
}

function downloadCheckedJobs() {
  const jobs = completedJobs().filter((job) => state.checkedJobIds.has(job.id));
  jobs.forEach((job) => downloadJob(job));
}

function updateBackendFields() {
  const remote = $('#backend').value === 'remote';
  $('#remote-settings').hidden = !remote;
  $('#local-model-field').hidden = remote;
}

$('#files').onchange = (event) => {
  addFiles(event.target.files);
  event.target.value = '';
};

const zone = $('#dropzone');
['dragenter', 'dragover'].forEach((eventName) => zone.addEventListener(eventName, (event) => {
  event.preventDefault();
  zone.classList.add('dragging');
}));
['dragleave', 'drop'].forEach((eventName) => zone.addEventListener(eventName, (event) => {
  event.preventDefault();
  zone.classList.remove('dragging');
}));
zone.addEventListener('drop', (event) => addFiles(event.dataTransfer.files));

$('#start-transcription').onclick = startTranscription;

$('#select-all-results').onchange = (event) => {
  const completed = completedJobs();
  if (event.target.checked) completed.forEach((job) => state.checkedJobIds.add(job.id));
  else completed.forEach((job) => state.checkedJobIds.delete(job.id));
  renderResults();
};

$('#download-checked').onclick = downloadCheckedJobs;

$('#clear').onclick = () => {
  state.jobs.forEach((job) => {
    job.removed = true;
    job.controller?.abort();
    clearInterval(job.timer);
  });
  state.jobs = [];
  state.pendingView = null;
  state.checkedJobIds.clear();
  const dialog = $('#view-confirm');
  if (dialog.open) dialog.close('cancel');
  closeViewer();
  renderQueue();
  renderResults();
};

$('#view-confirm').addEventListener('close', (event) => {
  const job = state.pendingView;
  state.pendingView = null;
  if (event.currentTarget.returnValue === 'confirm') showJob(job);
});

$('#close-viewer').onclick = closeViewer;

document.querySelectorAll('.tab').forEach((button) => {
  button.onclick = () => { state.view = button.dataset.kind; updateResult(); };
});

$('#copy').onclick = async () => {
  if (!state.selected?.formats) return;
  await navigator.clipboard.writeText(state.selected.formats[state.view]);
  $('#copy').textContent = '已复制';
  setTimeout(() => { $('#copy').textContent = '复制'; }, 1200);
};

$('#backend').onchange = updateBackendFields;
$('#export-format').onchange = () => {
  renderResults();
  if (state.selected) {
    $('#result-name').textContent = outputFileName(state.selected);
    updateDownloadButton();
  }
};
$('#download-selected').onclick = downloadSelected;

updateBackendFields();
renderQueue();
renderResults();
checkService();
setInterval(checkService, 15000);
