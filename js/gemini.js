import { buildReverseEngineeringInstruction } from './presets.js?v=6';
import { extractVideoKeyframes } from './metadata.js?v=6';

const API_BASE = 'https://generativelanguage.googleapis.com';
export const FREEMODEL_BASE = 'https://freemodel.in/v1';
const INLINE_MAX_BYTES = 14.5 * 1024 * 1024; // ~14.5 MB raw => <20 MB base64 inline limit

export const DEFAULT_MODELS = [
  { id: 'gemini-3.5-flash-lite', label: 'Gemini 3.5 Flash-Lite (Recommended • Fast + Free Tier)' },
  { id: 'gemini-3.5-flash', label: 'Gemini 3.5 Flash (High Detail)' },
  { id: 'gemini-3-flash-preview', label: 'Gemini 3 Flash Preview' },
  { id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro' },
];

export const FREEMODEL_MODELS = [
  { id: 'claude-haiku-5.5', label: 'Claude Haiku 5.5 (Recommended • Crisp Vision Prompts)' },
  { id: 'gpt-6.2-astra', label: 'GPT-6.2 Astra (High Detail Vision)' },
  { id: 'gpt-6-luna', label: 'GPT-6 Luna' },
  { id: 'grok-4.7', label: 'Grok 4.7' },
  { id: 'glm-5.3-flash', label: 'GLM 5.3 Flash' },
  { id: 'deepseek-v4.1-flash-1017', label: 'DeepSeek V4.1 Flash' },
];

export function getDefaultModelsForProvider(provider) {
  if (provider === 'freemodel' || provider === 'custom') {
    return [...FREEMODEL_MODELS];
  }
  return [...DEFAULT_MODELS];
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000; // 32 KB chunks avoid call-stack limits
  const parts = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    parts.push(String.fromCharCode.apply(null, bytes.subarray(i, i + chunkSize)));
  }
  return btoa(parts.join(''));
}

async function fileToBase64(file) {
  // Primary: direct ArrayBuffer -> chunked base64 (avoids Android Chrome FileReader bugs)
  if (typeof file.arrayBuffer === 'function') {
    try {
      const buf = await file.arrayBuffer();
      return arrayBufferToBase64(buf);
    } catch (err) {
      console.warn('arrayBuffer read failed, trying FileReader fallback:', err);
    }
  }
  // Fallback: FileReader
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const comma = result.indexOf(',');
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => {
      const reason = reader.error?.message || reader.error?.name || 'permission expired';
      reject(new Error(`Could not read video file (${reason}). Tap Change and re-select the video.`));
    };
    reader.readAsDataURL(file);
  });
}

function normalizeMimeType(file) {
  const raw = (file.type || '').toLowerCase();
  const supported = [
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'video/mov',
    'video/mpeg',
    'video/mpg',
    'video/avi',
    'video/wmv',
    'video/3gpp',
    'video/x-flv',
  ];
  if (supported.includes(raw)) return raw === 'video/mov' ? 'video/quicktime' : raw;
  const name = (file.name || '').toLowerCase();
  if (name.endsWith('.webm')) return 'video/webm';
  if (name.endsWith('.mov')) return 'video/quicktime';
  if (name.endsWith('.avi')) return 'video/avi';
  if (name.endsWith('.3gp')) return 'video/3gpp';
  return 'video/mp4';
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function parseGeminiError(status, bodyText) {
  try {
    const parsed = JSON.parse(bodyText);
    const msg = parsed?.error?.message || bodyText;
    if (status === 400 && /API key not valid/i.test(msg)) {
      return 'Invalid Gemini API Key. Please check your key in Settings.';
    }
    if (status === 429) {
      return 'Gemini API rate limit / quota reached. Wait 30–60 seconds or switch to Gemini 2.5 Flash.';
    }
    if (status === 404) {
      return `Selected model is unavailable (${msg}). Try refreshing models in Settings.`;
    }
    return `Gemini API Error (${status}): ${msg}`;
  } catch {
    return `Gemini API Error (${status}): ${bodyText.slice(0, 220)}`;
  }
}

/**
 * Upload larger video via Gemini Files API (resumable upload) and wait until ACTIVE
 */
async function uploadViaFilesApi(file, apiKey, onStatus) {
  const mimeType = normalizeMimeType(file);

  onStatus('Starting full-video upload to Gemini Files API...', 18);
  const startRes = await fetch(
    `${API_BASE}/upload/v1beta/files?key=${encodeURIComponent(apiKey)}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(file.size),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: { display_name: file.name || 'ai-video.mp4' },
      }),
    }
  );

  if (!startRes.ok) {
    const txt = await startRes.text();
    throw new Error(parseGeminiError(startRes.status, txt));
  }

  const uploadUrl = startRes.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('FILES_API_CORS_BLOCKED');
  }

  onStatus('Uploading video bytes to Gemini...', 42);
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(file.size),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: file,
  });

  if (!uploadRes.ok) {
    const txt = await uploadRes.text();
    throw new Error(parseGeminiError(uploadRes.status, txt));
  }

  const uploadData = await uploadRes.json();
  let fileObj = uploadData.file || uploadData;
  if (!fileObj?.uri || !fileObj?.name) {
    throw new Error('Unexpected response from Gemini Files API.');
  }

  // Wait for Gemini to process the video into ACTIVE state
  let attempts = 0;
  while (fileObj.state === 'PROCESSING' && attempts < 45) {
    onStatus(`Gemini is processing video frames & audio... (${attempts + 1}s)`, 58);
    await sleep(2000);
    const pollRes = await fetch(
      `${API_BASE}/v1beta/${fileObj.name}?key=${encodeURIComponent(apiKey)}`
    );
    if (pollRes.ok) {
      fileObj = await pollRes.json();
    }
    attempts++;
  }

  if (fileObj.state === 'FAILED') {
    throw new Error('Gemini could not process this video file format.');
  }

  return { fileUri: fileObj.uri, fileName: fileObj.name, mimeType };
}

async function deleteUploadedFile(fileName, apiKey) {
  if (!fileName) return;
  try {
    await fetch(`${API_BASE}/v1beta/${fileName}?key=${encodeURIComponent(apiKey)}`, {
      method: 'DELETE',
    });
  } catch {
    // Best-effort cleanup
  }
}

function parseStructuredResult(rawText, primaryPreset) {
  let clean = (rawText || '').trim();
  // Strip accidental markdown fences
  clean = clean.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim();

  let parsed;
  try {
    parsed = JSON.parse(clean);
  } catch {
    // Try extracting the outermost JSON object
    const first = clean.indexOf('{');
    const last = clean.lastIndexOf('}');
    if (first >= 0 && last > first) {
      parsed = JSON.parse(clean.slice(first, last + 1));
    } else {
      throw new Error('Model did not return valid JSON. Please try again.');
    }
  }

  const pp = parsed.platform_prompts || {};
  const master = parsed.master_prompt || pp[primaryPreset] || pp.general || '';

  return {
    title: parsed.title || 'Reverse-Engineered Video Prompt',
    confidence_score: Number(parsed.confidence_score) || 88,
    detected_style: parsed.detected_style || 'Cinematic AI Video',
    aspect_ratio: parsed.aspect_ratio || 'Unknown',
    pacing: parsed.pacing || 'Balanced',
    master_prompt: master,
    platform_prompts: {
      auto: master || pp.general || '',
      veo3: pp.veo3 || master,
      sora: pp.sora || master,
      kling: pp.kling || master,
      runway: pp.runway || master,
      general: pp.general || master,
    },
    negative_prompt:
      parsed.negative_prompt ||
      'blurry, distorted anatomy, flickering textures, unnatural morphing, watermark, low resolution',
    breakdown: {
      subject: parsed.breakdown?.subject || '—',
      action_motion: parsed.breakdown?.action_motion || '—',
      camera: parsed.breakdown?.camera || '—',
      lighting_color: parsed.breakdown?.lighting_color || '—',
      environment: parsed.breakdown?.environment || '—',
      audio_sfx: parsed.breakdown?.audio_sfx || '—',
    },
    scenes: Array.isArray(parsed.scenes) ? parsed.scenes : [],
    recreation_tips: Array.isArray(parsed.recreation_tips) ? parsed.recreation_tips : [],
  };
}

async function generateContentWithAutoFallback(apiKey, preferredModel, payload, onStatus) {
  const key = apiKey.trim();
  const callModel = async (m) => {
    const res = await fetch(
      `${API_BASE}/v1beta/models/${encodeURIComponent(m)}:generateContent?key=${encodeURIComponent(key)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      }
    );
    const bodyText = await res.text();
    return { res, bodyText };
  };

  let usedModel = preferredModel || 'gemini-3.5-flash-lite';
  let { res, bodyText } = await callModel(usedModel);

  // If the model is deprecated/unavailable (404), auto-pick the recommended/latest working model and retry once
  if (res.status === 404 || /no longer available/i.test(bodyText)) {
    let fallbackModel = null;
    const suggested = bodyText.match(/use\s+models\/([a-z0-9._-]+)/i);
    if (suggested && suggested[1] && suggested[1] !== usedModel) {
      fallbackModel = suggested[1];
    } else {
      try {
        const liveModels = await fetchAvailableModels(key);
        const preferred =
          liveModels.find((m) => /gemini-3\.5-flash-lite/i.test(m.id)) ||
          liveModels.find((m) => /flash-lite|flash/i.test(m.id) && m.id !== usedModel) ||
          liveModels.find((m) => m.id !== usedModel);
        if (preferred) fallbackModel = preferred.id;
      } catch {
        fallbackModel = usedModel !== 'gemini-3.5-flash-lite' ? 'gemini-3.5-flash-lite' : null;
      }
    }

    if (fallbackModel) {
      onStatus(`Switching to active model ${fallbackModel}...`, 78);
      usedModel = fallbackModel;
      ({ res, bodyText } = await callModel(usedModel));
    }
  }

  if (!res.ok) {
    throw new Error(parseGeminiError(res.status, bodyText));
  }

  return { bodyText, usedModel };
}

function parseOpenAIError(status, bodyText, providerLabel = 'FreeModel') {
  try {
    const parsed = JSON.parse(bodyText);
    const msg = parsed?.error?.message || bodyText;
    if (status === 401) {
      return `Invalid ${providerLabel} API key (${msg}). Please check your key in Settings.`;
    }
    if (status === 429) {
      return `${providerLabel} rate limit or token quota reached (${msg}).`;
    }
    return `${providerLabel} API Error (${status}): ${msg}`;
  } catch {
    return `${providerLabel} API Error (${status}): ${bodyText.slice(0, 220)}`;
  }
}

/**
 * Analyze a local Video File using FreeModel or any OpenAI-compatible Vision API (Claude / GPT / Grok)
 */
async function analyzeVideoWithOpenAICompat({
  file,
  apiKey,
  baseUrl = FREEMODEL_BASE,
  providerLabel = 'FreeModel',
  model = 'claude-haiku-5.5',
  preset = 'auto',
  uploadMode = 'auto',
  outputLanguage = 'english',
  videoMeta = null,
  onStatus = () => {},
}) {
  const frameCount = uploadMode === 'fast' ? 8 : 12;
  onStatus(`Extracting ${frameCount} HD video frames for ${model}...`, 16);

  const { frames } = await extractVideoKeyframes(file, frameCount, (pct) => {
    onStatus(`Sampling HD frames... ${pct}%`, 16 + Math.round(pct * 0.42));
  });

  const instruction = buildReverseEngineeringInstruction(preset, { outputLanguage });
  const contextHint = videoMeta
    ? `\nTechnical video metadata: resolution=${videoMeta.width}x${videoMeta.height}, aspect_ratio=${videoMeta.aspectRatio}, duration=${Math.round(videoMeta.duration || 0)}s.`
    : '';

  const content = [
    {
      type: 'text',
      text: `${instruction}${contextHint}\n\nBelow are ${frames.length} chronological HD keyframes extracted evenly from start to end of the video (${frames.map((f) => f.timestamp).join(', ')}). Analyze continuous motion, camera trajectory, subject consistency, lighting, color grading, and style across these frames, and output ONLY valid JSON:`,
    },
  ];

  for (const f of frames) {
    content.push({
      type: 'image_url',
      image_url: {
        url: `data:${f.mimeType};base64,${f.base64}`,
      },
    });
  }

  const endpoint = `${baseUrl.replace(/\/+$/, '')}/chat/completions`;
  onStatus(`Reverse-engineering exact prompt with ${model}...`, 70);

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      temperature: 0.35,
      max_tokens: 2400,
      messages: [
        {
          role: 'system',
          content:
            'You are an elite AI Video Reverse-Engineering Director. Always respond with ONLY a single valid JSON object matching the requested schema, with no markdown code fences.',
        },
        { role: 'user', content },
      ],
    }),
  });

  const bodyText = await res.text();
  if (!res.ok) {
    throw new Error(parseOpenAIError(res.status, bodyText, providerLabel));
  }

  onStatus('Structuring exact prompt & breakdown...', 93);
  const data = JSON.parse(bodyText);
  const msgContent = data?.choices?.[0]?.message?.content;
  const textOut = Array.isArray(msgContent)
    ? msgContent.map((c) => c.text || '').join('')
    : String(msgContent || '');

  if (!textOut.trim()) {
    throw new Error(`${providerLabel} returned an empty response. Try switching model in Settings.`);
  }

  const structured = parseStructuredResult(textOut, preset);
  return {
    ...structured,
    analysisMethod: `${providerLabel} Vision (${frames.length} HD Frames • ${model})`,
    modelUsed: model,
  };
}

/**
 * Analyze a local Video File with the active provider (Google Gemini or FreeModel / OpenAI-compatible)
 */
export async function analyzeVideoFile({
  file,
  apiKey,
  provider = 'gemini',
  customBaseUrl = FREEMODEL_BASE,
  model = 'gemini-3.5-flash-lite',
  preset = 'auto',
  uploadMode = 'auto',
  outputLanguage = 'english',
  videoMeta = null,
  onStatus = () => {},
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Please add your API key in Settings first.');
  }

  const trimmedKey = apiKey.trim();
  const effectiveProvider =
    provider === 'custom'
      ? 'custom'
      : trimmedKey.startsWith('fm_')
      ? 'freemodel'
      : provider;

  if (effectiveProvider === 'freemodel' || effectiveProvider === 'custom') {
    const baseUrl =
      effectiveProvider === 'custom' && customBaseUrl?.trim()
        ? customBaseUrl.trim()
        : FREEMODEL_BASE;
    const activeModel =
      !model || /^gemini-/i.test(model) ? 'claude-haiku-5.5' : model;
    return analyzeVideoWithOpenAICompat({
      file,
      apiKey: trimmedKey,
      baseUrl,
      providerLabel: effectiveProvider === 'freemodel' ? 'FreeModel' : 'Custom API',
      model: activeModel,
      preset,
      uploadMode,
      outputLanguage,
      videoMeta,
      onStatus,
    });
  }

  const instruction = buildReverseEngineeringInstruction(preset, { outputLanguage });
  const contextHint = videoMeta
    ? `\nTechnical video metadata: resolution=${videoMeta.width}x${videoMeta.height}, aspect_ratio=${videoMeta.aspectRatio}, duration=${Math.round(videoMeta.duration || 0)}s.`
    : '';

  let parts = [];
  let analysisMethod = 'Full Native Video + Audio';
  let uploadedFileName = null;

  try {
    if (uploadMode === 'fast') {
      analysisMethod = 'Fast Multi-Frame HD Mode (12 frames)';
      onStatus('Extracting HD keyframes locally (Data-Saver Mode)...', 20);
      const { frames } = await extractVideoKeyframes(file, 12, (pct) => {
        onStatus(`Extracting keyframes... ${pct}%`, 15 + Math.round(pct * 0.4));
      });
      parts = [
        {
          text: `${instruction}${contextHint}\n\nBelow are ${frames.length} sequential keyframes extracted evenly from start to end of the video. Analyze motion trajectory, camera movement, subject continuity, lighting, and visual style across these chronological frames:`,
        },
      ];
      for (const f of frames) {
        parts.push({ text: `[Frame at ${f.timestamp}]` });
        parts.push({ inline_data: { mime_type: f.mimeType, data: f.base64 } });
      }
    } else if (file.size <= INLINE_MAX_BYTES) {
      analysisMethod = 'Full Native Video + Audio (Direct)';
      onStatus('Preparing full video + audio for Gemini...', 25);
      const base64 = await fileToBase64(file);
      const mimeType = normalizeMimeType(file);
      parts = [
        { inline_data: { mime_type: mimeType, data: base64 } },
        { text: `${instruction}${contextHint}` },
      ];
    } else {
      // Larger than 14.5 MB -> Try Files API first, gracefully fall back to 14 HD frames if blocked
      try {
        const uploaded = await uploadViaFilesApi(file, apiKey.trim(), onStatus);
        uploadedFileName = uploaded.fileName;
        analysisMethod = 'Full Native Video + Audio (Gemini Files API)';
        parts = [
          { file_data: { mime_type: uploaded.mimeType, file_uri: uploaded.fileUri } },
          { text: `${instruction}${contextHint}` },
        ];
      } catch (err) {
        console.warn('Files API fallback triggered:', err.message);
        if (/API key|quota|rate limit/i.test(err.message)) {
          throw err;
        }
        analysisMethod = '14-Frame HD Storyboard Mode (Large Video)';
        onStatus('Large video detected — extracting 14 HD keyframes locally...', 28);
        const { frames } = await extractVideoKeyframes(file, 14, (pct) => {
          onStatus(`Sampling HD frames... ${pct}%`, 25 + Math.round(pct * 0.35));
        });
        parts = [
          {
            text: `${instruction}${contextHint}\n\nBelow are ${frames.length} chronological keyframes extracted across the entire video. Reconstruct the exact continuous motion, camera work, lighting, and style:`,
          },
        ];
        for (const f of frames) {
          parts.push({ text: `[Frame at ${f.timestamp}]` });
          parts.push({ inline_data: { mime_type: f.mimeType, data: f.base64 } });
        }
      }
    }

    onStatus(`Reverse-engineering exact prompt with ${model}...`, 74);

    const { bodyText, usedModel } = await generateContentWithAutoFallback(
      apiKey,
      model,
      {
        contents: [{ role: 'user', parts }],
        generationConfig: {
          temperature: 0.35,
          responseMimeType: 'application/json',
        },
      },
      onStatus
    );

    onStatus('Formatting exact prompt & platform variations...', 94);
    const data = JSON.parse(bodyText);
    const candidate = data?.candidates?.[0];
    const textOut = candidate?.content?.parts?.map((p) => p.text || '').join('') || '';
    if (!textOut) {
      const reason = candidate?.finishReason || 'Empty response';
      throw new Error(`Gemini returned no prompt text (${reason}).`);
    }

    const structured = parseStructuredResult(textOut, preset);
    return {
      ...structured,
      analysisMethod,
      modelUsed: usedModel,
    };
  } finally {
    if (uploadedFileName) {
      deleteUploadedFile(uploadedFileName, apiKey.trim());
    }
  }
}

/**
 * Analyze a public YouTube URL directly via Gemini native YouTube understanding
 */
export async function analyzeYouTubeUrl({
  url,
  apiKey,
  provider = 'gemini',
  model = 'gemini-3.5-flash-lite',
  preset = 'auto',
  outputLanguage = 'english',
  onStatus = () => {},
}) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Please add your API key in Settings first.');
  }
  if (provider !== 'gemini' || apiKey.trim().startsWith('fm_')) {
    throw new Error(
      'Direct YouTube link analysis requires a Google Gemini API key (AIza...). With FreeModel (fm_...), please download the video and use Upload Video!'
    );
  }

  const cleanUrl = (url || '').trim();
  if (!/^https?:\/\/(www\.|m\.)?(youtube\.com|youtu\.be)\//i.test(cleanUrl)) {
    throw new Error('Please paste a valid YouTube or YouTube Shorts link.');
  }

  const instruction = buildReverseEngineeringInstruction(preset, { outputLanguage });
  onStatus(`Sending YouTube video to ${model}...`, 45);

  const { bodyText, usedModel } = await generateContentWithAutoFallback(
    apiKey,
    model,
    {
      contents: [
        {
          role: 'user',
          parts: [
            { file_data: { file_uri: cleanUrl } },
            { text: instruction },
          ],
        },
      ],
      generationConfig: {
        temperature: 0.35,
        responseMimeType: 'application/json',
      },
    },
    onStatus
  );

  onStatus('Structuring exact prompt...', 92);
  const data = JSON.parse(bodyText);
  const textOut =
    data?.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  if (!textOut) {
    throw new Error('Gemini returned an empty response for this YouTube video.');
  }

  const structured = parseStructuredResult(textOut, preset);
  return {
    ...structured,
    analysisMethod: 'Direct YouTube Native Analysis',
    modelUsed: usedModel,
  };
}

/**
 * Fetch live list of available models for either FreeModel/OpenAI-compatible or Google Gemini
 */
export async function fetchAvailableModels(apiKey, provider = 'gemini', customBaseUrl = FREEMODEL_BASE) {
  if (!apiKey || !apiKey.trim()) {
    throw new Error('Enter your API key first.');
  }
  const key = apiKey.trim();
  const effectiveProvider =
    provider === 'custom' ? 'custom' : key.startsWith('fm_') ? 'freemodel' : provider;

  if (effectiveProvider === 'freemodel' || effectiveProvider === 'custom') {
    const baseUrl =
      effectiveProvider === 'custom' && customBaseUrl?.trim()
        ? customBaseUrl.trim()
        : FREEMODEL_BASE;
    const res = await fetch(`${baseUrl.replace(/\/+$/, '')}/models`, {
      headers: { Authorization: `Bearer ${key}` },
    });
    const body = await res.text();
    if (!res.ok) {
      throw new Error(
        parseOpenAIError(res.status, body, effectiveProvider === 'freemodel' ? 'FreeModel' : 'Custom API')
      );
    }
    const data = JSON.parse(body);
    const list = (data.data || [])
      .filter((m) => m?.id)
      .map((m) => ({
        id: m.id,
        label: m.id,
      }))
      .sort((a, b) => {
        const score = (id) =>
          (/claude/i.test(id) ? 100 : 0) +
          (/gpt/i.test(id) ? 80 : 0) +
          (/grok|gemini/i.test(id) ? 60 : 0);
        return score(b.id) - score(a.id);
      });
    return list.length ? list : FREEMODEL_MODELS;
  }

  const res = await fetch(
    `${API_BASE}/v1beta/models?key=${encodeURIComponent(key)}`
  );
  const body = await res.text();
  if (!res.ok) {
    throw new Error(parseGeminiError(res.status, body));
  }
  const data = JSON.parse(body);
  const models = (data.models || [])
    .filter(
      (m) =>
        m.supportedGenerationMethods?.includes('generateContent') &&
        /gemini-/i.test(m.name) &&
        !/embedding|aqa|tts|image-generation|live|robotics|computer-use|veo|imagen/i.test(m.name)
    )
    .map((m) => {
      const id = m.name.replace(/^models\//, '');
      return {
        id,
        label: m.displayName ? `${m.displayName} (${id})` : id,
      };
    })
    .sort((a, b) => {
      const score = (id) =>
        (/3\.5-flash-lite/i.test(id) ? 100 : 0) +
        (/3\.5-flash/i.test(id) ? 90 : 0) +
        (/3\.\d|gemini-3/i.test(id) ? 60 : 0) +
        (/flash/i.test(id) ? 20 : 0) -
        (/preview|exp/i.test(id) ? 5 : 0);
      return score(b.id) - score(a.id);
    });

  return models.length ? models : DEFAULT_MODELS;
}
