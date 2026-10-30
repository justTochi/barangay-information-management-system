(function () {
  "use strict";

  const endpoint = "../../backend/user/profile.php";
  const profileFields = ["first_name", "middle_name", "last_name", "suffix", "birth_date", "birth_place", "gender", "civil_status", "phone_number", "country", "province", "city_municipality", "barangay", "zip_code", "purok", "house_number"];
  const sections = {
    personal: { formId: "profilePersonalForm", fields: ["civil_status"], editId: "profilePersonalEditBtn", actionsId: "profilePersonalActions", cancelId: "profilePersonalCancelBtn", saveId: "profilePersonalSaveBtn" },
    contact: { formId: "profileContactForm", fields: ["phone_number"], editId: "profileContactEditBtn", actionsId: "profileContactActions", cancelId: "profileContactCancelBtn", saveId: "profileContactSaveBtn" },
    address: { formId: "profileAddressForm", fields: ["purok", "house_number"], editId: "profileAddressEditBtn", actionsId: "profileAddressActions", cancelId: "profileAddressCancelBtn", saveId: "profileAddressSaveBtn" }
  };
  const fieldErrorIds = {
    civil_status: "profileCivilStatusError",
    phone_number: "profilePhoneError",
    purok: "profilePurokError",
    house_number: "profileHouseNumberError"
  };
  const state = { profile: null, hasActiveRequest: false, activeSection: null, dirty: false, busy: false, editingLocked: false, editLockMessage: "" };
  const $ = (id) => document.getElementById(id);

  function message(title, text, type = "info") {
    return window.AppDialog.alert({ title, message: text, type, okText: "OK" });
  }

  function setText(id, value) {
    const element = $(id);
    if (element) element.textContent = value || "—";
  }

  function fullName(profile) {
    return profile.full_name || "Resident";
  }

  function normalizeValue(field, value) {
    const normalized = String(value ?? "").trim();
    return normalized;
  }

  function getForm(section) {
    return $(sections[section].formId);
  }

  function values(section) {
    const form = getForm(section);
    return sections[section].fields.reduce((result, field) => {
      const input = form.elements[field];
      result[field] = normalizeValue(field, input ? input.value : "");
      return result;
    }, {});
  }

  function equalValues(first, second) {
    return Object.keys(first).every((field) => normalizeValue(field, first[field]) === normalizeValue(field, second[field]));
  }

  function changed(section) {
    const form = getForm(section);
    return !equalValues(values(section), form._savedValues || {});
  }

  function setDirty(value) {
    state.dirty = value;
  }

  function applyLockState(data) {
    state.hasActiveRequest = data.has_active_request === true;
    state.editingLocked = data.editing_locked === true || state.hasActiveRequest;
    state.editLockMessage = data.editing_locked_message || "";
  }

  function updateNavbar(profile) {
    const name = fullName(profile);
    const initial = name.trim().charAt(0).toUpperCase() || "U";
    document.querySelectorAll(".user-info strong").forEach((element) => { element.textContent = name; });
    document.querySelectorAll(".user-profile").forEach((element) => { element.textContent = initial; });
  }

  function showError(id, text) {
    const element = $(id);
    if (element) element.textContent = text || "";
  }

  function clearErrors() {
    document.querySelectorAll(".profile-error").forEach((element) => { element.textContent = ""; });
  }

  function setSectionDisabled(section, disabled) {
    const form = getForm(section);
    sections[section].fields.forEach((field) => {
      const element = form.elements[field];
      if (!element) return;
      element.disabled = disabled;
      if (element.tagName === "INPUT") element.readOnly = disabled;
    });
    window.BimsRequiredIndicators?.update(form);
  }

  function updateSaveButtons() {
    Object.entries(sections).forEach(([section, config]) => {
      $(config.saveId).disabled = state.busy;
    });
  }

  async function request(payload, signal) {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      credentials: "same-origin",
      body: JSON.stringify(payload),
      signal
    });
    let data = {};
    try { data = await response.json(); } catch (error) { data = { message: "The server returned an invalid response." }; }
    if ((response.status === 401 && /please log in/i.test(data.message || "")) || response.status === 403) window.location.href = "login.html";
    return { response, data };
  }

  async function loadProfile() {
    try {
      const response = await fetch(endpoint, { credentials: "same-origin", headers: { Accept: "application/json" } });
      const data = await response.json();
      if (response.status === 401 || response.status === 403) { window.location.href = "login.html"; return; }
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load your profile.");
      state.profile = data.profile;
      applyLockState(data);
      render();
    } catch (error) {
      $("profileState").textContent = error.message || "Unable to load your profile.";
    }
  }

  function render() {
    const profile = state.profile;
    if (!profile) return;
    clearErrors();
    const name = fullName(profile);
    setText("profileFullName", name);
    setText("profileEmail", profile.email);
    $("profileEmailField").value = profile.email || "";
    $("profileEmailField").title = profile.email || "";
    $("changeEmailBtn").hidden = true;
    setText("profileResidentType", profile.resident_type);
    setText("profileResidingSince", profile.residing_since);
    setText("profileLength", profile.length_of_residency);
    setText("profileAccountStatus", profile.account_status);
    setText("profileMemberSince", profile.member_since);
    $("profileAvatar").textContent = name.trim().charAt(0).toUpperCase() || "U";
    updateNavbar(profile);

    const personalForm = getForm("personal");
    profileFields.forEach((field) => {
      const input = document.querySelector(`[name="${field}"]`);
      if (!input) return;
      const addressParts = profile.address_parts || {};
      const source = ["country", "province", "city_municipality", "barangay", "zip_code", "purok", "house_number"].includes(field)
        ? addressParts[field]
        : profile[field];
      input.value = source || "";
    });

    const civilStatusSelect = personalForm.elements.civil_status;
    if (civilStatusSelect) {
      const storedCivilStatus = String(profile.civil_status || "").trim().toLowerCase();
      const matchingOption = Array.from(civilStatusSelect.options).find((option) => storedCivilStatus !== "" && option.value.trim().toLowerCase() === storedCivilStatus);
      if (matchingOption) civilStatusSelect.value = matchingOption.value;
      else civilStatusSelect.selectedIndex = 0;
    }

    const legacyAddress = $("profileLegacyAddress");
    const addressFields = $("profileAddressFields");
    legacyAddress.hidden = !profile.address_is_legacy;
    legacyAddress.querySelector("span").textContent = profile.address_is_legacy ? (profile.address || "—") : "";
    addressFields.hidden = Boolean(profile.address_is_legacy);
    Object.keys(sections).forEach((section) => {
      const form = getForm(section);
      form._savedValues = values(section);
      form.classList.remove("is-editing");
      setSectionDisabled(section, true);
      $(sections[section].editId).hidden = false;
      $(sections[section].editId).disabled = state.editingLocked || (section === "address" && profile.address_is_legacy);
      $(sections[section].actionsId).hidden = true;
    });
    state.activeSection = null;
    const editNotice = $("profileEditNotice");
    if (editNotice) {
      editNotice.hidden = !state.editingLocked;
      editNotice.textContent = state.editingLocked ? (state.editLockMessage || "You cannot edit your information while you have a pending or In Process document request.") : "";
    }
    updateSaveButtons();
    $("profileState").hidden = true;
    $("profileContent").hidden = false;
    setDirty(false);
  }

  function validateProfile(section, data) {
    clearErrors();
    let valid = true;
    const showFieldError = (field, error) => {
      showError(fieldErrorIds[field], error);
      valid = false;
    };

    if (section === "personal" && !String(data.civil_status || "").trim()) {
      showFieldError("civil_status", "Please select a civil status.");
    }

    const phone = String(data.phone_number || "").trim();
    if (section === "contact" && !phone) {
      showFieldError("phone_number", "Please provide your phone number.");
    } else if (section === "contact" && !/^09[0-9]{9}$/.test(phone)) {
      showFieldError("phone_number", "Please provide a valid 11-digit Philippine mobile number starting with 09.");
    }

    sections.address.fields.forEach((field) => {
      if (!Object.prototype.hasOwnProperty.call(data, field)) return;
      const value = String(data[field] || "").trim();
      const label = field === "purok" ? "Purok" : "House number";
      if (!value) {
        showFieldError(field, `Please provide ${label}.`);
      } else if (value.length > 100) {
        showFieldError(field, `${label} is too long.`);
      } else if (value.includes(",")) {
        showFieldError(field, `${label} cannot contain a comma.`);
      }
    });

    return valid;
  }

  function setEdit(section, editing) {
    const form = getForm(section);
    form.classList.toggle("is-editing", editing);
    setSectionDisabled(section, !editing);
    $(sections[section].editId).hidden = editing;
    $(sections[section].editId).disabled = !editing && (state.editingLocked || (section === "address" && state.profile.address_is_legacy));
    $(sections[section].actionsId).hidden = !editing;
    if (section === "contact") $("changeEmailBtn").hidden = !editing;
    state.activeSection = editing ? section : null;
    if (!editing) clearErrors();
    updateSaveButtons();
  }

  function formDialog(title, fieldsToShow) {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "profile-form-dialog";
      dialog.setAttribute("aria-labelledby", "profileFormDialogTitle");
      const panel = document.createElement("div");
      panel.className = "profile-form-dialog-panel";
      const header = document.createElement("div");
      header.className = "profile-dialog-header";
      const heading = document.createElement("h2");
      heading.id = "profileFormDialogTitle";
      heading.textContent = title;
      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "profile-dialog-close";
      closeButton.setAttribute("aria-label", "Close dialog");
      closeButton.textContent = "×";
      header.append(heading, closeButton);
      const form = document.createElement("form");
      fieldsToShow.forEach((item) => {
        const label = document.createElement("label");
        label.className = "profile-field";
        label.append(document.createTextNode(item.label));
        const input = document.createElement("input");
        input.type = item.type || "text";
        input.name = item.name;
        input.required = true;
        input.autocomplete = item.autocomplete || "off";
        if (item.type === "password") {
          const fieldWrap = document.createElement("span");
          fieldWrap.className = "profile-password-input";
          const toggle = document.createElement("button");
          toggle.type = "button";
          toggle.className = "profile-password-toggle";
          toggle.textContent = "Show";
          toggle.addEventListener("click", () => {
            const visible = input.type === "text";
            input.type = visible ? "password" : "text";
            toggle.textContent = visible ? "Show" : "Hide";
          });
          fieldWrap.append(input, toggle);
          label.append(fieldWrap);
        } else {
          label.append(input);
        }
        form.append(label);
      });
      const actions = document.createElement("div");
      actions.className = "profile-dialog-actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "profile-cancel-btn";
      cancel.textContent = "Cancel";
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.className = "profile-save-btn";
      submit.textContent = "Continue";
      actions.append(cancel, submit);
      form.append(actions);
      panel.append(header, form);
      dialog.append(panel);
      document.body.append(dialog);
      const finish = (result) => { dialog.close(); dialog.remove(); resolve(result); };
      closeButton.addEventListener("click", () => finish(null));
      cancel.addEventListener("click", () => finish(null));
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); finish(null); });
      form.addEventListener("submit", (event) => {
        event.preventDefault();
        if (!form.reportValidity()) return;
        finish(Object.fromEntries(new FormData(form).entries()));
      });
      dialog.showModal();
      dialog.querySelector("input").focus();
    });
  }

  async function saveProfile(section) {
    if (state.busy) return;
    const data = values(section);
    if (!changed(section)) {
      await message("No changes were made", "No changes were made to your profile.");
      updateSaveButtons();
      return;
    }
    if (!validateProfile(section, data)) return;
    state.busy = true;
    updateSaveButtons();
    const result = await request({ action: "update_profile", section, ...data });
    state.busy = false;
    if (result.data.code === "no_changes") {
      if (result.data.profile) {
        state.profile = result.data.profile;
        applyLockState(result.data);
        render();
      }
      await message("No changes were made", "No changes were made to your profile.");
      return;
    }
    if (result.response.status === 409 && result.data.code === "edit_locked") {
      updateSaveButtons();
      await message("Editing locked", result.data.message || "You cannot edit your information while you have a pending or In Process document request.", "warning");
      await loadProfile();
      return;
    }
    if (!result.response.ok || !result.data.success) {
      updateSaveButtons();
      if (result.data.field && fieldErrorIds[result.data.field]) {
        showError(fieldErrorIds[result.data.field], result.data.message || "Please check this field.");
      }
      await message("Unable to save", result.data.message || "Your changes could not be saved.", result.response.status === 429 ? "warning" : "error");
      return;
    }
    state.profile = result.data.profile;
    applyLockState(result.data);
    render();
    await message("Changes saved", result.data.message || "Your profile was updated.", "success");
  }

  async function openEmailChangeVerification(cooldownSeconds) {
    if (!window.VerifyEmailDialog) {
      await message("Verification unavailable", "Please reload the page and try again.", "error");
      return false;
    }
    const verified = await window.VerifyEmailDialog.open({
      title: "Verify your email",
      message: "Enter the 6-digit verification code sent to your new email address.",
      cooldownSeconds: Number(cooldownSeconds) || 0,
      onResend: async (signal) => {
        const resend = await request({ action: "resend_email_change" }, signal);
        return { ok: resend.response.ok && resend.data.success, message: resend.data.message, cooldownSeconds: Number(resend.data.resend_after_seconds) || 0 };
      },
      onVerify: async (code, signal) => {
        const check = await request({ action: "verify_email_change", code }, signal);
        return { ok: check.response.ok && check.data.success, message: check.data.message, attemptsLeft: check.data.attempts_left, resend_after_seconds: Number(check.data.resend_after_seconds) || 0, locked: check.data.attempts_left === 0 };
      }
    });
    if (verified) {
      await loadProfile();
      await message("Email changed", "Your email was changed successfully.", "success");
    }
    return verified;
  }

  async function changeEmail() {
    try {
      const status = await request({ action: "email_change_status" });
      if (status.response.ok && status.data.success && status.data.active) {
        await openEmailChangeVerification(status.data.resend_after_seconds);
        return;
      }
    } catch (error) {
      if (error.name !== "AbortError") console.error("Email-change verification status error:", error);
    }

    const valuesFromDialog = await formDialog("Change email", [
      { name: "new_email", label: "New email", type: "email", autocomplete: "email" },
      { name: "current_password", label: "Current password", type: "password", autocomplete: "current-password" }
    ]);
    if (!valuesFromDialog) return;
    const result = await request({ action: "request_email_change", ...valuesFromDialog });
    if (!result.response.ok || !result.data.success) {
      await message("Unable to send code", result.data.message || "The email change could not be started.", result.response.status === 429 ? "warning" : "error");
      return;
    }
    await openEmailChangeVerification(result.data.resend_after_seconds);
  }

  function openChangePasswordDialog() {
    return new Promise((resolve) => {
      const dialog = document.createElement("dialog");
      dialog.className = "profile-form-dialog";
      dialog.setAttribute("aria-labelledby", "changePasswordDialogTitle");
      const panel = document.createElement("div");
      panel.className = "profile-form-dialog-panel";
      const header = document.createElement("div");
      header.className = "profile-dialog-header";
      const heading = document.createElement("h2");
      heading.id = "changePasswordDialogTitle";
      heading.textContent = "Change password";
      const closeButton = document.createElement("button");
      closeButton.type = "button";
      closeButton.className = "profile-dialog-close";
      closeButton.setAttribute("aria-label", "Close dialog");
      closeButton.textContent = "×";
      header.append(heading, closeButton);
      const form = document.createElement("form");
      const inputs = {};
      const errors = {};
      [
        { name: "current_password", label: "Current password", autocomplete: "current-password" },
        { name: "new_password", label: "New password", autocomplete: "new-password" },
        { name: "confirm_password", label: "Confirm new password", autocomplete: "new-password" }
      ].forEach((item) => {
        const label = document.createElement("label");
        label.className = "profile-field";
        label.append(document.createTextNode(item.label));
        const input = document.createElement("input");
        input.type = "password";
        input.name = item.name;
        input.required = true;
        input.autocomplete = item.autocomplete;
        const wrap = document.createElement("span");
        wrap.className = "profile-password-input";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.className = "profile-password-toggle";
        toggle.textContent = "Show";
        toggle.addEventListener("click", () => {
          const visible = input.type === "text";
          input.type = visible ? "password" : "text";
          toggle.textContent = visible ? "Show" : "Hide";
        });
        wrap.append(input, toggle);
        const error = document.createElement("span");
        error.className = "profile-error";
        error.setAttribute("aria-live", "polite");
        label.append(wrap, error);
        form.append(label);
        inputs[item.name] = input;
        errors[item.name] = error;
      });
      const actions = document.createElement("div");
      actions.className = "profile-dialog-actions";
      const cancel = document.createElement("button");
      cancel.type = "button";
      cancel.className = "profile-cancel-btn";
      cancel.textContent = "Cancel";
      const submit = document.createElement("button");
      submit.type = "submit";
      submit.className = "profile-save-btn";
      submit.textContent = "Change password";
      actions.append(cancel, submit);
      form.append(actions);
      panel.append(header, form);
      dialog.append(panel);
      document.body.append(dialog);
      const close = (result) => { dialog.close(); dialog.remove(); resolve(result); };
      const showFieldError = (field, text) => { errors[field].textContent = text; inputs[field].focus(); };
      closeButton.addEventListener("click", () => close(false));
      cancel.addEventListener("click", () => close(false));
      dialog.addEventListener("cancel", (event) => { event.preventDefault(); close(false); });
      form.addEventListener("input", () => Object.values(errors).forEach((error) => { error.textContent = ""; }));
      form.addEventListener("submit", async (event) => {
        event.preventDefault();
        Object.values(errors).forEach((error) => { error.textContent = ""; });
        const passwordValues = Object.fromEntries(new FormData(form).entries());
        const passwordRule = window.BimsPasswordRules.validate(passwordValues.new_password);
        if (!passwordRule.valid) return showFieldError("new_password", passwordRule.message);
        if (passwordValues.new_password !== passwordValues.confirm_password) return showFieldError("confirm_password", "Passwords do not match.");
        if (passwordValues.current_password === passwordValues.new_password) {
          await message("No changes were made.", "Your new password is the same as your current password.");
          return;
        }
        submit.disabled = true;
        try {
          const result = await request({ action: "change_password", ...passwordValues });
          if (result.data.code === "same_password") {
            await message("No changes were made.", "Your new password is the same as your current password.");
            return;
          }
          if (!result.response.ok || !result.data.success) {
            const errorText = result.data.message || "Unable to change the password. Please try again.";
            const field = /current password/i.test(errorText) ? "current_password" : /passwords do not match/i.test(errorText) ? "confirm_password" : "new_password";
            showFieldError(field, errorText);
            return;
          }
          close(true);
        } catch (error) {
          if (error.name !== "AbortError") showFieldError("current_password", "Unable to connect to the server. Please try again.");
        } finally {
          submit.disabled = false;
        }
      });
      dialog.showModal();
      inputs.current_password.focus();
    });
  }

  async function changePassword() {
    if (await openChangePasswordDialog()) {
      await message("Password changed successfully", "Your password has been changed successfully.", "success");
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    Object.entries(sections).forEach(([section, config]) => {
      const form = getForm(section);
      form.addEventListener("input", () => {
        if (state.activeSection === section) setDirty(changed(section));
        updateSaveButtons();
      });
      form.addEventListener("submit", (event) => { event.preventDefault(); saveProfile(section); });
      $(config.editId).addEventListener("click", async () => {
        if (state.editingLocked) {
          await message("Editing locked", state.editLockMessage || "You cannot edit your information while you have a pending or In Process document request.", "warning");
          return;
        }
        if (section === "address" && state.profile.address_is_legacy) return;
        if (state.activeSection && state.activeSection !== section) {
          if (state.dirty) {
            const discard = await window.AppDialog.confirm({ title: "Discard changes?", message: "You have unsaved changes in another section. Discard them and edit this section?", type: "warning", cancelText: "Keep editing", confirmText: "Discard changes" });
            if (!discard) return;
          }
          const activeForm = getForm(state.activeSection);
          Object.entries(activeForm._savedValues || {}).forEach(([field, value]) => { activeForm.elements[field].value = value; });
          setEdit(state.activeSection, false);
        }
        form._savedValues = values(section);
        setEdit(section, true);
        setDirty(false);
        const firstEditableField = form.elements[config.fields[0]];
        if (firstEditableField && !firstEditableField.disabled && !firstEditableField.readOnly) firstEditableField.focus();
      });
      $(config.cancelId).addEventListener("click", () => {
        Object.entries(form._savedValues || {}).forEach(([field, value]) => { form.elements[field].value = value; });
        setEdit(section, false);
        setDirty(false);
      });
    });
    $("changeEmailBtn").addEventListener("click", changeEmail);
    $("changePasswordBtn").addEventListener("click", changePassword);
    window.addEventListener("beforeunload", (event) => { if (state.dirty) { event.preventDefault(); event.returnValue = ""; } });
    let navigationWarningOpen = false;
    document.querySelectorAll(".sidebar a[href], .profile-nav-link[href]").forEach((link) => {
      link.addEventListener("click", async (event) => {
        if (!state.dirty || navigationWarningOpen) return;
        const target = new URL(link.href, window.location.href);
        if (target.origin !== window.location.origin || target.pathname === window.location.pathname) return;
        event.preventDefault();
        navigationWarningOpen = true;
        const leave = await window.AppDialog.confirm({ title: "Leave without saving?", message: "You have unsaved profile changes. Leave this page and discard them?", type: "warning", cancelText: "Stay", confirmText: "Leave" });
        navigationWarningOpen = false;
        if (leave) window.location.href = target.href;
      });
    });
    loadProfile();
  });
})();
