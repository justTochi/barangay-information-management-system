/* ==================================================
   ELEMENTS
================================================== */

const residentModal = document.getElementById("residentModal");
const closeResidentModal = document.getElementById("closeResidentModal");
const approveResident = document.getElementById("approveResident");
const rejectResident = document.getElementById("rejectResident");

const rejectModal = document.getElementById("rejectModal");
const closeRejectModal = document.getElementById("closeRejectModal");
const cancelReject = document.getElementById("cancelReject");
const confirmReject = document.getElementById("confirmReject");
const rejectReason = document.getElementById("rejectReason");
const rejectDescription = document.getElementById("rejectDescription");

const documentViewer = document.getElementById("documentViewer");
const documentViewerImage = document.getElementById("documentViewerImage");
const documentViewerState = document.getElementById("documentViewerState");
const documentViewerTitle = document.getElementById("documentViewerTitle");
const closeDocumentViewer = document.getElementById("closeDocumentViewer");
const documentImageContainer = document.getElementById(
  "documentImageContainer",
);
const zoomIn = document.getElementById("zoomIn");
const zoomOut = document.getElementById("zoomOut");
const resetZoom = document.getElementById("resetZoom");
const zoomLevel = document.getElementById("zoomLevel");

const residentTableBody = document.getElementById("residentTableBody");

const proofDocumentButton = document.getElementById("proofDocumentButton");
const proofDocumentImage = document.getElementById("proofDocumentImage");
const idDocumentButton = document.getElementById("idDocumentButton");
const idDocumentImage = document.getElementById("idDocumentImage");

const messageDialog = document.getElementById("messageDialog");
const messageDialogTitle = document.getElementById("messageDialogTitle");
const messageDialogText = document.getElementById("messageDialogText");

const confirmDialog = document.getElementById("confirmDialog");
const confirmDialogTitle = document.getElementById("confirmDialogTitle");
const confirmDialogText = document.getElementById("confirmDialogText");
const confirmDialogYes = document.getElementById("confirmDialogYes");

let selectedResident = null;

/* ==================================================
   DIALOG HELPERS
================================================== */

function showMessage(title, text) {
  return new Promise((resolve) => {
    messageDialogTitle.textContent = title;
    messageDialogText.textContent = text;

    messageDialog.addEventListener("close", () => resolve(), { once: true });

    messageDialog.showModal();
  });
}

function showConfirm(title, text, yesLabel = "Yes") {
  return new Promise((resolve) => {
    confirmDialogTitle.textContent = title;
    confirmDialogText.textContent = text;
    confirmDialogYes.textContent = yesLabel;

    confirmDialog.returnValue = "";

    confirmDialog.addEventListener(
      "close",
      () => resolve(confirmDialog.returnValue === "confirm"),
      { once: true },
    );

    confirmDialog.showModal();
  });
}

/* ==================================================
   LOAD RESIDENT APPLICATIONS
================================================== */

function showTableMessage(message) {
  residentTableBody.innerHTML = `
    <tr>
      <td colspan="6" class="empty-row">${escapeHTML(message)}</td>
    </tr>
  `;
}

async function loadResidents() {
  try {
    const response = await fetch("../../backend/admin/user-verification.php?action=list");
    const result = await response.json();

    if (!response.ok || !result.success) {
      if (response.status === 403) {
        await AppDialog.alert({
          title: "Administrator access required",
          message: result.message || "Administrator access required. Please log in.",
          type: "error",
        });
        window.location.href = "../user/login.html";
        return;
      }
      showTableMessage(result.message || "Unable to load applications.");
      return;
    }

    if (!result.applications || result.applications.length === 0) {
      showTableMessage("No pending resident applications.");
      return;
    }

    residentTableBody.innerHTML = "";

    result.applications.forEach((application) => {
      const row = document.createElement("tr");

      const fullName = [
        application.first_name,
        application.middle_name,
        application.last_name,
        application.suffix,
      ]
        .filter(Boolean)
        .join(" ");

      let submittedDate = "-";

      if (application.created_at) {
        submittedDate = new Date(application.created_at).toLocaleDateString(
          "en-US",
          { year: "numeric", month: "short", day: "numeric" },
        );
      }

      const statusLabel = application.resubmitted_at ? "Resubmitted" : "Pending";
      const statusClass = application.resubmitted_at ? "resubmitted" : "pending";
      row.innerHTML = `
        <td>${application.pending_id}</td>
        <td>${escapeHTML(fullName)}</td>
        <td>${escapeHTML(application.email)}</td>
        <td>${submittedDate}</td>
        <td><span class="status ${statusClass}">${statusLabel}</span></td>
        <td><button type="button" class="view-request">View</button></td>
      `;

      row.querySelector(".view-request").addEventListener("click", () => {
        loadResident(application.pending_id);
      });

      residentTableBody.appendChild(row);
    });
  } catch (error) {
    console.error("Error loading residents:", error);
    showTableMessage("Unable to connect to the server.");
  }
}

/* ==================================================
   LOAD SINGLE RESIDENT
================================================== */

async function loadResident(pendingId) {
  try {
    const response = await fetch(
      `../../backend/admin/user-verification.php?action=view&pending_id=${pendingId}`,
    );

    const result = await response.json();

    if (!response.ok || !result.success) {
      showMessage(
        "Error",
        result.message || "Unable to load resident information.",
      );
      return;
    }

    openResidentModal(result.application);
  } catch (error) {
    console.error("Resident loading error:", error);
    showMessage("Error", "Unable to connect to the server.");
  }
}

/* ==================================================
   ESCAPE HTML
================================================== */

function escapeHTML(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

/* ==================================================
   OPEN RESIDENT MODAL
================================================== */

function openResidentModal(resident) {
  selectedResident = resident;

  const resubmissionMeta = document.getElementById("residentResubmissionMeta");
  if (resubmissionMeta) {
    resubmissionMeta.hidden = !resident.resubmitted_at;
    resubmissionMeta.textContent = resident.resubmitted_at
      ? `Resubmitted on ${new Date(resident.resubmitted_at).toLocaleString("en-US", { dateStyle: "medium", timeStyle: "short" })}`
      : "";
  }

  const historySection = document.getElementById("reviewHistorySection");
  const historyList = document.getElementById("reviewHistoryList");
  if (historySection && historyList) {
    historyList.replaceChildren();
    const history = Array.isArray(resident.review_history) ? resident.review_history : [];
    historySection.hidden = history.length === 0;
    history.forEach((item) => {
      const entry = document.createElement("p");
      const date = item.reviewed_at ? new Date(item.reviewed_at).toLocaleString() : "Unknown date";
      entry.textContent = `${item.status === "rejected" ? "Rejected" : "Approved"} on ${date}${item.remarks ? `: ${item.remarks}` : ""}`;
      historyList.appendChild(entry);
    });
  }

  document.getElementById("residentFirstName").textContent =
    resident.first_name || "-";

  document.getElementById("residentMiddleName").textContent =
    resident.middle_name || "-";

  document.getElementById("residentLastName").textContent =
    resident.last_name || "-";

  /* AGE */

  const birthDate = new Date(resident.birth_date);
  const today = new Date();

  let age = today.getFullYear() - birthDate.getFullYear();
  const monthDifference = today.getMonth() - birthDate.getMonth();

  if (
    monthDifference < 0 ||
    (monthDifference === 0 && today.getDate() < birthDate.getDate())
  ) {
    age--;
  }

  document.getElementById("residentAge").textContent = age;

  document.getElementById("residentGender").textContent =
    resident.gender || "-";

  const birthPlaceEl = document.getElementById("residentBirthPlace");
  if (birthPlaceEl) birthPlaceEl.textContent = resident.birth_place || "-";

  const residentTypeEl = document.getElementById("residentResidentType");
  if (residentTypeEl) {
    const typeMap = {
      permanent: "Permanent Resident",
      temporary: "Temporary Resident",
      boarding: "Boarding / Tenant / Renter",
      new: "New Resident"
    };
    residentTypeEl.textContent = typeMap[resident.resident_type] || resident.resident_type || "-";
  }

  const residingSinceEl = document.getElementById("residentResidingSince");
  if (residingSinceEl) {
    residingSinceEl.textContent = resident.residing_since
      ? new Date(resident.residing_since).toLocaleDateString("en-US", { year: "numeric", month: "short", day: "numeric" })
      : "-";
  }

  document.getElementById("residentAddress").textContent =
    resident.address || "-";

  /* DOCUMENTS */

  const base = `../../backend/admin/user-verification.php?action=document&pending_id=${resident.pending_id}`;

  if (resident.proof_file_path) {
    proofDocumentImage.src = `${base}&type=proof`;
    proofDocumentButton.dataset.image = `${base}&type=proof`;
    proofDocumentImage.hidden = false;
    proofDocumentButton.classList.remove("document-preview-file");
  } else {
    proofDocumentImage.removeAttribute("src");
    proofDocumentImage.hidden = true;
    proofDocumentButton.classList.remove("document-preview-file");
    proofDocumentButton.dataset.image = "";
  }

  if (resident.id_file_path) {
    idDocumentImage.src = `${base}&type=id`;
    idDocumentButton.dataset.image = `${base}&type=id`;
    idDocumentImage.hidden = false;
    idDocumentButton.classList.remove("document-preview-file");
  } else {
    idDocumentImage.removeAttribute("src");
    idDocumentImage.hidden = true;
    idDocumentButton.classList.remove("document-preview-file");
    idDocumentButton.dataset.image = "";
  }

  residentModal.classList.add("show");
}

[proofDocumentImage, idDocumentImage].forEach((previewImage) => {
  previewImage.addEventListener("error", () => {
    previewImage.hidden = true;
    previewImage.closest(".proof-image").classList.add("document-preview-file");
  });
});

/* ==================================================
   CLOSE RESIDENT MODAL
================================================== */

closeResidentModal.addEventListener("click", () => {
  residentModal.classList.remove("show");
});

residentModal.addEventListener("click", (event) => {
  if (event.target === residentModal) {
    residentModal.classList.remove("show");
  }
});

/* ==================================================
   APPROVE
================================================== */

approveResident.addEventListener("click", async () => {
  if (!selectedResident) {
    return;
  }

  const confirmed = await showConfirm(
    "Approve Application",
    "Are you sure you want to approve this resident application?",
    "Approve",
  );

  if (!confirmed) {
    return;
  }

  try {
    const formData = new FormData();
    formData.append("action", "approve");
    formData.append("pending_id", selectedResident.pending_id);

    const response = await fetch("../../backend/admin/user-verification.php", {
      method: "POST",
      body: formData,
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      showMessage(
        "Approval Failed",
        result.message || "Unable to approve application.",
      );
      return;
    }

    residentModal.classList.remove("show");
    selectedResident = null;
    loadResidents();

    showMessage(
      "Application Verified",
      result.message || "Resident application verified successfully.",
    );
  } catch (error) {
    console.error("Approval error:", error);
    showMessage("Error", "Unable to connect to the server.");
  }
});

/* ==================================================
   REJECT - OPEN / CLOSE
================================================== */

rejectResident.addEventListener("click", () => {
  if (!selectedResident) {
    return;
  }

  rejectReason.selectedIndex = 0;
  residentModal.classList.remove("show");
  rejectModal.classList.add("show");
});

closeRejectModal.addEventListener("click", () => {
  rejectModal.classList.remove("show");
  residentModal.classList.add("show");
});

cancelReject.addEventListener("click", () => {
  rejectModal.classList.remove("show");
  residentModal.classList.add("show");
});

rejectModal.addEventListener("click", (event) => {
  if (event.target === rejectModal) {
    rejectModal.classList.remove("show");
    residentModal.classList.add("show");
  }
});

/* ==================================================
   CONFIRM REJECTION
================================================== */

confirmReject.addEventListener("click", async () => {
  if (!selectedResident) {
    return;
  }

  const reason = rejectReason.value;
  const description = rejectDescription.value.trim();

  if (reason === "") {
    showMessage("Reason Required", "Please select a reason for rejection.");
    return;
  }

  const confirmed = await showConfirm(
    "Reject Application",
    "Are you sure you want to reject this resident application?",
    "Reject",
  );

  if (!confirmed) {
    return;
  }

  let remarks = reason;

  if (description !== "") {
    remarks += " - " + description;
  }

  try {
    const formData = new FormData();
    formData.append("action", "reject");
    formData.append("pending_id", selectedResident.pending_id);
    formData.append("admin_remarks", remarks);

    const response = await fetch("../../backend/admin/user-verification.php", {
      method: "POST",
      body: formData,
    });

    const result = await response.json();

    if (!response.ok || !result.success) {
      showMessage(
        "Rejection Failed",
        result.message || "Unable to reject application.",
      );
      return;
    }

    rejectReason.selectedIndex = 0;
    rejectDescription.value = "";
    rejectModal.classList.remove("show");
    selectedResident = null;
    loadResidents();

    showMessage(
      "Application Rejected",
      result.message || "Resident application rejected.",
    );
  } catch (error) {
    console.error("Rejection error:", error);
    showMessage("Error", "Unable to connect to the server.");
  }
});

/* ==================================================
   DOCUMENT VIEWER
================================================== */

let currentZoom = 1;
let documentObjectUrl = "";

function clearDocumentSource() {
  if (documentObjectUrl) {
    URL.revokeObjectURL(documentObjectUrl);
    documentObjectUrl = "";
  }
  documentViewerImage.removeAttribute("src");
  documentViewerImage.hidden = true;
  documentViewerState.hidden = true;
  documentViewerState.textContent = "";
  documentViewerState.classList.remove("error");
}

function showDocumentState(message, isError) {
  clearDocumentSource();
  documentViewerState.textContent = message;
  documentViewerState.hidden = false;
  documentViewerState.classList.toggle("error", Boolean(isError));
}

async function openDocument(url, title) {
  documentViewerTitle.textContent = title;
  documentViewer.classList.add("show");
  showDocumentState("Loading document...", false);

  try {
    const response = await fetch(url, { credentials: "same-origin" });
    if (!response.ok) {
      throw new Error(response.status === 404 ? "File not found." : response.status === 415 ? "Unsupported file type. Only JPG, PNG and WebP images are allowed." : "Unable to load this document.");
    }
    const contentType = (response.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
    const documentBlob = await response.blob();
    if (!contentType.startsWith("image/")) {
      throw new Error("Unsupported file type. Only JPG, PNG and WebP images are allowed.");
    }
    clearDocumentSource();
    documentObjectUrl = URL.createObjectURL(documentBlob);
    currentZoom = 1;
    updateZoom();
    documentViewerImage.src = documentObjectUrl;
    documentViewerImage.alt = title;
    documentViewerImage.hidden = false;
  } catch (error) {
    showDocumentState(error.message || "Unable to load this document.", true);
  }
}

function updateZoom() {
  documentViewerImage.style.transform = `scale(${currentZoom})`;
  zoomLevel.textContent = `${Math.round(currentZoom * 100)}%`;
}

document.querySelectorAll(".document-viewer-trigger").forEach((button) => {
  button.addEventListener("click", () => {
    const image = button.dataset.image;
    const title = button.dataset.title;

    if (!image) {
      showMessage("No Document", "No document was uploaded.");
      return;
    }

    openDocument(image, title);
  });
});

closeDocumentViewer.addEventListener("click", () => {
  documentViewer.classList.remove("show");
  clearDocumentSource();
});

documentViewer.addEventListener("click", (event) => {
  if (event.target === documentViewer) {
    documentViewer.classList.remove("show");
    clearDocumentSource();
  }
});

zoomIn.addEventListener("click", () => {
  if (currentZoom < 3) {
    currentZoom += 0.25;
    updateZoom();
  }
});

zoomOut.addEventListener("click", () => {
  if (currentZoom > 0.5) {
    currentZoom -= 0.25;
    updateZoom();
  }
});

resetZoom.addEventListener("click", () => {
  currentZoom = 1;
  updateZoom();
});

documentImageContainer.addEventListener(
  "wheel",
  (event) => {
    event.preventDefault();

    if (event.deltaY < 0) {
      if (currentZoom < 3) {
        currentZoom += 0.1;
      }
    } else if (currentZoom > 0.5) {
      currentZoom -= 0.1;
    }

    currentZoom = Math.round(currentZoom * 10) / 10;
    updateZoom();
  },
  { passive: false },
);

/* ==================================================
   ESC KEY
================================================== */

document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape") {
    return;
  }

  /* Let an open dialog handle Esc by itself */
  if (document.querySelector("dialog[open]")) {
    return;
  }

  documentViewer.classList.remove("show");
  clearDocumentSource();
  rejectModal.classList.remove("show");
  residentModal.classList.remove("show");
});

/* ==================================================
   LOAD DATA WHEN PAGE OPENS
================================================== */

loadResidents();
