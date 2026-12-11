# 🎤 AI Presentation Guide

Practice your project seminar, job interview, or oral exam/viva against an AI that acts like a **real guide, interviewer, or examiner** — before you face the real one.

**Live app:** https://viaydeepak.github.io/presentation-interview-helper/

It's a single static web page. No backend, no signup, no server storing your data. You bring your own API key (Anthropic, OpenAI, or OpenRouter), it's used only to call that provider directly from your browser, and your slides/resume/topic never leave your machine except as part of that API call.

## What it does

1. **You pick the event**: a project/research seminar, a job interview, or an oral exam/viva.
2. **You upload your material**: slide PDF or text, or a job description + resume, or a topic/syllabus.
3. **You describe your guide**: strict or cool, nitpicky or big-picture, formal or playful — however your real evaluator behaves.
4. **You "join the meeting"**: a chat (with optional voice in/out) where the AI plays that evaluator — listens, interrupts, questions, and pushes back like the real thing.
5. **You end the meeting**: get a structured verdict — strengths, gaps, top fixes, and the tough questions you should expect.

## Running it

No build step. Just open `index.html` in a browser, or serve the folder with any static file server:

```bash
python3 -m http.server 8080
# then open http://localhost:8080
```

### Deploying to GitHub Pages

1. Push this repo to GitHub.
2. Repo **Settings → Pages → Source**: deploy from the `main` branch, root folder.
3. Your link is `https://<your-username>.github.io/<repo-name>/`.

Anyone who opens that link can paste in their own API key and use it immediately — nothing to install.

## Privacy / API keys

- Your key is typed into a password field and used only to call the provider's API (`api.anthropic.com`, `api.openai.com`, or `openrouter.ai`) directly from your browser.
- It is not sent to, or stored on, any server operated by this project — there isn't one.
- Only your chosen provider name and model name are cached in your browser's `localStorage` for convenience; the key itself is not persisted by default.
- Because the key lives in browser memory/JS, don't use this on a shared/public computer with a key you care about, and prefer a key scoped with a spending limit.

## Supported providers

| Provider | Example model name |
|---|---|
| Anthropic | `claude-sonnet-4-5` |
| OpenAI | `gpt-4o` |
| OpenRouter | `anthropic/claude-sonnet-4.5`, or any model slug OpenRouter supports |

## Contributing

Issues and PRs welcome — ideas in mind:
- More event types (e.g. thesis defense, scholarship interview)
- Exporting the transcript/verdict as a PDF
- Per-slide structured scoring
- Local/offline model support

## License

MIT — see [LICENSE](LICENSE).
