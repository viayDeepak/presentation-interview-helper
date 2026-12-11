/* AI Presentation Guide: all logic runs client-side. No backend.
 *
 * Three ways to connect a model:
 *   1. Puter (puter.js): user signs in to a free Puter account, no API key; usage is billed
 *      to the user's own Puter account ("user-pays").
 *   2. OpenRouter OAuth (PKCE): user signs in to OpenRouter and the browser receives a key tied
 *      to their account; free ":free" models cost nothing.
 *   3. Bring-your-own API key: Gemini, Anthropic, OpenAI or OpenRouter.
 * Keys and logins go only from this page to the chosen provider. */

(() => {
  "use strict";

  // ---------- Helpers ----------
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

  if (window.pdfjsLib) {
    pdfjsLib.GlobalWorkerOptions.workerSrc =
      "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js";
  }

  // ---------- DOM ----------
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

  const transcriptEl = $("transcript");
  const chatForm = $("chat-form");
  const chatInput = $("chat-input");
  const endMeetingBtn = $("end-meeting-btn");
  const micToggle = $("mic-toggle");
  const speakToggle = $("speak-toggle");
  const guideStatus = $("guide-status");
  const meetingTitleText = $("meeting-title-text");

  const verdictContent = $("verdict-content");
  const restartBtn = $("restart-btn");

  // ---------- State ----------
  let messages = []; // {role: 'user'|'assistant', content: string}; always starts with a user turn
  let systemPrompt = "";
  let settings = null; // {mode, provider, apiKey, model}
  let speakOn = true;
  let micOn = false;
  let recognition = null;
  let busy = false;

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

  // ---------- Puter ----------
  const puterStatus = $("puter-status");
  const puterSigninBtn = $("puter-signin");
  const puterModel = $("puter-model");
  const puterModelCustom = $("puter-model-custom");

  function puterAvailable() {
    return typeof window.puter !== "undefined" && window.puter.auth && window.puter.ai;
  }

  function setStatus(el, text, kind) {
    el.textContent = text;
    el.classList.toggle("ok", kind === "ok");
    el.classList.toggle("err", kind === "err");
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

    // Clean the code out of the address bar whatever happens next.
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
      if (!text) throw new Error("Please paste your slide content or upload a slide PDF.");
      return { type, slides: text };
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
      "This is a project / research seminar evaluation. The candidate will present their slides to you, one slide (or chunk) at a time, in their own words. " +
      "Listen to each part, then ask questions about it the way a real guide or external evaluator would, before letting them move to the next slide. " +
      "Here is the slide content they will be presenting (for your reference only; they will still explain it in their own words, so use it to judge accuracy and catch what they skip or get wrong):\n\n" +
      m.slides,
    interview: (m) =>
      "This is a job interview simulation. You are the interviewer. Ask questions appropriate to the role, drawing on the job description and the candidate's resume below. " +
      "Mix behavioural, technical/role-specific, and resume-based questions. Push for specifics (what exactly they did, their role, the outcome) rather than accepting generic answers.\n\n" +
      `--- JOB DESCRIPTION ---\n${m.jd}\n\n--- CANDIDATE RESUME ---\n${m.resume}`,
    oral: (m) =>
      "This is an oral exam / viva simulation. You are the examiner. Ask the candidate questions on the topic/syllabus below, one at a time, following up on their answers the way a real examiner probes understanding (not just definitions: ask them to apply, derive or compare where appropriate).\n\n" +
      `--- TOPIC / SYLLABUS ---\n${m.topic}`,
  };

  function buildSystemPrompt(material, persona) {
    const parts = [
      "You are role-playing as a human guide/evaluator in a live practice meeting with a student, held over what feels like a video call (you only exchange text or voice transcripts, not video).",
      EVENT_INTRO[material.type](material),
      "",
      "How you should behave:",
      `- ${STRICTNESS_TEXT[persona.strictness]}`,
      `- ${DETAIL_TEXT[persona.detail]}`,
      `- ${PERSONALITY_TEXT[persona.playfulness]}`,
      persona.custom ? `- Additional instruction from the student about how you should behave: ${persona.custom}` : "",
      persona.timeLimit ? `- The real event has a time limit of about ${persona.timeLimit} minutes. If they run long or ramble, nudge them to wrap up, the way an evaluator watching the clock would.` : "",
      "",
      "Ground rules:",
      "- Stay in character as the evaluator for the whole session. Don't explain that you are an AI unless directly asked.",
      "- Ask ONE main question or give ONE focused piece of feedback per turn. Real meetings are back-and-forth; don't dump long lists.",
      "- When the student says something inaccurate, incomplete or vague, challenge it on the spot rather than waiting until the end.",
      "- When the student does something well, you can briefly acknowledge it, but don't overpraise; stay credible.",
      "- If the student seems to be wrapping up, ask 1-2 final questions before closing, rather than ending abruptly.",
      "- Keep each turn short enough to be spoken aloud in under a minute.",
      "- You will separately be asked for a structured final verdict at the end; until then, just run the meeting turn by turn.",
    ];
    return parts.filter(Boolean).join("\n");
  }

  const OPENING_PROMPT =
    "[The meeting has just started. Greet the candidate briefly in character and ask them to begin, per your instructions.]";

  const VERDICT_PROMPT =
    "[The meeting is now over. Drop the in-character back-and-forth and give your final structured evaluation of the candidate's performance in this session, based on everything said. Use this exact structure with these headers:\n\n" +
    "OVERALL READINESS: <one of: Not ready / Needs work / Close / Ready>\n\n" +
    "STRENGTHS:\n- ...\n\n" +
    "WEAKNESSES / GAPS:\n- ...\n\n" +
    "TOP 3 THINGS TO FIX BEFORE THE REAL THING:\n1. ...\n2. ...\n3. ...\n\n" +
    "LIKELY TOUGH QUESTIONS THEY SHOULD PREPARE FOR:\n- ...\n\n" +
    "Be honest and specific, citing what was actually said in this session, not generic advice.]";

  // ======================================================================
  // Model calls
  // ======================================================================
  async function readError(res, label) {
    let body = "";
    try { body = await res.text(); } catch { /* ignore */ }
    if (res.status === 401 || res.status === 403) return new Error(`${label}: the key or sign-in was rejected (${res.status}). ${body}`);
    if (res.status === 429) return new Error(`${label}: rate limit reached (429). Free models allow a limited number of requests per day. ${body}`);
    return new Error(`${label} error ${res.status}: ${body}`);
  }

  async function callOpenAICompatible(url, key, model, allMessages, label) {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        messages: [{ role: "system", content: systemPrompt }, ...allMessages],
        max_tokens: 1500,
      }),
    });
    if (!res.ok) throw await readError(res, label);
    const data = await res.json();
    const text = data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (!text) throw new Error(`${label} returned an empty reply. Try again or pick another model.`);
    return text;
  }

  async function callModel(allMessages) {
    const { mode, provider, apiKey, model } = settings;

    if (mode === "puter") {
      const response = await puter.ai.chat(
        [{ role: "system", content: systemPrompt }, ...allMessages],
        { model, max_tokens: 1500 }
      );
      const content = response && response.message ? response.message.content : response;
      let text = "";
      if (typeof content === "string") text = content;
      else if (Array.isArray(content)) text = content.map((p) => p.text || "").join("");
      else if (response) text = String(response);
      if (!text.trim()) throw new Error("Puter returned an empty reply. Try again or pick another model.");
      return text;
    }

    if (mode === "openrouter-oauth") {
      return callOpenAICompatible("https://openrouter.ai/api/v1/chat/completions", apiKey, model, allMessages, "OpenRouter");
    }

    // API key mode
    if (provider === "gemini") {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
        {
          method: "POST",
          headers: { "content-type": "application/json", "x-goog-api-key": apiKey },
          body: JSON.stringify({
            systemInstruction: { parts: [{ text: systemPrompt }] },
            contents: allMessages.map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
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
        body: JSON.stringify({
          model,
          max_tokens: 1500,
          system: systemPrompt,
          messages: allMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok) throw await readError(res, "Anthropic");
      const data = await res.json();
      return data.content.map((c) => c.text || "").join("");
    }

    if (provider === "openai") {
      return callOpenAICompatible("https://api.openai.com/v1/chat/completions", apiKey, model, allMessages, "OpenAI");
    }

    return callOpenAICompatible("https://openrouter.ai/api/v1/chat/completions", apiKey, model, allMessages, "OpenRouter");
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
  // Transcript + speech
  // ======================================================================
  function renderMessage(role, text) {
    const div = document.createElement("div");
    div.className = `msg ${role === "assistant" ? "guide" : "you"}`;
    div.textContent = text;
    transcriptEl.appendChild(div);
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function addMessage(role, text) {
    messages.push({ role, content: text });
    renderMessage(role, text);
  }

  function addSystemNote(text) {
    const div = document.createElement("div");
    div.className = "msg system";
    div.textContent = text;
    transcriptEl.appendChild(div);
    transcriptEl.scrollTop = transcriptEl.scrollHeight;
  }

  function setGuideStatus(text, active) {
    guideStatus.textContent = text;
    guideStatus.classList.toggle("speaking", !!active);
  }

  function speak(text) {
    if (!speakOn || !("speechSynthesis" in window)) return;
    window.speechSynthesis.cancel();
    const utter = new SpeechSynthesisUtterance(text);
    utter.rate = 1.02;
    utter.onstart = () => setGuideStatus("speaking...", true);
    utter.onend = () => setGuideStatus("", false);
    window.speechSynthesis.speak(utter);
  }

  function setupRecognition() {
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return null;
    const r = new SR();
    r.continuous = false;
    r.interimResults = false;
    r.lang = "en-US";
    r.onresult = (e) => {
      const text = e.results[0][0].transcript;
      chatInput.value = (chatInput.value ? chatInput.value + " " : "") + text;
    };
    r.onend = () => {
      micOn = false;
      micToggle.classList.remove("active");
    };
    return r;
  }

  micToggle.addEventListener("click", () => {
    if (!recognition) recognition = setupRecognition();
    if (!recognition) {
      addSystemNote("Voice input isn't supported in this browser. Try Chrome, or just type.");
      return;
    }
    micOn = !micOn;
    micToggle.classList.toggle("active", micOn);
    if (micOn) recognition.start();
    else recognition.stop();
  });

  speakToggle.addEventListener("click", () => {
    speakOn = !speakOn;
    speakToggle.classList.toggle("active", speakOn);
    if (!speakOn && window.speechSynthesis) window.speechSynthesis.cancel();
  });

  // ======================================================================
  // Meeting flow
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
    startBtn.textContent = "Setting up...";

    try {
      const material = await gatherMaterial();
      const persona = {
        strictness: $("strictness").value,
        detail: $("detail-level").value,
        playfulness: $("playfulness").value,
        custom: $("custom-persona").value.trim(),
        timeLimit: $("time-limit").value.trim(),
      };

      systemPrompt = buildSystemPrompt(material, persona);
      // The hidden opening turn keeps the history starting with a user message, which some APIs require.
      messages = [{ role: "user", content: OPENING_PROMPT }];

      const titleMap = {
        seminar: "Project Seminar Evaluation",
        interview: "Mock Interview",
        oral: "Oral Exam / Viva",
      };
      meetingTitleText.textContent = titleMap[material.type];

      setupScreen.classList.add("hidden");
      meetingScreen.classList.remove("hidden");
      transcriptEl.innerHTML = "";
      addSystemNote("Meeting started. The guide is joining…");

      setGuideStatus("thinking...", true);
      const reply = await callModel(messages);
      setGuideStatus("", false);
      addMessage("assistant", reply);
      speak(reply);
    } catch (err) {
      setupError.textContent = errMessage(err);
      setupScreen.classList.remove("hidden");
      meetingScreen.classList.add("hidden");
      setGuideStatus("", false);
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = "Join the meeting";
    }
  });

  chatForm.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (busy) return;
    const text = chatInput.value.trim();
    if (!text) return;
    chatInput.value = "";
    addMessage("user", text);
    busy = true;
    setGuideStatus("thinking...", true);
    try {
      const reply = await callModel(messages);
      addMessage("assistant", reply);
      speak(reply);
    } catch (err) {
      addSystemNote(`Error reaching the model: ${errMessage(err)}`);
    } finally {
      setGuideStatus("", false);
      busy = false;
    }
  });

  chatInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      chatForm.requestSubmit();
    }
  });

  endMeetingBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    setGuideStatus("preparing verdict...", true);
    try {
      const verdict = await callModel([...messages, { role: "user", content: VERDICT_PROMPT }]);
      verdictContent.textContent = verdict;
      meetingScreen.classList.add("hidden");
      verdictScreen.classList.remove("hidden");
      if (window.speechSynthesis) window.speechSynthesis.cancel();
    } catch (err) {
      addSystemNote(`Could not get a final verdict: ${errMessage(err)}`);
    } finally {
      setGuideStatus("", false);
      busy = false;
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

    refreshOpenRouterStatus();
    refreshPuterStatus();
    handleOpenRouterCallback();
  }

  init();
})();
