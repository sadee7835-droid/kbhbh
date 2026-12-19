/**
 * Customize your anonymous message page here.
 * Do NOT put your Discord webhook URL in this file — it lives only in `.env` on the server.
 */
window.ANON_CONFIG = {
  // Page title shown in the browser tab
  pageTitle: "send me anonymous messages!",

  // Label displayed inside the white rounded link pill
  pillLabel: "anon.link",

  // Chunky outlined bubble logo near the bottom (2–8 letters look best)
  brandWordmark: "ANON",

  // Small bold lowercase subtitle underneath the bottom logo
  brandSubtitle: "anonymous q&a",

  // Three-line hero headline
  headlineLines: ["send me", "anonymous", "messages!"],

  // Composer dialog copy
  modalTitle: "send me an anonymous message",
  placeholder: "ask me anything or drop an honest thought...",
  sendButtonLabel: "send anonymously",
  sendingButtonLabel: "sending...",
  randomPromptLabel: "random prompt",
  privacyNote: "Only your message text is sent — no IP, email, or login info.",

  // Success screen copy
  successTitle: "sent anonymously!",
  successSubtitle: "your message is on its way.",
  sendAnotherLabel: "send another",
  doneLabel: "done",

  // Must stay <= server limit (1000)
  maxLength: 1000,

  // Harmless icebreaker questions for the random prompt button
  prompts: [
    "what's a song you can't stop replaying lately?",
    "what's an unpopular opinion you secretly stand by?",
    "if you could teleport anywhere for dinner tonight, where?",
    "what's the best advice someone has given you?",
    "what's a small thing that always improves your mood?",
    "what movie or show do you wish you could watch for the first time again?",
    "what's a hobby you've been wanting to try?",
    "drop a hot take with zero context",
    "what's your go-to late-night snack?",
    "what's one goal you're quietly excited about right now?"
  ]
};
