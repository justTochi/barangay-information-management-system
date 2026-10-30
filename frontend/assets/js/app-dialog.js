/*
 * Shared application dialog service.
 * Keeps user-facing feedback out of native browser pop-ups.
 */
(function createAppDialog() {
  "use strict";

  if (window.AppDialog) {
    return;
  }

  const supportedTypes = ["success", "error", "warning", "info"];
  const pendingDialogs = [];
  let dialogElement = null;
  let activeDialog = null;

  function getText(value, fallback) {
    if (value === null || value === undefined) {
      return fallback;
    }

    return String(value);
  }

  function getDialogElement() {
    if (dialogElement) {
      return dialogElement;
    }

    if (!document.body) {
      return null;
    }

    dialogElement = document.createElement("dialog");
    dialogElement.id = "appDialog";
    dialogElement.className = "app-dialog";
    dialogElement.setAttribute("aria-labelledby", "appDialogTitle");
    dialogElement.setAttribute("aria-describedby", "appDialogMessage");

    const panel = document.createElement("div");
    panel.className = "app-dialog-panel";

    const title = document.createElement("h2");
    title.id = "appDialogTitle";

    const message = document.createElement("p");
    message.id = "appDialogMessage";
    message.className = "app-dialog-message";

    const inputWrap = document.createElement("div");
    inputWrap.className = "app-dialog-input-wrap";

    const inputLabel = document.createElement("label");
    inputLabel.className = "app-dialog-input-label";
    inputLabel.htmlFor = "appDialogInput";

    const input = document.createElement("textarea");
    input.id = "appDialogInput";
    input.className = "app-dialog-input";
    input.rows = 4;

    const inputMeta = document.createElement("div");
    inputMeta.className = "app-dialog-input-meta";

    const inputChips = document.createElement("div");
    inputChips.className = "app-dialog-input-chips";

    const inputCounter = document.createElement("span");
    inputCounter.className = "app-dialog-input-counter";

    const inputError = document.createElement("span");
    inputError.className = "app-dialog-input-error";
    inputError.setAttribute("role", "alert");

    inputMeta.append(inputCounter, inputError);
    inputWrap.append(inputLabel, input, inputChips, inputMeta);

    input.addEventListener("input", () => {
      inputCounter.textContent = `${input.value.length}/${input.maxLength || 300}`;
      inputError.textContent = "";
    });

    const actions = document.createElement("div");
    actions.className = "app-dialog-actions";

    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "secondary";
    cancelButton.dataset.dialogAction = "cancel";

    const confirmButton = document.createElement("button");
    confirmButton.type = "button";
    confirmButton.dataset.dialogAction = "confirm";

    const okButton = document.createElement("button");
    okButton.type = "button";
    okButton.dataset.dialogAction = "ok";

    actions.append(cancelButton, confirmButton, okButton);
    panel.append(title, message, inputWrap, actions);
    dialogElement.appendChild(panel);
    document.body.appendChild(dialogElement);

    dialogElement.addEventListener("click", (event) => {
      if (event.target === dialogElement) {
        closeActiveDialog(false);
      }
    });

    dialogElement.addEventListener("cancel", (event) => {
      event.preventDefault();
      closeActiveDialog(false);
    });

    dialogElement.addEventListener("close", completeActiveDialog);

    actions.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-dialog-action]");
      if (!button) {
        return;
      }

      if (button.dataset.dialogAction === "confirm") {
        if (activeDialog && activeDialog.kind === "input") {
          const value = input.value.trim();
          if (activeDialog.options.required === true && value === "") {
            inputError.textContent = "Please enter a message.";
            input.focus();
            return;
          }
          activeDialog.inputValue = input.value;
          confirmButton.disabled = true;
        }
        closeActiveDialog(true);
      } else if (button.dataset.dialogAction === "ok") {
        closeActiveDialog(true);
      } else {
        closeActiveDialog(false);
      }
    });

    return dialogElement;
  }

  function completeActiveDialog() {
    if (!activeDialog) {
      return;
    }

    const completedDialog = activeDialog;
    activeDialog = null;

    if (completedDialog.previousFocus && typeof completedDialog.previousFocus.focus === "function") {
      completedDialog.previousFocus.focus();
    }

    completedDialog.resolve(
      completedDialog.kind === "input"
        ? (completedDialog.result === true ? completedDialog.inputValue : null)
        : completedDialog.kind === "confirm"
          ? completedDialog.result === true
          : undefined,
    );

    showNextDialog();
  }

  function closeActiveDialog(result) {
    if (!activeDialog || !dialogElement) {
      return;
    }

    activeDialog.result = result;

    if (dialogElement.open && typeof dialogElement.close === "function") {
      dialogElement.close();
    } else {
      dialogElement.removeAttribute("open");
      completeActiveDialog();
    }
  }

  function showNextDialog() {
    if (activeDialog || pendingDialogs.length === 0) {
      return;
    }

    const nextDialog = getDialogElement();
    if (!nextDialog) {
      document.addEventListener("DOMContentLoaded", showNextDialog, { once: true });
      return;
    }

    activeDialog = pendingDialogs.shift();

    const type = supportedTypes.includes(activeDialog.options.type)
      ? activeDialog.options.type
      : "info";
    const title = nextDialog.querySelector("#appDialogTitle");
    const message = nextDialog.querySelector("#appDialogMessage");
    const cancelButton = nextDialog.querySelector('[data-dialog-action="cancel"]');
    const confirmButton = nextDialog.querySelector('[data-dialog-action="confirm"]');
    const okButton = nextDialog.querySelector('[data-dialog-action="ok"]');
    const inputWrap = nextDialog.querySelector(".app-dialog-input-wrap");
    const inputLabel = nextDialog.querySelector(".app-dialog-input-label");
    const input = nextDialog.querySelector(".app-dialog-input");
    const inputCounter = nextDialog.querySelector(".app-dialog-input-counter");
    const inputChips = nextDialog.querySelector(".app-dialog-input-chips");
    const inputError = nextDialog.querySelector(".app-dialog-input-error");

    nextDialog.dataset.type = type;
    nextDialog.classList.toggle("is-confirm", activeDialog.kind === "confirm" || activeDialog.kind === "input");
    nextDialog.classList.toggle("is-input", activeDialog.kind === "input");
    title.textContent = getText(activeDialog.options.title, activeDialog.kind === "confirm" ? "Confirm action" : "Notice");
    message.textContent = getText(activeDialog.options.message, "");
    inputWrap.hidden = activeDialog.kind !== "input";

    if (activeDialog.kind === "input") {
      const maxLength = Number(activeDialog.options.maxLength) > 0 ? Number(activeDialog.options.maxLength) : 300;
      inputLabel.textContent = getText(activeDialog.options.label, "Message");
      input.placeholder = getText(activeDialog.options.placeholder, "");
      input.maxLength = maxLength;
      input.value = "";
      inputError.textContent = "";
      inputCounter.textContent = `0/${maxLength}`;
      inputChips.replaceChildren();
      (Array.isArray(activeDialog.options.chips) ? activeDialog.options.chips : []).forEach((chipText) => {
        const chip = document.createElement("button");
        chip.type = "button";
        chip.className = "app-dialog-chip";
        chip.textContent = String(chipText);
        chip.addEventListener("click", () => {
          input.value = String(chipText).slice(0, maxLength);
          input.dispatchEvent(new Event("input"));
          input.focus();
        });
        inputChips.appendChild(chip);
      });
    }

    if (activeDialog.kind === "confirm" || activeDialog.kind === "input") {
      cancelButton.textContent = getText(activeDialog.options.cancelText, "Cancel");
      confirmButton.textContent = getText(activeDialog.options.confirmText, "Confirm");
      confirmButton.classList.toggle("danger", activeDialog.options.danger === true);
      cancelButton.hidden = false;
      confirmButton.hidden = false;
      cancelButton.disabled = false;
      confirmButton.disabled = false;
      okButton.hidden = true;
    } else {
      okButton.textContent = getText(activeDialog.options.okText, "OK");
      cancelButton.hidden = true;
      confirmButton.hidden = true;
      okButton.hidden = false;
    }

    nextDialog.showModal();

    const focusTarget = activeDialog.kind === "input"
      ? input
      : activeDialog.kind === "confirm"
        ? (activeDialog.options.focusCancel === true ? cancelButton : confirmButton)
        : okButton;
    if (typeof window.requestAnimationFrame === "function") {
      window.requestAnimationFrame(() => focusTarget.focus());
    } else {
      focusTarget.focus();
    }
  }

  function enqueue(kind, options) {
    return new Promise((resolve) => {
      pendingDialogs.push({
        kind,
        options: options || {},
        previousFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
        result: false,
        resolve,
      });
      showNextDialog();
    });
  }

  window.AppDialog = Object.freeze({
    alert(options) {
      return enqueue("alert", options);
    },

    confirm(options) {
      return enqueue("confirm", options);
    },

    input(options) {
      return enqueue("input", options);
    },
  });
})();
