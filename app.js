/* AI Presentation Guide — all logic runs client-side. No backend.
 * Your API key is read from the input, optionally cached in localStorage,
 * and used only to call your chosen provider's API directly from this page. */

(() => {
  "use strict";

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);

  const setupScreen = $("setup-screen");
  const meetingScreen = $("meeting-screen");
  const verdictScreen = $("verdict-screen");

  const eventType = $("event-type");
  const fieldBlocks = {
    seminar: $("seminar-fields"),
    interview: $("interview-fields"),
    oral: $("oral-fields"),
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
  let messages = []; // {role: 'user'|'assistant', content: string}
  let systemPrompt = "";
  let settings = null;
  let speaking = false;
  let micOn = false;
  let speakOn = true;
  let recognition = null;
  let busy = false;

  // ---------- Setup screen: event type toggling ----------
  eventType.addEventListener("change", () => {
    Object.entries(fieldBlocks).forEach(([key, el]) => {
      el.classList.toggle("hidden", key !== eventType.value);
    });
  });

  // ---------- PDF text extraction ----------
  async function extractPdfText(file) {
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
    // oral
    const topicFile = $("topic-upload").files[0];
    let topic = $("topic-text").value.trim();
    if (topicFile) topic = (topic ? topic + "\n\n" : "") + (await extractPdfText(topicFile));
    if (!topic) throw new Error("Please describe the topic or syllabus to be examined on.");
    return { type, topic };
  }

  // ---------- Persona + system prompt ----------
  const STRICTNESS_TEXT = {
    strict: "You are a strict, demanding evaluator. You probe every weak point, press for precision, and do not let vague, hand-wavy, or unsupported answers pass. You interrupt to challenge claims that sound shaky.",
    balanced: "You are a fair but firm evaluator. You are encouraging in tone but you do push on the important gaps, unclear reasoning, and unsupported claims. You let minor things go but not the substantive ones.",
    cool: "You are a supportive, relaxed evaluator. You focus on the big picture, encourage the candidate, and go easy on minor slips, while still gently flagging anything that would actually hurt them in the real evaluation.",
  };

  const DETAIL_TEXT = {
    micro: "Go into fine-grained detail: ask about specific numbers, equations, assumptions, edge cases, and why alternatives were not chosen.",
    moderate: "Focus on the key methodology, decisions, and results — don't interrogate every number, but do check that the core logic holds up.",
    macro: "Stay at the big picture: motivation, the core contribution/experience, and outcomes. Don't dwell on fine technical details.",
  };

  const PERSONALITY_TEXT = {
    formal: "Keep your tone formal and serious throughout, as in a formal panel evaluation.",
    neutral: "Keep your tone neutral and professional, like a competent, businesslike reviewer.",
    playful: "Keep your tone a bit informal and even playful at times, while still being a sharp, credible evaluator.",
  };

  const EVENT_INTRO = {
    seminar: (m) =>
      `This is a project / research seminar evaluation. The candidate will present their slides to you, one slide (or chunk) at a time, in their own words. ` +
      `Listen to each part, then ask questions about it the way a real guide or external evaluator would, before letting them move to the next slide. ` +
      `Here is the slide content they will be presenting (for your own reference — they will still explain it in their own words; use this to judge accuracy and catch things they skip or get wrong):\n\n${m.slides}`,
    interview: (m) =>
      `This is a job interview simulation. You are the interviewer. Ask questions appropriate to the role, drawing on the job description and the candidate's resume below. ` +
      `Mix behavioural, technical/role-specific, and resume-based questions. Push for specifics (what exactly did they do, what was their role, what was the outcome) rather than accepting generic answers.\n\n` +
      `--- JOB DESCRIPTION ---\n${m.jd}\n\n--- CANDIDATE RESUME ---\n${m.resume}`,
    oral: (m) =>
      `This is an oral exam / viva simulation. You are the examiner. Ask the candidate questions on the topic/syllabus below, one at a time, following up based on their answers the way a real examiner probes understanding (not just definitions — ask them to apply or derive or compare where appropriate).\n\n` +
      `--- TOPIC / SYLLABUS ---\n${m.topic}`,
  };

  function buildSystemPrompt(material, persona) {
    const parts = [
      "You are role-playing as a human guide/evaluator in a live practice meeting with a student, conducted over what feels like a video call (though you only exchange text/voice transcripts, not actual video).",
      EVENT_INTRO[material.type](material),
      "",
      "How you should behave:",
      `- ${STRICTNESS_TEXT[persona.strictness]}`,
      `- ${DETAIL_TEXT[persona.detail]}`,
      `- ${PERSONALITY_TEXT[persona.playfulness]}`,
      persona.custom ? `- Additional instruction from the student about how you should behave: ${persona.custom}` : "",
      persona.timeLimit ? `- The real event has a time limit of about ${persona.timeLimit} minutes; keep that in mind and, if they are running long or rambling, nudge them to wrap up, the way a real evaluator watching the clock would.` : "",
      "",
      "Ground rules:",
      "- Stay in character as the evaluator for the whole session. Do not break character to explain that you are an AI, unless directly and explicitly asked.",
      "- Ask ONE main question or give ONE focused piece of feedback per turn — don't dump a long list every time. Real meetings are back-and-forth.",
      "- When the student explains something inaccurate, incomplete, or vague, challenge it on the spot, as a real evaluator would, rather than waiting until the end.",
      "- When the student does something well, you can briefly acknowledge it, but don't overpraise — stay credible.",
      "- If the student says something like 'that's everything' or seems to be wrapping up, ask 1-2 final wrap-up questions before summarizing, rather than ending abruptly.",
      "- You will separately be asked, at the end, for a structured final verdict — until then, just conduct the meeting turn by turn.",
    ];
    return parts.filter(Boolean).join("\n");
  }

  // ---------- Provider calls ----------
  async function callModel(allMessages) {
    const { provider, apiKey, model } = settings;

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
          model: model || "claude-sonnet-4-5",
          max_tokens: 700,
          system: systemPrompt,
          messages: allMessages.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      if (!res.ok) throw new Error(`Anthropic API error ${res.status}: ${await res.text()}`);
      const data = await res.json();
      return data.content.map((c) => c.text || "").join("");
    }

    if (provider === "openai") {
      const res = await fetch("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${apiKey}`,
        },
        body: JSON.stringify({
          model: model || "gpt-4o",
          messages: [{ role: "system", content: systemPrompt }, ...allMessages],
          max_tokens: 700,
        }),
      });
      if (!res.ok) throw new Error(`OpenAI API error ${res.status}: ${await res.text()}`);
      const data = await res.json();
      return data.choices[0].message.content;
    }

    // openrouter
    const res = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: model || "anthropic/claude-sonnet-4.5",
        messages: [{ role: "system", content: systemPrompt }, ...allMessages],
        max_tokens: 700,
      }),
    });
    if (!res.ok) throw new Error(`OpenRouter API error ${res.status}: ${await res.text()}`);
    const data = await res.json();
    return data.choices[0].message.content;
  }

  // ---------- Transcript rendering ----------
  function addMessage(role, text) {
    messages.push({ role, content: text });
    const div = document.createElement("div");
    div.className = `msg ${role === "assistant" ? "guide" : "you"}`;
    div.textContent = text;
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

  function setGuideStatus(text, isSpeaking) {
    guideStatus.textContent = text;
    guideStatus.classList.toggle("speaking", !!isSpeaking);
  }

  // ---------- Speech ----------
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
    if (!speakOn) window.speechSynthesis && window.speechSynthesis.cancel();
  });

  // ---------- Start meeting ----------
  startBtn.addEventListener("click", async () => {
    setupError.textContent = "";
    const provider = $("provider").value;
    const apiKey = $("api-key").value.trim();
    const model = $("model-name").value.trim();

    if (!apiKey) {
      setupError.textContent = "Please enter your API key.";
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

      settings = { provider, apiKey, model };
      localStorage.setItem("apg_provider", provider);
      localStorage.setItem("apg_model", model);
      // Key is cached only on explicit opt-in via browser's own autofill; we do not persist it by default.

      systemPrompt = buildSystemPrompt(material, persona);
      messages = [];

      const titleMap = {
        seminar: "Project Seminar Evaluation",
        interview: "Mock Interview",
        oral: "Oral Exam / Viva",
      };
      meetingTitleText.textContent = titleMap[material.type];

      setupScreen.classList.add("hidden");
      meetingScreen.classList.remove("hidden");
      transcriptEl.innerHTML = "";
      addSystemNote("Meeting started. The guide is ready — begin whenever you like.");

      setGuideStatus("thinking...", true);
      const openingPrompt = {
        role: "user",
        content: "[The meeting has just started. Greet the candidate briefly in character and ask them to begin, per your instructions.]",
      };
      const reply = await callModel([...messages, openingPrompt]);
      setGuideStatus("", false);
      addMessage("assistant", reply);
      speak(reply);
    } catch (err) {
      setupError.textContent = err.message || String(err);
      setupScreen.classList.remove("hidden");
      meetingScreen.classList.add("hidden");
    } finally {
      startBtn.disabled = false;
      startBtn.textContent = "Join the meeting";
    }
  });

  // ---------- Chat ----------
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
      addSystemNote(`Error reaching the model: ${err.message || err}`);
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

  // ---------- End meeting ----------
  endMeetingBtn.addEventListener("click", async () => {
    if (busy) return;
    busy = true;
    setGuideStatus("preparing verdict...", true);
    try {
      const verdictRequest = {
        role: "user",
        content:
          "[The meeting is now over. Drop the in-character back-and-forth and give your final structured evaluation of the candidate's performance in this session, based on everything said. Use this exact structure with these headers:\n\n" +
          "OVERALL READINESS: <one of: Not ready / Needs work / Close / Ready>\n\n" +
          "STRENGTHS:\n- ...\n\n" +
          "WEAKNESSES / GAPS:\n- ...\n\n" +
          "TOP 3 THINGS TO FIX BEFORE THE REAL THING:\n1. ...\n2. ...\n3. ...\n\n" +
          "LIKELY TOUGH QUESTIONS THEY SHOULD PREPARE FOR:\n- ...\n\n" +
          "Be honest and specific, citing what was actually said in this session, not generic advice.]",
      };
      const verdict = await callModel([...messages, verdictRequest]);
      verdictContent.textContent = verdict;
      meetingScreen.classList.add("hidden");
      verdictScreen.classList.remove("hidden");
      window.speechSynthesis && window.speechSynthesis.cancel();
    } catch (err) {
      addSystemNote(`Could not get a final verdict: ${err.message || err}`);
    } finally {
      setGuideStatus("", false);
      busy = false;
    }
  });

  restartBtn.addEventListener("click", () => {
    verdictScreen.classList.add("hidden");
    setupScreen.classList.remove("hidden");
  });

  // ---------- Restore light preferences ----------
  window.addEventListener("DOMContentLoaded", () => {
    const p = localStorage.getItem("apg_provider");
    const m = localStorage.getItem("apg_model");
    if (p) $("provider").value = p;
    if (m) $("model-name").value = m;
  });
})();
