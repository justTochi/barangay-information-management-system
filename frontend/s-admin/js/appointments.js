(function () {
  "use strict";

  let cancellationBusy = false;
  let reviewBusy = false;
  let reviewPreviewOpen = false;
  let reviewThumbnailLoadId = 0;
  const reviewThumbnailResources = new Map();
  const appointmentState = { page: 1, perPage: 10, totalPages: 1, status: "all" };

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

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "-" : date.toLocaleString();
  }

  function setReviewControlsDisabled(disabled) {
    document.getElementById("reviewAppointmentDismiss").disabled = disabled;
    document.getElementById("reviewAppointmentReject").disabled = disabled;
    document.getElementById("reviewAppointmentAccept").disabled = disabled;
    document.getElementById("reviewAppointmentRemarks").disabled = disabled;
  }

  function getStatusLabel(status) {
    return status === "awaiting_proof" ? "Awaiting proof" : "Pending review";
  }

  function renderAppointments(appointments, message) {
    const body = document.getElementById("appointmentsTableBody");
    if (!body) return;
    body.replaceChildren();

    if (message || !appointments.length) {
      const row = document.createElement("tr");
      const cell = createCell(message || "No appointments need attention.");
      cell.colSpan = 5;
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }

    appointments.forEach((appointment) => {
      const row = document.createElement("tr");
      const statusCell = document.createElement("td");
      const status = document.createElement("span");
      status.className = `status ${appointment.status}`;
      status.textContent = getStatusLabel(appointment.status);
      statusCell.appendChild(status);
      const actionCell = document.createElement("td");
      const button = document.createElement("button");
      button.type = "button";
      button.className = appointment.status === "awaiting_proof" ? "awaiting-appointment-cancel" : "resident-view-button";
      button.textContent = appointment.status === "awaiting_proof" ? "Cancel" : "Review";
      button.addEventListener("click", () => {
        if (appointment.status === "awaiting_proof") {
          openCancellationDialog(appointment);
          return;
        }
        openReviewDialog(appointment);
      });
      actionCell.appendChild(button);
      row.append(
        createCell(`#${appointment.appointment_id}`),
        createCell(appointment.resident_name || "Resident unavailable"),
        createCell(formatDate(appointment.created_at)),
        statusCell,
        actionCell
      );
      body.appendChild(row);
    });
  }

  function updateAppointmentsPagination(total, page, totalPages) {
    appointmentState.totalPages = totalPages;
    document.getElementById("appointmentsPageInfo").textContent = total
      ? `Page ${page} of ${totalPages} (${total} appointments)`
      : "No appointments need attention.";
    document.getElementById("previousAppointments").disabled = page <= 1;
    document.getElementById("nextAppointments").disabled = page >= totalPages || total === 0;
  }

  async function loadAppointments() {
    renderAppointments([], "Loading appointments...");
    const params = new URLSearchParams({
      page: String(appointmentState.page),
      per_page: String(appointmentState.perPage),
      status: appointmentState.status,
    });
    try {
      const response = await fetch(`../../backend/superadmin/review-appointment.php?${params.toString()}`, { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load appointments.");
      appointmentState.page = data.page || 1;
      renderAppointments(Array.isArray(data.appointments) ? data.appointments : []);
      updateAppointmentsPagination(data.total || 0, appointmentState.page, data.total_pages || 1);
    } catch (error) {
      renderAppointments([], "Unable to load appointments.");
      updateAppointmentsPagination(0, 1, 1);
      await showMessage("Appointments unavailable", error.message || "Please try again later.", "error");
    }
  }

  function getReviewDocumentUrl(documentType) {
    const appointmentId = document.getElementById("reviewAppointmentId").value;
    return `../../backend/superadmin/appointment-proof.php?appointment_id=${encodeURIComponent(appointmentId)}&document=${documentType}&preview=png&page=1`;
  }

  function clearReviewDocumentThumbnails() {
    reviewThumbnailLoadId++;
    reviewThumbnailResources.forEach((resource) => {
      if (resource.controller) resource.controller.abort();
      if (resource.image) resource.image.removeAttribute("src");
      if (resource.objectUrl) URL.revokeObjectURL(resource.objectUrl);
    });
    reviewThumbnailResources.clear();
    document.getElementById("reviewAppointmentDocuments").replaceChildren();
  }

  function addReviewDocumentPlaceholder(box, message) {
    const placeholder = document.createElement("div");
    placeholder.className = "proof-placeholder";
    placeholder.textContent = message;
    box.appendChild(placeholder);
  }

  async function loadReviewDocumentThumbnail(documentType, caption, loadId) {
    const documents = document.getElementById("reviewAppointmentDocuments");
    const box = document.createElement("div");
    box.className = "proof-box";
    const label = document.createElement("span");
    label.textContent = caption;
    const previewButton = document.createElement("button");
    previewButton.type = "button";
    previewButton.className = "proof-image";
    previewButton.disabled = true;
    previewButton.setAttribute("aria-label", `${caption} preview is loading`);
    const loadingState = document.createElement("span");
    loadingState.textContent = "Loading preview...";
    previewButton.appendChild(loadingState);
    box.append(label, previewButton);
    documents.appendChild(box);

    const resource = { controller: new AbortController(), objectUrl: "", image: null };
    reviewThumbnailResources.set(documentType, resource);

    try {
      const response = await fetch(getReviewDocumentUrl(documentType), {
        credentials: "same-origin",
        cache: "no-store",
        signal: resource.controller.signal,
      });
      if (!response.ok) {
        if (response.status === 404) {
          previewButton.remove();
          addReviewDocumentPlaceholder(box, documentType === "id" ? "No valid ID on file." : "No appointment proof on file.");
          return;
        }
        throw new Error("Preview not available");
      }

      const contentType = (response.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
      if (!contentType.startsWith("image/")) throw new Error("Preview not available");

      resource.objectUrl = URL.createObjectURL(await response.blob());
      if (loadId !== reviewThumbnailLoadId || !document.getElementById("reviewAppointmentDialog").open) {
        URL.revokeObjectURL(resource.objectUrl);
        resource.objectUrl = "";
        return;
      }

      const previewImage = document.createElement("img");
      resource.image = previewImage;
      previewImage.src = resource.objectUrl;
      previewImage.alt = `${caption} thumbnail`;
      previewButton.replaceChildren(previewImage);
      previewButton.disabled = false;
      previewButton.setAttribute("aria-label", `Open ${caption}`);
      previewButton.addEventListener("click", () => openReviewDocument(documentType));
    } catch (error) {
      if (error.name === "AbortError" || loadId !== reviewThumbnailLoadId) return;
      previewButton.remove();
      addReviewDocumentPlaceholder(box, "Preview not available");
    }
  }

  function loadReviewDocumentThumbnails() {
    clearReviewDocumentThumbnails();
    const loadId = reviewThumbnailLoadId;
    loadReviewDocumentThumbnail("proof", "Appointment proof", loadId);
    loadReviewDocumentThumbnail("id", "Valid ID", loadId);
  }

  async function openReviewDocument(documentType) {
    const reviewDialog = document.getElementById("reviewAppointmentDialog");
    const viewer = window.DocumentPreviewViewer;
    if (!viewer || typeof viewer.openSource !== "function") {
      return;
    }

    reviewPreviewOpen = true;
    const opened = await viewer.openSource({
      sourceUrl: getReviewDocumentUrl(documentType),
      title: `${documentType === "id" ? "Valid ID" : "Appointment Proof"} — ${reviewDialog.dataset.residentName || "Resident"}`,
      mount: reviewDialog,
      onClose() {
        reviewPreviewOpen = false;
      },
      onError() {},
    });
    if (!opened) reviewPreviewOpen = false;
  }

  async function openReviewDialog(appointment) {
    const dialog = document.getElementById("reviewAppointmentDialog");
    document.getElementById("reviewAppointmentId").value = appointment.appointment_id;
    document.getElementById("reviewAppointmentSummary").textContent = appointment.resident_name || "Resident unavailable";
    document.getElementById("reviewAppointmentDate").textContent = `Submitted: ${formatDate(appointment.created_at)}`;
    document.getElementById("reviewAppointmentError").textContent = "";
    document.getElementById("reviewAppointmentRemarks").value = "";
    dialog.dataset.residentName = appointment.resident_name || "this resident";
    setReviewControlsDisabled(false);
    dialog.showModal();
    document.getElementById("reviewAppointmentDismiss").focus();
    loadReviewDocumentThumbnails();
  }

  function closeReviewDialog() {
    const dialog = document.getElementById("reviewAppointmentDialog");
    if (!reviewBusy && dialog.open) dialog.close();
  }

  async function submitReview(action) {
    if (reviewBusy) return;
    const remarks = document.getElementById("reviewAppointmentRemarks").value.trim();
    const error = document.getElementById("reviewAppointmentError");
    error.textContent = "";
    if (!remarks) {
      error.textContent = "Review remarks are required.";
      return;
    }
    if (remarks.length > 500) {
      error.textContent = "Review remarks must be 500 characters or fewer.";
      return;
    }

    const dialog = document.getElementById("reviewAppointmentDialog");
    reviewBusy = true;
    setReviewControlsDisabled(true);
    const confirmed = await window.AppDialog.confirm({
      title: action === "accept" ? "Accept admin appointment" : "Reject admin appointment",
      message: `Are you sure you want to ${action} ${dialog.dataset.residentName || "this resident"} as a BIMS admin?`,
      type: "warning",
      cancelText: "Cancel",
      confirmText: action === "accept" ? "Yes, accept" : "Yes, reject",
      focusCancel: true
    });
    if (!confirmed) {
      reviewBusy = false;
      setReviewControlsDisabled(false);
      return;
    }
    try {
      const formData = new FormData();
      formData.set("appointment_id", document.getElementById("reviewAppointmentId").value);
      formData.set("action", action);
      formData.set("remarks", remarks);
      const response = await fetch("../../backend/superadmin/review-appointment.php", {
        method: "POST",
        credentials: "same-origin",
        body: formData
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to save the appointment decision.");
      document.getElementById("reviewAppointmentDialog").close();
      await showMessage(
        action === "accept" ? "Appointment approved" : "Appointment rejected",
        data.message,
        data.emailSent === false ? "warning" : "success"
      );
      await loadAppointments();
    } catch (error) {
      await showMessage("Appointment not reviewed", error.message || "Please try again later.", "error");
    } finally {
      reviewBusy = false;
      if (document.getElementById("reviewAppointmentDialog").open) setReviewControlsDisabled(false);
    }
  }

  function openCancellationDialog(appointment) {
    const dialog = document.getElementById("cancelAppointmentDialog");
    document.getElementById("cancelAppointmentId").value = appointment.appointment_id;
    document.getElementById("cancelAppointmentSummary").textContent = appointment.resident_name || "Resident unavailable";
    document.getElementById("cancelAppointmentRemarks").value = "";
    document.getElementById("cancelAppointmentError").textContent = "";
    dialog.showModal();
    document.getElementById("cancelAppointmentDismiss").focus();
  }

  function closeCancellationDialog() {
    const dialog = document.getElementById("cancelAppointmentDialog");
    if (!cancellationBusy && dialog.open) dialog.close();
  }

  function setCancellationControlsDisabled(disabled) {
    document.getElementById("cancelAppointmentDismiss").disabled = disabled;
    document.getElementById("cancelAppointmentSubmit").disabled = disabled;
    document.getElementById("cancelAppointmentRemarks").disabled = disabled;
  }

  async function submitCancellation(event) {
    event.preventDefault();
    if (cancellationBusy) return;

    const remarks = document.getElementById("cancelAppointmentRemarks").value.trim();
    const error = document.getElementById("cancelAppointmentError");
    error.textContent = "";
    if (!remarks) {
      error.textContent = "Cancellation remarks are required.";
      return;
    }
    if (remarks.length > 500) {
      error.textContent = "Cancellation remarks must be 500 characters or fewer.";
      return;
    }

    cancellationBusy = true;
    setCancellationControlsDisabled(true);
    try {
      const formData = new FormData(event.currentTarget);
      formData.set("remarks", remarks);
      const response = await fetch("../../backend/superadmin/cancel-appointment.php", {
        method: "POST",
        credentials: "same-origin",
        body: formData
      });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to cancel the appointment.");
      document.getElementById("cancelAppointmentDialog").close();
      await showMessage(data.emailSent === false ? "Appointment cancelled, email not sent" : "Appointment cancelled", data.message, data.emailSent === false ? "warning" : "success");
      await loadAppointments();
    } catch (error) {
      await showMessage("Appointment not cancelled", error.message || "Please try again later.", "error");
    } finally {
      cancellationBusy = false;
      setCancellationControlsDisabled(false);
    }
  }

  document.getElementById("cancelAppointmentDismiss").addEventListener("click", closeCancellationDialog);
  document.getElementById("cancelAppointmentDialog").addEventListener("cancel", (event) => {
    if (cancellationBusy) event.preventDefault();
  });
  document.getElementById("cancelAppointmentDialog").addEventListener("close", () => {
    document.getElementById("cancelAppointmentForm").reset();
    document.getElementById("cancelAppointmentError").textContent = "";
  });
  document.getElementById("cancelAppointmentForm").addEventListener("submit", submitCancellation);
  document.getElementById("previousAppointments").addEventListener("click", () => {
    if (appointmentState.page > 1) { appointmentState.page--; loadAppointments(); }
  });
  document.getElementById("nextAppointments").addEventListener("click", () => {
    if (appointmentState.page < appointmentState.totalPages) { appointmentState.page++; loadAppointments(); }
  });
  document.getElementById("appointmentStatusFilter").addEventListener("change", (event) => {
    appointmentState.status = event.currentTarget.value;
    appointmentState.page = 1;
    loadAppointments();
  });
  document.getElementById("reviewAppointmentDismiss").addEventListener("click", closeReviewDialog);
  document.getElementById("reviewAppointmentAccept").addEventListener("click", () => submitReview("accept"));
  document.getElementById("reviewAppointmentReject").addEventListener("click", () => submitReview("reject"));
  document.getElementById("reviewAppointmentDialog").addEventListener("cancel", (event) => {
    if (reviewBusy || reviewPreviewOpen) event.preventDefault();
  });
  document.getElementById("reviewAppointmentDialog").addEventListener("close", () => {
    reviewPreviewOpen = false;
    clearReviewDocumentThumbnails();
    document.getElementById("reviewAppointmentForm").reset();
    document.getElementById("reviewAppointmentError").textContent = "";
  });
  loadAppointments();
})();
