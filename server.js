import 'dotenv/config';
import express from 'express';
import multer from 'multer';
import ffmpegPath from 'ffmpeg-static';
import { spawn } from 'child_process';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

const app = express();
const OUT = path.resolve('outputs');
const UP = path.resolve('uploads');
[OUT, UP].forEach(d => fs.mkdirSync(d, { recursive: true }));

const upload = multer({ dest: UP, limits: { fileSize: 200 * 1024 * 1024 } });
app.use(express.json());
app.use(express.static('public'));
app.use('/outputs', express.static(OUT));

const id = () => crypto.randomBytes(6).toString('hex');

// ---------- 1. TEXT TO VOICE (ElevenLabs) ----------
app.get('/api/voices', async (req, res) => {
  try {
    const r = await fetch('https://api.elevenlabs.io/v1/voices', {
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY }
    });
    const data = await r.json();
    res.json((data.voices || []).map(v => ({ id: v.voice_id, name: v.name })));
  } catch (e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/tts', async (req, res) => {
  const { text, voiceId } = req.body;
  if (!text || !voiceId) return res.status(400).json({ error: 'Text and voice are required.' });
  try {
    const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}`, {
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' })
    });
    if (!r.ok) return res.status(r.status).json({ error: await r.text() });
    const file = `voice-${id()}.mp3`;
    fs.writeFileSync(path.join(OUT, file), Buffer.from(await r.arrayBuffer()));
    res.json({ url: `/outputs/${file}` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- 2. IMAGE TO VIDEO (Replicate) ----------
app.post('/api/image-to-video', upload.single('image'), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Upload an image first.' });
  try {
    const b64 = fs.readFileSync(req.file.path).toString('base64');
    const dataUri = `data:${req.file.mimetype};base64,${b64}`;
    fs.unlinkSync(req.file.path);

    const headers = {
      Authorization: `Bearer ${process.env.REPLICATE_API_TOKEN}`,
      'Content-Type': 'application/json'
    };
    // Input names differ per model; check the model's API tab on Replicate.
    let r = await fetch(
      `https://api.replicate.com/v1/models/${process.env.REPLICATE_VIDEO_MODEL}/predictions`,
      { method: 'POST', headers, body: JSON.stringify({
          input: { prompt: req.body.prompt || 'cinematic motion', first_frame_image: dataUri }
      }) }
    );
    let pred = await r.json();
    if (!r.ok) return res.status(r.status).json({ error: pred.detail || 'Replicate error' });

    // Poll until the video is ready (can take 1-5 minutes)
    while (!['succeeded', 'failed', 'canceled'].includes(pred.status)) {
      await new Promise(s => setTimeout(s, 4000));
      pred = await (await fetch(pred.urls.get, { headers })).json();
    }
    if (pred.status !== 'succeeded') return res.status(500).json({ error: pred.error || 'Generation failed.' });

    const videoUrl = Array.isArray(pred.output) ? pred.output[0] : pred.output;
    const file = `video-${id()}.mp4`;
    fs.writeFileSync(path.join(OUT, file), Buffer.from(await (await fetch(videoUrl)).arrayBuffer()));
    res.json({ url: `/outputs/${file}` });
  } catch (e) { res.status(500).json({ error: e.message }); }
});

// ---------- 3. VIDEO EDITOR (FFmpeg: trim + add voiceover) ----------
function runFfmpeg(args) {
  return new Promise((ok, fail) => {
    const p = spawn(ffmpegPath, args);
    let log = '';
    p.stderr.on('data', d => (log += d));
    p.on('close', code => (code === 0 ? ok() : fail(new Error(log.slice(-500)))));
  });
}

app.post('/api/edit', upload.fields([{ name: 'video' }, { name: 'audio' }]), async (req, res) => {
  const video = req.files?.video?.[0];
  const audio = req.files?.audio?.[0];
  if (!video) return res.status(400).json({ error: 'Upload a video first.' });
  const start = parseFloat(req.body.start) || 0;
  const end = parseFloat(req.body.end) || 0;
  const file = `edit-${id()}.mp4`;

  const args = ['-y', '-ss', String(start)];
  if (end > start) args.push('-t', String(end - start));
  args.push('-i', video.path);
  if (audio) args.push('-i', audio.path, '-map', '0:v', '-map', '1:a', '-shortest');
  args.push('-c:v', 'libx264', '-preset', 'fast', '-c:a', 'aac', path.join(OUT, file));

  try {
    await runFfmpeg(args);
    res.json({ url: `/outputs/${file}` });
  } catch (e) { res.status(500).json({ error: e.message }); }
  finally { [video, audio].forEach(f => f && fs.unlink(f.path, () => {})); }
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`AI Studio running at http://localhost:${port}`));
