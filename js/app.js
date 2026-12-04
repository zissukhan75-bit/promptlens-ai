import { PLATFORM_PRESETS, PRESET_ORDER } from './presets.js?v=6';
import {
  formatBytes,
  formatDuration,
  inspectVideoFile,
  scanEmbeddedMetadata,
} from './metadata.js?v=6';
import {
  FREEMODEL_BASE,
  analyzeVideoFile,
  analyzeYouTubeUrl,
  fetchAvailableModels,
  getDefaultModelsForProvider,
} from './gemini.js?v=6';
import {
  clearAllHistory,
  deleteHistoryItem,
  detectProviderFromKey,
  loadHistory,
  loadSettings,
  saveHistoryItem,
  saveSettings,
} from './storage.js?v=6';

// ==================== App State ====================
const initialSettings = loadSettings();
const state = {
  settings: initialSettings,
  models: getDefaultModelsForProvider(initialSettings.provider),
  sourceMode: 'file', // 'file' | 'youtube'
  selectedFile: null,
  selectedFileUrl: null,
  videoInfo: null,
  embeddedMeta: null,
  selectedPreset: 'auto',
  resultPlatform: 'auto',
  presetExpanded: false,
  currentResult: null,
  isExtracting: false,
  deferredInstallPrompt: null,
  confirmCallback: null,
};

state.selectedPreset = state.settings.defaultPreset || 'auto';
state.resultPlatform = state.selectedPreset;

// ==================== DOM References ====================
const $ = (id) => document.getElementById(id);

const els = {
  installBtn: $('installBtn'),
  apiStatusBtn: $('apiStatusBtn'),
  apiStatusDot: $('apiStatusDot'),
  apiStatusText: $('apiStatusText'),
  apiAlertBanner: $('apiAlertBanner'),
  openSettingsFromBanner: $('openSettingsFromBanner'),

  segBtns: document.querySelectorAll('.seg-btn'),
  sourceFilePanel: $('sourceFilePanel'),
  sourceYoutubePanel: $('sourceYoutubePanel'),
  videoInput: $('videoInput'),
  dropZone: $('dropZone'),
  videoPreviewWrap: $('videoPreviewWrap'),
  videoPlayer: $('videoPlayer'),
  videoFileName: $('videoFileName'),
  videoMetaChips: $('videoMetaChips'),
  changeVideoBtn: $('changeVideoBtn'),

  youtubeUrlInput: $('youtubeUrlInput'),
  clearYtBtn: $('clearYtBtn'),

  embeddedPromptCard: $('embeddedPromptCard'),
  embeddedSourceNote: $('embeddedSourceNote'),
  embeddedPromptText: $('embeddedPromptText'),
  copyEmbeddedBtn: $('copyEmbeddedBtn'),

  presetToggleBtn: $('presetToggleBtn'),
  presetBody: $('presetBody'),
  presetPills: $('presetPills'),
  presetBadgeLabel: $('presetBadgeLabel'),
  presetDescription: $('presetDescription'),

  extractBtn: $('extractBtn'),
  extractBtnLabel: $('extractBtnLabel'),
  progressCard: $('progressCard'),
  progressText: $('progressText'),
  progressPct: $('progressPct'),
  progressFill: $('progressFill'),
  errorCard: $('errorCard'),
  errorMessage: $('errorMessage'),

  resultSection: $('resultSection'),
  resTitle: $('resTitle'),
  resConfidence: $('resConfidence'),
  resTags: $('resTags'),
  resultPlatformTabs: $('resultPlatformTabs'),
  resPromptTextarea: $('resPromptTextarea'),
  promptCharCount: $('promptCharCount'),
  copyMasterBtn: $('copyMasterBtn'),
  sharePromptBtn: $('sharePromptBtn'),
  resNegativePrompt: $('resNegativePrompt'),
  copyNegativeBtn: $('copyNegativeBtn'),
  subTabs: document.querySelectorAll('.sub-tab'),
  breakdownGrid: $('breakdownGrid'),
  scenesList: $('scenesList'),
  tipsList: $('tipsList'),

  historySearch: $('historySearch'),
  clearHistoryBtn: $('clearHistoryBtn'),
  historyEmpty: $('historyEmpty'),
  historyList: $('historyList'),
  historyCountBadge: $('historyCountBadge'),

  providerSelect: $('providerSelect'),
  customBaseUrlWrap: $('customBaseUrlWrap'),
  customBaseUrlInput: $('customBaseUrlInput'),
  apiKeyInput: $('apiKeyInput'),
  toggleKeyVisBtn: $('toggleKeyVisBtn'),
  saveKeyBtn: $('saveKeyBtn'),
  refreshModelsBtn: $('refreshModelsBtn'),
  modelSelect: $('modelSelect'),
  uploadModeSelect: $('uploadModeSelect'),
  outputLangSelect: $('outputLangSelect'),

  navItems: document.querySelectorAll('.nav-item'),
  tabViews: document.querySelectorAll('.tab-view'),

  confirmModal: $('confirmModal'),
  confirmTitle: $('confirmTitle'),
  confirmDesc: $('confirmDesc'),
  confirmCancelBtn: $('confirmCancelBtn'),
  confirmOkBtn: $('confirmOkBtn'),

  toast: $('toast'),
};

// ==================== Helpers ====================
let toastTimer = null;
function showToast(msg) {
  els.toast.textContent = msg;
  els.toast.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => els.toast.classList.remove('show'), 2600);
}

async function copyText(text, label = 'Prompt') {
  if (!text) return;
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text);
    } else {
      throw new Error('Clipboard API unavailable');
    }
    showToast(`${label} copied!`);
  } catch {
    // Fallback for restricted WebViews
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      showToast(`${label} copied!`);
    } catch {
      showToast('Select text manually to copy');
    }
    document.body.removeChild(ta);
  }
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function openConfirm(title, desc, onConfirm) {
  els.confirmTitle.textContent = title;
  els.confirmDesc.textContent = desc;
  state.confirmCallback = onConfirm;
  els.confirmModal.classList.remove('hidden');
}

function closeConfirm() {
  els.confirmModal.classList.add('hidden');
  state.confirmCallback = null;
}

// ==================== Navigation ====================
function switchTab(tabName) {
  els.navItems.forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  els.tabViews.forEach((view) => {
    view.classList.toggle('active', view.id === `tab-${tabName}`);
  });
  if (tabName === 'history') {
    renderHistory();
  }
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function setSourceMode(mode) {
  state.sourceMode = mode;
  els.segBtns.forEach((b) => b.classList.toggle('active', b.dataset.source === mode));
  els.sourceFilePanel.classList.toggle('hidden', mode !== 'file');
  els.sourceYoutubePanel.classList.toggle('hidden', mode !== 'youtube');
  if (mode === 'youtube') {
    els.embeddedPromptCard.classList.add('hidden');
  } else if (state.embeddedMeta?.embeddedPrompt) {
    els.embeddedPromptCard.classList.remove('hidden');
  }
}

// ==================== Presets UI ====================
function renderPresetPills() {
  els.presetPills.innerHTML = PRESET_ORDER.map((id) => {
    const p = PLATFORM_PRESETS[id];
    const active = state.selectedPreset === id ? 'active' : '';
    return `
      <button type="button" class="preset-pill ${active}" data-preset="${id}">
        <span class="dot" style="background:${p.color}"></span>
        <span>${p.shortName}</span>
      </button>
    `;
  }).join('');

  const cur = PLATFORM_PRESETS[state.selectedPreset] || PLATFORM_PRESETS.auto;
  els.presetBadgeLabel.textContent = cur.shortName;
  els.presetDescription.textContent = cur.description;

  els.presetPills.querySelectorAll('.preset-pill').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedPreset = btn.dataset.preset;
      saveSettings({ defaultPreset: state.selectedPreset });
      renderPresetPills();
      // If a result is already displayed, also switch its active platform tab seamlessly
      if (state.currentResult) {
        state.resultPlatform = state.selectedPreset;
        renderResultPlatformView();
      }
    });
  });
}

// ==================== Video File Handling ====================
const MEMORY_CLONE_LIMIT = 28 * 1024 * 1024; // Clone <=28MB videos into RAM so Android Chrome never revokes content:// permission

async function handleVideoSelected(rawFile) {
  if (!rawFile) return;

  els.errorCard.classList.add('hidden');
  els.embeddedPromptCard.classList.add('hidden');
  els.dropZone.classList.add('hidden');
  els.videoPreviewWrap.classList.remove('hidden');
  els.videoFileName.textContent = rawFile.name || 'selected-video.mp4';
  els.videoMetaChips.innerHTML = `<span class="chip">${formatBytes(rawFile.size)}</span><span class="chip">Loading...</span>`;

  // Immediately buffer into memory while Android's content:// URI grant is active
  let file = rawFile;
  if (rawFile.size <= MEMORY_CLONE_LIMIT && typeof rawFile.arrayBuffer === 'function') {
    try {
      const buf = await rawFile.arrayBuffer();
      file = new File([buf], rawFile.name || 'video.mp4', {
        type: rawFile.type || 'video/mp4',
        lastModified: rawFile.lastModified || Date.now(),
      });
    } catch (err) {
      console.warn('In-memory video buffer skipped:', err);
    }
  }

  if (state.selectedFileUrl) {
    URL.revokeObjectURL(state.selectedFileUrl);
  }
  state.selectedFile = file;
  state.selectedFileUrl = URL.createObjectURL(file);
  state.videoInfo = null;
  state.embeddedMeta = null;

  els.videoPlayer.src = state.selectedFileUrl;
  els.videoMetaChips.innerHTML = `<span class="chip">${formatBytes(file.size)}</span><span class="chip">Scanning...</span>`;

  // Run video inspection & hidden metadata scan in parallel
  const [info, meta] = await Promise.all([
    inspectVideoFile(file),
    scanEmbeddedMetadata(file),
  ]);

  state.videoInfo = info;
  state.embeddedMeta = meta;

  const chips = [
    `<span class="chip">${formatBytes(file.size)}</span>`,
  ];
  if (info.duration > 0) chips.push(`<span class="chip">${formatDuration(info.duration)}</span>`);
  if (info.aspectRatio && info.aspectRatio !== 'Unknown') {
    chips.push(`<span class="chip chip-accent">${info.aspectRatio}</span>`);
  }
  if (info.width && info.height) {
    chips.push(`<span class="chip">${info.width}×${info.height}</span>`);
  }
  if (meta.software) {
    chips.push(`<span class="chip chip-accent">${escapeHtml(meta.software)}</span>`);
  }
  els.videoMetaChips.innerHTML = chips.join('');

  if (meta.embeddedPrompt) {
    els.embeddedPromptText.textContent = meta.embeddedPrompt;
    els.embeddedSourceNote.textContent =
      meta.rawNotes.join(' • ') || 'Detected inside video metadata';
    els.embeddedPromptCard.classList.remove('hidden');
    showToast('Hidden original prompt found in file metadata!');
  }
}

// ==================== Extraction Pipeline ====================
function setProgress(text, pct) {
  els.progressText.textContent = text;
  els.progressPct.textContent = `${pct}%`;
  els.progressFill.style.width = `${pct}%`;
}

async function runExtraction() {
  if (state.isExtracting) return;

  if (!state.settings.apiKey || !state.settings.apiKey.trim()) {
    showToast('Please add your free Gemini API key in Settings');
    switchTab('settings');
    els.apiKeyInput.focus();
    return;
  }

  if (state.sourceMode === 'file' && !state.selectedFile) {
    showToast('Pehle koi AI video select karo!');
    els.videoInput.click();
    return;
  }

  if (state.sourceMode === 'youtube' && !els.youtubeUrlInput.value.trim()) {
    showToast('YouTube ya Shorts link paste karo!');
    els.youtubeUrlInput.focus();
    return;
  }

  state.isExtracting = true;
  els.extractBtn.disabled = true;
  els.extractBtnLabel.textContent = 'Analyzing Video...';
  els.errorCard.classList.add('hidden');
  els.progressCard.classList.remove('hidden');
  const activeProv = state.settings.provider || 'gemini';
  setProgress(
    activeProv === 'freemodel'
      ? 'Initializing FreeModel Vision engine...'
      : activeProv === 'custom'
      ? 'Initializing Custom Vision API...'
      : 'Initializing Gemini Vision engine...',
    10
  );

  try {
    let result;
    if (state.sourceMode === 'file') {
      result = await analyzeVideoFile({
        file: state.selectedFile,
        apiKey: state.settings.apiKey,
        provider: state.settings.provider,
        customBaseUrl: state.settings.customBaseUrl,
        model: state.settings.model,
        preset: state.selectedPreset,
        uploadMode: state.settings.uploadMode,
        outputLanguage: state.settings.outputLanguage,
        videoMeta: state.videoInfo,
        onStatus: setProgress,
      });
    } else {
      result = await analyzeYouTubeUrl({
        url: els.youtubeUrlInput.value.trim(),
        apiKey: state.settings.apiKey,
        provider: state.settings.provider,
        model: state.settings.model,
        preset: state.selectedPreset,
        outputLanguage: state.settings.outputLanguage,
        onStatus: setProgress,
      });
    }

    setProgress('Done!', 100);
    if (result.modelUsed && result.modelUsed !== state.settings.model) {
      state.settings = saveSettings({ model: result.modelUsed });
      syncSettingsUI();
    }
    state.currentResult = result;
    state.resultPlatform = state.selectedPreset;

    // Save to history automatically
    saveHistoryItem({
      title: result.title,
      sourceType: state.sourceMode,
      sourceName:
        state.sourceMode === 'file'
          ? state.selectedFile?.name || 'Video'
          : els.youtubeUrlInput.value.trim(),
      preset: state.selectedPreset,
      thumbnail: state.sourceMode === 'file' ? state.videoInfo?.thumbnail || null : null,
      result,
    });
    updateHistoryBadge();

    renderResult(result);
    showToast('Exact prompt extracted!');
    setTimeout(() => {
      els.resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 120);
  } catch (err) {
    els.errorMessage.textContent = err.message || 'Something went wrong during extraction.';
    els.errorCard.classList.remove('hidden');
    showToast('Extraction failed — see error details');
  } finally {
    state.isExtracting = false;
    els.extractBtn.disabled = false;
    els.extractBtnLabel.textContent = 'Extract Exact Prompt';
    setTimeout(() => {
      els.progressCard.classList.add('hidden');
    }, 400);
  }
}

// ==================== Result Rendering ====================
function renderResultPlatformView() {
  if (!state.currentResult) return;
  const pp = state.currentResult.platform_prompts || {};
  const promptText =
    pp[state.resultPlatform] || state.currentResult.master_prompt || '';

  els.resultPlatformTabs.innerHTML = PRESET_ORDER.map((id) => {
    const p = PLATFORM_PRESETS[id];
    const active = state.resultPlatform === id ? 'active' : '';
    return `<button type="button" class="res-plat-btn ${active}" data-rplat="${id}">${p.shortName}</button>`;
  }).join('');

  els.resultPlatformTabs.querySelectorAll('.res-plat-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.resultPlatform = btn.dataset.rplat;
      renderResultPlatformView();
    });
  });

  els.resPromptTextarea.value = promptText;
  els.promptCharCount.textContent = `${promptText.length} chars`;
}

function renderResult(res) {
  els.resultSection.classList.remove('hidden');
  els.resTitle.textContent = res.title || 'Reverse-Engineered Video Prompt';
  els.resConfidence.textContent = `${res.confidence_score || 90}% Match`;

  const tags = [
    res.detected_style && `<span class="chip chip-accent">${escapeHtml(res.detected_style)}</span>`,
    res.aspect_ratio && `<span class="chip">${escapeHtml(res.aspect_ratio)}</span>`,
    res.pacing && `<span class="chip">${escapeHtml(res.pacing)}</span>`,
    res.analysisMethod && `<span class="chip">${escapeHtml(res.analysisMethod)}</span>`,
  ].filter(Boolean);
  els.resTags.innerHTML = tags.join('');

  renderResultPlatformView();
  els.resNegativePrompt.textContent = res.negative_prompt || '—';

  // Breakdown cards
  const bk = res.breakdown || {};
  const bkItems = [
    { label: 'Subject & Appearance', val: bk.subject },
    { label: 'Action & Motion Physics', val: bk.action_motion },
    { label: 'Camera & Lens', val: bk.camera },
    { label: 'Lighting & Color Grade', val: bk.lighting_color },
    { label: 'Environment & Atmosphere', val: bk.environment },
    { label: 'Audio, SFX & Dialogue', val: bk.audio_sfx },
  ];
  els.breakdownGrid.innerHTML = bkItems
    .map(
      (item) => `
      <div class="bk-item">
        <div class="bk-label">${item.label}</div>
        <p class="bk-value">${escapeHtml(item.val || '—')}</p>
      </div>
    `
    )
    .join('');

  // Scenes Timeline
  const scenes = res.scenes || [];
  if (scenes.length) {
    els.scenesList.innerHTML = scenes
      .map(
        (s) => `
        <div class="scene-card">
          <div class="scene-time">${escapeHtml(s.time || 'Beat')}</div>
          <p class="scene-text">${escapeHtml(s.visual || '')}</p>
          <p class="scene-sub"><strong>Camera:</strong> ${escapeHtml(s.camera || '—')} • <strong>Audio:</strong> ${escapeHtml(s.audio || '—')}</p>
        </div>
      `
      )
      .join('');
  } else {
    els.scenesList.innerHTML = `<p class="tiny-muted">Single continuous shot — see Breakdown tab for full motion details.</p>`;
  }

  // Pro Tips
  const tips = res.recreation_tips || [];
  els.tipsList.innerHTML = tips.length
    ? tips.map((t) => `<li>${escapeHtml(t)}</li>`).join('')
    : `<li>Use the exact aspect ratio (${escapeHtml(res.aspect_ratio || '9:16')}) for closest framing.</li>`;
}

// ==================== History Rendering ====================
function updateHistoryBadge() {
  const count = loadHistory().length;
  els.historyCountBadge.textContent = String(count);
  els.historyCountBadge.classList.toggle('hidden', count === 0);
}

function renderHistory() {
  const q = (els.historySearch.value || '').trim().toLowerCase();
  const list = loadHistory().filter((item) => {
    if (!q) return true;
    const hay = `${item.title} ${item.sourceName} ${item.result?.master_prompt || ''}`.toLowerCase();
    return hay.includes(q);
  });

  els.historyEmpty.classList.toggle('hidden', list.length > 0);
  els.historyList.innerHTML = list
    .map((item) => {
      const dateStr = new Date(item.createdAt).toLocaleDateString(undefined, {
        month: 'short',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
      const presetLabel = PLATFORM_PRESETS[item.preset]?.shortName || 'General';
      const thumbHtml = item.thumbnail
        ? `<img class="history-thumb" src="${item.thumbnail}" alt="" />`
        : `<div class="history-thumb">${item.sourceType === 'youtube' ? '▶️' : '🎬'}</div>`;
      return `
        <article class="history-item" data-hid="${item.id}">
          ${thumbHtml}
          <div class="history-body">
            <h3 class="history-title">${escapeHtml(item.title || 'Saved Prompt')}</h3>
            <p class="history-snippet">${escapeHtml(item.result?.master_prompt || '')}</p>
            <div class="history-actions">
              <span class="chip chip-accent">${presetLabel}</span>
              <span class="chip">${dateStr}</span>
              <button type="button" class="btn btn-sm btn-primary h-open">Open</button>
              <button type="button" class="btn btn-sm btn-ghost h-copy">Copy</button>
              <button type="button" class="btn btn-sm btn-danger-ghost h-del">Del</button>
            </div>
          </div>
        </article>
      `;
    })
    .join('');

  els.historyList.querySelectorAll('.history-item').forEach((card) => {
    const id = card.dataset.hid;
    const entry = list.find((x) => x.id === id);
    if (!entry) return;

    card.querySelector('.h-open').addEventListener('click', () => {
      state.currentResult = entry.result;
      state.resultPlatform = entry.preset || 'auto';
      renderResult(entry.result);
      switchTab('extract');
      setTimeout(() => {
        els.resultSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    });

    card.querySelector('.h-copy').addEventListener('click', () => {
      copyText(entry.result?.master_prompt || '', 'Saved prompt');
    });

    card.querySelector('.h-del').addEventListener('click', () => {
      deleteHistoryItem(id);
      updateHistoryBadge();
      renderHistory();
      showToast('Removed from history');
    });
  });
}

// ==================== Settings UI ====================
function populateModelSelect() {
  const defaultFallback =
    state.settings.provider === 'freemodel' || state.settings.provider === 'custom'
      ? 'claude-haiku-5.5'
      : 'gemini-3.5-flash-lite';
  const current = state.settings.model || defaultFallback;
  const exists = state.models.some((m) => m.id === current);
  const options = exists
    ? state.models
    : [{ id: current, label: current }, ...state.models];

  els.modelSelect.innerHTML = options
    .map((m) => `<option value="${escapeHtml(m.id)}">${escapeHtml(m.label)}</option>`)
    .join('');
  els.modelSelect.value = current;
}

function syncSettingsUI() {
  const s = state.settings;
  const hasKey = Boolean(s.apiKey && s.apiKey.trim());
  const provider = s.provider || 'gemini';

  els.providerSelect.value = provider;
  els.customBaseUrlWrap.classList.toggle('hidden', provider !== 'custom');
  els.customBaseUrlInput.value = s.customBaseUrl || FREEMODEL_BASE;
  els.apiKeyInput.value = s.apiKey || '';
  els.uploadModeSelect.value = s.uploadMode || 'auto';
  els.outputLangSelect.value = s.outputLanguage || 'english';
  populateModelSelect();

  els.apiStatusDot.classList.toggle('ready', hasKey);
  const readyLabel =
    provider === 'freemodel'
      ? 'FreeModel Ready'
      : provider === 'custom'
      ? 'API Ready'
      : 'Gemini Ready';
  els.apiStatusText.textContent = hasKey ? readyLabel : 'Setup Key';
  els.apiAlertBanner.classList.toggle('hidden', hasKey);
}

// ==================== PWA & Share Target ====================
async function initPwaAndShareTarget() {
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      reg.update().catch(() => {});
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!reloading) {
          reloading = true;
          location.reload();
        }
      });
    } catch (err) {
      console.warn('Service worker registration skipped:', err);
    }
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    state.deferredInstallPrompt = e;
    els.installBtn.classList.remove('hidden');
  });

  els.installBtn.addEventListener('click', async () => {
    if (!state.deferredInstallPrompt) return;
    state.deferredInstallPrompt.prompt();
    const { outcome } = await state.deferredInstallPrompt.userChoice;
    if (outcome === 'accepted') {
      showToast('PromptLens installed on your Home Screen!');
      els.installBtn.classList.add('hidden');
    }
    state.deferredInstallPrompt = null;
  });

  // Check if launched via Android Web Share Target
  const params = new URLSearchParams(location.search);
  if (params.get('shared') === 'video') {
    try {
      const res = await fetch('./__shared_video__');
      if (res.ok) {
        const blob = await res.blob();
        const rawName = res.headers.get('X-File-Name');
        const fileName = rawName ? decodeURIComponent(rawName) : 'shared-video.mp4';
        const file = new File([blob], fileName, { type: blob.type || 'video/mp4' });
        setSourceMode('file');
        await handleVideoSelected(file);
        showToast('Shared video loaded! Tap Extract.');
      }
    } catch (err) {
      console.warn('Could not read shared video:', err);
    }
    history.replaceState({}, '', './index.html');
  } else if (params.get('shared_url')) {
    const sharedUrl = params.get('shared_url');
    const urlMatch = sharedUrl.match(/https?:\/\/\S+/);
    if (urlMatch) {
      setSourceMode('youtube');
      els.youtubeUrlInput.value = urlMatch[0];
      showToast('Shared link loaded! Tap Extract.');
    }
    history.replaceState({}, '', './index.html');
  }
}

// ==================== Wire Events ====================
function bindEvents() {
  // Bottom Nav
  els.navItems.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  els.apiStatusBtn.addEventListener('click', () => switchTab('settings'));
  els.openSettingsFromBanner.addEventListener('click', () => {
    switchTab('settings');
    els.apiKeyInput.focus();
  });

  // Source Mode Switch
  els.segBtns.forEach((btn) => {
    btn.addEventListener('click', () => setSourceMode(btn.dataset.source));
  });

  // File Drop & Pick (reset input value BEFORE opening picker, not after change, so Android Chrome keeps file access)
  const openVideoPicker = () => {
    els.videoInput.value = '';
    els.videoInput.click();
  };
  els.dropZone.addEventListener('click', openVideoPicker);
  els.dropZone.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      openVideoPicker();
    }
  });
  els.changeVideoBtn.addEventListener('click', openVideoPicker);
  els.videoInput.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (file) handleVideoSelected(file);
  });

  ['dragenter', 'dragover'].forEach((evt) => {
    els.dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropZone.classList.add('dragover');
    });
  });
  ['dragleave', 'drop'].forEach((evt) => {
    els.dropZone.addEventListener(evt, (e) => {
      e.preventDefault();
      els.dropZone.classList.remove('dragover');
    });
  });
  els.dropZone.addEventListener('drop', (e) => {
    const file = e.dataTransfer?.files?.[0];
    if (file) handleVideoSelected(file);
  });

  els.clearYtBtn.addEventListener('click', () => {
    els.youtubeUrlInput.value = '';
    els.youtubeUrlInput.focus();
  });

  // Copy Embedded
  els.copyEmbeddedBtn.addEventListener('click', () => {
    copyText(els.embeddedPromptText.textContent, 'Embedded prompt');
  });

  // Optional Preset Accordion Toggle
  els.presetToggleBtn.addEventListener('click', () => {
    state.presetExpanded = !state.presetExpanded;
    els.presetToggleBtn.setAttribute('aria-expanded', String(state.presetExpanded));
    els.presetBody.classList.toggle('hidden', !state.presetExpanded);
  });

  // Extract
  els.extractBtn.addEventListener('click', runExtraction);

  // Result actions
  els.resPromptTextarea.addEventListener('input', () => {
    els.promptCharCount.textContent = `${els.resPromptTextarea.value.length} chars`;
  });

  els.copyMasterBtn.addEventListener('click', () => {
    copyText(els.resPromptTextarea.value, `${PLATFORM_PRESETS[state.resultPlatform]?.shortName || ''} prompt`.trim());
  });

  els.copyNegativeBtn.addEventListener('click', () => {
    copyText(els.resNegativePrompt.textContent, 'Negative prompt');
  });

  els.sharePromptBtn.addEventListener('click', async () => {
    const text = els.resPromptTextarea.value;
    if (!text) return;
    if (navigator.share) {
      try {
        await navigator.share({
          title: els.resTitle.textContent || 'AI Video Prompt',
          text,
        });
      } catch {
        // User cancelled share sheet
      }
    } else {
      copyText(text, 'Prompt');
    }
  });

  // Detail Sub-tabs
  els.subTabs.forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = btn.dataset.detail;
      els.subTabs.forEach((b) => b.classList.toggle('active', b === btn));
      document.querySelectorAll('.detail-pane').forEach((pane) => {
        pane.classList.toggle('active', pane.id === `detail-${target}`);
      });
    });
  });

  // History
  els.historySearch.addEventListener('input', renderHistory);
  els.clearHistoryBtn.addEventListener('click', () => {
    if (!loadHistory().length) {
      showToast('History is already empty');
      return;
    }
    openConfirm(
      'Clear All History?',
      'Saare saved video prompts aur thumbnails delete ho jayenge.',
      () => {
        clearAllHistory();
        updateHistoryBadge();
        renderHistory();
        showToast('History cleared');
      }
    );
  });

  // Settings
  const applyProviderChange = (nextProvider) => {
    const defaults = getDefaultModelsForProvider(nextProvider);
    state.models = defaults;
    const nextModel = defaults[0].id;
    state.settings = saveSettings({
      provider: nextProvider,
      model: nextModel,
      customBaseUrl: els.customBaseUrlInput.value.trim() || FREEMODEL_BASE,
    });
    syncSettingsUI();
  };

  els.providerSelect.addEventListener('change', () => {
    applyProviderChange(els.providerSelect.value);
    showToast(`Provider switched to ${els.providerSelect.value}`);
  });

  els.customBaseUrlInput.addEventListener('change', () => {
    state.settings = saveSettings({
      customBaseUrl: els.customBaseUrlInput.value.trim() || FREEMODEL_BASE,
    });
  });

  els.toggleKeyVisBtn.addEventListener('click', () => {
    const hidden = els.apiKeyInput.type === 'password';
    els.apiKeyInput.type = hidden ? 'text' : 'password';
    els.toggleKeyVisBtn.textContent = hidden ? 'Hide' : 'Show';
  });

  els.saveKeyBtn.addEventListener('click', () => {
    const key = els.apiKeyInput.value.trim();
    const detected = detectProviderFromKey(key);
    const provider =
      els.providerSelect.value === 'custom'
        ? 'custom'
        : detected || els.providerSelect.value;

    const defaults = getDefaultModelsForProvider(provider);
    let model = state.settings.model;
    if (provider !== state.settings.provider || !defaults.some((m) => m.id === model)) {
      state.models = defaults;
      model = defaults[0].id;
    }

    state.settings = saveSettings({
      apiKey: key,
      provider,
      model,
      customBaseUrl: els.customBaseUrlInput.value.trim() || FREEMODEL_BASE,
    });
    syncSettingsUI();
    showToast(
      key
        ? `${provider === 'freemodel' ? 'FreeModel' : provider === 'custom' ? 'Custom' : 'Gemini'} API Key saved!`
        : 'API Key cleared'
    );
  });

  els.refreshModelsBtn.addEventListener('click', async () => {
    const key = els.apiKeyInput.value.trim();
    if (!key) {
      showToast('Pehle API key paste karo!');
      return;
    }
    const detected = detectProviderFromKey(key);
    const provider =
      els.providerSelect.value === 'custom'
        ? 'custom'
        : detected || els.providerSelect.value;
    const customBaseUrl = els.customBaseUrlInput.value.trim() || FREEMODEL_BASE;

    state.settings = saveSettings({ apiKey: key, provider, customBaseUrl });
    syncSettingsUI();
    els.refreshModelsBtn.disabled = true;
    els.refreshModelsBtn.textContent = 'Testing...';
    try {
      const models = await fetchAvailableModels(key, provider, customBaseUrl);
      state.models = models;
      const keepCurrent = models.some((m) => m.id === state.settings.model);
      if (!keepCurrent && models[0]) {
        state.settings = saveSettings({ model: models[0].id });
      }
      syncSettingsUI();
      showToast(`Key verified! ${models.length} models loaded.`);
    } catch (err) {
      showToast(err.message || 'Key test failed');
    } finally {
      els.refreshModelsBtn.disabled = false;
      els.refreshModelsBtn.textContent = 'Test & Fetch Models';
    }
  });

  els.modelSelect.addEventListener('change', () => {
    state.settings = saveSettings({ model: els.modelSelect.value });
    showToast(`Model set to ${els.modelSelect.value}`);
  });

  els.uploadModeSelect.addEventListener('change', () => {
    state.settings = saveSettings({ uploadMode: els.uploadModeSelect.value });
    showToast('Video processing mode updated');
  });

  els.outputLangSelect.addEventListener('change', () => {
    state.settings = saveSettings({ outputLanguage: els.outputLangSelect.value });
    showToast('Language preference saved');
  });

  // Modal
  els.confirmCancelBtn.addEventListener('click', closeConfirm);
  els.confirmModal.addEventListener('click', (e) => {
    if (e.target === els.confirmModal) closeConfirm();
  });
  els.confirmOkBtn.addEventListener('click', () => {
    const cb = state.confirmCallback;
    closeConfirm();
    if (cb) cb();
  });
}

// ==================== Boot ====================
renderPresetPills();
syncSettingsUI();
updateHistoryBadge();
bindEvents();
initPwaAndShareTarget();
