/**
 * Client-side Video Info + Embedded Prompt Metadata Scanner
 * Checks MP4/MOV/WebM headers & tail bytes for ComfyUI workflows, embedded prompt/description tags,
 * encoder software signatures, plus reads duration, resolution, aspect ratio, and captures a thumbnail.
 */

function computeAspectRatio(w, h) {
  if (!w || !h) return 'Unknown';
  const ratio = w / h;
  const presets = [
    { label: '9:16', value: 9 / 16 },
    { label: '16:9', value: 16 / 9 },
    { label: '1:1', value: 1 },
    { label: '4:5', value: 4 / 5 },
    { label: '4:3', value: 4 / 3 },
    { label: '3:4', value: 3 / 4 },
    { label: '21:9', value: 21 / 9 },
    { label: '2:3', value: 2 / 3 },
    { label: '3:2', value: 3 / 2 },
  ];
  let best = presets[0];
  let minDiff = Math.abs(ratio - best.value);
  for (const p of presets) {
    const d = Math.abs(ratio - p.value);
    if (d < minDiff) {
      minDiff = d;
      best = p;
    }
  }
  return minDiff < 0.08 ? best.label : `${w}x${h}`;
}

export function formatBytes(bytes) {
  if (!bytes && bytes !== 0) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}

/**
 * Scan the head and tail of a video file (where MP4 moov/udta/meta atoms and XMP packets live)
 * to discover any embedded AI prompts, ComfyUI JSON workflows, or generator signatures.
 */
export async function scanEmbeddedMetadata(file) {
  const findings = {
    embeddedPrompt: null,
    software: null,
    rawNotes: [],
  };

  try {
    const CHUNK = 512 * 1024; // 512 KB from head & 512 KB from tail
    const headBuf = await file.slice(0, Math.min(file.size, CHUNK)).arrayBuffer();
    const tailStart = Math.max(CHUNK, file.size - CHUNK);
    const tailBuf =
      file.size > CHUNK ? await file.slice(tailStart, file.size).arrayBuffer() : new ArrayBuffer(0);

    const decoder = new TextDecoder('latin1');
    const combined = decoder.decode(headBuf) + '\n' + decoder.decode(tailBuf);

    // 1. Check for ComfyUI / JSON embedded prompt fields
    const jsonPromptPatterns = [
      /"prompt"\s*:\s*"([^"]{12,1800})"/i,
      /"positive_prompt"\s*:\s*"([^"]{12,1800})"/i,
      /"text"\s*:\s*"([^"]{20,1800})"/i,
      /"description"\s*:\s*"([^"]{20,1800})"/i,
    ];
    for (const regex of jsonPromptPatterns) {
      const m = combined.match(regex);
      if (m && m[1]) {
        const cleaned = m[1]
          .replace(/\\n/g, ' ')
          .replace(/\\"/g, '"')
          .replace(/[^\x20-\x7E]/g, '')
          .trim();
        if (cleaned.length >= 16 && !cleaned.startsWith('http')) {
          findings.embeddedPrompt = cleaned;
          findings.rawNotes.push('Embedded JSON/workflow prompt tag detected');
          break;
        }
      }
    }

    // 2. Check XMP dc:description or comment blocks
    if (!findings.embeddedPrompt) {
      const xmpMatch = combined.match(/<rdf:li[^>]*>([^<]{18,1600})<\/rdf:li>/i);
      if (xmpMatch && xmpMatch[1]) {
        const cleaned = xmpMatch[1].replace(/\s+/g, ' ').trim();
        if (cleaned.length >= 18) {
          findings.embeddedPrompt = cleaned;
          findings.rawNotes.push('XMP description metadata detected');
        }
      }
    }

    // 3. Check MP4 ©cmt / ©des / desc atoms
    if (!findings.embeddedPrompt) {
      const atomRegex = /(?:©cmt|©des|desc|purl).{0,16}?data.{4,12}?([A-Za-z0-9 ,.;:'"()\-–—!?/]{22,1200})/g;
      const m = atomRegex.exec(combined);
      if (m && m[1]) {
        const cleaned = m[1].trim();
        if (!/^(Lavf|Lavc|IsoMedia|Apple|Google|HandBrake)/i.test(cleaned)) {
          findings.embeddedPrompt = cleaned;
          findings.rawNotes.push('MP4 comment/description atom detected');
        }
      }
    }

    // 4. Detect known AI video generators / encoders in metadata strings
    const knownTools = [
      { name: 'Google Veo / SynthID', re: /\b(veo|synthid|google\s*deepmind)\b/i },
      { name: 'OpenAI Sora / C2PA', re: /\b(sora|openai|c2pa|content\s*credentials)\b/i },
      { name: 'Runway', re: /\brunway(ml)?\b/i },
      { name: 'Kling AI', re: /\bkling\b/i },
      { name: 'ComfyUI', re: /\bcomfyui\b/i },
      { name: 'Luma Dream Machine', re: /\bluma\b/i },
      { name: 'Pika Labs', re: /\bpika\b/i },
      { name: 'FFmpeg / Lavf', re: /Lavf\d+\.\d+/i },
    ];
    for (const tool of knownTools) {
      if (tool.re.test(combined)) {
        if (!findings.software) {
          findings.software = tool.name;
        } else if (!findings.rawNotes.includes(`Signature: ${tool.name}`)) {
          findings.rawNotes.push(`Signature: ${tool.name}`);
        }
      }
    }
  } catch (err) {
    console.warn('Metadata scan skipped:', err);
  }

  return findings;
}

/**
 * Inspect video dimensions, duration, aspect ratio, and capture a preview thumbnail DataURL
 */
export function inspectVideoFile(file) {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'metadata';

    let settled = false;
    const finish = (info) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(url);
      resolve(info);
    };

    const fallbackTimer = setTimeout(() => {
      finish({
        width: 0,
        height: 0,
        duration: 0,
        aspectRatio: 'Unknown',
        thumbnail: null,
      });
    }, 6000);

    video.onloadedmetadata = () => {
      const seekTime = Math.min(0.6, (video.duration || 1) * 0.15);
      video.currentTime = Number.isFinite(seekTime) ? seekTime : 0;
    };

    video.onseeked = () => {
      clearTimeout(fallbackTimer);
      let thumbnail = null;
      try {
        const maxW = 360;
        const scale = video.videoWidth > 0 ? Math.min(1, maxW / video.videoWidth) : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
        canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
        const ctx = canvas.getContext('2d');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        thumbnail = canvas.toDataURL('image/jpeg', 0.72);
      } catch {
        thumbnail = null;
      }

      finish({
        width: video.videoWidth || 0,
        height: video.videoHeight || 0,
        duration: video.duration || 0,
        aspectRatio: computeAspectRatio(video.videoWidth, video.videoHeight),
        thumbnail,
      });
    };

    video.onerror = () => {
      clearTimeout(fallbackTimer);
      finish({
        width: 0,
        height: 0,
        duration: 0,
        aspectRatio: 'Unknown',
        thumbnail: null,
      });
    };

    video.src = url;
  });
}

/**
 * Extract N crisp JPEG keyframes evenly across a video for Data-Saver / Large-Video fallback mode
 */
export function extractVideoKeyframes(file, maxFrames = 12, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.preload = 'auto';

    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Browser could not decode this video format for frame extraction.'));
    };

    video.onloadedmetadata = async () => {
      try {
        const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 5;
        const count = Math.min(maxFrames, Math.max(4, Math.ceil(duration * 1.5)));
        const maxDim = 640;
        const vw = video.videoWidth || 640;
        const vh = video.videoHeight || 360;
        const scale = Math.min(1, maxDim / Math.max(vw, vh));

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(vw * scale));
        canvas.height = Math.max(1, Math.round(vh * scale));
        const ctx = canvas.getContext('2d');

        const frames = [];
        for (let i = 0; i < count; i++) {
          const t = count === 1 ? 0 : (duration * 0.96 * i) / (count - 1);
          await new Promise((res) => {
            const onSeek = () => {
              video.removeEventListener('seeked', onSeek);
              res();
            };
            video.addEventListener('seeked', onSeek);
            video.currentTime = Math.min(Math.max(0, t), Math.max(0, duration - 0.05));
          });

          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
          const base64 = dataUrl.split(',')[1];
          frames.push({
            timestamp: `${t.toFixed(1)}s`,
            mimeType: 'image/jpeg',
            base64,
          });
          onProgress(Math.round(((i + 1) / count) * 100));
        }

        URL.revokeObjectURL(url);
        resolve({ frames, duration });
      } catch (err) {
        URL.revokeObjectURL(url);
        reject(err);
      }
    };

    video.src = url;
  });
}
