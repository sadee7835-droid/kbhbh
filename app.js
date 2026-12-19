(() => {
  "use strict";

  const SVG_NS = "http://www.w3.org/2000/svg";
  const DEFAULT_CONFIG = {
    pageTitle: "send me anonymous messages!",
    pillLabel: "anon.link",
    brandWordmark: "ANON",
    brandSubtitle: "anonymous q&a",
    headlineLines: ["send me", "anonymous", "messages!"],
    modalTitle: "send me an anonymous message",
    placeholder: "ask me anything or drop an honest thought...",
    sendButtonLabel: "send anonymously",
    sendingButtonLabel: "sending...",
    randomPromptLabel: "random prompt",
    privacyNote: "Only your message text is sent — no IP, email, or login info.",
    successTitle: "sent anonymously!",
    successSubtitle: "your message is on its way — no identity attached.",
    sendAnotherLabel: "send another",
    doneLabel: "done",
    maxLength: 1000,
    prompts: [
      "what's a song you can't stop replaying lately?",
      "what's an unpopular opinion you secretly stand by?",
      "what's a small thing that always improves your mood?"
    ]
  };

  const userConfig =
    typeof window.ANON_CONFIG === "object" && window.ANON_CONFIG !== null
      ? window.ANON_CONFIG
      : {};

  const config = {
    ...DEFAULT_CONFIG,
    ...userConfig
  };

  const maxLength =
    Number.isInteger(config.maxLength) && config.maxLength > 0 && config.maxLength <= 1000
      ? config.maxLength
      : 1000;

  const prompts = Array.isArray(config.prompts)
    ? config.prompts.filter((item) => typeof item === "string" && item.trim().length > 0)
    : DEFAULT_CONFIG.prompts;

  // DOM references
  const headlineEl = document.getElementById("headline");
  const pillLabelEl = document.getElementById("pill-label");
  const brandWordmarkSvg = document.getElementById("brand-wordmark-svg");
  const wordmarkStrokeEl = document.getElementById("wordmark-stroke");
  const wordmarkFillEl = document.getElementById("wordmark-fill");
  const brandSubtitleEl = document.getElementById("brand-subtitle");
  const openTriggers = Array.from(document.querySelectorAll("[data-open-composer]"));

  const modalEl = document.getElementById("composer-modal");
  const modalCardEl = modalEl ? modalEl.querySelector(".modal-card") : null;
  const modalCloseBtn = document.getElementById("modal-close");
  const modalTitleEl = document.getElementById("modal-title");
  const modalHandleEl = document.getElementById("modal-handle");
  const webhookBannerEl = document.getElementById("webhook-banner");

  const formEl = document.getElementById("composer-form");
  const inputEl = document.getElementById("message-input");
  const randomPromptBtn = document.getElementById("random-prompt-btn");
  const randomPromptLabelEl = document.getElementById("random-prompt-label");
  const charCounterEl = document.getElementById("char-counter");
  const formErrorEl = document.getElementById("form-error");
  const submitBtn = document.getElementById("submit-btn");
  const submitBtnLabelEl = document.getElementById("submit-btn-label");
  const privacyNoteEl = document.getElementById("privacy-note");

  const successViewEl = document.getElementById("success-view");
  const successTitleEl = document.getElementById("success-title");
  const successSubtitleEl = document.getElementById("success-subtitle");
  const sendAnotherBtn = document.getElementById("send-another-btn");
  const doneBtn = document.getElementById("done-btn");

  let lastTriggerEl = null;
  let lastPromptIndex = -1;
  let isSending = false;

  function renderWordmark(rawText) {
    const label = String(rawText || "ANON").trim() || "ANON";
    const width = Math.max(200, Math.round(label.length * 52 + 56));
    const centerX = width / 2;

    if (brandWordmarkSvg) {
      brandWordmarkSvg.setAttribute("viewBox", `0 0 ${width} 88`);
      brandWordmarkSvg.setAttribute("aria-label", label);
      const group = brandWordmarkSvg.querySelector(".wordmark-group");
      if (group) {
        group.setAttribute("transform", `rotate(-4 ${centerX} 44)`);
      }
    }

    const targets = [wordmarkStrokeEl, wordmarkFillEl].filter(Boolean);
    const bounceOffsets = [0, -3, 2, -2, 1, -3];

    for (const target of targets) {
      target.setAttribute("x", String(centerX));
      target.textContent = "";

      if (label.length <= 8) {
        Array.from(label).forEach((char, idx) => {
          const tspan = document.createElementNS(SVG_NS, "tspan");
          const prev = idx === 0 ? 0 : bounceOffsets[(idx - 1) % bounceOffsets.length];
          const curr = bounceOffsets[idx % bounceOffsets.length];
          tspan.setAttribute("dy", String(curr - prev));
          tspan.textContent = char;
          target.appendChild(tspan);
        });
      } else {
        target.textContent = label;
      }
    }
  }

  function applyConfig() {
    document.title = String(config.pageTitle || DEFAULT_CONFIG.pageTitle);

    if (headlineEl && Array.isArray(config.headlineLines) && config.headlineLines.length > 0) {
      headlineEl.textContent = "";
      for (const line of config.headlineLines) {
        const span = document.createElement("span");
        span.className = "headline-line";
        span.textContent = String(line);
        headlineEl.appendChild(span);
      }
    }

    if (pillLabelEl) {
      pillLabelEl.textContent = String(config.pillLabel);
    }

    renderWordmark(config.brandWordmark);

    if (brandSubtitleEl) {
      brandSubtitleEl.textContent = String(config.brandSubtitle);
    }

    if (modalTitleEl) {
      modalTitleEl.textContent = String(config.modalTitle);
    }

    if (modalHandleEl) {
      modalHandleEl.textContent = String(config.pillLabel);
    }

    if (inputEl) {
      inputEl.maxLength = maxLength;
      inputEl.placeholder = String(config.placeholder);
    }

    if (randomPromptLabelEl) {
      randomPromptLabelEl.textContent = String(config.randomPromptLabel);
    }

    if (randomPromptBtn && prompts.length === 0) {
      randomPromptBtn.hidden = true;
    }

    if (submitBtnLabelEl) {
      submitBtnLabelEl.textContent = String(config.sendButtonLabel);
    }

    if (privacyNoteEl) {
      privacyNoteEl.textContent = String(config.privacyNote);
    }

    if (successTitleEl) {
      successTitleEl.textContent = String(config.successTitle);
    }

    if (successSubtitleEl) {
      successSubtitleEl.textContent = String(config.successSubtitle);
    }

    if (sendAnotherBtn) {
      sendAnotherBtn.textContent = String(config.sendAnotherLabel);
    }

    if (doneBtn) {
      doneBtn.textContent = String(config.doneLabel);
    }

    updateCounter();
  }

  function updateCounter() {
    if (!inputEl || !charCounterEl) {
      return;
    }
    const len = inputEl.value.length;
    charCounterEl.textContent = `${len} / ${maxLength}`;
    charCounterEl.classList.toggle("near-limit", len >= Math.floor(maxLength * 0.85) && len < maxLength);
    charCounterEl.classList.toggle("at-limit", len >= maxLength);
  }

  function showError(message) {
    if (!formErrorEl) {
      return;
    }
    formErrorEl.textContent = message;
    formErrorEl.hidden = false;
  }

  function clearError() {
    if (!formErrorEl) {
      return;
    }
    formErrorEl.textContent = "";
    formErrorEl.hidden = true;
  }

  function setSending(active) {
    isSending = active;
    if (submitBtn) {
      submitBtn.disabled = active;
      submitBtn.classList.toggle("is-loading", active);
    }
    if (submitBtnLabelEl) {
      submitBtnLabelEl.textContent = active
        ? String(config.sendingButtonLabel)
        : String(config.sendButtonLabel);
    }
    if (inputEl) {
      inputEl.disabled = active;
    }
    if (randomPromptBtn) {
      randomPromptBtn.disabled = active;
    }
  }

  function showComposerForm() {
    if (successViewEl) {
      successViewEl.hidden = true;
    }
    if (formEl) {
      formEl.hidden = false;
    }
    clearError();
  }

  function showSuccessView() {
    if (formEl) {
      formEl.hidden = true;
    }
    if (successViewEl) {
      successViewEl.hidden = false;
    }
    if (sendAnotherBtn) {
      sendAnotherBtn.focus();
    }
  }

  async function checkHealth() {
    if (!webhookBannerEl) {
      return;
    }
    try {
      const response = await fetch("/api/health", {
        method: "GET",
        cache: "no-store",
        headers: {
          Accept: "application/json"
        }
      });
      if (!response.ok) {
        return;
      }
      const data = await response.json();
      webhookBannerEl.hidden = data && data.webhookConfigured !== false;
    } catch {
      // Keep quiet on passive health probe so offline preview isn't noisy
    }
  }

  function getFocusableElements() {
    if (!modalCardEl) {
      return [];
    }
    const candidates = modalCardEl.querySelectorAll(
      "button:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex='-1'])"
    );
    return Array.from(candidates).filter((el) => {
      if (el.hidden) {
        return false;
      }
      return el.getClientRects().length > 0;
    });
  }

  function openModal(trigger) {
    if (!modalEl) {
      return;
    }
    lastTriggerEl = trigger instanceof HTMLElement ? trigger : document.activeElement;
    modalEl.hidden = false;
    document.body.classList.add("modal-open");
    showComposerForm();
    updateCounter();
    checkHealth();

    window.requestAnimationFrame(() => {
      if (inputEl && !inputEl.disabled) {
        inputEl.focus();
      } else if (modalCloseBtn) {
        modalCloseBtn.focus();
      }
    });
  }

  function closeModal() {
    if (!modalEl || modalEl.hidden) {
      return;
    }
    modalEl.hidden = true;
    document.body.classList.remove("modal-open");
    clearError();

    if (lastTriggerEl && typeof lastTriggerEl.focus === "function") {
      lastTriggerEl.focus();
    }
    lastTriggerEl = null;
  }

  function mapErrorMessage(status, serverError) {
    const cleanServerError =
      typeof serverError === "string" && serverError.trim().length > 0
        ? serverError.trim().slice(0, 220)
        : "";

    switch (status) {
      case 400:
        return cleanServerError || "please write a message under 1000 characters first.";
      case 413:
        return "that message is too large to send. please shorten it a bit.";
      case 429:
        return "you're sending pretty fast! wait a minute and try again.";
      case 502:
        return "couldn't deliver right now — please try again in a moment.";
      case 503:
        return "the inbox isn't connected yet. add DISCORD_WEBHOOK_URL to .env to enable sending.";
      default:
        return cleanServerError || "something went wrong. please try again.";
    }
  }

  async function handleSubmit(event) {
    event.preventDefault();
    if (isSending || !inputEl) {
      return;
    }

    clearError();
    const message = inputEl.value.trim();

    if (message.length === 0) {
      showError("write something first before sending!");
      inputEl.focus();
      return;
    }

    if (message.length > maxLength) {
      showError(`please keep your message under ${maxLength} characters.`);
      inputEl.focus();
      return;
    }

    setSending(true);

    try {
      const response = await fetch("/api/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json"
        },
        body: JSON.stringify({ message })
      });

      let payload = null;
      try {
        payload = await response.json();
      } catch {
        payload = null;
      }

      if (response.ok && (!payload || payload.ok !== false)) {
        inputEl.value = "";
        updateCounter();
        showSuccessView();
        return;
      }

      if (response.status === 503 && webhookBannerEl) {
        webhookBannerEl.hidden = false;
      }

      showError(mapErrorMessage(response.status, payload ? payload.error : ""));
    } catch {
      showError("network error — couldn't reach the server. please try again.");
    } finally {
      setSending(false);
    }
  }

  function handleRandomPrompt() {
    if (!inputEl || prompts.length === 0 || isSending) {
      return;
    }
    let nextIndex = Math.floor(Math.random() * prompts.length);
    if (prompts.length > 1 && nextIndex === lastPromptIndex) {
      nextIndex = (nextIndex + 1) % prompts.length;
    }
    lastPromptIndex = nextIndex;
    inputEl.value = prompts[nextIndex].slice(0, maxLength);
    clearError();
    updateCounter();
    inputEl.focus();
    const end = inputEl.value.length;
    inputEl.setSelectionRange(end, end);
  }

  function handleKeydown(event) {
    if (!modalEl || modalEl.hidden) {
      return;
    }

    if (event.key === "Escape") {
      event.preventDefault();
      closeModal();
      return;
    }

    if (event.key === "Tab") {
      const focusable = getFocusableElements();
      if (focusable.length === 0) {
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;

      if (event.shiftKey && (current === first || !modalCardEl.contains(current))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (current === last || !modalCardEl.contains(current))) {
        event.preventDefault();
        first.focus();
      }
    }
  }

  function bindEvents() {
    for (const trigger of openTriggers) {
      trigger.addEventListener("click", () => openModal(trigger));
    }

    if (modalCloseBtn) {
      modalCloseBtn.addEventListener("click", closeModal);
    }

    if (modalEl) {
      modalEl.addEventListener("click", (event) => {
        if (event.target === modalEl) {
          closeModal();
        }
      });
    }

    if (formEl) {
      formEl.addEventListener("submit", handleSubmit);
    }

    if (inputEl) {
      inputEl.addEventListener("input", () => {
        updateCounter();
        if (formErrorEl && !formErrorEl.hidden) {
          clearError();
        }
      });
    }

    if (randomPromptBtn) {
      randomPromptBtn.addEventListener("click", handleRandomPrompt);
    }

    if (sendAnotherBtn) {
      sendAnotherBtn.addEventListener("click", () => {
        showComposerForm();
        updateCounter();
        if (inputEl) {
          inputEl.focus();
        }
      });
    }

    if (doneBtn) {
      doneBtn.addEventListener("click", closeModal);
    }

    document.addEventListener("keydown", handleKeydown);
  }

  applyConfig();
  bindEvents();
  checkHealth();
})();
