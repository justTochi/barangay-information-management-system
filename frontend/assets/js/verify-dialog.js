(function () {
  "use strict";

  const DEFAULT_COOLDOWN_SECONDS = 0;
  let dialog = null;
  let activeRequest = null;
  let opener = null;
  let cooldownTimer = null;
  let cooldownDeadline = 0;
  let cooldownRemaining = 0;
  let verifyInFlight = false;
  let resendInFlight = false;
  let verifyController = null;
  let resendController = null;

  function abortActiveRequests() {
    if (verifyController) verifyController.abort();
    if (resendController) resendController.abort();
    verifyController = null;
    resendController = null;
  }

  function createElement(tagName, className, text) {
    const element = document.createElement(tagName);
    if (className) element.className = className;
    if (text !== undefined) element.textContent = text;
    return element;
  }

  function ensureDialog() {
    if (dialog) return;

    dialog = createElement("dialog", "message-dialog verify-dialog");
    dialog.setAttribute("role", "dialog");
    dialog.setAttribute("aria-modal", "true");
    dialog.setAttribute("aria-labelledby", "verify-dialog-title");
    dialog.setAttribute("aria-describedby", "verify-dialog-description");

    const header = createElement("div", "profile-dialog-header");
    const title = createElement("h2", "verify-dialog-title", "Verify your email");
    title.id = "verify-dialog-title";
    header.append(title);

    const description = createElement(
      "p",
      "verify-dialog-description",
      "We sent a 6-digit verification code to your email."
    );
    description.id = "verify-dialog-description";

    const form = createElement("form", "verify-dialog-form");
    const label = createElement("label", "verify-dialog-label", "Verification code");
    label.htmlFor = "verify-dialog-code";
    const input = createElement("input", "verify-dialog-code");
    input.id = "verify-dialog-code";
    input.name = "code";
    input.type = "text";
    input.inputMode = "numeric";
    input.autocomplete = "one-time-code";
    input.maxLength = 6;
    input.pattern = "[0-9]{6}";
    input.placeholder = "Enter 6-digit code";
    input.required = true;
    input.setAttribute("aria-label", "6-digit verification code");
    const verifyButton = createElement("button", "verify-dialog-verify", "Verify");
    verifyButton.type = "submit";

    const resendRow = createElement("div", "verify-dialog-resend-row");
    const cooldown = createElement("span", "verify-dialog-cooldown");
    cooldown.setAttribute("aria-live", "polite");
    const resendButton = createElement("button", "verify-dialog-resend", "Resend code");
    resendButton.type = "button";
    const message = createElement("p", "verify-dialog-message");
    message.setAttribute("aria-live", "polite");
    const divider = createElement("div", "verify-dialog-divider");
    const actions = createElement("div", "profile-dialog-actions");
    const cancelButton = createElement("button", "secondary verify-dialog-cancel", "Cancel");
    cancelButton.type = "button";
    actions.append(cancelButton, verifyButton);
    resendRow.append(cooldown, resendButton);
    form.append(label, input, message, resendRow, divider, actions);

    dialog.append(header, description, form);
    document.body.appendChild(dialog);

    input.addEventListener("input", () => {
      const digitsOnly = input.value.replace(/\D/g, "").slice(0, 6);
      if (input.value !== digitsOnly) input.value = digitsOnly;
      verifyButton.disabled = digitsOnly.length !== 6 || verifyInFlight;
    });

    input.addEventListener("paste", (event) => {
      event.preventDefault();
      const pasted = event.clipboardData.getData("text").replace(/\D/g, "").slice(0, 6);
      input.value = pasted;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });

    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      if (!activeRequest || verifyInFlight || input.value.length !== 6) return;

      verifyInFlight = true;
      verifyController = new AbortController();
      verifyButton.disabled = true;
      verifyButton.textContent = "Verifying...";
      setMessage("");

      try {
        const result = await activeRequest.onVerify(input.value, verifyController.signal);
        if (!activeRequest) return;
        if (result && result.ok) {
          activeRequest.value = true;
          activeRequest.settled = true;
          dialog.close();
          return;
        }

        if (result && result.resend_after_seconds !== undefined) {
          startCooldown(result.resend_after_seconds);
        }
        const messageText = result && result.message
          ? result.message
          : result && result.locked
            ? "Too many attempts. Please request a new code."
            : result && result.expired
              ? "This code has expired. Please request a new one."
              : "Verification failed.";
        setMessage(messageText, true);
      } catch (error) {
        if (error && error.name === "AbortError") return;
        console.error("Verification dialog error:", error);
        setMessage("Unable to connect to the server. Please try again.", true);
      } finally {
        verifyController = null;
        verifyInFlight = false;
        if (activeRequest) {
          verifyButton.textContent = "Verify";
          verifyButton.disabled = input.value.length !== 6;
        }
      }
    });

    resendButton.addEventListener("click", async () => {
      if (!activeRequest || resendInFlight || cooldownRemaining > 0) return;

      resendInFlight = true;
      resendController = new AbortController();
      resendButton.disabled = true;
      resendButton.textContent = "Sending...";
      setMessage("");

      try {
        const result = await activeRequest.onResend(resendController.signal);
        if (!activeRequest) return;
        startCooldown(result && result.cooldownSeconds !== undefined ? result.cooldownSeconds : DEFAULT_COOLDOWN_SECONDS);
        if (result && result.ok) {
          input.value = "";
          input.dispatchEvent(new Event("input", { bubbles: true }));
          setMessage(result.message || "A new code was sent.", false);
          input.focus();
        } else {
          setMessage((result && result.message) || "Unable to resend code.", true);
        }
      } catch (error) {
        if (error && error.name === "AbortError") return;
        console.error("Verification resend error:", error);
        setMessage("Unable to connect to the server. Please try again.", true);
        resendButton.disabled = false;
        resendButton.textContent = "Resend Code";
      } finally {
        resendController = null;
        resendInFlight = false;
        updateResendButton(resendButton);
      }
    });

    cancelButton.addEventListener("click", () => dialog.close());

    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
    });

    dialog.addEventListener("close", () => {
      const request = activeRequest;
      abortActiveRequests();
      stopCooldown();
      verifyInFlight = false;
      resendInFlight = false;
      activeRequest = null;
      if (request && !request.settled) {
        request.resolve(false);
      }
      else if (request) request.resolve(request.value === true);
      if (opener && typeof opener.focus === "function") opener.focus();
      opener = null;
    });
  }

  function setMessage(text, isError = true) {
    const message = dialog.querySelector(".verify-dialog-message");
    message.textContent = text || "";
    message.classList.toggle("is-error", Boolean(text) && isError);
    message.classList.toggle("is-success", Boolean(text) && !isError);
  }

  function normalizeSeconds(value) {
    const number = Number(value);
    if (!Number.isFinite(number)) return DEFAULT_COOLDOWN_SECONDS;
    return Math.max(0, Math.floor(number));
  }

  function updateResendButton(button) {
    if (!button) return;
    const cooldown = dialog.querySelector(".verify-dialog-cooldown");
    if (cooldownRemaining > 0) {
      button.disabled = true;
      button.textContent = "Resend code";
      cooldown.textContent = `You can request a new code in ${formatCooldown(cooldownRemaining)}.`;
    } else if (!resendInFlight) {
      button.disabled = false;
      button.textContent = "Resend code";
      cooldown.textContent = "";
    }
  }

  function formatCooldown(seconds) {
    const minutes = Math.floor(seconds / 60);
    const remainingSeconds = seconds % 60;
    return `${minutes}:${String(remainingSeconds).padStart(2, "0")}`;
  }

  function startCooldown(seconds) {
    const resendButton = dialog.querySelector(".verify-dialog-resend");
    stopCooldown();
    cooldownRemaining = normalizeSeconds(seconds);
    cooldownDeadline = performance.now() + cooldownRemaining * 1000;
    updateResendButton(resendButton);
    if (cooldownRemaining === 0) return;

    cooldownTimer = window.setInterval(() => {
      cooldownRemaining = Math.max(0, Math.ceil((cooldownDeadline - performance.now()) / 1000));
      updateResendButton(resendButton);
      if (cooldownRemaining === 0) stopCooldown();
    }, 250);
  }

  function stopCooldown() {
    if (cooldownTimer !== null) window.clearInterval(cooldownTimer);
    cooldownTimer = null;
    cooldownRemaining = 0;
    cooldownDeadline = 0;
  }

  window.VerifyEmailDialog = Object.freeze({
    open(options = {}) {
      ensureDialog();
      if (activeRequest) return Promise.resolve(false);

      const title = dialog.querySelector(".verify-dialog-title");
      const description = dialog.querySelector(".verify-dialog-description");
      const input = dialog.querySelector(".verify-dialog-code");
      const verifyButton = dialog.querySelector(".verify-dialog-verify");
      const resendButton = dialog.querySelector(".verify-dialog-resend");

      title.textContent = options.title || "Verify your email";
      description.textContent = options.message || "We sent a 6-digit verification code to your email.";
      input.value = "";
      verifyButton.disabled = true;
      verifyButton.textContent = "Verify";
      resendButton.textContent = "Resend code";
      setMessage("");
      opener = document.activeElement;

      return new Promise((resolve) => {
        activeRequest = {
          resolve,
          value: false,
          settled: false,
          onVerify: typeof options.onVerify === "function" ? options.onVerify : async () => ({ ok: false }),
          onResend: typeof options.onResend === "function" ? options.onResend : async () => ({ ok: false })
        };
        dialog.showModal();
        startCooldown(options.cooldownSeconds === undefined ? DEFAULT_COOLDOWN_SECONDS : options.cooldownSeconds);
        if (options.initialMessage) setMessage(options.initialMessage, options.initialMessageIsError !== false);
        window.setTimeout(() => input.focus(), 0);
      });
    }
  });
})();
