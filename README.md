# AI Studio – Setup Guide

## 1. Install tools
- Node.js 18 or newer: https://nodejs.org
- A code editor (VS Code recommended)

## 2. Get API keys
- ElevenLabs (voice): https://elevenlabs.io → Profile → API keys
- Replicate (video): https://replicate.com/account/api-tokens

## 3. Install and run
```bash
cd ai-studio
npm install
cp .env.example .env      # then paste your keys into .env
npm start
```
Open http://localhost:3000

## 4. How it works
- `server.js` – backend with 3 features:
  - `/api/tts` → ElevenLabs text-to-speech, saves MP3
  - `/api/image-to-video` → Replicate model, polls until the video is ready
  - `/api/edit` → FFmpeg trims video and adds a voiceover
- `public/index.html` – the user interface
- `outputs/` – generated files

## 5. Changing the video model
Set `REPLICATE_VIDEO_MODEL` in `.env`. Each model names its inputs differently
(e.g. `image`, `first_frame_image`, `input_image`). Check the model's API tab on
Replicate and edit the `input` object in `server.js` to match.

## 6. Next steps to become a full product
1. User accounts + database: Supabase or Firebase
2. Credits and payments: Stripe
3. Cloud storage for files: AWS S3 or Cloudflare R2
4. Job queue for long renders: BullMQ + Redis
5. Auto-captions: OpenAI Whisper API
6. Timeline editor: Remotion (React)
7. Deploy: Render, Railway, or a VPS (needs FFmpeg support)
