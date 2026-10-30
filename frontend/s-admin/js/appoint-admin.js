(function () {
  "use strict";

  const state = { page: 1, perPage: 10, totalPages: 1, search: "" };
  let appointmentBusy = false;

  function showMessage(title, message, type) {
    if (window.AppDialog && typeof window.AppDialog.alert === "function") {
      return window.AppDialog.alert({ title, message, type });
    }
    return Promise.resolve();
  }

  function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value;
    return cell;
  }

  function renderResidents(residents) {
    const body = document.getElementById("appointAdminTableBody");
    if (!body) return;
    body.replaceChildren();

    if (!residents.length) {
      const row = document.createElement("tr");
      const cell = createCell("No eligible verified residents found.");
      cell.colSpan = 6;
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }

    residents.forEach((resident) => {
      const row = document.createElement("tr");
      const actionCell = document.createElement("td");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "resident-view-button";
      button.textContent = "Appoint";
      button.addEventListener("click", () => openAppointmentDialog(resident));
      actionCell.appendChild(button);
      row.append(
        createCell(`#${resident.resident_id}`),
        createCell(resident.resident_name || "Resident unavailable"),
        createCell(resident.email || ""),
        createCell(resident.phone_number || ""),
        createCell(resident.resident_type || ""),
        actionCell
      );
      body.appendChild(row);
    });
  }

  function updatePagination(total, page, totalPages) {
    state.totalPages = totalPages;
    const info = document.getElementById("appointAdminPageInfo");
    const previous = document.getElementById("appointAdminPrevious");
    const next = document.getElementById("appointAdminNext");
    if (info) info.textContent = total ? `Page ${page} of ${totalPages} (${total} residents)` : "No eligible residents";
    if (previous) previous.disabled = page <= 1;
    if (next) next.disabled = page >= totalPages || total === 0;
  }

  async function loadResidents() {
    const params = new URLSearchParams({ page: String(state.page), per_page: String(state.perPage) });
    if (state.search) params.set("search", state.search);

    try {
      const response = await fetch(`../../backend/superadmin/eligible-residents.php?${params.toString()}`, { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load eligible residents.");
      state.page = data.page;
      renderResidents(Array.isArray(data.residents) ? data.residents : []);
      updatePagination(data.total || 0, data.page || 1, data.total_pages || 1);
    } catch (error) {
      renderResidents([]);
      updatePagination(0, 1, 1);
      await showMessage("Eligible residents unavailable", error.message || "Please try again later.", "error");
    }
  }

  function openAppointmentDialog(resident) {
    const dialog = document.getElementById("appointAdminDialog");
    document.getElementById("appointAdminResidentId").value = resident.resident_id;
    document.getElementById("appointAdminResidentName").textContent = `Resident: ${resident.resident_name}`;
    dialog.dataset.residentName = resident.resident_name || "this resident";
    dialog.showModal();
    document.getElementById("cancelAppointAdmin").focus();
  }

  function closeAppointmentDialog() {
    const dialog = document.getElementById("appointAdminDialog");
    if (dialog.open) dialog.close();
  }

  function setAppointmentButtonsDisabled(disabled) {
    document.getElementById("submitAppointAdmin").disabled = disabled;
    document.getElementById("cancelAppointAdmin").disabled = disabled;
  }

  async function submitAppointment(event) {
    event.preventDefault();
    if (appointmentBusy) return;

    const form = event.currentTarget;

    appointmentBusy = true;
    document.getElementById("submitAppointAdmin").disabled = true;
    try {
      const dialog = document.getElementById("appointAdminDialog");
      const confirmed = await window.AppDialog.confirm({
        title: "Confirm admin appointment",
        message: `Are you sure you want to appoint ${dialog.dataset.residentName || "this resident"} as a BIMS admin? An email will be sent asking them to accept and upload their appointment letter.`,
        type: "warning",
        cancelText: "Cancel",
        confirmText: "Yes, appoint",
        focusCancel: true
      });
      if (!confirmed) return;

      setAppointmentButtonsDisabled(true);
      const response = await fetch("../../backend/superadmin/submit-appointment.php", {
        method: "POST",
        credentials: "same-origin",
        body: new FormData(form)
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to send the appointment.");
      closeAppointmentDialog();
      await showMessage(data.emailSent === false ? "Appointment created, email not sent" : "Appointment sent", data.message, data.emailSent === false ? "warning" : "success");
      await loadResidents();
    } catch (error) {
      await showMessage("Appointment not sent", error.message || "Please try again later.", "error");
    } finally {
      appointmentBusy = false;
      setAppointmentButtonsDisabled(false);
    }
  }

  document.getElementById("appointAdminSearch").addEventListener("submit", (event) => {
    event.preventDefault();
    state.search = document.getElementById("appointAdminSearchInput").value.trim();
    state.page = 1;
    loadResidents();
  });
  document.getElementById("appointAdminPrevious").addEventListener("click", () => {
    if (state.page > 1) { state.page--; loadResidents(); }
  });
  document.getElementById("appointAdminNext").addEventListener("click", () => {
    if (state.page < state.totalPages) { state.page++; loadResidents(); }
  });
  document.getElementById("cancelAppointAdmin").addEventListener("click", closeAppointmentDialog);
  document.getElementById("appointAdminDialog").addEventListener("close", () => {
    document.getElementById("appointAdminForm").reset();
  });
  document.getElementById("appointAdminForm").addEventListener("submit", submitAppointment);
  loadResidents();
})();
