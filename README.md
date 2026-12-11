# 🎤 AI Presentation Guide

Practice your project seminar, job interview, or oral exam/viva against an AI that acts like a **real guide, interviewer, or examiner**, before you face the real one.

**Live app:** https://viaydeepak.github.io/presentation-interview-helper/

It's a single static web page. No backend, no server storing your data. Your slides, resume and answers go only from your browser to the AI you choose.

## What it does

It works like a video call with your guide:

1. **Connect an AI.** No API key needed (see below).
2. **Pick the event**: a project/research seminar, a job interview, or an oral exam/viva, and add your material (optional slide PDF/text, a job description + resume, or a topic/syllabus).
3. **Describe your guide**: strict or cool, nitpicky or big-picture, formal or playful, their name, and how quickly they jump in.
4. **Join the call.** Click **Present** to share the window with your slides, turn on your mic, and present out loud, just like on Google Meet or Zoom.
   - The guide **listens** (live captions via your browser's speech recognition) and **watches**: with each turn it gets screenshots of every slide you showed since it last spoke.
   - When you pause (or click **Over to you**), it answers **out loud**: a question, a challenge, or just "okay, go on".
   - Type in the message panel any time instead of speaking. Your camera, if you turn it on, stays on your screen and is never sent anywhere.
5. **End the call**: get a structured verdict with strengths, gaps, slide fixes, the top 3 things to fix, and the tough questions to expect.

**Best in Chrome or Edge on a computer.** Live speech captions need the Web Speech API (Chrome/Edge); screen sharing needs a desktop browser. To let the guide see your slides, use a model that accepts images (all the default choices do).

## Connecting an AI (no API key needed)

| Option | What you need | Cost | Models |
|---|---|---|---|
| **Sign in with Puter** | A free Puter account | New accounts get free starter credit; after that, usage is billed to your own Puter account | GPT, Claude, Gemini, DeepSeek and hundreds more |
| **Sign in with OpenRouter** | A free OpenRouter account (Google/GitHub/email sign-up) | Free models cost nothing; about 50 requests a day | Whatever free models OpenRouter currently offers (`openrouter/free` picks one) |
| **Google Gemini key** | A Google account, to get a free key at [aistudio.google.com/apikey](https://aistudio.google.com/apikey) | Free tier | Gemini |
| **Your own API key** | An Anthropic, OpenAI or OpenRouter key | Pay-as-you-go | Any |

A practice session uses roughly 15–30 requests.

### Why not "log in with ChatGPT / Claude"?

- **Claude:** Anthropic doesn't allow third-party websites to use a Claude.ai subscription.
- **ChatGPT:** OpenAI's "Sign in with ChatGPT" only shares the plan of paid Plus/Pro users, and its open-source flow is built for apps installed on your computer (it needs a local callback), not hosted websites.

Puter and OpenRouter are the closest working equivalents: one sign-in, many models.

## Running it

No build step. Open `index.html` through any static file server:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

Sign-in options need the page served over `https://` or `localhost`; opening the file directly (`file://`) won't work for them.

### Deploying your own copy to GitHub Pages

1. Fork or push this repo to GitHub.
2. Repo **Settings → Pages → Source**: deploy from the `main` branch, root folder.
3. Your link is `https://<your-username>.github.io/<repo-name>/`.

## Privacy

- There is no backend. Requests go straight from your browser to Puter, OpenRouter, Google, Anthropic or OpenAI.
- **Puter:** sign-in happens in Puter's own window; this page never sees your password.
- **OpenRouter:** sign-in happens on openrouter.ai. The page receives a key tied to your OpenRouter account and keeps it in this browser's `localStorage` until you click **Sign out**. You can also revoke it anytime in your OpenRouter settings.
- **Pasted API keys** are used for the session only and are not saved.
- **Screenshots** of your shared screen go only to the AI you chose, with your turns. With Puter, they're saved in an `AI-Presentation-Guide` folder in your own Puter storage so the model can read them.
- **Speech:** live captions use your browser's built-in speech recognition (in Chrome this is processed by Google). Your camera video never leaves your screen.
- Your chosen connection, provider and model names are remembered in `localStorage` for convenience.
- Don't use a key you care about on a shared computer.

## Contributing

Issues and PRs welcome. Ideas:
- More event types (thesis defense, scholarship interview)
- Exporting the transcript and verdict as a PDF
- Per-slide structured scoring
- Fully local models (WebLLM) for zero-cost, offline use

## License

MIT, see [LICENSE](LICENSE).
