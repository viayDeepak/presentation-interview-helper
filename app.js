/* AI Presentation Guide: all logic runs client-side. No backend.
 *
 * The meeting works like a video call: you share your screen, present out loud, and the AI guide
 * watches (screenshots of your shared screen) and listens (browser speech recognition), then
 * answers out loud (browser speech synthesis).
 *
 * Three ways to connect a model:
 *   1. Puter (puter.js): user signs in to a free Puter account, no API key; usage is billed
 *      to the user's own Puter account ("user-pays").
 *   2. OpenRouter OAuth (PKCE): user signs in to OpenRouter and the browser receives a key tied
 *      to their account; free ":free" models cost nothing.
 *   3. Bring-your-own API key: Gemini, Anthropic, OpenAI or OpenRouter.
 * Keys, logins, speech and screenshots go only from this page to the chosen provider
 * (and, for live captions, the browser's own speech service). */

(() => {
  "use strict";

  // ======================================================================
  // Helpers
  // ======================================================================
  const $ = (id) => document.getElementById(id);

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch { /* storage unavailable */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* storage unavailable */ } },
  };
  const session = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch { /* storage unavailable */ } },
    del(k) { try { sessionStorage.removeItem(k); } catch { /* storage unavailable */ } },
  };

  function errMessage(err) {
    if (!err) return "Unknown error";
    if (typeof err === "string") return err;
    if (err.message) return err.message;
    if (err.error && err.error.message) return err.error.message;
    try { return JSON.stringify(err); } catch { return String(err); }
  }

  function setIcon(btn, name) {
    const icon = btn.querySelector(".ms");
    if (icon) icon.textContent = name;
  }

  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  // ======================================================================
  // DOM
  // ======================================================================
  const setupScreen = $("setup-screen");
  const meetingScreen = $("meeting-screen");
  const verdictScreen = $("verdict-screen");

  const eventType = $("event-type");
  const fieldBlocks = {
    seminar: $("seminar-fields"),
    interview: $("interview-fields"),
    oral: $("oral-fields"),
  };
  const modePanels = {
    puter: $("puter-panel"),
    "openrouter-oauth": $("openrouter-panel"),
    apikey: $("apikey-panel"),
  };

  const startBtn = $("start-btn");
  const setupError = $("setup-error");

  // Meeting room
  const stage = $("stage");
  const screenWrap = $("screen-wrap");
  const screenVideo = $("screen-video");
  const camVideo = $("cam-video");
  const youAvatar = $("you-avatar");
  const youMicInd = $("you-mic-ind");
  const guideRing = $("guide-ring");
  const guideInitial = $("guide-initial");
  const guideNameLabel = $("guide-name-label");
  const guideState = $("guide-state");
  const guideTile = $("guide-tile");
  const capGuide = $("cap-guide");
  const capYou = $("cap-you");
  const captionsEl = $("captions");
  const toastEl = $("toast");
  const watchIndicator = $("watch-indicator");
  const meetClock = $("meet-clock");
  const meetingTitleText = $("meeting-title-text");
  const turnHint = $("turn-hint");

  const sidePanel = $("side-panel");
  const transcriptEl = $("transcript");
  const chatForm = $("chat-form");
  const chatInput = $("chat-input");

  const micBtn = $("mic-toggle");
  const camBtn = $("cam-toggle");
  const presentBtn = $("present-toggle");
  const ccBtn = $("cc-toggle");
  const speakBtn = $("speak-toggle");
  const handoffBtn = $("handoff-btn");
  const endBtn = $("end-meeting-btn");
  const chatBtn = $("chat-toggle");

  const verdictContent = $("verdict-content");
  const restartBtn = $("restart-btn");

  // ======================================================================
  // Connection mode UI
  // ======================================================================
  function currentMode() {
    const checked = document.querySelector('input[name="connect-mode"]:checked');
    return checked ? checked.value : "puter";
  }

  function showMode(mode) {
    Object.entries(modePanels).forEach(([key, el]) => el.classList.toggle("hidden", key !== mode));
    store.set("apg_mode", mode);
  }

  document.querySelectorAll('input[name="connect-mode"]').forEach((radio) => {
    radio.addEventListener("change", () => showMode(currentMode()));
  });

  function setStatus(el, text, kind) {
    el.textContent = text;
    el.classList.toggle("ok", kind === "ok");
    el.classList.toggle("err", kind === "err");
  }

  // ---------- Puter ----------
  const puterStatus = $("puter-status");
  const puterSigninBtn = $("puter-signin");
  const puterModel = $("puter-model");
  const puterModelCustom = $("puter-model-custom");

  function puterAvailable() {
    return typeof window.puter !== "undefined" && window.puter.auth && window.puter.ai;
  }

  async function refreshPuterStatus() {
    if (!puterAvailable()) {
      setStatus(puterStatus, "Couldn't load Puter. Check your connection or an ad blocker.", "err");
      puterSigninBtn.disabled = true;
      return;
    }
    if (puter.auth.isSignedIn()) {
      let name = "";
      try {
        const user = await puter.auth.getUser();
        name = user && user.username ? ` as ${user.username}` : "";
      } catch { /* name is optional */ }
      setStatus(puterStatus, `✓ Signed in${name}`, "ok");
      puterSigninBtn.textContent = "Switch account";
    } else {
      setStatus(puterStatus, "Not signed in. A free account takes a few seconds.", "");
      puterSigninBtn.textContent = "Sign in with Puter";
    }
  }

  puterSigninBtn.addEventListener("click", async () => {
    if (!puterAvailable()) return;
    try {
      await puter.auth.signIn();
    } catch (err) {
      setStatus(puterStatus, `Sign-in didn't finish: ${errMessage(err)}`, "err");
      return;
    }
    refreshPuterStatus();
  });

  puterModel.addEventListener("change", () => {
    puterModelCustom.classList.toggle("hidden", puterModel.value !== "custom");
    store.set("apg_puter_model", puterModel.value);
  });

  function selectedPuterModel() {
    if (puterModel.value === "custom") return puterModelCustom.value.trim();
    return puterModel.value;
  }

  // ---------- OpenRouter OAuth (PKCE) ----------
  const orStatus = $("or-status");
  const orSigninBtn = $("or-signin");
  const orSignoutBtn = $("or-signout");
  const orModel = $("or-model");

  function base64url(bytes) {
    let s = "";
    bytes.forEach((b) => { s += String.fromCharCode(b); });
    return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }

  function randomString(n = 32) {
    const bytes = new Uint8Array(n);
    crypto.getRandomValues(bytes);
    return base64url(bytes);
  }

  async function sha256Challenge(verifier) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
    return base64url(new Uint8Array(digest));
  }

  function callbackUrl() {
    return location.origin + location.pathname;
  }

  function refreshOpenRouterStatus() {
    const key = store.get("apg_or_key");
    if (key) {
      setStatus(orStatus, "✓ Signed in to OpenRouter", "ok");
      orSigninBtn.classList.add("hidden");
      orSignoutBtn.classList.remove("hidden");
    } else {
      setStatus(orStatus, "", "");
      orSigninBtn.classList.remove("hidden");
      orSignoutBtn.classList.add("hidden");
    }
  }

  orSigninBtn.addEventListener("click", async () => {
    if (!window.crypto || !crypto.subtle) {
      setStatus(orStatus, "This browser can't do a secure sign-in here (needs HTTPS).", "err");
      return;
    }
    const verifier = randomString(48);
    const state = randomString(16);
    const challenge = await sha256Challenge(verifier);
    session.set("apg_or_verifier", verifier);
    session.set("apg_or_state", state);
    store.set("apg_mode", "openrouter-oauth");
    const url = new URL("https://openrouter.ai/auth");
    url.searchParams.set("callback_url", callbackUrl());
    url.searchParams.set("code_challenge", challenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("state", state);
    location.href = url.toString();
  });

  orSignoutBtn.addEventListener("click", () => {
    store.del("apg_or_key");
    refreshOpenRouterStatus();
  });

  orModel.addEventListener("change", () => store.set("apg_or_model", orModel.value.trim()));

  async function handleOpenRouterCallback() {
    const params = new URLSearchParams(location.search);
    const code = params.get("code");
    if (!code) return;

    history.replaceState(null, "", callbackUrl());

    const verifier = session.get("apg_or_verifier");
    const expectedState = session.get("apg_or_state");
    session.del("apg_or_verifier");
    session.del("apg_or_state");

    const radio = document.querySelector('input[name="connect-mode"][value="openrouter-oauth"]');
    radio.checked = true;
    showMode("openrouter-oauth");

    if (!verifier || (expectedState && params.get("state") !== expectedState)) {
      setStatus(orStatus, "Sign-in couldn't be verified. Please try again.", "err");
      return;
    }

    setStatus(orStatus, "Finishing sign-in…", "");
    try {
      const res = await fetch("https://openrouter.ai/api/v1/auth/keys", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ code, code_verifier: verifier, code_challenge_method: "S256" }),
      });
      if (!res.ok) throw new Error(`OpenRouter returned ${res.status}: ${await res.text()}`);
      const data = await res.json();
      if (!data.key) throw new Error("OpenRouter didn't return a key.");
      store.set("apg_or_key", data.key);
      refreshOpenRouterStatus();
    } catch (err) {
      setStatus(orStatus, `Sign-in failed: ${errMessage(err)}`, "err");
    }
  }

  // ---------- API key mode ----------
  const providerSel = $("provider");
  const modelInput = $("model-name");
  const geminiHint = $("gemini-key-hint");

  const DEFAULT_MODELS = {
    gemini: "gemini-3.5-flash",
    anthropic: "claude-sonnet-5-5",
    openai: "gpt-5.5",
    openrouter: "openrouter/auto",
  };

  function refreshProviderUi() {
    const p = providerSel.value;
    modelInput.placeholder = DEFAULT_MODELS[p];
    geminiHint.classList.toggle("hidden", p !== "gemini");
    store.set("apg_provider", p);
  }
  providerSel.addEventListener("change", refreshProviderUi);
  modelInput.addEventListener("change", () => store.set("apg_model", modelInput.value.trim()));

  // ======================================================================
  // Event type + material
  // ======================================================================
  eventType.addEventListener("change", () => {
    Object.entries(fieldBlocks).forEach(([key, el]) => {
      el.classList.toggle("hidden", key !== eventType.value);
    });
  });

  async function extractPdfText(file) {
    if (!window.pdfjsLib) throw new Error("The PDF reader didn't load. Paste the text instead.");
    const buf = await file.arrayBuffer();
    const pdf = await pdfjsLib.getDocument({ data: buf }).promise;
    let text = "";
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const content = await page.getTextContent();
      const pageText = content.items.map((it) => it.str).join(" ");
      text += `\n--- Page ${i} ---\n${pageText}\n`;
    }
    return text.trim();
  }

  async function gatherMaterial() {
    const type = eventType.value;
    if (type === "seminar") {
      const pdfFile = $("pdf-upload").files[0];
      const pasted = $("slide-text").value.trim();
      let text = pasted;
      if (pdfFile) {
        const pdfText = await extractPdfText(pdfFile);
        text = pasted ? `${pasted}\n\n${pdfText}` : pdfText;
      }
      return { type, slides: text }; // optional: the guide can also just watch the shared screen
    }
    if (type === "interview") {
      const jdFile = $("jd-upload").files[0];
      const resumeFile = $("resume-upload").files[0];
      let jd = $("jd-text").value.trim();
      let resume = $("resume-text").value.trim();
      if (jdFile) jd = (jd ? jd + "\n\n" : "") + (await extractPdfText(jdFile));
      if (resumeFile) resume = (resume ? resume + "\n\n" : "") + (await extractPdfText(resumeFile));
      if (!jd || !resume) throw new Error("Please provide both a job description and your resume.");
      return { type, jd, resume };
    }
    const topicFile = $("topic-upload").files[0];
    let topic = $("topic-text").value.trim();
    if (topicFile) topic = (topic ? topic + "\n\n" : "") + (await extractPdfText(topicFile));
    if (!topic) throw new Error("Please describe the topic or syllabus to be examined on.");
    return { type, topic };
  }

  // ======================================================================
  // Persona + system prompt
  // ======================================================================
  const STRICTNESS_TEXT = {
    strict: "You are a strict, demanding evaluator. You probe every weak point, press for precision, and do not let vague, hand-wavy, or unsupported answers pass. You interrupt to challenge claims that sound shaky.",
    balanced: "You are a fair but firm evaluator. You are encouraging in tone but you do push on the important gaps, unclear reasoning, and unsupported claims. You let minor things go but not the substantive ones.",
    cool: "You are a supportive, relaxed evaluator. You focus on the big picture, encourage the candidate, and go easy on minor slips, while still gently flagging anything that would actually hurt them in the real evaluation.",
  };

  const DETAIL_TEXT = {
    micro: "Go into fine-grained detail: ask about specific numbers, equations, assumptions, edge cases, and why alternatives were not chosen.",
    moderate: "Focus on the key methodology, decisions, and results. Don't interrogate every number, but do check that the core logic holds up.",
    macro: "Stay at the big picture: motivation, the core contribution or experience, and outcomes. Don't dwell on fine technical details.",
  };

  const PERSONALITY_TEXT = {
    formal: "Keep your tone formal and serious throughout, as in a formal panel evaluation.",
    neutral: "Keep your tone neutral and professional, like a competent, businesslike reviewer.",
    playful: "Keep your tone a bit informal and even playful at times, while still being a sharp, credible evaluator.",
  };

  const EVENT_INTRO = {
    seminar: (m) =>
      "This is a project / research seminar evaluation. The candidate shares their screen and presents their slides out loud, one slide at a time. " +
      "Listen and watch, then ask questions the way a real guide or external evaluator would before they move on." +
      (m.slides
        ? "\n\nThey also gave you the text of their slides, for reference only (use it to read small text and equations exactly and to catch what they skip or get wrong):\n\n" + m.slides
        : "\n\nYou don't have their slide text; rely on what you see on the shared screen and what they say."),
    interview: (m) =>
      "This is a job interview simulation, held as a video call. You are the interviewer. Ask questions appropriate to the role, drawing on the job description and the candidate's resume below. " +
      "Mix behavioural, technical/role-specific, and resume-based questions. Push for specifics (what exactly they did, their role, the outcome) rather than accepting generic answers. " +
      "If they share their screen (for example to show a project), engage with what you see.\n\n" +
      `--- JOB DESCRIPTION ---\n${m.jd}\n\n--- CANDIDATE RESUME ---\n${m.resume}`,
    oral: (m) =>
      "This is an oral exam / viva simulation, held as a video call. You are the examiner. Ask the candidate questions on the topic/syllabus below, one at a time, following up on their answers the way a real examiner probes understanding (not just definitions: ask them to apply, derive or compare where appropriate). " +
      "If they share their screen (for example a derivation or a diagram), engage with what you see.\n\n" +
      `--- TOPIC / SYLLABUS ---\n${m.topic}`,
  };

  function buildSystemPrompt(material, persona) {
    const parts = [
      persona.guideName
        ? `You are ${persona.guideName}, a human guide/evaluator in a live practice meeting with a student, held as a video call.`
        : "You are a human guide/evaluator in a live practice meeting with a student, held as a video call.",
      EVENT_INTRO[material.type](material),
      "",
      "How you should behave:",
      `- ${STRICTNESS_TEXT[persona.strictness]}`,
      `- ${DETAIL_TEXT[persona.detail]}`,
      `- ${PERSONALITY_TEXT[persona.playfulness]}`,
      persona.custom ? `- Additional instruction from the student about how you should behave: ${persona.custom}` : "",
      persona.timeLimit ? `- The real event has a time limit of about ${persona.timeLimit} minutes. Each turn tells you the elapsed time. If they run long or ramble, nudge them to wrap up, the way an evaluator watching the clock would.` : "",
      "",
      "How the call works:",
      "- Each candidate turn is what they said out loud, captured by speech recognition. Expect recognition errors, especially in technical terms; interpret charitably and don't comment on transcription mistakes.",
      "- When they share their screen, a turn may include screenshots of what they showed during that turn, in order (usually their slides). Cross-check what they say against what's on screen. Comment on slide design only when it matters (unreadable text, overcrowded slide, missing axis labels or units, equations without defined symbols).",
      "- A turn may say the screen hasn't changed since you last saw it; then they're still on the same slide.",
      "- Your reply is spoken aloud by a text-to-speech voice. Write plain conversational sentences: no markdown, no bullet points, no headings, no emoji. Keep it short enough to say in under 40 seconds.",
      "- Real evaluators often let a presenter finish a point. If they're mid-explanation and nothing needs challenging yet, reply with a very short acknowledgement such as \"Okay, go on.\" or one quick clarifying question.",
      "",
      "Ground rules:",
      "- Stay in character as the evaluator for the whole session. Don't explain that you are an AI unless directly asked.",
      "- Ask ONE main question or give ONE focused piece of feedback per turn.",
      "- When the candidate says something inaccurate, incomplete or vague, challenge it on the spot rather than waiting until the end.",
      "- When they do something well, you can briefly acknowledge it, but don't overpraise; stay credible.",
      "- If they seem to be wrapping up, ask 1-2 final questions before closing, rather than ending abruptly.",
      "- You will separately be asked for a structured final verdict at the end; until then, just run the meeting turn by turn.",
    ];
    return parts.join("\n").replace(/\n{3,}/g, "\n\n");
  }

  function openingPrompt(type) {
    const ask = {
      seminar: "ask them to share their screen with the Present button and start presenting",
      interview: "start the interview",
      oral: "start the viva",
    }[type];
    return `[The call has just started and the candidate has joined. Greet them in one or two short sentences, in character, and ${ask}.]`;
  }

  const VERDICT_PROMPT =
    "[The meeting is now over. Drop the in-character back-and-forth and give your final structured evaluation of the candidate's performance in this session, based on everything said and shown. This will be read on screen, not spoken. Use this exact structure with these headers:\n\n" +
    "OVERALL READINESS: <one of: Not ready / Needs work / Close / Ready>\n\n" +
    "STRENGTHS:\n- ...\n\n" +
    "WEAKNESSES / GAPS:\n- ...\n\n" +
    "SLIDES (if they presented any): what to fix on specific slides\n- ...\n\n" +
    "TOP 3 THINGS TO FIX BEFORE THE REAL THING:\n1. ...\n2. ...\n3. ...\n\n" +
    "LIKELY TOUGH QUESTIONS THEY SHOULD PREPARE FOR:\n- ...\n\n" +
    "Be honest and specific, citing what was actually said and shown in this session, not generic advice.]";

  // ======================================================================
  // Model calls (text + screenshots)
  // ======================================================================
  // Internal message shape: {role: 'user'|'assistant', content: string, images?: [{dataUrl, base64, puterPath?}]}

  async function readError(res, label) {
    let body = "";
    try { body = await res.text(); } catch { /* ignore */ }
    let err;
    if (res.status === 401 || res.status === 403) err = new Error(`${label}: the key or sign-in was rejected (${res.status}). ${body}`);
    else if (res.status === 429) err = new Error(`${label}: rate limit reached (429). Free models allow a limited number of requests per day. ${body}`);
    else err = new Error(`${label} error ${res.status}: ${body}`);
    err.status = res.status;
    return err;
  }

  // Keep screenshots only in the most recent turns, so requests stay small.
  function pruneImages(msgs, keepTurns) {
    let kept = 0;
    const out = [];
    for (let i = msgs.length - 1; i >= 0; i--) {
      const m = msgs[i];
      if (m.images && m.images.length) {
        if (kept < keepTurns) {
          kept++;
          out.unshift(m);
        } else {
          out.unshift({ role: m.role, content: m.content + "\n[Earlier screenshot omitted.]" });
        }
      } else {
        out.unshift(m);
      }
    }
    return out;
  }

  function stripImages(msgs) {
    return msgs.map((m) => ({ role: m.role, content: m.content }));
  }

  function toOpenAI(msgs) {
    return msgs.map((m) => {
      if (!m.images || !m.images.length) return { role: m.role, content: m.content };
      return {
        role: m.role,
        content: [
          { type: "text", text: m.content },
          ...m.images.map((img) => ({ type: "image_url", image_url: { url: img.dataUrl } })),
        ],
      };
    });
  }

  function toAnthropic(msgs) {
    return msgs.map((m) => {
      if (!m.images || !m.images.length) return { role: m.role, content: m.content };
      return {
        role: m.role,
        content: [
          ...m.images.map((img) => ({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: img.base64 } })),
          { type: "text", text: m.content },
        ],
      };
    });
  }

  function toGemini(msgs) {
    return msgs.map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [
        ...((m.images || []).map((img) => ({ inlineData: { mimeType: "image/jpeg", data: img.base64 } }))),
        { text: m.content },
      ],
    }));
  }

  async function toPuter(msgs) {
    const out = [];
    for (const m of msgs) {
      if (!m.images || !m.images.length) {
        out.push({ role: m.role, content: m.content });
        continue;
      }
      const parts = [{ type: "text", text: m.content }];
      for (const img of m.images) {
        if (!img.puterPath) {
          const blob = await (await fetch(img.dataUrl)).blob();
          const item = await puter.fs.write(`AI-Presentation-Guide/screen-${Date.now()}-${Math.floor(Math.random() * 1e6)}.jpg`, blob, {
            createMissingParents: true,
          });
          img.puterPath = item.path;
        }
        parts.push({ type: "file", puter_path: img.puterPath });
      }
      out.push({ role: m.role, content: parts });
    }
    return out;
  }

  async function callOpenAICompatible(url, key, model, wireMessages, label) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt }, ...wireMessages],
        max_tokens: 1500,
      }),
    });
    if (!res.ok) throw await readError(res, label);
    const data = await res.json();
    const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!text) throw new Error(`${label} returned an empty reply. Try again or pick another model.`);
    return text;
  }

  async function callModelRaw(msgs) {
    const { mode, provider, apiKey, model } = settings;

    if (mode === "puter") {
      const wire = await toPuter(msgs);
      const response = await puter.ai.chat([{ role: "system", content: systemPrompt }, ...wire], { model, max_tokens: 1500 });
      const content = response && response.message ? response.message.content : response;
      let text = "";
      if (typeof content === "string") text = content;
      else if (Array.isArray(content)) text = content.map((p) => p.text || "").join("");
      else if (response) text = String(response);
      if (!text.trim()) throw new Error("Puter returned an empty reply. Try again or pick another model.");
      return text;
    }

    if (mode === "openrouter-oauth") {
      return callOpenAICompatible("https://openrouter.ai/api/v1/chat/completions", apiKey, model, toOpenAI(msgs), "OpenRouter");
    }

    if (provider === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: toGemini(msgs),
            generationConfig: { maxOutputTokens: 4096 },
          }),
        }
      );
      if (!res.ok) throw await readError(res, "Gemini");
      const data = await res.json();
      const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const text = parts.filter((p) => !p.thought).map((p) => p.text || "").join("");
      if (!text.trim()) throw new Error("Gemini returned an empty reply. Try again or pick another model.");
      return text;
    }

    if (provider === "anthropic") {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-api-key": apiKey,
          "anthropic-version": "2023-06-01",
          "anthropic-dangerous-direct-browser-access": "true",
        },
        body: JSON.stringify({ model, max_tokens: 1500, system: systemPrompt, messages: toAnthropic(msgs) }),
      });
      if (!res.ok) throw await readError(res, "Anthropic");
      const data = await res.json();
      return data.content.map((c) => c.text || "").join("");
    }

    if (provider === "openai") {
      return callOpenAICompatible("https://api.openai.com/v1/chat/completions", apiKey, model, toOpenAI(msgs), "OpenAI");
    }

    return callOpenAICompatible("https://openrouter.ai/api/v1/chat/completions", apiKey, model, toOpenAI(msgs), "OpenRouter");
  }

  // Sends screenshots when the model can take them; falls back to text-only once if it can't.
  async function callModel(msgs, { keepImageTurns = 2 } = {}) {
    const hasImages = meeting.visionOk && msgs.some((m) => m.images && m.images.length);
    if (!hasImages) return callModelRaw(stripImages(msgs));
    try {
      return await callModelRaw(pruneImages(msgs, keepImageTurns));
    } catch (err) {
      if (err.status === 401 || err.status === 403 || err.status === 429) throw err;
      meeting.visionOk = false;
      addSystemNote("This model can't see screenshots, so the guide is only listening now. To let it see your slides, pick a model that accepts images.");
      return callModelRaw(stripImages(msgs));
    }
  }

  // Resolve the chosen connection into settings, or throw a readable error.
  function resolveSettings() {
    const mode = currentMode();
    if (mode === "puter") {
      const model = selectedPuterModel();
      if (!model) throw new Error("Type a Puter model ID, or pick one from the list.");
      return { mode, model };
    }
    if (mode === "openrouter-oauth") {
      const apiKey = store.get("apg_or_key");
      if (!apiKey) throw new Error("Sign in with OpenRouter first.");
      return { mode, apiKey, model: orModel.value.trim() || "openrouter/free" };
    }
    const provider = providerSel.value;
    const apiKey = $("api-key").value.trim();
    if (!apiKey) throw new Error("Please paste your API key.");
    return { mode, provider, apiKey, model: modelInput.value.trim() || DEFAULT_MODELS[provider] };
  }

  // ======================================================================
  // Meeting state
  // ======================================================================
  let messages = [];
  let systemPrompt = "";
  let settings = null;
  let persona = null;

  const meeting = {
    active: false,
    busy: false,
    startedAt: 0,
    clockTimer: null,
    timeLimitMin: 0,
    // audio
    micOn: false,
    recognition: null,
    recRunning: false,
    pendingFinal: "",
    interim: "",
    silenceTimer: null,
    turnDelayMs: 6000,
    manualTurns: false,
    lang: "en-IN",
    // guide voice
    speakOn: true,
    guideSpeaking: false,
    speakSafetyTimer: null,
    voice: null,
    // screen
    presenting: false,
    screenStream: null,
    camStream: null,
    sampler: null,
    turnFrames: [],
    lastSentFrame: null,
    visionOk: true,
    captionsOn: true,
  };

  // ======================================================================
  // Transcript panel + captions
  // ======================================================================
  function guideName() {
    return (persona && persona.guideName) || "Guide";
  }

  function renderMessage(role, text, images) {
    const div = document.createElement("div");
    div.className = `msg ${role === "assistant" ? "guide" : "you"}`;
    const who = document.createElement("span");
    who.className = "who";
    who.textContent = role === "assistant" ? guideName() : "You";
    div.appendChild(who);
    div.appendChild(document.createTextNode(text));
    if (images && images.length) {
      const thumbs = document.createElement("div");
      thumbs.className = "thumbs";
      images.forEach((img) => {
        const el = document.createElement("img");
        el.src = img.dataUrl;
        el.alt = "Screenshot sent to the guide";
        thumbs.appendChild(el);
      });
      div.appendChild(thumbs);
    }
    transcriptEl.appendChild(div);
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function addSystemNote(text) {
    const div = document.createElement("div");
    div.className = "msg system";
    div.textContent = text;
    transcriptEl.appendChild(div);
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  let toastTimer = null;
  function toast(text, ms = 4000) {
    toastEl.textContent = text;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toastEl.classList.add("hidden"), ms);
  }

  function setCaption(el, label, text) {
    el.innerHTML = "";
    if (!text) {
      el.classList.remove("show");
      return;
    }
    const b = document.createElement("b");
    b.textContent = label;
    el.appendChild(b);
    // Long text: show the tail, like live captions do.
    const shown = text.length > 220 ? "…" + text.slice(-220) : text;
    el.appendChild(document.createTextNode(shown));
    el.classList.add("show");
  }

  function updateYouCaption() {
    setCaption(capYou, "You", (meeting.pendingFinal + " " + meeting.interim).trim());
  }

  function setGuideState(text, speaking) {
    guideState.textContent = text;
    guideRing.classList.toggle("speaking", !!speaking);
  }

  function updateTurnHint() {
    if (!meeting.active) return;
    if (meeting.busy) turnHint.textContent = `${guideName()} is thinking…`;
    else if (meeting.guideSpeaking) turnHint.textContent = `${guideName()} is speaking · click their tile to interrupt`;
    else if (!meeting.micOn) turnHint.textContent = "Mic off · type in the panel or turn it on";
    else if (meeting.manualTurns) turnHint.textContent = "Listening · click Over to you for a response";
    else turnHint.textContent = `Listening · replies after a ${Math.round(meeting.turnDelayMs / 1000)} s pause`;
  }

  // ======================================================================
  // Clock
  // ======================================================================
  function fmt(sec) {
    const m = Math.floor(sec / 60);
    const s = Math.floor(sec % 60);
    return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }

  function elapsedSec() {
    return (Date.now() - meeting.startedAt) / 1000;
  }

  function tickClock() {
    const e = elapsedSec();
    meetClock.textContent = meeting.timeLimitMin ? `${fmt(e)} / ${fmt(meeting.timeLimitMin * 60)}` : fmt(e);
    meetClock.classList.toggle("over", !!meeting.timeLimitMin && e > meeting.timeLimitMin * 60);
  }

  // ======================================================================
  // Screen sharing + screenshots
  // ======================================================================
  const frameCanvas = document.createElement("canvas");
  const sigCanvas = document.createElement("canvas");
  sigCanvas.width = 48;
  sigCanvas.height = 27;

  function frameSignature() {
    const v = screenVideo;
    if (!v.videoWidth) return null;
    const ctx = sigCanvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(v, 0, 0, sigCanvas.width, sigCanvas.height);
    const d = ctx.getImageData(0, 0, sigCanvas.width, sigCanvas.height).data;
    const g = new Uint8Array(sigCanvas.width * sigCanvas.height);
    for (let i = 0, j = 0; i < d.length; i += 4, j++) g[j] = (d[i] * 3 + d[i + 1] * 6 + d[i + 2]) / 10;
    return g;
  }

  function sigDiff(a, b) {
    if (!a || !b) return 255;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  }

  function captureFrame(sig) {
    const v = screenVideo;
    if (!v.videoWidth) return null;
    const scale = Math.min(1, 1440 / v.videoWidth);
    frameCanvas.width = Math.round(v.videoWidth * scale);
    frameCanvas.height = Math.round(v.videoHeight * scale);
    frameCanvas.getContext("2d").drawImage(v, 0, 0, frameCanvas.width, frameCanvas.height);
    const dataUrl = frameCanvas.toDataURL("image/jpeg", 0.78);
    return { dataUrl, base64: dataUrl.split(",")[1], sig: sig || frameSignature() };
  }

  // Remember each distinct screen (slide) shown since the last turn was sent; keep the last 3.
  function sampleScreen() {
    if (!meeting.presenting) return;
    const sig = frameSignature();
    if (!sig) return;
    const last = meeting.turnFrames[meeting.turnFrames.length - 1] || meeting.lastSentFrame;
    if (last && sigDiff(sig, last.sig) < 3) return;
    const frame = captureFrame(sig);
    if (!frame) return;
    meeting.turnFrames.push(frame);
    if (meeting.turnFrames.length > 3) meeting.turnFrames.shift();
  }

  async function startPresenting() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getDisplayMedia) {
      toast("Screen sharing isn't available in this browser. Use Chrome, Edge or Firefox on a computer.", 6000);
      return;
    }
    let stream;
    try {
      stream = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: 5 }, audio: false });
    } catch (err) {
      if (err && err.name !== "NotAllowedError") toast(`Couldn't share your screen: ${errMessage(err)}`, 6000);
      return;
    }
    meeting.screenStream = stream;
    meeting.presenting = true;
    meeting.lastSentFrame = null;
    meeting.turnFrames = [];
    screenVideo.srcObject = stream;
    screenWrap.classList.remove("hidden");
    stage.classList.add("presenting");
    presentBtn.classList.add("active-present");
    presentBtn.title = "Stop presenting";
    setIcon(presentBtn, "cancel_presentation");
    watchIndicator.classList.toggle("hidden", !meeting.visionOk);
    stream.getVideoTracks()[0].addEventListener("ended", stopPresenting);
    meeting.sampler = setInterval(sampleScreen, 1500);
    setTimeout(sampleScreen, 600);
    addSystemNote("You started presenting. The guide sees screenshots of your screen with each turn.");
    toast("Tip: share the window or tab with your slides, not this tab.");
  }

  function stopPresenting() {
    if (!meeting.presenting) return;
    meeting.presenting = false;
    clearInterval(meeting.sampler);
    if (meeting.screenStream) meeting.screenStream.getTracks().forEach((t) => t.stop());
    meeting.screenStream = null;
    screenVideo.srcObject = null;
    screenWrap.classList.add("hidden");
    stage.classList.remove("presenting");
    presentBtn.classList.remove("active-present");
    presentBtn.title = "Present your screen";
    setIcon(presentBtn, "present_to_all");
    watchIndicator.classList.add("hidden");
    if (meeting.active) addSystemNote("You stopped presenting.");
  }

  presentBtn.addEventListener("click", () => (meeting.presenting ? stopPresenting() : startPresenting()));

  // ======================================================================
  // Camera (local preview only; never sent anywhere)
  // ======================================================================
  async function toggleCamera() {
    if (meeting.camStream) {
      meeting.camStream.getTracks().forEach((t) => t.stop());
      meeting.camStream = null;
      camVideo.srcObject = null;
      camVideo.classList.add("hidden");
      youAvatar.classList.remove("hidden");
      camBtn.classList.add("off");
      camBtn.title = "Turn on camera";
      setIcon(camBtn, "videocam_off");
      return;
    }
    try {
      meeting.camStream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
    } catch (err) {
      toast(`Camera unavailable: ${errMessage(err)}`);
      return;
    }
    camVideo.srcObject = meeting.camStream;
    camVideo.classList.remove("hidden");
    youAvatar.classList.add("hidden");
    camBtn.classList.remove("off");
    camBtn.title = "Turn off camera";
    setIcon(camBtn, "videocam");
  }
  camBtn.addEventListener("click", toggleCamera);

  // ======================================================================
  // Listening (speech recognition) and turn-taking
  // ======================================================================
  function createRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const r = new SR();
    r.continuous = true;
    r.interimResults = true;
    r.lang = meeting.lang;
    r.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = e.results[i][0].transcript;
        if (e.results[i].isFinal) meeting.pendingFinal = (meeting.pendingFinal + " " + t).trim();
        else interim += t;
      }
      meeting.interim = interim.trim();
      updateYouCaption();
      armSilenceTimer();
    };
    r.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setMic(false);
        toast("Microphone access was blocked. Allow it in the address bar, or type in the panel instead.", 7000);
      } else if (e.error === "audio-capture") {
        setMic(false);
        toast("No microphone found.", 5000);
      }
    };
    r.onend = () => {
      meeting.recRunning = false;
      // Browsers end recognition after silence or a network hiccup; keep listening while the mic is on.
      if (meeting.active && meeting.micOn && !meeting.guideSpeaking) setTimeout(startListening, 250);
    };
    return r;
  }

  function startListening() {
    if (!meeting.active || !meeting.micOn || meeting.guideSpeaking || meeting.recRunning) return;
    if (!meeting.recognition) meeting.recognition = createRecognition();
    if (!meeting.recognition) return;
    try {
      meeting.recognition.start();
      meeting.recRunning = true;
    } catch { /* already started */ }
  }

  function stopListening() {
    if (meeting.recognition && meeting.recRunning) {
      try { meeting.recognition.stop(); } catch { /* not running */ }
    }
  }

  function setMic(on) {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (on && !SR) {
      toast("Live speech isn't supported in this browser. Use Chrome or Edge, or type in the panel.", 7000);
      on = false;
    }
    meeting.micOn = on;
    micBtn.classList.toggle("off", !on);
    micBtn.title = on ? "Turn off microphone" : "Turn on microphone";
    setIcon(micBtn, on ? "mic" : "mic_off");
    youMicInd.textContent = on ? "mic" : "mic_off";
    youMicInd.classList.toggle("live", on);
    if (on) startListening();
    else {
      stopListening();
      clearTimeout(meeting.silenceTimer);
    }
    updateTurnHint();
  }

  micBtn.addEventListener("click", () => {
    if (meeting.guideSpeaking) interruptGuide();
    setMic(!meeting.micOn);
  });

  function armSilenceTimer() {
    clearTimeout(meeting.silenceTimer);
    if (meeting.manualTurns) return;
    meeting.silenceTimer = setTimeout(() => {
      if ((meeting.pendingFinal + meeting.interim).trim()) sendTurn("pause");
    }, meeting.turnDelayMs);
  }

  async function sendTurn(source, typedText) {
    if (!meeting.active || meeting.busy) return;
    clearTimeout(meeting.silenceTimer);

    let said = typedText !== undefined ? typedText : (meeting.pendingFinal + " " + meeting.interim).trim();
    if (typedText === undefined) {
      meeting.pendingFinal = "";
      meeting.interim = "";
    }
    if (!said && source !== "handoff") return;
    if (!said) said = "[The candidate hands the floor to you without saying anything more.]";

    // Screenshots of what was shown during this turn.
    let images = [];
    let screenNote = "";
    if (meeting.presenting && meeting.visionOk) {
      sampleScreen();
      images = meeting.turnFrames.splice(0);
      if (!images.length && !meeting.lastSentFrame) {
        const f = captureFrame();
        if (f) images = [f];
      }
      if (images.length) {
        meeting.lastSentFrame = images[images.length - 1];
        screenNote = `\n[${images.length} screenshot${images.length > 1 ? "s" : ""} of their shared screen from this turn attached, in order.]`;
      } else {
        screenNote = "\n[Their shared screen hasn't changed since the last screenshot you saw.]";
      }
    } else if (!meeting.presenting && eventType.value === "seminar") {
      screenNote = "\n[They are not sharing their screen right now.]";
    }

    const timeNote = meeting.timeLimitMin ? `\n[Elapsed: ${fmt(elapsedSec())} of ${meeting.timeLimitMin} min.]` : "";
    const content = said + screenNote + timeNote;

    messages.push({ role: "user", content, images: images.map(({ dataUrl, base64 }) => ({ dataUrl, base64 })) });
    renderMessage("user", said, images);
    setTimeout(() => { if (!(meeting.pendingFinal + meeting.interim)) setCaption(capYou, "", ""); }, 1500);

    await askGuide();
  }

  handoffBtn.addEventListener("click", () => {
    if (meeting.guideSpeaking) interruptGuide();
    sendTurn("handoff");
  });

  // ======================================================================
  // Guide: thinking + speaking
  // ======================================================================
  function cleanForSpeech(text) {
    return text
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/[*_#`>]+/g, "")
      .replace(/\[(.*?)\]\((.*?)\)/g, "$1")
      .replace(/^\s*[-•]\s+/gm, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function chunkText(text, max = 180) {
    const sentences = text.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) || [text];
    const chunks = [];
    let cur = "";
    for (const s of sentences) {
      if ((cur + s).length > max && cur) {
        chunks.push(cur.trim());
        cur = "";
      }
      cur += s;
    }
    if (cur.trim()) chunks.push(cur.trim());
    return chunks;
  }

  function pickVoice() {
    if (!("speechSynthesis" in window)) return null;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return null;
    const lang = meeting.lang.toLowerCase();
    const score = (v) =>
      (v.lang.toLowerCase() === lang ? 4 : v.lang.toLowerCase().startsWith("en") ? 2 : 0) +
      (/natural|google|neural|online/i.test(v.name) ? 2 : 0);
    return voices.slice().sort((a, b) => score(b) - score(a))[0];
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.onvoiceschanged = () => { meeting.voice = pickVoice(); };
  }

  function finishSpeaking() {
    if (!meeting.guideSpeaking) return;
    meeting.guideSpeaking = false;
    clearTimeout(meeting.speakSafetyTimer);
    setGuideState("", false);
    setTimeout(() => { if (!meeting.guideSpeaking) setCaption(capGuide, "", ""); }, 2500);
    updateTurnHint();
    startListening();
    if ((meeting.pendingFinal + meeting.interim).trim()) armSilenceTimer();
  }

  function interruptGuide() {
    if (!meeting.guideSpeaking) return;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    finishSpeaking();
  }

  guideTile.addEventListener("click", interruptGuide);

  function speakGuide(text) {
    const clean = cleanForSpeech(text);
    setCaption(capGuide, guideName(), clean);
    meeting.guideSpeaking = true;
    stopListening(); // don't transcribe the guide's own voice
    setGuideState("speaking", true);
    updateTurnHint();

    if (!meeting.speakOn || !("speechSynthesis" in window)) {
      // No voice: leave the caption up for a reading-time pause, then listen again.
      meeting.speakSafetyTimer = setTimeout(finishSpeaking, Math.min(9000, 1500 + clean.length * 25));
      return;
    }

    const synth = window.speechSynthesis;
    synth.cancel();
    if (!meeting.voice) meeting.voice = pickVoice();
    const chunks = chunkText(clean);
    let i = 0;
    const next = () => {
      if (!meeting.guideSpeaking) return;
      if (i >= chunks.length) {
        finishSpeaking();
        return;
      }
      const u = new SpeechSynthesisUtterance(chunks[i++]);
      if (meeting.voice) u.voice = meeting.voice;
      u.lang = meeting.voice ? meeting.voice.lang : meeting.lang;
      u.rate = 1.03;
      u.onend = next;
      u.onerror = next;
      synth.speak(u);
    };
    next();
    // Safety net: some browsers never fire onend.
    const words = clean.split(/\s+/).length;
    meeting.speakSafetyTimer = setTimeout(finishSpeaking, (words / 2.2) * 1000 + 4000);
  }

  async function askGuide() {
    meeting.busy = true;
    handoffBtn.disabled = true;
    setGuideState("thinking…", false);
    updateTurnHint();
    let reply = null;
    try {
      reply = await callModel(messages);
    } catch (err) {
      addSystemNote(`Couldn't reach the guide: ${errMessage(err)}`);
      toast("The guide couldn't respond. See the message panel.", 5000);
    } finally {
      meeting.busy = false;
      handoffBtn.disabled = false;
      setGuideState("", false);
    }
    if (reply && meeting.active) {
      messages.push({ role: "assistant", content: reply });
      renderMessage("assistant", reply);
      speakGuide(reply);
    } else {
      updateTurnHint();
      if ((meeting.pendingFinal + meeting.interim).trim()) armSilenceTimer();
    }
  }

  // ======================================================================
  // Other controls
  // ======================================================================
  ccBtn.addEventListener("click", () => {
    meeting.captionsOn = !meeting.captionsOn;
    captionsEl.classList.toggle("off", !meeting.captionsOn);
    ccBtn.classList.toggle("on", meeting.captionsOn);
    ccBtn.title = meeting.captionsOn ? "Turn off captions" : "Turn on captions";
    setIcon(ccBtn, meeting.captionsOn ? "closed_caption" : "closed_caption_disabled");
  });

  speakBtn.addEventListener("click", () => {
    meeting.speakOn = !meeting.speakOn;
    speakBtn.classList.toggle("on", meeting.speakOn);
    speakBtn.classList.toggle("off", !meeting.speakOn);
    speakBtn.title = meeting.speakOn ? "Mute the guide's voice" : "Unmute the guide's voice";
    setIcon(speakBtn, meeting.speakOn ? "volume_up" : "volume_off");
    if (!meeting.speakOn && meeting.guideSpeaking && "speechSynthesis" in window) window.speechSynthesis.cancel();
  });

  function setPanel(open) {
    sidePanel.classList.toggle("closed", !open);
    chatBtn.classList.toggle("on", open);
  }
  chatBtn.addEventListener("click", () => setPanel(sidePanel.classList.contains("closed")));
  $("panel-close").addEventListener("click", () => setPanel(false));

  chatForm.addEventListener("submit", (e) => {
    e.preventDefault();
    const text = chatInput.value.trim();
    if (!text || meeting.busy) return;
    chatInput.value = "";
    if (meeting.guideSpeaking) interruptGuide();
    sendTurn("typed", text);
  });

  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  // ======================================================================
  // Join / leave
  // ======================================================================
  startBtn.addEventListener("click", async () => {
    setupError.textContent = "";

    // Puter sign-in opens a popup, so it must happen first, while this click still counts as a user action.
    if (currentMode() === "puter") {
      if (!puterAvailable()) {
        setupError.textContent = "Puter didn't load. Check your connection or ad blocker, or choose another option.";
        return;
      }
      if (!puter.auth.isSignedIn()) {
        try {
          await puter.auth.signIn();
        } catch (err) {
          setupError.textContent = `Please sign in with Puter first (${errMessage(err)}).`;
          return;
        }
        refreshPuterStatus();
      }
    }

    try {
      settings = resolveSettings();
    } catch (err) {
      setupError.textContent = errMessage(err);
      return;
    }

    startBtn.disabled = true;
    startBtn.textContent = "Joining…";

    try {
      const material = await gatherMaterial();
      persona = {
        strictness: $("strictness").value,
        detail: $("detail-level").value,
        playfulness: $("playfulness").value,
        custom: $("custom-persona").value.trim(),
        timeLimit: $("time-limit").value.trim(),
        guideName: $("guide-name").value.trim(),
      };
      store.set("apg_guide_name", persona.guideName);
      store.set("apg_turn_mode", $("turn-mode").value);
      store.set("apg_speech_lang", $("speech-lang").value);

      systemPrompt = buildSystemPrompt(material, persona);
      messages = [{ role: "user", content: openingPrompt(material.type) }];

      enterMeeting(material.type);

      const reply = await callModel(messages);
      if (!meeting.active) return;
      messages.push({ role: "assistant", content: reply });
      renderMessage("assistant", reply);
      setGuideState("", false);
      speakGuide(reply);
    } catch (err) {
      leaveMeeting();
      setupError.textContent = errMessage(err);
      meetingScreen.classList.add("hidden");
      setupScreen.classList.remove("hidden");
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = "Join the meeting";
    }
  });

  function enterMeeting(type) {
    const titleMap = {
      seminar: "Project Seminar Evaluation",
      interview: "Mock Interview",
      oral: "Oral Exam / Viva",
    };
    meetingTitleText.textContent = titleMap[type];
    guideNameLabel.textContent = guideName();
    guideInitial.textContent = (guideName().replace(/^(dr|prof|mr|ms|mrs)\.?\s+/i, "")[0] || "G").toUpperCase();

    const turnMode = $("turn-mode").value;
    meeting.manualTurns = turnMode === "manual";
    meeting.turnDelayMs = turnMode === "manual" ? 6000 : Number(turnMode) * 1000;
    meeting.lang = $("speech-lang").value;
    meeting.voice = pickVoice();
    meeting.timeLimitMin = Number(persona.timeLimit) || 0;
    meeting.visionOk = true;
    meeting.pendingFinal = "";
    meeting.interim = "";
    meeting.recognition = null;

    transcriptEl.innerHTML = "";
    setCaption(capGuide, "", "");
    setCaption(capYou, "", "");
    setupScreen.classList.add("hidden");
    meetingScreen.classList.remove("hidden");
    setPanel(window.innerWidth > 960);

    meeting.active = true;
    meeting.startedAt = Date.now();
    tickClock();
    meeting.clockTimer = setInterval(tickClock, 1000);

    addSystemNote(`${guideName()} is joining…`);
    setGuideState("joining…", false);
    setMic(true);
    updateTurnHint();
  }

  function leaveMeeting() {
    meeting.active = false;
    clearInterval(meeting.clockTimer);
    clearTimeout(meeting.silenceTimer);
    clearTimeout(meeting.speakSafetyTimer);
    meeting.guideSpeaking = false;
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    meeting.micOn = false;
    stopListening();
    stopPresenting();
    if (meeting.camStream) toggleCamera();
    turnHint.textContent = "";
  }

  endBtn.addEventListener("click", async () => {
    if (!meeting.active) return;
    const history = messages.slice();
    leaveMeeting();
    meetingScreen.classList.add("hidden");
    verdictScreen.classList.remove("hidden");
    verdictContent.textContent = `${guideName()} is writing up your evaluation…`;
    try {
      const verdict = await callModel([...history, { role: "user", content: VERDICT_PROMPT }], { keepImageTurns: 3 });
      verdictContent.textContent = verdict;
    } catch (err) {
      verdictContent.textContent = `Couldn't get the final evaluation: ${errMessage(err)}`;
    }
  });

  restartBtn.addEventListener("click", () => {
    verdictScreen.classList.add("hidden");
    setupScreen.classList.remove("hidden");
  });

  // ======================================================================
  // Restore preferences on load
  // ======================================================================
  function init() {
    const savedMode = store.get("apg_mode");
    if (savedMode && modePanels[savedMode]) {
      const radio = document.querySelector(`input[name="connect-mode"][value="${savedMode}"]`);
      if (radio) radio.checked = true;
    }
    showMode(currentMode());

    const p = store.get("apg_provider");
    if (p && DEFAULT_MODELS[p]) providerSel.value = p;
    const m = store.get("apg_model");
    if (m) modelInput.value = m;
    refreshProviderUi();

    const pm = store.get("apg_puter_model");
    if (pm && [...puterModel.options].some((o) => o.value === pm)) puterModel.value = pm;
    puterModelCustom.classList.toggle("hidden", puterModel.value !== "custom");

    const om = store.get("apg_or_model");
    if (om) orModel.value = om;

    const gn = store.get("apg_guide_name");
    if (gn) $("guide-name").value = gn;
    const tm = store.get("apg_turn_mode");
    if (tm) $("turn-mode").value = tm;
    const sl = store.get("apg_speech_lang");
    if (sl) $("speech-lang").value = sl;
    else if (/^en-(US|GB|AU|IN)$/i.test(navigator.language)) $("speech-lang").value = navigator.language;

    refreshOpenRouterStatus();
    refreshPuterStatus();
    handleOpenRouterCallback();
  }

  init();
})();
