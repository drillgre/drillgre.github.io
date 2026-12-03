/* Shared, accessible DrillGRE confirmation lightbox.
   Usage: await DrillGREModal.confirm({title, message, confirmText, cancelText, tone}) */
(() => {
  "use strict";
  if (window.DrillGREModal) return;
  let activeResolve = null;
  let previousFocus = null;

  function ensureModal() {
    let backdrop = document.getElementById("dgSharedModal");
    if (backdrop) return backdrop;
    backdrop = document.createElement("div");
    backdrop.id = "dgSharedModal";
    backdrop.className = "dg-modal-backdrop";
    backdrop.hidden = true;
    backdrop.innerHTML = `
      <section class="dg-modal" role="alertdialog" aria-modal="true" aria-labelledby="dgModalTitle" aria-describedby="dgModalMessage">
        <div class="dg-modal-icon" aria-hidden="true">!</div>
        <h2 class="dg-modal-title" id="dgModalTitle"></h2>
        <p class="dg-modal-message" id="dgModalMessage"></p>
        <div class="dg-modal-actions">
          <button class="dg-modal-button dg-modal-cancel" id="dgModalCancel" type="button"></button>
          <button class="dg-modal-button dg-modal-confirm" id="dgModalConfirm" type="button"></button>
        </div>
      </section>`;
    document.body.appendChild(backdrop);
    backdrop.addEventListener("click", event => {
      if (event.target === backdrop) close(false);
    });
    backdrop.querySelector("#dgModalCancel").addEventListener("click", () => close(false));
    backdrop.querySelector("#dgModalConfirm").addEventListener("click", () => close(true));
    document.addEventListener("keydown", event => {
      if (backdrop.hidden) return;
      if (event.key === "Escape") {
        event.preventDefault();
        close(false);
      }
      if (event.key === "Tab") {
        const buttons = [...backdrop.querySelectorAll("button:not(:disabled)")];
        if (!buttons.length) return;
        if (event.shiftKey && document.activeElement === buttons[0]) {
          event.preventDefault(); buttons[buttons.length - 1].focus();
        } else if (!event.shiftKey && document.activeElement === buttons[buttons.length - 1]) {
          event.preventDefault(); buttons[0].focus();
        }
      }
    });
    return backdrop;
  }

  function close(result) {
    const backdrop = document.getElementById("dgSharedModal");
    if (!backdrop || backdrop.hidden) return;
    backdrop.classList.remove("is-open");
    backdrop.hidden = true;
    document.body.classList.remove("dg-modal-open");
    if (activeResolve) {
      const resolve = activeResolve;
      activeResolve = null;
      resolve(result);
    }
    previousFocus?.focus?.();
  }

  function confirm(options = {}) {
    if (activeResolve) close(false);
    const backdrop = ensureModal();
    previousFocus = document.activeElement;
    backdrop.querySelector("#dgModalTitle").textContent = options.title || "Please confirm";
    backdrop.querySelector("#dgModalMessage").textContent = options.message || "Would you like to continue?";
    backdrop.querySelector("#dgModalCancel").textContent = options.cancelText || "Cancel";
    backdrop.querySelector("#dgModalConfirm").textContent = options.confirmText || "Continue";
    const danger = options.tone === "danger";
    backdrop.querySelector(".dg-modal-icon").textContent = danger ? "!" : "i";
    backdrop.querySelector(".dg-modal-icon").style.background = danger ? "#fff1f0" : "#eef3ff";
    backdrop.querySelector(".dg-modal-icon").style.color = danger ? "#c43b32" : "#315bdc";
    backdrop.querySelector("#dgModalConfirm").style.background = danger ? "#c43b32" : "#315bdc";
    backdrop.querySelector("#dgModalConfirm").style.borderColor = danger ? "#c43b32" : "#315bdc";
    backdrop.hidden = false;
    document.body.classList.add("dg-modal-open");
    requestAnimationFrame(() => {
      backdrop.classList.add("is-open");
      backdrop.querySelector("#dgModalCancel").focus();
    });
    return new Promise(resolve => { activeResolve = resolve; });
  }

  window.DrillGREModal = Object.freeze({ confirm });
})();