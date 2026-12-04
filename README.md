# PromptLens AI — Android PWA Video Prompt Extractor

Kisi bhi AI video (Veo 3, Sora, Kling, Runway, Pika, Luma, ComfyUI, ya YouTube Shorts) ko upload karo aur uska **exact reverse-engineered prompt** pao!

## Features
- **Installable Android App (PWA)**: Phone ke Home Screen par asli app ki tarah install hota hai (`Install app` / `Add to Home screen`) aur **Android Share Sheet** (`Share → PromptLens`) support karta hai.
- **Google Gemini Native Video + Audio Understanding**: Full video motion, camera movement, lighting, style, aur audio/SFX/dialogue sab analyze karta hai (14.5 MB+ badi videos ke liye Gemini Files API + automatic 14-frame HD fallback, aur Data-Saver mode bhi hai).
- **One-Call Multi-Platform Presets**: Ek hi analysis me **Veo 3**, **Sora**, **Kling**, **Runway Gen-4**, aur **General** — paanchon platforms ke tailored prompts turant switch karke copy karo!
- **Hidden Metadata Scanner**: Agar video file (e.g. ComfyUI export) me original prompt chhupa hai to bina API call kiye turant dikha deta hai.
- **YouTube / Shorts Direct Link**: Public YouTube AI videos ko bina download kiye seedha link paste karke analyze karo.
- **Saved History + Thumbnails**: Saare extracted prompts local phone storage me thumbnail ke saath save rehte hain.

## Phone par kaise chalayein & Install karein
1. Terminal me project folder me jao aur server chalao:
   ```bash
   cd ~/projects/ai-video-prompt-app
   pnpm start
   ```
2. Apne Android phone ke **Google Chrome** me open karo:
   ```
   http://localhost:4173
   ```
3. Chrome menu **(⋮)** → **"Install app"** (ya app header me **"Install App"** button) tap karo.
4. App ke **Settings** tab me apna free **Google Gemini API Key** (`aistudio.google.com/apikey`) paste karke **Save Key** tap karo.

## Free Online Hosting (Optional — bina local server ke hamesha chalane ke liye)
Ye 100% static PWA hai (`index.html`, `styles.css`, `js/`, `manifest.webmanifest`, `sw.js`, `icons/`). Ise aap **Netlify Drop**, **Vercel**, **Cloudflare Pages**, ya **GitHub Pages** par free upload karke permanent HTTPS link par install kar sakte ho!
