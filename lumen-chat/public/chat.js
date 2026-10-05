/* lumen-chat widget
   One script tag per site:

   <script src="https://lumen-chat.<subdomain>.workers.dev/chat.js"
           data-site="demo-plumbing"
           data-web3forms-key="THIS-SITES-OWN-KEY"
           defer></script>

   Until the visitor taps the bubble this loads nothing: no stylesheet, no
   fetch, no font. The bubble carries its own inline styles. */
(function () {
  "use strict";

  var script = document.currentScript;
  if (!script) {
    var all = document.querySelectorAll("script[data-site]");
    script = all[all.length - 1];
  }
  if (!script) return;

  var CFG = {
    site: script.getAttribute("data-site") || "",
    key: script.getAttribute("data-web3forms-key") || "",
    base: (script.getAttribute("data-worker") || new URL(script.src, location.href).origin)
      .replace(/\/+$/, ""),
    accent: script.getAttribute("data-accent") || ""
  };
  if (!CFG.site) return;

  var TIMEOUT_MS = 8000;
  var WEB3FORMS = "https://api.web3forms.com/submit";
  var DEBUG = (new URLSearchParams(location.search).get("lumenchat") || "").slice(0, 16);

  var state = {
    open: false,
    ready: false,
    cssLoaded: false,
    fallback: false,
    busy: false,
    info: null,
    history: [],
    leadSent: ""
  };

  var el = {};

  // ---- small helpers ----

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  function isMobile() {
    if (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform)) return true;
    return /Android|iPhone|iPad|iPod|Windows Phone|Mobile/i.test(navigator.userAgent);
  }

  // iOS reads sms:NUMBER&body=, Android reads sms:NUMBER?body=.
  function telHref(phone) {
    var digits = String(phone || "").replace(/\D/g, "");
    if (digits.length === 10) digits = "1" + digits;
    return "tel:+" + digits;
  }

  function smsHref(phone, body) {
    var number = String(phone || "").replace(/[^\d+]/g, "");
    var sep = /iPhone|iPad|iPod|Mac/i.test(navigator.userAgent) ? "&" : "?";
    return "sms:" + number + sep + "body=" + encodeURIComponent(body);
  }

  function transcript(limit) {
    return state.history
      .slice(-(limit || 12))
      .map(function (m) {
        return (m.role === "user" ? "Visitor: " : "Assistant: ") + m.content;
      })
      .join("\n");
  }

  function lastVisitorNeed() {
    for (var i = state.history.length - 1; i >= 0; i--) {
      if (state.history[i].role === "user") return state.history[i].content;
    }
    return "";
  }

  function tenDigits(text) {
    return String(text || "").replace(/\D/g, "").replace(/^1(?=\d{10}$)/, "");
  }

  // A US phone number typed into the chat, unless it is the business's own.
  function visitorPhone(text) {
    var match = String(text).match(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)/);
    if (!match) return "";
    var digits = tenDigits(match[0]);
    var own = tenDigits(state.info && state.info.phone);
    return digits.length === 10 && digits !== own ? match[0].trim() : "";
  }

  // Best effort only. The chat goes with the lead, so a missed name loses nothing.
  function visitorName(text, phone) {
    var sources = [text].concat(state.history.filter(function (m) { return m.role === "user"; })
      .map(function (m) { return m.content; }).reverse());
    for (var i = 0; i < sources.length; i++) {
      var said = /\b(?:my name is|name's|i am|i'm|this is)\s+([a-z][a-z']*(?:\s+[a-z][a-z']*){0,2})/i.exec(sources[i]);
      if (said && !/^(stuck|locked|out|in|at|on|a|the|broken|stranded|looking|calling|here)\b/i.test(said[1])) return said[1];
    }
    var rest = String(text).replace(phone, " ").replace(/[^a-z' ]/gi, " ").replace(/\s+/g, " ").trim();
    if (!rest || rest.split(" ").length > 4) return "";
    return /\b(call|me|at|my|number|phone|cell|text|reach|is|on|please|thanks|here|and|you|can|i|am|im|stuck|need|help|tow|car|truck|broke|down|locked|out|flat|gas|battery|the|a|an|in|we|it|yes|no|ok|okay|hi|hello|hey)\b/i.test(rest) ? "" : rest;
  }

  // What they need: the last thing they wrote before this message with their number.
  function needBeforeNumber() {
    for (var i = state.history.length - 2; i >= 0; i--) {
      var said = state.history[i].content;
      if (state.history[i].role !== "user" || visitorPhone(said)) continue;
      if (/^\s*(my name is|name's|i am|i'm|this is)\s+[a-z' ]+[.!]?\s*$/i.test(said)) continue;
      return said;
    }
    return "";
  }

  function loadCss() {
    if (state.cssLoaded) return Promise.resolve();
    state.cssLoaded = true;
    return new Promise(function (resolve) {
      var link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = CFG.base + "/chat.css";
      link.onload = resolve;
      link.onerror = resolve;
      document.head.appendChild(link);
    });
  }

  // ---- bubble, the only thing that exists before the first tap ----

  var root = make("div", "lmc-root");
  root.setAttribute("data-lumen-chat", CFG.site);

  var bubble = make("button", "lmc-bubble", "Questions? Chat now");
  bubble.type = "button";
  bubble.setAttribute("aria-haspopup", "dialog");
  bubble.setAttribute("aria-expanded", "false");
  bubble.style.cssText = [
    "position:fixed", "right:16px", "bottom:16px", "z-index:2147483000",
    "min-height:44px", "padding:0 16px", "border:0", "border-radius:999px",
    "background:" + (CFG.accent || "#0f2f57"), "color:#fff",
    "font:600 16px/1.2 system-ui,-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif",
    "cursor:pointer", "box-shadow:0 10px 30px rgba(15,23,42,.22)"
  ].join(";");

  bubble.addEventListener("click", open);
  root.appendChild(bubble);

  function mount() {
    document.body.appendChild(root);
  }
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }

  // ---- panel ----

  function buildPanel() {
    if (el.panel) return;

    // The bubble was inline styled so it could exist without the stylesheet.
    // Now the stylesheet is in, hand its styling back to the class.
    bubble.style.cssText = "";
    if (CFG.accent) root.style.setProperty("--lmc-accent", CFG.accent);

    el.panel = make("div", "lmc-panel");
    el.panel.setAttribute("role", "dialog");
    el.panel.setAttribute("aria-modal", "false");
    el.panel.setAttribute("aria-label", "Chat with an automated assistant");
    el.panel.hidden = true;

    var head = make("div", "lmc-head");
    var titleWrap = make("div");
    el.title = make("div", "lmc-head-title", "Assistant");
    var note = make("span", "lmc-head-note", "Automated. Not a person.");
    titleWrap.appendChild(el.title);
    titleWrap.appendChild(note);
    el.note = note;
    el.close = make("button", "lmc-close", "×");
    el.close.type = "button";
    el.close.setAttribute("aria-label", "Close chat");
    el.close.addEventListener("click", close);
    head.appendChild(titleWrap);
    head.appendChild(el.close);

    el.log = make("div", "lmc-log");
    el.log.setAttribute("role", "log");
    el.log.setAttribute("aria-live", "polite");

    el.foot = make("div", "lmc-foot");
    el.form = make("form", "lmc-form");
    el.input = make("textarea", "lmc-input");
    el.input.rows = 1;
    el.input.setAttribute("aria-label", "Type your question");
    el.input.placeholder = "Type your question";
    el.send = make("button", "lmc-send", "Send");
    el.send.type = "submit";
    el.form.appendChild(el.input);
    el.form.appendChild(el.send);

    el.actions = make("div", "lmc-actions");
    el.detailsBtn = make("button", "lmc-action", "Send my details");
    el.detailsBtn.type = "button";
    el.detailsBtn.addEventListener("click", function () { showLead(false); });
    el.textBtn = make("a", "lmc-action", "Text us now");
    el.textBtn.hidden = true;
    el.actions.appendChild(el.detailsBtn);
    el.actions.appendChild(el.textBtn);

    el.foot.appendChild(el.form);
    el.foot.appendChild(el.actions);

    el.lead = buildLead();

    el.panel.appendChild(head);
    el.panel.appendChild(el.log);
    el.panel.appendChild(el.lead);
    el.panel.appendChild(el.foot);
    root.appendChild(el.panel);

    el.form.addEventListener("submit", function (event) {
      event.preventDefault();
      var text = el.input.value.trim();
      if (!text || state.busy) return;
      el.input.value = "";
      send(text);
    });

    el.input.addEventListener("keydown", function (event) {
      if (event.key === "Enter" && !event.shiftKey) {
        event.preventDefault();
        el.form.requestSubmit ? el.form.requestSubmit() : el.form.dispatchEvent(new Event("submit"));
      }
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && state.open) close();
    });
  }

  function buildLead() {
    var wrap = make("div", "lmc-lead");
    wrap.hidden = true;

    el.leadIntro = make("p", "lmc-lead-intro", "");
    wrap.appendChild(el.leadIntro);

    var form = make("form", "lmc-lead-form");
    el.leadForm = form;

    form.appendChild(field("Your name", "lmc-name", "text", "name", true));
    form.appendChild(field("Callback number", "lmc-phone", "tel", "phone", true));
    form.appendChild(field("What do you need?", "lmc-need", "textarea", "need", true));

    el.leadSubmit = make("button", "lmc-submit", "Send");
    el.leadSubmit.type = "submit";
    form.appendChild(el.leadSubmit);

    el.leadStatus = make("p", "lmc-status", "");
    el.leadStatus.setAttribute("role", "status");
    form.appendChild(el.leadStatus);

    el.leadText = make("a", "lmc-action", "Text us now");
    el.leadText.hidden = true;
    el.leadText.style.marginTop = "12px";
    form.appendChild(el.leadText);

    form.addEventListener("submit", onLeadSubmit);
    wrap.appendChild(form);
    return wrap;
  }

  function field(labelText, id, type, name, required) {
    var wrap = make("div", "lmc-field");
    var label = make("label", "lmc-label", labelText);
    label.setAttribute("for", id);
    var control = make(type === "textarea" ? "textarea" : "input", "lmc-control");
    control.id = id;
    control.name = name;
    if (type !== "textarea") control.type = type;
    if (required) control.required = true;
    if (type === "tel") control.autocomplete = "tel";
    if (name === "name") control.autocomplete = "name";
    wrap.appendChild(label);
    wrap.appendChild(control);
    return wrap;
  }

  // ---- open and close ----

  function open() {
    state.open = true;
    bubble.setAttribute("aria-expanded", "true");
    loadCss().then(function () {
      buildPanel();
      bubble.hidden = true;
      el.panel.hidden = false;
      if (!state.ready) start();
      var focus = state.fallback ? el.leadForm.querySelector(".lmc-control") : el.input;
      if (focus) focus.focus();
    });
  }

  function close() {
    state.open = false;
    bubble.setAttribute("aria-expanded", "false");
    if (el.panel) el.panel.hidden = true;
    bubble.hidden = false;
    bubble.focus();
  }

  // ---- first load ----

  function start() {
    state.ready = true;
    fetchJson(CFG.base + "/api/site?site=" + encodeURIComponent(CFG.site), { method: "GET" })
      .then(function (info) {
        state.info = info;
        el.title.textContent = info.business_name;
        bubble.textContent = "Questions? Chat now";
        el.detailsBtn.textContent = "Send my details to " + info.owner_first_name;
        setUpTextButton(el.textBtn, "Text " + info.business_name + " now");
        addMsg("assistant", info.greeting);
      })
      .catch(function () {
        goFallback();
      });
  }

  function setUpTextButton(node, label) {
    if (!state.info || !state.info.phone || !isMobile()) {
      node.hidden = true;
      return;
    }
    node.textContent = label;
    node.hidden = false;
    node.addEventListener("click", function () {
      node.href = smsHref(state.info.phone, smsBody());
    });
    node.href = smsHref(state.info.phone, smsBody());
  }

  function smsBody() {
    var name = el.leadForm ? el.leadForm.elements.name.value.trim() : "";
    var need = (el.leadForm ? el.leadForm.elements.need.value.trim() : "") || lastVisitorNeed();
    var parts = ["Hi, I found you on your website."];
    if (name) parts.push("My name is " + name + ".");
    if (need) parts.push(need);
    return parts.join(" ");
  }

  // ---- messages ----

  function addMsg(role, text) {
    var node = make("div", "lmc-msg " + (role === "user" ? "lmc-msg-user" : "lmc-msg-bot"));
    linkify(node, text);
    el.log.appendChild(node);
    el.log.scrollTop = el.log.scrollHeight;
    state.history.push({ role: role, content: text });
  }

  function linkify(node, text) {
    // Web links open in a new tab; the business's own number becomes a tap to call link.
    var own = state.info && state.info.phone ? String(state.info.phone) : "";
    var parts = ["(https?:\\/\\/[^\\s<>\"']+)"];
    if (own) parts.push("(" + own.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")");
    var pattern = new RegExp(parts.join("|"), "g");
    var last = 0;
    var match;
    while ((match = pattern.exec(text)) !== null) {
      if (match.index > last) node.appendChild(document.createTextNode(text.slice(last, match.index)));
      var a = document.createElement("a");
      a.textContent = match[0];
      if (match[1]) {
        a.href = match[0];
        a.rel = "noopener noreferrer";
        a.target = "_blank";
      } else {
        a.href = telHref(match[0]);
      }
      node.appendChild(a);
      last = match.index + match[0].length;
    }
    if (last < text.length) node.appendChild(document.createTextNode(text.slice(last)));
  }

  function typing(on) {
    if (on) {
      el.typing = make("div", "lmc-typing", "Typing");
      el.log.appendChild(el.typing);
      el.log.scrollTop = el.log.scrollHeight;
    } else if (el.typing) {
      el.typing.remove();
      el.typing = null;
    }
  }

  function send(text) {
    addMsg("user", text);

    // A phone number typed into the chat goes straight to the owner, so the
    // chat only ever says "sent" when it was.
    var phone = visitorPhone(text);
    if (phone && CFG.key) {
      sendChatLead(text, phone);
      return;
    }

    state.busy = true;
    el.send.disabled = true;
    typing(true);

    // The site id rides on the query string too: a cross origin POST sends a
    // preflight with no body, and the Worker needs the id to allow it.
    fetchJson(CFG.base + "/api/chat?site=" + encodeURIComponent(CFG.site), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ site: CFG.site, messages: state.history, debug: DEBUG })
    })
      .then(function (data) {
        typing(false);
        state.busy = false;
        el.send.disabled = false;
        addMsg("assistant", data.reply);
        el.input.focus();
      })
      .catch(function () {
        typing(false);
        state.busy = false;
        el.send.disabled = false;
        goFallback();
      });
  }

  function sendChatLead(text, phone) {
    var digits = tenDigits(phone);
    var who = state.info && state.info.owner_first_name ? state.info.owner_first_name : "the owner";
    var Who = who.charAt(0).toUpperCase() + who.slice(1);
    var own = state.info && state.info.phone ? state.info.phone : "";
    var done = Who + " has your name and number and will get back to you." +
      (own ? " If it's an emergency, call " + own + " now." : "");
    if (state.leadSent === digits) {
      addMsg("assistant", "Already sent. " + done);
      return;
    }

    state.busy = true;
    el.send.disabled = true;
    typing(true);
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, 10000);
    var payload = {
      access_key: CFG.key,
      subject: "New website chat lead" + (state.info ? " for " + state.info.business_name : ""),
      from_name: "Website chat",
      name: visitorName(text, phone) || "Not given, see the chat below",
      phone: phone,
      need: needBeforeNumber() || "Not given, see the chat below",
      transcript: transcript(12)
    };

    fetch(WEB3FORMS, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload),
      signal: controller.signal
    })
      .then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok || !data.success) throw new Error("web3forms");
          return data;
        });
      })
      .then(function () {
        clearTimeout(timer);
        state.leadSent = digits;
        typing(false);
        state.busy = false;
        el.send.disabled = false;
        addMsg("assistant", "Sent. " + done);
      })
      .catch(function () {
        clearTimeout(timer);
        typing(false);
        state.busy = false;
        el.send.disabled = false;
        addMsg("assistant", "That did not send." + (own ? " Please call " + own + "." : " Please tap Send my details."));
      });
  }

  // Any failure, any quota error, anything slower than 8 seconds: the chat
  // quietly becomes a message box. The visitor never sees a broken chat.
  function fetchJson(url, options) {
    var controller = new AbortController();
    var timer = setTimeout(function () { controller.abort(); }, TIMEOUT_MS);
    var opts = Object.assign({ signal: controller.signal }, options || {});
    return fetch(url, opts).then(function (response) {
      clearTimeout(timer);
      if (!response.ok) throw new Error("http " + response.status);
      return response.json();
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  }

  // ---- handoff and fallback ----

  function showLead(isFallback) {
    var who = state.info && state.info.owner_first_name ? state.info.owner_first_name : "the owner";
    el.leadIntro.textContent = isFallback
      ? "Leave your details and " + who + " will get back to you."
      : "Leave your details and " + who + " will follow up.";
    el.foot.hidden = true;
    el.lead.hidden = false;
    if (isFallback) {
      el.log.hidden = true;
      // A plain message box is not an automated assistant, so drop the note.
      el.note.hidden = true;
    }
    var need = el.leadForm.elements.need;
    if (need && !need.value) need.value = lastVisitorNeed();
    setUpTextButton(el.leadText, "Text " + (state.info ? state.info.business_name : "us") + " now");
    var first = el.leadForm.querySelector(".lmc-control");
    if (first) first.focus();
  }

  function goFallback() {
    state.fallback = true;
    buildPanel();
    if (!state.info) {
      el.title.textContent = "Send a message";
    }
    showLead(true);
  }

  function onLeadSubmit(event) {
    event.preventDefault();
    var form = el.leadForm;
    var name = form.elements.name.value.trim();
    var phone = form.elements.phone.value.trim();
    var need = form.elements.need.value.trim();

    if (!name || !phone || !need) {
      setStatus("Please add your name, number and what you need.", false);
      return;
    }
    if (!CFG.key) {
      setStatus("This form is not configured yet. Please call us instead.", false);
      return;
    }

    el.leadSubmit.disabled = true;
    var original = el.leadSubmit.textContent;
    el.leadSubmit.textContent = "Sending";

    var payload = {
      access_key: CFG.key,
      subject: "New website chat lead" + (state.info ? " for " + state.info.business_name : ""),
      from_name: "Website chat",
      name: name,
      phone: phone,
      need: need,
      transcript: transcript(12) || "No chat before this message."
    };

    fetch(WEB3FORMS, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(payload)
    })
      .then(function (response) {
        return response.json().then(function (data) {
          if (!response.ok || !data.success) throw new Error("web3forms");
          return data;
        });
      })
      .then(function () {
        form.reset();
        el.leadSubmit.disabled = false;
        el.leadSubmit.textContent = original;
        var who = state.info && state.info.owner_first_name ? state.info.owner_first_name : "the owner";
        setStatus("Thank you. " + who.charAt(0).toUpperCase() + who.slice(1) + " has your details and will get back to you.", true);
      })
      .catch(function () {
        el.leadSubmit.disabled = false;
        el.leadSubmit.textContent = original;
        var phone = state.info && state.info.phone ? state.info.phone : "";
        setStatus("That did not send." + (phone ? " Please call " : ""), false, phone);
      });
  }

  function setStatus(text, ok, phone) {
    el.leadStatus.textContent = text;
    if (phone) {
      var a = document.createElement("a");
      a.href = telHref(phone);
      a.textContent = phone;
      el.leadStatus.appendChild(a);
      el.leadStatus.appendChild(document.createTextNode("."));
    }
    el.leadStatus.className = "lmc-status " + (ok ? "lmc-status-ok" : "lmc-status-error");
  }
})();
