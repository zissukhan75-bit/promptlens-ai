export const PLATFORM_PRESETS = {
  auto: {
    id: 'auto',
    name: 'Exact Prompt (Auto)',
    shortName: 'Exact (Auto)',
    badge: 'Optional • Off',
    color: '#38bdf8',
    description: 'No platform lock — extracts the pure, exact reverse-engineered prompt directly from the video.',
    promptStyleGuide:
      'Write the purest, most faithful exact reverse-engineered video prompt with zero platform bias. Precisely capture visual medium/style, subject appearance, continuous motion choreography, camera movement & lens, lighting, color palette, environment, pacing, and audio/SFX if present.',
  },
  veo3: {
    id: 'veo3',
    name: 'Veo 3',
    shortName: 'Veo 3',
    badge: 'Audio + Cinema',
    color: '#60a5fa',
    description: 'Cinematic shot structure + native SFX, ambient sound & dialogue cues for Google Veo 3.',
    promptStyleGuide:
      'Write a rich, cohesive cinematic prompt specifically engineered for Google Veo 3. Structure naturally: Shot type & camera movement -> Subject appearance & micro-actions -> Environment & background life -> Lighting, lens & color grade -> Explicit Audio section ("Audio: ...") describing ambient soundscape, foley SFX, music mood, and exact spoken dialogue/voice tone if present. Avoid buzzwords like "8k masterpiece"; use concrete photographic language.',
  },
  sora: {
    id: 'sora',
    name: 'Sora',
    shortName: 'Sora',
    badge: 'Physics + Flow',
    color: '#a855f7',
    description: 'World-simulation continuity, natural physics, temporal transitions & filmic texture for OpenAI Sora.',
    promptStyleGuide:
      'Write a vivid, physically grounded prompt tailored for OpenAI Sora. Emphasize continuous temporal progression from start to end of the clip, realistic physics (wind, water, cloth, reflections, shadows), camera trajectory, film stock/lens feel, and atmospheric texture. Describe what changes over time clearly.',
  },
  kling: {
    id: 'kling',
    name: 'Kling AI',
    shortName: 'Kling',
    badge: 'Motion + Detail',
    color: '#34d399',
    description: 'High-clarity subject action, smooth camera motion directives & sharp detail for Kling 1.6/2.x.',
    promptStyleGuide:
      'Write a high-precision prompt optimized for Kling AI. Follow the formula: [Subject & visual traits] + [Clear continuous action & expressions] + [Environment details] + [Specific camera movement like slow dolly-in / tracking shot / handheld] + [Lighting, color mood & render style]. Keep actions unambiguous and physically coherent.',
  },
  runway: {
    id: 'runway',
    name: 'Runway Gen-4',
    shortName: 'Runway',
    badge: 'Camera Syntax',
    color: '#f472b6',
    description: 'Direct, punchy camera-first motion syntax with zero fluff for Runway Gen-3/Gen-4.',
    promptStyleGuide:
      'Write a crisp, high-signal prompt tailored for Runway Gen-4. Start directly with the camera movement and shot scale, then describe the subject motion, dynamic environmental motion, lighting, and visual aesthetic in clean, literal, positive-only phrasing (never use "no" or "without" inside the positive prompt).',
  },
  general: {
    id: 'general',
    name: 'Universal / All',
    shortName: 'General',
    badge: 'Any Generator',
    color: '#fbbf24',
    description: 'Balanced universal prompt that works across Hailuo, Luma, Pika, Wan, Seedance & ComfyUI.',
    promptStyleGuide:
      'Write a clean, comprehensive universal AI video prompt that transfers cleanly to any modern text-to-video generator (Wan, Luma, Pika, Hailuo, Seedance, ComfyUI). Clearly specify visual style, subject, exact motion choreography, setting, lighting, color palette, lens/camera movement, and pacing.',
  },
};

export const PRESET_ORDER = ['auto', 'veo3', 'sora', 'kling', 'runway', 'general'];

export function buildReverseEngineeringInstruction(primaryPresetId, options = {}) {
  const primary = PLATFORM_PRESETS[primaryPresetId] || PLATFORM_PRESETS.auto;
  const languageNote =
    options.outputLanguage === 'hinglish_notes'
      ? 'Keep ALL generated video prompts (master_prompt, platform_prompts, negative_prompt) in crisp English (because AI video generators perform best with English prompts), and write recreation_tips and breakdown explanations in clear Hinglish (Hindi + English mix).'
      : 'Write ALL prompts and breakdowns in clear, precise English.';

  return `You are an elite AI Video Reverse-Engineering Director & Cinematographer.
Your mission: Inspect every visual, temporal, stylistic, lighting, camera, and audio detail in the provided video and reconstruct the EXACT, production-ready text-to-video prompt that would recreate this video as faithfully as possible.

PRIMARY TARGET PLATFORM: ${primary.name}
PRIMARY STYLE GUIDE: ${primary.promptStyleGuide}

CRITICAL ACCURACY RULES:
1. Observe ACTUAL motion across the full timeline (start -> middle -> end), not just a single static frame. Note speed (slow-motion, real-time, hyperlapse), camera motion (static tripod, dolly-in, crane up, orbital arc, handheld shake, FPV drone, whip pan, rack focus), and scene cuts if any.
2. Identify the exact visual medium (e.g., photorealistic 35mm cinema, smartphone vertical UGC, Unreal Engine 5 3D render, Pixar-style 3D animation, 2D anime, claymation, hyper-real AI commercial, etc.).
3. Capture exact subject details: age/appearance/wardrobe/colors/props/expression/pose, plus background actors/objects/weather/particles.
4. Capture lighting & color grading: direction (golden hour rim light, neon magenta/cyan cyberpunk, overcast softbox, dramatic chiaroscuro), lens characteristics (shallow DOF, 24mm wide, 85mm portrait, macro, anamorphic flare).
5. Capture audio if present: voice/dialogue (quote or describe language/tone), ambient foley, SFX, music genre/tempo. If silent or frames-only, infer fitting atmospheric audio cues for Veo 3 and note "(inferred)" in audio breakdown.
6. Generate tailored prompts for ALL 5 platforms inside "platform_prompts" so the user can switch platforms instantly without re-uploading:
   - veo3: ${PLATFORM_PRESETS.veo3.promptStyleGuide}
   - sora: ${PLATFORM_PRESETS.sora.promptStyleGuide}
   - kling: ${PLATFORM_PRESETS.kling.promptStyleGuide}
   - runway: ${PLATFORM_PRESETS.runway.promptStyleGuide}
   - general: ${PLATFORM_PRESETS.general.promptStyleGuide}
7. Set "master_prompt" to match the primary selected platform (${primary.id}) at maximum fidelity.
8. ${languageNote}

Return ONLY valid JSON matching this exact structure (no markdown code fences, no extra commentary):
{
  "title": "Short 4-7 word descriptive title for this video",
  "confidence_score": 90,
  "detected_style": "e.g. Photorealistic 35mm Cinema / 3D CGI / Anime",
  "aspect_ratio": "e.g. 9:16 or 16:9",
  "pacing": "e.g. Slow cinematic / Fast dynamic cuts / Smooth single take",
  "master_prompt": "The primary exact reverse-engineered prompt for ${primary.name}",
  "platform_prompts": {
    "veo3": "Exact prompt tailored for Veo 3 (including Audio cues)",
    "sora": "Exact prompt tailored for OpenAI Sora",
    "kling": "Exact prompt tailored for Kling AI",
    "runway": "Exact prompt tailored for Runway Gen-4",
    "general": "Exact universal prompt for any generator"
  },
  "negative_prompt": "Comma-separated artifacts/elements to exclude (blur, morphing hands, jitter, watermark, etc.)",
  "breakdown": {
    "subject": "Detailed subject appearance, clothing, expression",
    "action_motion": "Exact movement chronology, physics, speed",
    "camera": "Shot size, lens, angle, exact camera movement",
    "lighting_color": "Lighting setup, shadows, color grade, mood",
    "environment": "Location, background elements, weather, atmosphere",
    "audio_sfx": "Soundscape, SFX, music, or dialogue details"
  },
  "scenes": [
    {
      "time": "0:00 - 0:03",
      "visual": "What happens visually in this beat",
      "camera": "Camera motion in this beat",
      "audio": "Audio / SFX in this beat"
    }
  ],
  "recreation_tips": [
    "Practical tip 1 for closest match (e.g. aspect ratio, motion strength, first-frame I2V tip)",
    "Practical tip 2",
    "Practical tip 3"
  ]
}`;
}
