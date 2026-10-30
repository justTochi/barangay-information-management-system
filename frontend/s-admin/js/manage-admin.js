(function () {
  "use strict";

  const state = { page: 1, perPage: 10, totalPages: 1, search: "", accountState: "all" };
  let requestNumber = 0;
  let actionBusy = false;
  let previewOpen = false;
  let proofResource = null;
  let selectedAdmin = null;

  function showMessage(title, message, type) {
    return window.AppDialog.alert({ title, message, type });
  }

  function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value;
    return cell;
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
  }

  function getStateClass(accountState) {
    return accountState === "Active" ? "verified" : "disabled";
  }

  function renderAdmins(admins, message) {
    const body = document.getElementById("manageAdminsTableBody");
    body.replaceChildren();
    if (message || !admins.length) {
      const row = document.createElement("tr");
      const cell = createCell(message || "No admins found.");
      cell.colSpan = 5;
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }

    admins.forEach((admin) => {
      const row = document.createElement("tr");
      const stateCell = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = `status ${getStateClass(admin.state)}`;
      badge.textContent = admin.state;
      stateCell.appendChild(badge);
      const actionCell = document.createElement("td");
      const manageButton = document.createElement("button");
      manageButton.type = "button";
      manageButton.className = "resident-view-button";
      manageButton.textContent = "Manage";
      manageButton.addEventListener("click", () => openManageDialog(admin.appointment_id));
      actionCell.appendChild(manageButton);
      row.append(
        createCell(`#${admin.admin_user_id}`),
        createCell(admin.resident_name || "Admin unavailable"),
        createCell(formatDate(admin.date_appointed)),
        stateCell,
        actionCell
      );
      body.appendChild(row);
    });
  }

  function updatePagination(total, page, totalPages) {
    state.totalPages = totalPages;
    document.getElementById("manageAdminsPageInfo").textContent = total
      ? `Page ${page} of ${totalPages} (${total} admins)`
      : "No admins found.";
    document.getElementById("previousManageAdmins").disabled = page <= 1;
    document.getElementById("nextManageAdmins").disabled = page >= totalPages || total === 0;
  }

  function resetManageDialog() {
    const dialog = document.getElementById("manageAdminDialog");
    if (dialog.open) {
      dialog.close();
      return;
    }

    clearProof();
    document.getElementById("manageAdminForm").reset();
    document.getElementById("manageAdminError").textContent = "";
    document.getElementById("manageAdminActivate").hidden = true;
    document.getElementById("manageAdminDeactivate").hidden = true;
    selectedAdmin = null;
    setActionControlsDisabled(true);
  }

  async function loadAdmins() {
    resetManageDialog();
    const loadNumber = ++requestNumber;
    renderAdmins([], "Loading admins...");
    const params = new URLSearchParams({
      page: String(state.page),
      per_page: String(state.perPage),
      state: state.accountState,
      search: state.search
    });
    try {
      const response = await fetch(`../../backend/superadmin/manage-admin.php?${params.toString()}`, { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load admins.");
      if (loadNumber !== requestNumber) return;
      state.page = data.page || 1;
      renderAdmins(Array.isArray(data.admins) ? data.admins : []);
      updatePagination(data.total || 0, state.page, data.total_pages || 1);
    } catch (error) {
      if (loadNumber !== requestNumber) return;
      renderAdmins([], "No admins found.");
      updatePagination(0, 1, 1);
      await showMessage("Admins unavailable", error.message || "Please try again later.", "error");
    }
  }

  function proofUrl() {
    return `../../backend/superadmin/appointment-proof.php?appointment_id=${encodeURIComponent(selectedAdmin.appointment_id)}&document=proof&preview=png&page=1`;
  }

  function clearProof() {
    if (proofResource) {
      if (proofResource.controller) proofResource.controller.abort();
      if (proofResource.objectUrl) URL.revokeObjectURL(proofResource.objectUrl);
      proofResource = null;
    }
    document.getElementById("manageAdminProof").replaceChildren();
  }

  function addProofPlaceholder(box, message) {
    const placeholder = document.createElement("div");
    placeholder.className = "proof-placeholder";
    placeholder.textContent = message;
    box.appendChild(placeholder);
  }

  async function loadProof() {
    const container = document.getElementById("manageAdminProof");
    const box = document.createElement("div");
    box.className = "proof-box";
    const label = document.createElement("span");
    label.textContent = "Appointment proof";
    box.appendChild(label);
    container.appendChild(box);
    if (!selectedAdmin.has_proof) {
      addProofPlaceholder(box, "No appointment proof on file.");
      return;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = "proof-image";
    button.disabled = true;
    button.textContent = "Loading preview...";
    box.appendChild(button);
    const resource = { controller: new AbortController(), objectUrl: "" };
    proofResource = resource;
    try {
      const response = await fetch(proofUrl(), { credentials: "same-origin", cache: "no-store", signal: resource.controller.signal });
      if (!response.ok || !(response.headers.get("Content-Type") || "").toLowerCase().startsWith("image/")) {
        throw new Error("Preview unavailable");
      }
      resource.objectUrl = URL.createObjectURL(await response.blob());
      if (proofResource !== resource || !document.getElementById("manageAdminDialog").open) {
        URL.revokeObjectURL(resource.objectUrl);
        return;
      }
      const image = document.createElement("img");
      image.src = resource.objectUrl;
      image.alt = "Appointment proof thumbnail";
      button.replaceChildren(image);
      button.disabled = false;
      button.setAttribute("aria-label", "Open appointment proof");
      button.addEventListener("click", openProofViewer);
    } catch (error) {
      if (error.name === "AbortError") return;
      button.remove();
      addProofPlaceholder(box, "No appointment proof on file.");
    }
  }

  async function openProofViewer() {
    if (!window.DocumentPreviewViewer || typeof window.DocumentPreviewViewer.openSource !== "function") return;
    previewOpen = true;
    const opened = await window.DocumentPreviewViewer.openSource({
      sourceUrl: proofUrl(),
      title: `Appointment Proof — ${selectedAdmin.name}`,
      mount: document.getElementById("manageAdminDialog"),
      onClose() { previewOpen = false; },
      onError() {}
    });
    if (!opened) previewOpen = false;
  }

  function setActionControlsDisabled(disabled) {
    document.getElementById("manageAdminCancel").disabled = disabled;
    document.getElementById("manageAdminActivate").disabled = disabled;
    document.getElementById("manageAdminDeactivate").disabled = disabled;
    document.getElementById("manageAdminRemove").disabled = disabled;
    document.getElementById("manageAdminRemarks").disabled = disabled;
  }

  async function openManageDialog(appointmentId) {
    try {
      const response = await fetch(`../../backend/superadmin/manage-admin.php?appointment_id=${encodeURIComponent(appointmentId)}`, { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load admin details.");
      selectedAdmin = data.admin;
      const dialog = document.getElementById("manageAdminDialog");
      document.getElementById("manageAdminAppointmentId").value = selectedAdmin.appointment_id;
      document.getElementById("manageAdminName").textContent = selectedAdmin.name;
      document.getElementById("manageAdminEmail").textContent = selectedAdmin.login_email;
      document.getElementById("manageAdminDate").textContent = formatDate(selectedAdmin.date_appointed);
      const badge = document.getElementById("manageAdminStatus");
      badge.className = `status ${getStateClass(selectedAdmin.state)}`;
      badge.textContent = selectedAdmin.state;
      document.getElementById("manageAdminRemarks").value = "";
      document.getElementById("manageAdminError").textContent = "";
      document.getElementById("manageAdminActivate").hidden = selectedAdmin.state !== "Deactivated";
      document.getElementById("manageAdminDeactivate").hidden = selectedAdmin.state !== "Active";
      setActionControlsDisabled(false);
      dialog.showModal();
      document.getElementById("manageAdminCancel").focus();
      clearProof();
      loadProof();
    } catch (error) {
      await showMessage("Admin details unavailable", error.message || "Please try again later.", "error");
    }
  }

  function closeManageDialog() {
    const dialog = document.getElementById("manageAdminDialog");
    if (!actionBusy && dialog.open) dialog.close();
  }

  function confirmationMessage(action) {
    if (action === "remove") {
      return `Are you sure you want to remove ${selectedAdmin.name} as a BIMS admin? Their account can no longer log in. Their record and the requests they processed stay in the system history, and their resident account is not affected.`;
    }
    const message = action === "activate"
      ? `Are you sure you want to activate ${selectedAdmin.name} as a BIMS admin?`
      : `Are you sure you want to deactivate ${selectedAdmin.name} as a BIMS admin? Their account can no longer log in until activated again.`;
    return selectedAdmin.is_last_active_admin ? `${message} This is the last active admin account.` : message;
  }

  async function submitAction(action) {
    if (actionBusy || !selectedAdmin) return;
    const remarks = document.getElementById("manageAdminRemarks").value.trim();
    const error = document.getElementById("manageAdminError");
    error.textContent = "";
    if (!remarks) {
      error.textContent = "Remarks are required.";
      return;
    }
    if (remarks.length > 500) {
      error.textContent = "Remarks must be 500 characters or fewer.";
      return;
    }

    actionBusy = true;
    setActionControlsDisabled(true);
    const labels = { activate: "Activate admin", deactivate: "Deactivate admin", remove: "Remove admin" };
    const confirmed = await window.AppDialog.confirm({
      title: labels[action],
      message: confirmationMessage(action),
      type: action === "activate" ? "warning" : "danger",
      cancelText: "Cancel",
      confirmText: action === "remove" ? "Yes, remove" : `Yes, ${action}`,
      focusCancel: true
    });
    if (!confirmed) {
      actionBusy = false;
      setActionControlsDisabled(false);
      return;
    }

    try {
      const formData = new FormData();
      formData.set("appointment_id", String(selectedAdmin.appointment_id));
      formData.set("action", action);
      formData.set("remarks", remarks);
      const response = await fetch("../../backend/superadmin/manage-admin.php", { method: "POST", credentials: "same-origin", body: formData });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to save the admin action.");
      document.getElementById("manageAdminDialog").close();
      await showMessage(labels[action], data.message, "success");
      await loadAdmins();
    } catch (error) {
      await showMessage("Admin action failed", error.message || "Please try again later.", "error");
    } finally {
      actionBusy = false;
      if (document.getElementById("manageAdminDialog").open) setActionControlsDisabled(false);
    }
  }

  document.getElementById("manageAdminSearch").addEventListener("input", (event) => {
    state.search = event.currentTarget.value.trim();
    state.page = 1;
    loadAdmins();
  });
  document.getElementById("manageAdminStateFilter").addEventListener("change", (event) => {
    state.accountState = event.currentTarget.value;
    state.page = 1;
    loadAdmins();
  });
  document.getElementById("previousManageAdmins").addEventListener("click", () => {
    if (state.page > 1) { state.page--; loadAdmins(); }
  });
  document.getElementById("nextManageAdmins").addEventListener("click", () => {
    if (state.page < state.totalPages) { state.page++; loadAdmins(); }
  });
  document.getElementById("manageAdminCancel").addEventListener("click", closeManageDialog);
  document.getElementById("manageAdminActivate").addEventListener("click", () => submitAction("activate"));
  document.getElementById("manageAdminDeactivate").addEventListener("click", () => submitAction("deactivate"));
  document.getElementById("manageAdminRemove").addEventListener("click", () => submitAction("remove"));
  document.getElementById("manageAdminDialog").addEventListener("cancel", (event) => {
    if (actionBusy || previewOpen) event.preventDefault();
  });
  document.getElementById("manageAdminDialog").addEventListener("close", () => {
    previewOpen = false;
    resetManageDialog();
  });

  loadAdmins();
})();
