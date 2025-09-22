// SoundBoosterNew.js
// New EaglerForge (ModAPI) friendly sound booster
// - Exposes window.soundBooster.setGain(n) / reset()
// - UI overlay for quick control
// - Tries to register ModAPI command "soundboost"
// - Intercepts chat input / contentEditable to handle "/soundboost <value>"

(function () {
  if (window.__SoundBoosterNewLoaded) return;
  window.__SoundBoosterNewLoaded = true;

  // ========= state & helpers =========
  if (typeof window.EF_SOUND_BOOST === "undefined") window.EF_SOUND_BOOST = 1.0;
  const backupGainNodes = [];
  const gainMap = new WeakMap();
  const mediaSources = new WeakMap();

  function log(...s) { try { console.log("[SoundBooster]", ...s); } catch (e) {} }
  function err(...s) { try { console.error("[SoundBooster]", ...s); } catch (e) {} }

  function ensureGainForContext(ctx) {
    if (!ctx) return null;
    let g = gainMap.get(ctx);
    if (g) return g;
    try {
      g = ctx.createGain();
      g.gain.value = Number(window.EF_SOUND_BOOST) || 1.0;
      // connect our gain to the true destination
      g.connect(ctx.destination);
      gainMap.set(ctx, g);
      backupGainNodes.push(g);
      return g;
    } catch (e) {
      // creation might fail in some restricted contexts
      return null;
    }
  }

  function applyGainToAll(value) {
    try {
      for (const g of backupGainNodes) {
        if (g && g.gain) {
          try { g.gain.value = value; } catch (e) {}
        }
      }
    } catch (e) {}
  }

  // ========= WebAudio & media hooking =========
  (function patchAudioNodeConnect() {
    try {
      const proto = window.AudioNode && window.AudioNode.prototype;
      if (!proto || proto.__soundBoosterPatched) return;
      const orig = proto.connect;
      proto.connect = function (destination, ...rest) {
        try {
          // if destination is the AudioDestinationNode (context.destination), route through our gain
          if (destination && destination.context && destination === destination.context.destination) {
            const ctx = destination.context;
            const g = ensureGainForContext(ctx);
            if (g) {
              // ensure backup contains this gain
              if (!backupGainNodes.includes(g)) backupGainNodes.push(g);
              return orig.call(this, g, ...rest);
            }
          }
        } catch (e) { /* noisy environments -> fall back */ }
        return orig.call(this, destination, ...rest);
      };
      proto.__soundBoosterPatched = true;
      log("Patched AudioNode.connect");
    } catch (e) {
      err("Failed to patch AudioNode.connect:", e);
    }
  })();

  (function patchHTMLMediaElement() {
    try {
      const HTMLProto = window.HTMLMediaElement && window.HTMLMediaElement.prototype;
      if (!HTMLProto || HTMLProto.__soundBoosterMediaPatched) return;

      const origPlay = HTMLProto.play;
      HTMLProto.__soundBooster_sources = HTMLProto.__soundBooster_sources || new WeakMap();

      HTMLProto.play = function (...args) {
        try {
          const el = this;
          if (!HTMLProto.__soundBooster_sources.get(el)) {
            // create/use a shared AudioContext for media elements
            const C = window.AudioContext || window.webkitAudioContext;
            if (C) {
              try {
                if (!window.__SoundBoosterSharedMediaCtx) {
                  window.__SoundBoosterSharedMediaCtx = new C();
                  ensureGainForContext(window.__SoundBoosterSharedMediaCtx);
                }
                const ctx = window.__SoundBoosterSharedMediaCtx;
                // createMediaElementSource throws if source already created in same ctx - guard
                try {
                  const src = ctx.createMediaElementSource(el);
                  const g = ensureGainForContext(ctx);
                  if (g) {
                    src.connect(g);
                    HTMLProto.__soundBooster_sources.set(el, { ctx, src, gain: g });
                    if (!backupGainNodes.includes(g)) backupGainNodes.push(g);
                  } else {
                    src.connect(ctx.destination);
                    HTMLProto.__soundBooster_sources.set(el, { ctx, src, gain: null });
                  }
                } catch (e) {
                  // some browsers or multiple-source situations will throw; ignore
                }
              } catch (e) {
                // ignore AudioContext failures
              }
            }
          }
        } catch (e) {}
        return origPlay.apply(this, args);
      };

      HTMLProto.__soundBoosterMediaPatched = true;
      log("Patched HTMLMediaElement.play (audio elements will route through gain)");
    } catch (e) {
      err("Failed to patch HTMLMediaElement.play:", e);
    }
  })();

  // ========= soundBooster API =========
  const soundBooster = {
    version: "2.0",
    getGain() { return Number(window.EF_SOUND_BOOST) || 1.0; },
    setGain(v) {
      const n = Number(v);
      if (!isFinite(n) || n <= 0) return false;
      window.EF_SOUND_BOOST = n;
      try { localStorage.setItem("SoundBooster_gain", String(n)); } catch (e) {}
      applyGainToAll(n);
      updateOverlayValue();
      log("gain set to", n);
      return true;
    },
    reset() {
      window.EF_SOUND_BOOST = 1.0;
      try { localStorage.setItem("SoundBooster_gain", "1.0"); } catch (e) {}
      applyGainToAll(1.0);
      updateOverlayValue();
      log("gain reset to 1.0");
    }
  };

  // restore saved on load
  try {
    const saved = parseFloat(localStorage.getItem("SoundBooster_gain"));
    if (!isNaN(saved) && isFinite(saved) && saved > 0) window.EF_SOUND_BOOST = saved;
  } catch (e) {}

  window.soundBooster = soundBooster;

  // apply initial gain (for any already-created gain nodes)
  try { applyGainToAll(window.EF_SOUND_BOOST || 1.0); } catch (e) {}

  // ========= Overlay UI =========
  const overlayId = "soundBoosterNewOverlay_v2";
  function createOverlay() {
    if (document.getElementById(overlayId)) return;
    try {
      const wrap = document.createElement("div");
      wrap.id = overlayId;
      Object.assign(wrap.style, {
        position: "fixed",
        right: "12px",
        bottom: "12px",
        zIndex: 9999999,
        background: "rgba(0,0,0,0.6)",
        color: "white",
        padding: "8px",
        borderRadius: "8px",
        fontFamily: "sans-serif",
        fontSize: "13px",
        minWidth: "150px",
        boxShadow: "0 6px 18px rgba(0,0,0,0.4)",
        display: "flex",
        gap: "6px",
        alignItems: "center"
      });

      const label = document.createElement("div");
      label.textContent = "🔊 x";
      label.style.marginRight = "0px";

      const input = document.createElement("input");
      input.type = "number";
      input.step = "0.1";
      input.min = "0.01";
      input.value = String(Number(window.EF_SOUND_BOOST).toFixed(2) || "1.00");
      input.style.width = "60px";
      input.title = "Multiplier (e.g. 2 to double)";

      const btn = document.createElement("button");
      btn.textContent = "Set";
      btn.style.cursor = "pointer";

      const resetBtn = document.createElement("button");
      resetBtn.textContent = "Reset";
      resetBtn.title = "Reset to x1.00";
      resetBtn.style.cursor = "pointer";

      const status = document.createElement("div");
      status.style.marginLeft = "6px";
      status.style.fontSize = "12px";
      status.textContent = ""; // feedback

      btn.onclick = () => {
        const v = parseFloat(input.value);
        if (!isFinite(v) || v <= 0) {
          status.textContent = "Invalid";
          setTimeout(() => status.textContent = "", 1200);
          return;
        }
        soundBooster.setGain(v);
        status.textContent = `Set x${v}`;
        setTimeout(() => status.textContent = "", 1200);
      };
      resetBtn.onclick = () => {
        soundBooster.reset();
        input.value = String(Number(window.EF_SOUND_BOOST).toFixed(2));
        status.textContent = "Reset";
        setTimeout(() => status.textContent = "", 1000);
      };

      input.addEventListener("keydown", (e) => {
        if (e.key === "Enter") { btn.click(); e.preventDefault(); }
      });

      wrap.appendChild(label);
      wrap.appendChild(input);
      wrap.appendChild(btn);
      wrap.appendChild(resetBtn);
      wrap.appendChild(status);

      document.body.appendChild(wrap);

      // keep input updated when gain changes externally
      window.__SoundBoosterUpdateUI = function () {
        try { input.value = String(Number(window.EF_SOUND_BOOST).toFixed(2)); } catch (e) {}
      };
      updateOverlayValue = window.__SoundBoosterUpdateUI;
      log("Overlay UI created (bottom-right).");
    } catch (e) {
      err("Failed to create overlay UI:", e);
      updateOverlayValue = () => {};
    }
  }

  // placeholder - will be replaced by UI function
  let updateOverlayValue = () => {};

  // create overlay when DOM ready
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", createOverlay);
  } else createOverlay();

  // ========= Chat / Input interceptor =========
  function handleCommandString(cmd) {
    const trimmed = cmd.trim();
    const parts = trimmed.split(/\s+/);
    const name = parts[0].toLowerCase();
    if (name !== "/soundboost" && name !== "soundboost") return false;
    if (parts.length === 1) {
      // show current multiplier
      const current = Number(window.EF_SOUND_BOOST).toFixed(2);
      tempNotify(`Sound multiplier: x${current}`);
      return true;
    }
    const val = Number(parts[1]);
    if (!isFinite(val) || val <= 0) {
      tempNotify("Usage: /soundboost <number > 0>");
      return true;
    }
    soundBooster.setGain(val);
    tempNotify(`Sound set to x${Number(val).toFixed(2)}`);
    return true;
  }

  // quick transient on-screen message (small and unobtrusive)
  function tempNotify(msg) {
    try {
      const nid = "soundBooster_tempNotify";
      let n = document.getElementById(nid);
      if (!n) {
        n = document.createElement("div");
        n.id = nid;
        Object.assign(n.style, {
          position: "fixed", top: "12px", left: "50%", transform: "translateX(-50%)",
          background: "rgba(0,0,0,0.7)", color: "white", padding: "6px 10px",
          borderRadius: "6px", zIndex: 99999999, fontFamily: "sans-serif", fontSize: "13px"
        });
        document.body.appendChild(n);
      }
      n.textContent = msg;
      n.style.opacity = "1";
      clearTimeout(n._sb_timeout);
      n._sb_timeout = setTimeout(() => {
        try { n.style.transition = "opacity 450ms"; n.style.opacity = "0"; } catch (e) {}
      }, 1400);
    } catch (e) {}
  }

  // attach keyboard Enter intercept on activeElement and contenteditable
  function globalEnterHook(e) {
    if (e.key !== "Enter") return;
    try {
      const el = document.activeElement;
      if (!el) return;
      // prefer inputs/textarea/contentEditable that the user uses for chat
      let text = null;
      if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") text = el.value;
      else if (el.isContentEditable) text = el.innerText || el.textContent;
      if (typeof text !== "string") return;
      const t = text.trim();
      if (!t) return;
      if (t.startsWith("/soundboost") || t === "soundboost" || t.startsWith("soundboost ")) {
        // handle locally
        if (el.tagName === "INPUT" || el.tagName === "TEXTAREA") {
          // clear input so we don't send to server
          el.value = "";
        } else if (el.isContentEditable) {
          el.innerText = "";
        }
        const handled = handleCommandString(t);
        if (handled) {
          e.stopPropagation();
          e.preventDefault();
        }
      }
    } catch (e) {}
  }
  document.addEventListener("keydown", globalEnterHook, true);

  // also observe new nodes (for SPA builds where chat input is added later)
  const mo = new MutationObserver((mutations) => {
    for (const m of mutations) {
      if (!m.addedNodes) continue;
      for (const n of m.addedNodes) {
        if (!(n instanceof HTMLElement)) continue;
        // find inputs/textarea/contenteditable inside
        const inputs = n.querySelectorAll ? n.querySelectorAll('input[type="text"], input[type="search"], textarea, [contenteditable="true"]') : [];
        for (const i of inputs) {
          // attach keydown to catch enter (redundant to global listener but OK)
          if (!i.__soundBoosterHooked) {
            i.addEventListener("keydown", function (e) {
              if (e.key === "Enter") {
                const txt = (i.value || i.innerText || i.textContent || "").trim();
                if (txt.startsWith("/soundboost") || txt === "soundboost" || txt.startsWith("soundboost ")) {
                  e.preventDefault();
                  e.stopPropagation();
                  try { if (i.value) i.value = ""; else i.innerText = ""; } catch (e) {}
                  handleCommandString(txt);
                }
              }
            }, true);
            i.__soundBoosterHooked = true;
          }
        }
      }
    }
  });
  mo.observe(document.documentElement || document.body, { childList: true, subtree: true });

  // initial attach for existing inputs
  (function initialAttach() {
    try {
      const inputs = document.querySelectorAll('input[type="text"], input[type="search"], textarea, [contenteditable="true"]');
      inputs.forEach(i => {
        if (i.__soundBoosterHooked) return;
        i.addEventListener("keydown", function (e) {
          if (e.key === "Enter") {
            const txt = (i.value || i.innerText || i.textContent || "").trim();
            if (txt.startsWith("/soundboost") || txt === "soundboost" || txt.startsWith("soundboost ")) {
              e.preventDefault();
              e.stopPropagation();
              try { if (i.value) i.value = ""; else i.innerText = ""; } catch (e) {}
              handleCommandString(txt);
            }
          }
        }, true);
        i.__soundBoosterHooked = true;
      });
    } catch (e) {}
  })();

  // ========= Try to register ModAPI command (best-effort) =========
  (function tryRegisterModAPICommand() {
    if (!window.ModAPI) return;
    const tryFns = ["addCommand", "registerCommand", "registerChatCommand", "addChatCommand", "registerCommandHandler"];
    for (const fn of tryFns) {
      try {
        if (typeof ModAPI[fn] === "function") {
          try {
            // The signature varies: many accept (name, callback) where callback(argsArray)
            ModAPI[fn]("soundboost", function (args) {
              try {
                // args may be string or array
                let arr = [];
                if (typeof args === "string") arr = args.trim().split(/\s+/);
                else if (Array.isArray(args)) arr = args;
                else if (args && typeof args === "object" && args.args) arr = args.args;
                if (arr.length === 0) {
                  tempNotify(`Sound x${Number(window.EF_SOUND_BOOST).toFixed(2)}`);
                  return;
                }
                const val = Number(arr[0]);
                if (!isFinite(val) || val <= 0) {
                  // show usage through chat if ModAPI has chat.print
                  if (ModAPI.chat && typeof ModAPI.chat.print === "function") ModAPI.chat.print("§cUsage: /soundboost <number > 0>");
                  else tempNotify("Usage: /soundboost <number>");
                  return;
                }
                soundBooster.setGain(val);
                if (ModAPI.chat && typeof ModAPI.chat.print === "function") ModAPI.chat.print(`§aSound set to x${val}`);
                else tempNotify(`Sound set to x${val}`);
              } catch (ex) { err("ModAPI command callback error", ex); }
            });
            log("Registered ModAPI command via", fn);
            return;
          } catch (e) {
            // continue trying other names
          }
        }
      } catch (e) {}
    }
    log("No ModAPI command registration available (fallbacks enabled).");
  })();

  // ========= Small helper to expose usage to console =========
  log("SoundBoosterNew loaded. Use `soundBooster.setGain(n)` or `/soundboost n` in chat (or use the overlay).");
  window.soundBooster = soundBooster;

  // update UI value every 1s in case something else changes gain
  setInterval(() => {
    try {
      applyGainToAll(Number(window.EF_SOUND_BOOST) || 1.0);
      if (updateOverlayValue) updateOverlayValue();
    } catch (e) {}
  }, 1000);
})();
