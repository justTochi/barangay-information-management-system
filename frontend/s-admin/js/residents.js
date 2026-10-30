(function () {
  "use strict";

  const listEndpoint = "../../backend/superadmin/residents.php";
  const manageEndpoint = "../../backend/superadmin/manage-resident.php";
  const documentEndpoint = "../../backend/superadmin/resident-document.php";
  const editableFields = ["first_name", "middle_name", "last_name", "suffix", "birth_date", "gender", "civil_status", "phone_number", "purok", "house_number", "address", "residing_since", "email", "resident_type"];
  const identityFields = ["first_name", "middle_name", "last_name", "suffix", "birth_date", "residing_since"];
  const labels = {
    first_name: "First name", middle_name: "Middle name", last_name: "Last name", suffix: "Suffix",
    birth_date: "Birth date", gender: "Gender", civil_status: "Civil status", phone_number: "Phone number",
    purok: "Purok", house_number: "House number", address: "Address details", residing_since: "Residing since",
    email: "Email", resident_type: "Resident type"
  };
  const fieldIds = {
    first_name: "residentFirstName", middle_name: "residentMiddleName", last_name: "residentLastName", suffix: "residentSuffix",
    birth_date: "residentBirthDate", gender: "residentGender", civil_status: "residentCivilStatus", phone_number: "residentPhone",
    purok: "residentPurok", house_number: "residentHouseNumber", address: "residentAddress", residing_since: "residentResidingSince",
    email: "residentEmail", resident_type: "residentTypeField"
  };
  const elements = {
    filters: document.getElementById("residentFilters"), search: document.getElementById("residentSearch"), type: document.getElementById("residentType"),
    clear: document.getElementById("clearResidentFilters"), status: document.getElementById("residentStatus"), total: document.getElementById("residentTotal"),
    table: document.getElementById("residentsTableBody"), previous: document.getElementById("previousResidents"), next: document.getElementById("nextResidents"),
    page: document.getElementById("residentPageSummary"), dialog: document.getElementById("residentDetailsDialog"), dialogName: document.getElementById("residentDialogName"),
    close: document.getElementById("closeResidentDetails"), footerClose: document.getElementById("closeResidentDetailsFooter"), edit: document.getElementById("editResidentDetails"),
    cancel: document.getElementById("cancelResidentDetails"), form: document.getElementById("residentDetailsForm"),
    save: document.getElementById("saveResidentDetails"), error: document.getElementById("residentFormError"), notice: document.getElementById("residentEditNotice"),
    documents: document.getElementById("residentDocuments"), accountStatus: document.getElementById("residentAccountStatus"), addressContext: document.getElementById("residentAddressContext")
  };
  const state = { page: 1, totalPages: 1, selected: null, busy: false, editing: false, thumbnailLoad: 0, thumbnails: new Map(), previewOpen: false };
  let searchTimer = null;

  function showMessage(title, message, type) {
    return window.AppDialog && typeof window.AppDialog.alert === "function"
      ? window.AppDialog.alert({ title, message, type }) : Promise.resolve();
  }

  function text(value, fallback) {
    return value === null || value === undefined || value === "" ? (fallback || "—") : String(value);
  }

  function setStatus(message, isError) {
    elements.status.textContent = message || "";
    elements.status.classList.toggle("error", Boolean(isError));
  }

  function createCell(value, className) {
    const cell = document.createElement("td");
    if (className) cell.className = className;
    cell.textContent = text(value);
    return cell;
  }

  function renderResidents(residents, message) {
    elements.table.replaceChildren();
    if (message || !residents.length) {
      const row = document.createElement("tr");
      const cell = createCell(message || "No residents found.");
      cell.colSpan = 8;
      cell.className = "resident-empty-cell";
      row.appendChild(cell);
      elements.table.appendChild(row);
      return;
    }
    residents.forEach((resident) => {
      const row = document.createElement("tr");
      const accountCell = document.createElement("td");
      const badge = document.createElement("span");
      const accountStatus = resident.account_status || "No account";
      badge.className = "status " + (accountStatus === "No account" ? "no-account" : accountStatus);
      badge.textContent = accountStatus;
      accountCell.appendChild(badge);
      const actionCell = document.createElement("td");
      const manage = document.createElement("button");
      manage.type = "button";
      manage.className = "resident-view-button";
      manage.textContent = "Manage";
      manage.addEventListener("click", () => openResident(resident.resident_id));
      actionCell.appendChild(manage);
      row.append(createCell(resident.resident_id), createCell(resident.full_name, "resident-name"), createCell(resident.age === null ? "N/A" : `${resident.age} years`), createCell(resident.gender), createCell(resident.phone_number), createCell(resident.resident_type), accountCell, actionCell);
      elements.table.appendChild(row);
    });
  }

  function resetDialog() {
    if (elements.dialog.open) elements.dialog.close();
    state.selected = null;
    state.busy = false;
    state.previewOpen = false;
    clearThumbnails();
    elements.form.reset();
    elements.error.textContent = "";
    elements.notice.textContent = "";
    elements.addressContext.textContent = "";
    elements.accountStatus.textContent = "No account";
    clearFieldErrors();
    setViewMode();
  }

  async function loadResidents() {
    resetDialog();
    renderResidents([], "Loading residents...");
    setStatus("Loading residents...");
    const params = new URLSearchParams({ page: String(state.page), per_page: "10", search: elements.search.value.trim(), resident_type: elements.type.value });
    try {
      const response = await fetch(`${listEndpoint}?${params.toString()}`, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load residents.");
      state.page = data.page || 1;
      state.totalPages = data.total_pages || 1;
      elements.total.textContent = `${data.total || 0} ${(data.total || 0) === 1 ? "resident" : "residents"}`;
      elements.page.textContent = data.total ? `Page ${state.page} of ${state.totalPages}` : "No residents found.";
      elements.previous.disabled = state.page <= 1 || !data.total;
      elements.next.disabled = state.page >= state.totalPages || !data.total;
      renderResidents(Array.isArray(data.residents) ? data.residents : []);
      setStatus("");
    } catch (error) {
      renderResidents([], "Unable to load residents.");
      elements.total.textContent = "Unable to load total";
      elements.page.textContent = "Page unavailable";
      elements.previous.disabled = true;
      elements.next.disabled = true;
      setStatus(error.message || "Unable to load residents.", true);
    }
  }

  function fieldElement(field) { return document.getElementById(fieldIds[field]); }

  function clearFieldErrors() {
    elements.form.querySelectorAll(".resident-field-error").forEach((error) => error.remove());
    editableFields.forEach((field) => fieldElement(field).removeAttribute("aria-invalid"));
  }

  function showFieldError(field, message) {
    const input = fieldElement(field);
    if (!input) return;
    const label = input.closest("label");
    const error = document.createElement("span");
    error.className = "resident-field-error";
    error.textContent = message;
    input.setAttribute("aria-invalid", "true");
    label.appendChild(error);
  }

  function setFormState(disabled, disableDialogActions) {
    editableFields.forEach((field) => { fieldElement(field).disabled = disabled; });
    elements.save.disabled = disabled;
    elements.cancel.disabled = !state.selected || Boolean(disableDialogActions);
    elements.close.disabled = !state.selected || Boolean(disableDialogActions);
    elements.footerClose.disabled = !state.selected || Boolean(disableDialogActions);
  }

  function setViewMode() {
    state.editing = false;
    setFormState(true);
    elements.save.hidden = true;
    elements.cancel.hidden = true;
    elements.edit.hidden = false;
    elements.edit.disabled = !state.selected || Boolean(state.selected.resident.editing_locked);
    elements.footerClose.hidden = false;
    clearFieldErrors();
  }

  function enterEditMode() {
    if (state.busy || !state.selected || state.selected.resident.editing_locked) return;
    state.editing = true;
    setFormState(false);
    const resident = state.selected.resident;
    if (resident.address_is_legacy) {
      ["purok", "house_number", "address"].forEach((field) => { fieldElement(field).disabled = true; });
    }
    if (resident.appointment_identity_locked) {
      identityFields.forEach((field) => { fieldElement(field).disabled = true; });
    }
    elements.save.hidden = false;
    elements.cancel.hidden = false;
    elements.edit.hidden = true;
    const firstField = editableFields.map(fieldElement).find((input) => !input.disabled);
    if (firstField) firstField.focus({ preventScroll: true });
  }

  function isDirty() {
    if (!state.selected) return false;
    const values = formValues();
    return editableFields.some((field) => values[field] !== (state.selected.values[field] || ""));
  }

  function restoreResidentValues() {
    editableFields.forEach((field) => { fieldElement(field).value = state.selected.values[field] || ""; });
    ["gender", "civil_status"].forEach((field) => {
      if (!state.selected.values[field]) fieldElement(field).selectedIndex = 0;
    });
  }

  async function cancelEditing() {
    if (state.busy || !state.selected || !state.editing) return;
    if (isDirty()) {
      const discard = await window.AppDialog.confirm({ title: "Discard changes?", message: "You have unsaved changes to this resident record.", type: "warning", cancelText: "Keep editing", confirmText: "Discard changes" });
      if (!discard) return;
    }
    restoreResidentValues();
    setViewMode();
  }

  function applyResident(resident) {
    const address = resident.address_parts;
    if (window.BimsResidentFormOptions && typeof window.BimsResidentFormOptions.populateGenderSelect === "function") {
      window.BimsResidentFormOptions.populateGenderSelect(fieldElement("gender"));
    }
    const genderOption = Array.from(fieldElement("gender").options).find((option) => option.value.toLowerCase() === String(resident.gender || "").toLowerCase());
    const civilStatusOption = Array.from(fieldElement("civil_status").options).find((option) => option.value.toLowerCase() === String(resident.civil_status || "").toLowerCase());
    const values = {
      first_name: resident.first_name, middle_name: resident.middle_name, last_name: resident.last_name, suffix: resident.suffix,
      birth_date: resident.birth_date, gender: genderOption ? genderOption.value : "", civil_status: civilStatusOption ? civilStatusOption.value : "", phone_number: resident.phone_number,
      purok: address ? address.purok : "", house_number: address ? address.house_number : "", address: address ? address._legacy_address_segment : "",
      residing_since: resident.residing_since, email: resident.email, resident_type: resident.resident_type
    };
    Object.keys(values).forEach((field) => { fieldElement(field).value = values[field] || ""; });
    if (!genderOption) fieldElement("gender").selectedIndex = 0;
    if (!civilStatusOption) fieldElement("civil_status").selectedIndex = 0;
    document.getElementById("residentBirthPlace").value = resident.birth_place || "";
    document.getElementById("residentId").value = String(resident.resident_id);
    document.getElementById("residentVersion").value = resident.version;
    elements.dialogName.textContent = resident.full_name || "Resident information";
    elements.accountStatus.textContent = resident.account_status || "No account";
    elements.addressContext.textContent = address
      ? [address.barangay, address.city_municipality, address.province, address.region, address.zip_code, address.country].filter(Boolean).join(", ")
      : `Current address: ${resident.address || "Unavailable"}`;
    state.selected = { resident, values };
    // The dialog opens read-only; narrower server-reported locks are re-applied when Edit is clicked.
    setViewMode();
    if (resident.address_is_legacy) {
      elements.notice.textContent = "The current address format is read-only online. Other fields may still be updated.";
    }
    if (resident.appointment_identity_locked) {
      elements.notice.textContent = "Name, suffix, birth date, and residing since are locked while this resident has an awaiting-proof or pending admin appointment.";
    }
    if (resident.editing_locked) {
      elements.notice.textContent = resident.editing_locked_message;
    }
    loadThumbnails(resident);
  }

  async function openResident(residentId) {
    resetDialog();
    elements.dialogName.textContent = "Loading resident information...";
    elements.dialog.showModal();
    elements.form.scrollTop = 0;
    try {
      const response = await fetch(`${manageEndpoint}?resident_id=${encodeURIComponent(residentId)}`, { credentials: "same-origin", cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load resident information.");
      applyResident(data.resident);
      elements.form.scrollTop = 0;
      elements.close.focus({ preventScroll: true });
    } catch (error) {
      elements.dialogName.textContent = "Resident information unavailable";
      elements.notice.textContent = error.message || "Unable to load resident information.";
      setViewMode();
    }
  }

  function clearThumbnails() {
    state.thumbnailLoad += 1;
    state.thumbnails.forEach((resource) => {
      if (resource.controller) resource.controller.abort();
      if (resource.objectUrl) URL.revokeObjectURL(resource.objectUrl);
    });
    state.thumbnails.clear();
    elements.documents.replaceChildren();
  }

  function addPlaceholder(box, message) {
    const placeholder = document.createElement("div");
    placeholder.className = "proof-placeholder";
    placeholder.textContent = message;
    box.appendChild(placeholder);
  }

  function documentUrl(residentId, type) {
    return `${documentEndpoint}?resident_id=${encodeURIComponent(residentId)}&document=${encodeURIComponent(type)}`;
  }

  async function documentErrorMessage(response, fallback) {
    try {
      const data = await response.json();
      return data && data.message ? String(data.message) : fallback;
    } catch (error) {
      return fallback;
    }
  }

  async function loadThumbnail(resident, type, title, hasDocument, loadId) {
    const box = document.createElement("div");
    box.className = "proof-box";
    const label = document.createElement("span");
    label.textContent = title;
    box.appendChild(label);
    elements.documents.appendChild(box);
    if (!hasDocument) {
      addPlaceholder(box, type === "id" ? "No valid ID on file." : "No proof of residency on file.");
      return;
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "proof-image";
    button.disabled = true;
    button.setAttribute("aria-label", `${title} preview is loading`);
    const loading = document.createElement("span");
    loading.textContent = "Loading preview...";
    button.appendChild(loading);
    box.appendChild(button);
    const resource = { controller: new AbortController(), objectUrl: "" };
    state.thumbnails.set(type, resource);
    try {
      const response = await fetch(documentUrl(resident.resident_id, type), { credentials: "same-origin", cache: "no-store", signal: resource.controller.signal });
      if (!response.ok) throw new Error(await documentErrorMessage(response, "Preview not available"));
      const contentType = (response.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
      if (!contentType.startsWith("image/")) throw new Error("Preview not available");
      resource.objectUrl = URL.createObjectURL(await response.blob());
      if (loadId !== state.thumbnailLoad || !elements.dialog.open) return;
      const image = document.createElement("img");
      image.src = resource.objectUrl;
      image.alt = `${title} thumbnail`;
      button.replaceChildren(image);
      button.disabled = false;
      button.setAttribute("aria-label", `Open ${title}`);
      button.addEventListener("click", () => openDocument(resident, type, title));
    } catch (error) {
      if (error.name === "AbortError" || loadId !== state.thumbnailLoad) return;
      button.remove();
      addPlaceholder(box, "Preview not available");
    }
  }

  function loadThumbnails(resident) {
    clearThumbnails();
    const loadId = state.thumbnailLoad;
    loadThumbnail(resident, "id", "Valid ID", resident.has_id_document, loadId);
    loadThumbnail(resident, "proof", "Proof of residency", resident.has_proof_document, loadId);
  }

  async function openDocument(resident, type, title) {
    if (!window.DocumentPreviewViewer || typeof window.DocumentPreviewViewer.openSource !== "function") return;
    state.previewOpen = true;
    const opened = await window.DocumentPreviewViewer.openSource({
      sourceUrl: documentUrl(resident.resident_id, type), title: `${title} — ${resident.full_name || "Resident"}`, mount: elements.dialog,
      onClose() { state.previewOpen = false; }, onError() {}
    });
    if (!opened) state.previewOpen = false;
  }

  function formValues() {
    const values = {};
    editableFields.forEach((field) => { values[field] = fieldElement(field).value.trim(); });
    return values;
  }

  function validateClient(values) {
    clearFieldErrors();
    let valid = true;
    const required = ["first_name", "last_name", "birth_date", "gender", "civil_status", "phone_number", "purok", "house_number", "residing_since", "email", "resident_type"];
    required.forEach((field) => {
      if (!values[field]) { showFieldError(field, "This field is required."); valid = false; }
    });
    if (values.phone_number && !/^09\d{9}$/.test(values.phone_number)) { showFieldError("phone_number", "Use an 11-digit Philippine mobile number starting with 09."); valid = false; }
    if (values.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email)) { showFieldError("email", "Please provide a valid email address."); valid = false; }
    const today = new Date().toISOString().slice(0, 10);
    ["birth_date", "residing_since"].forEach((field) => {
      if (values[field] && values[field] > today) { showFieldError(field, "This date cannot be in the future."); valid = false; }
    });
    if (values.birth_date && values.residing_since && values.residing_since < values.birth_date) { showFieldError("residing_since", "Residing since cannot be before the birth date."); valid = false; }
    return valid;
  }

  async function saveResident(event) {
    event.preventDefault();
    if (state.busy || !state.selected) return;
    const values = formValues();
    if (!validateClient(values)) return;
    const changed = editableFields.filter((field) => values[field] !== (state.selected.values[field] || ""));
    if (!changed.length) {
      await showMessage("No changes", "No changes were made to this resident record.", "info");
      return;
    }
    const message = [`Changed fields: ${changed.map((field) => labels[field]).join(", ")}.`];
    if (changed.includes("email")) message.push("This changes the resident's login email and where notifications are sent.");
    const confirmed = await window.AppDialog.confirm({ title: "Save resident changes", message: message.join("\n"), type: "warning", cancelText: "Cancel", confirmText: "Save changes", focusCancel: true });
    if (!confirmed || !state.selected) return;
    state.busy = true;
    setFormState(true, true);
    try {
      const formData = new FormData();
      formData.set("resident_id", document.getElementById("residentId").value);
      formData.set("version", document.getElementById("residentVersion").value);
      editableFields.forEach((field) => formData.set(field, values[field]));
      const response = await fetch(manageEndpoint, { method: "POST", credentials: "same-origin", body: formData });
      const data = await response.json();
      if (!response.ok || !data.success) {
        if (data.field) showFieldError(data.field, data.message || "Please correct this field.");
        if (data.message === "That email address is already in use.") showFieldError("email", data.message);
        throw new Error(data.message || "Unable to save resident information.");
      }
      const residentId = state.selected.resident.resident_id;
      elements.dialog.close();
      await showMessage("Resident updated", data.message || "Resident information updated.", "success");
      await loadResidents();
      await openResident(residentId);
    } catch (error) {
      await showMessage("Resident not updated", error.message || "Please try again later.", "error");
      if (elements.dialog.open && state.selected) setFormState(false);
    } finally {
      state.busy = false;
    }
  }

  async function closeDialog() {
    if (state.busy || state.previewOpen || !elements.dialog.open) return;
    if (state.editing && isDirty()) {
      const discard = await window.AppDialog.confirm({ title: "Discard changes?", message: "You have unsaved changes to this resident record.", type: "warning", cancelText: "Keep editing", confirmText: "Discard changes" });
      if (!discard) return;
    }
    elements.dialog.close();
  }

  elements.filters.addEventListener("submit", (event) => { event.preventDefault(); state.page = 1; loadResidents(); });
  elements.search.addEventListener("input", () => {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(() => { state.page = 1; loadResidents(); }, 250);
  });
  elements.type.addEventListener("change", () => { state.page = 1; loadResidents(); });
  elements.clear.addEventListener("click", () => { window.clearTimeout(searchTimer); elements.filters.reset(); state.page = 1; loadResidents(); });
  elements.previous.addEventListener("click", () => { if (state.page > 1) { state.page -= 1; loadResidents(); } });
  elements.next.addEventListener("click", () => { if (state.page < state.totalPages) { state.page += 1; loadResidents(); } });
  elements.close.addEventListener("click", closeDialog);
  elements.footerClose.addEventListener("click", closeDialog);
  elements.edit.addEventListener("click", enterEditMode);
  elements.cancel.addEventListener("click", cancelEditing);
  elements.dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    if (state.busy || state.previewOpen || !state.selected) return;
    closeDialog();
  });
  elements.dialog.addEventListener("close", () => { state.selected = null; clearThumbnails(); elements.form.reset(); elements.error.textContent = ""; clearFieldErrors(); setViewMode(); });
  elements.form.addEventListener("submit", saveResident);
  loadResidents();
})();
