/* ==================================================
   ADMIN SESSION GUARD
================================================== */
(async function verifyAdminSession() {
  try {
    const res = await fetch("../../backend/user/check_session.php");
    if (res.ok) {
      const data = await res.json();
      if (!data.authenticated || data.role !== "admin") {
        window.location.href = "../user/login.html";
      }
    }
  } catch (err) {
    // If connection fails, allow page to continue or fail gracefully
  }
})();

/* SHARED HTML ESCAPING HELPER */
function escapeHTML(str) {
  return String(str || "").replace(/[&<>'"]/g, (tag) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  }[tag] || tag));
}

function displayStatusLabel(status) {
  const value = String(status || "").toLowerCase();
  return value === "approved" ? "In Process" : value.charAt(0).toUpperCase() + value.slice(1);
}

function displayStatusClass(status) {
  return String(status || "").toLowerCase() === "approved"
    ? "in-process"
    : String(status || "").toLowerCase();
}

function formatAdminDate(value, fallback = "Not available") {
  if (!value) return fallback;
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? fallback
    : date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
}

/* ==================================================
   ADMIN DOCUMENT REQUESTS REVIEW (admin-docsreq.html)
================================================== */
const requestLayout = document.getElementById("requestLayout");

if (requestLayout) {
  const rejectionBox = document.getElementById("detailRejectionBox");
  const actionsContainer = document.getElementById("detailsActions");
  const rejectionText = document.getElementById("detailRejectionText");
  const noticeHeading = document.getElementById("detailNoticeHeading");
  const noticeDate = document.getElementById("detailNoticeDate");
  const documentPreviewMount = document.getElementById("detailDocumentPreview");

  // Dialog elements
  const rejectDialog = document.getElementById("rejectDialog");
  const cancelReject = document.getElementById("cancelReject");
  const confirmReject = document.getElementById("confirmReject");
  const rejectReasonSelect = document.getElementById("rejectReasonSelect");
  const rejectExplanation = document.getElementById("rejectExplanation");
  const rejectErrorMsg = document.getElementById("rejectErrorMsg");

  const manageRequestDialog = document.getElementById("manageRequestDialog");
  const manageRequestTitle = document.getElementById("manageRequestTitle");
  const manageRequestIntro = document.getElementById("manageRequestIntro");
  const manageResidentName = document.getElementById("manageResidentName");
  const manageDocumentType = document.getElementById("manageDocumentType");
  const manageCurrentStatus = document.getElementById("manageCurrentStatus");
  const manageRequestMessage = document.getElementById("manageRequestMessage");
  const manageRequestError = document.getElementById("manageRequestError");
  const cancelManageRequest = document.getElementById("cancelManageRequest");
  const processAndNotify = document.getElementById("processAndNotify");
  const completeAndNotify = document.getElementById("completeAndNotify");
  let manageRequestSubmitting = false;

  const revertDialog = document.getElementById("revertDialog");
  const cancelRevert = document.getElementById("cancelRevert");
  const confirmRevert = document.getElementById("confirmRevert");
  const revertReason = document.getElementById("revertReason");
  const revertDescription = document.getElementById("revertDescription");
  const revertError = document.getElementById("revertError");
  let revertSubmitting = false;

  const revertDescriptions = {
    printing_interrupted: "The printer stopped while printing because of a power outage. The document will be printed again.",
    printer_problem: "The printer had a problem (paper jam or out of ink). The document will be printed again.",
    document_error: "An error was found in the document. It is being corrected before it is given to you.",
    completed_by_mistake: "This request was marked as completed by mistake. The document is not ready yet."
  };

  const messageDialog = document.getElementById("messageDialog");
  const messageDialogTitle = document.getElementById("messageDialogTitle");
  const messageDialogText = document.getElementById("messageDialogText");
  const messageDialogClose = document.getElementById("messageDialogClose");

  let selectedRequest = null;
  const requestSearch = document.getElementById("requestSearch");
  const requestStatusFilter = document.getElementById("requestStatusFilter");
  const resetRequestFilters = document.getElementById("resetRequestFilters");
  let requestSearchTimer = null;
  let loadedReviewRequests = [];

  function statusLabel(status) {
    const value = String(status || "").toLowerCase();
    return value === "approved"
      ? "In Process"
      : value.charAt(0).toUpperCase() + value.slice(1);
  }

  function statusClass(status) {
    return String(status || "").toLowerCase() === "approved"
      ? "in-process"
      : String(status || "").toLowerCase();
  }

  function formatDate(value, fallback = "Not available") {
    if (!value) return fallback;
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return fallback;
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function formatResidentType(value) {
    const labels = {
      new: "New",
      permanent: "Permanent",
      temporary: "Temporary",
      boarding: "Boarding",
    };
    return labels[String(value || "").toLowerCase()] || value || "Not available";
  }

  /* SHOW FEEDBACK MESSAGE DIALOG */
  function showMessage(title, text) {
    if (messageDialog && messageDialogTitle && messageDialogText) {
      messageDialogTitle.textContent = title;
      messageDialogText.textContent = text;
      messageDialog.showModal();
    } else {
      const normalizedTitle = String(title || "").toLowerCase();
      const type = /failed|error|unable/.test(normalizedTitle)
        ? "error"
        : /success|approved|rejected|completed/.test(normalizedTitle)
          ? "success"
          : "info";
      return AppDialog.alert({
        title,
        message: text,
        type,
      });
    }
  }

  if (messageDialogClose && messageDialog) {
    messageDialogClose.addEventListener("click", () => {
      messageDialog.close();
    });
  }

  /* UPDATE ACTION BUTTONS ACCORDING TO STATUS */
  function renderActions(request) {
    if (!actionsContainer) return;

    actionsContainer.replaceChildren();
    const status = String(request && request.dataset.status || "").toLowerCase();

    if (status === "pending") {
      actionsContainer.appendChild(createActionBtn("manage", "Manage Request"));
      actionsContainer.appendChild(createActionBtn("reject", "Reject"));
    } else if (status === "approved") {
      actionsContainer.appendChild(createActionBtn("print", "Print"));
    } else if (status === "completed") {
      const hoursLeft = String(request.dataset.revertHoursLeft || "");
      const remaining = Number(hoursLeft);
      if (hoursLeft === "") {
        actionsContainer.appendChild(createActionBtn("revert", "Revert to In Process", "secondary"));
      } else if (remaining > 0) {
        const fullDays = Math.floor(remaining / 24);
        const timeLeft = fullDays >= 1
          ? fullDays + (fullDays === 1 ? " day left" : " days left")
          : remaining + (remaining === 1 ? " hour left" : " hours left");
        actionsContainer.appendChild(createActionBtn("revert", "Revert to In Process (" + timeLeft + ")", "secondary"));
      } else {
        const endedButton = createActionBtn("revert", "Revert window ended", "secondary");
        endedButton.disabled = true;
        actionsContainer.appendChild(endedButton);
      }
    }
    /* rejected, cancelled → empty → hidden by .details-actions:empty */
  }

  function createActionBtn(action, label, className = "") {
    const button = document.createElement("button");
    button.type = "button";
    button.className = className;
    button.dataset.action = action;
    button.textContent = label;
    return button;
  }

  function getSelectedRequestId() {
    return selectedRequest && selectedRequest.dataset.id
      ? selectedRequest.dataset.id.replace("req-", "")
      : "";
  }

  function updateNotice(status, remarks) {
    const s = String(status || "").toLowerCase();
    if (s === "rejected") {
      if (rejectionBox) {
        rejectionBox.style.display = "block";
        if (noticeHeading) noticeHeading.textContent = "Reason for Rejection";
        if (noticeDate) noticeDate.textContent = "";
        if (rejectionText) {
          rejectionText.textContent = remarks || "No rejection explanation provided.";
        }
      }
    } else {
      if (rejectionBox) {
        if (s === "cancelled") {
          rejectionBox.style.display = "block";
          if (noticeHeading) noticeHeading.textContent = "Cancellation";
          if (rejectionText) {
            rejectionText.textContent = "Cancelled by the resident";
          }
          if (noticeDate) {
            noticeDate.textContent = selectedRequest && selectedRequest.dataset.processedDate
              ? "Date: " + formatDate(selectedRequest.dataset.processedDate)
              : "";
          }
        } else {
          rejectionBox.style.display = "none";
        }
      }
    }
  }

  /* Track whether the preview image failed so we skip the Complete dialog */
  let previewHadError = false;

  function renderDocumentPreview(row) {
    if (!documentPreviewMount) return;

    previewHadError = false;
    const viewer = window.DocumentPreviewViewer;
    if (!viewer || typeof viewer.mountPreview !== "function") {
      documentPreviewMount.hidden = true;
      return;
    }

    const rowStatus = String(row && row.dataset.status || "").toLowerCase();
    const mounted = viewer.mountPreview({
      mount: documentPreviewMount,
      requestId: row && row.dataset.id ? Number(row.dataset.id.replace("req-", "")) : 0,
      status: rowStatus,
      title: `${row.dataset.document || "Document"} Preview`,
      canPrint: rowStatus === "approved",
      showThumbnailPrint: false,
      onPrint: handlePrintAction,
      allowedStatuses: ["approved", "completed"],
    });

    /* Detect preview load errors via the thumbnail state element */
    if (mounted) {
      var stateEl = documentPreviewMount.querySelector(".document-preview-state");
      if (stateEl) {
        var obs = new MutationObserver(function () {
          if (!stateEl.classList.contains("is-loading") && !stateEl.hidden) {
            previewHadError = true;
          }
        });
        obs.observe(stateEl, { attributes: true, attributeFilter: ["class", "hidden"] });
      }
    }
  }

  /* DISPLAY DETAILS IN SIDE PANEL */
  function showRequestDetails(row) {
    if (!row) return;

    selectedRequest = row;

    const allRows = document.querySelectorAll(".request-table tbody tr");
    allRows.forEach((item) => {
      item.classList.toggle("selected", item === row);
    });

    const detailName = document.getElementById("detailName");
    if (detailName) {
      detailName.textContent = row.dataset.name || (row.cells[0] ? row.cells[0].textContent.trim() : "Resident");
    }

    const detailDocument = document.getElementById("detailDocument");
    if (detailDocument) {
      detailDocument.textContent = row.dataset.document || (row.cells[1] ? row.cells[1].textContent.trim() : "");
    }

    const detailReference = document.getElementById("detailReference");
    if (detailReference && row.dataset.id) {
      detailReference.textContent = "Request #" + row.dataset.id.replace("req-", "");
    }

    const detailAddress = document.getElementById("detailAddress");
    if (detailAddress) {
      detailAddress.textContent = row.dataset.address || "Not provided";
    }

    const detailBirthdate = document.getElementById("detailBirthdate");
    if (detailBirthdate) {
      const birthdate = row.dataset.birthdate || "Not available";
      const age = row.dataset.age;
      detailBirthdate.textContent = birthdate !== "Not available" && age
        ? `${birthdate} (${age} ${age === "1" ? "year" : "years"} old)`
        : birthdate;
    }

    const detailBirthplace = document.getElementById("detailBirthplace");
    if (detailBirthplace) {
      detailBirthplace.textContent = row.dataset.birthplace || "Not available";
    }

    const detailResidentType = document.getElementById("detailResidentType");
    if (detailResidentType) {
      detailResidentType.textContent = formatResidentType(row.dataset.residentType);
    }

    const detailResidingSince = document.getElementById("detailResidingSince");
    if (detailResidingSince) {
      detailResidingSince.textContent = formatDate(row.dataset.residingSince);
    }

    const detailLengthOfResidency = document.getElementById("detailLengthOfResidency");
    if (detailLengthOfResidency) {
      detailLengthOfResidency.textContent = row.dataset.lengthOfResidency || "Not available";
    }

    const detailPurpose = document.getElementById("detailPurpose");
    if (detailPurpose) {
      detailPurpose.textContent = row.dataset.purpose || "Not provided";
    }

    const detailDescription = document.getElementById("detailDescription");
    if (detailDescription) {
      detailDescription.textContent = row.dataset.description || "No description provided.";
    }

    const rowStatus = String(row.dataset.status || "").toLowerCase();
    const detailStatus = document.getElementById("detailStatus");

    if (detailStatus) {
      const sRaw = rowStatus.toLowerCase();
      detailStatus.textContent = statusLabel(sRaw);
      detailStatus.className = "status " + statusClass(sRaw);
    }

    renderActions(row);
    updateNotice(rowStatus, row.dataset.remarks || "");
    renderDocumentPreview(row);
  }

  /* REJECTION REASON CHANGE HANDLER */
  if (rejectReasonSelect && rejectExplanation) {
    rejectReasonSelect.addEventListener("change", () => {
      const val = rejectReasonSelect.value;
      if (val === "Incomplete description") {
        rejectExplanation.value = "Please elaborate on where this document will be used.";
      } else if (val === "Incorrect or incomplete information") {
        rejectExplanation.value = "Please provide accurate and complete personal details matching your official records.";
      } else if (val === "Missing supporting information") {
        rejectExplanation.value = "Please submit the required supporting documents or proof for this request.";
      } else if (val === "Other") {
        rejectExplanation.value = "";
        rejectExplanation.placeholder = "Please enter specific reason and instructions for the resident...";
      } else {
        rejectExplanation.value = "";
      }

      if (rejectErrorMsg) rejectErrorMsg.style.display = "none";
    });
  }

  async function processRequest(message, action = "approve") {
    const requestId = getSelectedRequestId();
    if (!requestId) return;
    const rawId = requestId;
    if (!rawId) return;

    const fd = new FormData();
    fd.append("action", action);
    fd.append("request_id", rawId);
    if (message !== null) fd.append("message", String(message).trim());

    const res = await fetch("../../backend/admin/document-request.php", { method: "POST", body: fd });
    const data = await res.json();
    if (!res.ok || !data.success) {
      if (res.status === 409) await loadReviewRequests(rawId);
      const failTitle = action === "approve"
        ? "Approve Failed"
        : action === "complete"
          ? "Complete Failed"
          : "Action Failed";
      showMessage(failTitle, data.message || "Unable to update this request.");
      return false;
    }

    await loadReviewRequests(rawId);
    showMessage(data.email_sent === false ? "Warning" : "Success", data.message || "Request updated successfully.");
    return true;
  }

  function openManageRequestDialog(showPrintQuestion) {
    if (!selectedRequest || !manageRequestDialog) return;
    const status = String(selectedRequest.dataset.status || "").toLowerCase();
    const isPending = status === "pending";
    const isInProcess = status === "approved";
    if (!isPending && !isInProcess) return;

    /* Show/hide the "Was the document printed?" question */
    var printQuestion = document.getElementById("managePrintQuestion");
    if (printQuestion) printQuestion.hidden = !showPrintQuestion;

    manageRequestTitle.textContent = isPending ? "Process Request" : "Complete Request";
    manageRequestIntro.textContent = isPending
      ? "Start preparing this document and notify the resident."
      : "Confirm the document is ready and notify the resident for pickup.";
    manageResidentName.textContent = selectedRequest.dataset.name || "Resident";
    manageDocumentType.textContent = selectedRequest.dataset.document || "Document request";
    manageCurrentStatus.textContent = statusLabel(status);
    manageRequestMessage.value = isPending
      ? "Your document request is now being processed. We will notify you when it is ready for pickup."
      : "Your document is ready for pickup at the Barangay Hall. Please bring a valid government-issued ID.";
    manageRequestError.textContent = "";
    processAndNotify.hidden = !isPending;
    completeAndNotify.hidden = !isInProcess;

    /* Update cancel button label */
    cancelManageRequest.textContent = showPrintQuestion ? "Not yet" : "Cancel";

    manageRequestDialog.showModal();

    /* Focus: "Not yet" when print question is shown to prevent accidental completion */
    if (showPrintQuestion) {
      cancelManageRequest.focus();
    } else {
      manageRequestMessage.focus();
    }
  }

  if (actionsContainer) {
    actionsContainer.addEventListener("click", (event) => {
      const target = event.target.closest("button");
      if (!target) return;
      const action = target.dataset.action;
      if (action === "manage") openManageRequestDialog(false);
      if (action === "print") handlePrintAction(target);
       if (action === "revert") openRevertDialog();
      if (action === "reject" && rejectDialog) {
        if (rejectReasonSelect) rejectReasonSelect.selectedIndex = 0;
        if (rejectExplanation) rejectExplanation.value = "";
        if (rejectErrorMsg) rejectErrorMsg.style.display = "none";
        rejectDialog.showModal();
      }
    });
  }

  /* Close manage dialog on click outside */
  if (manageRequestDialog) {
    manageRequestDialog.addEventListener("click", function (event) {
      if (event.target === manageRequestDialog) manageRequestDialog.close();
    });
  }

  /* PRINT → COMPLETE FLOW FOR ADMIN */
  function handlePrintAction(triggerButton) {
    if (!selectedRequest) return;
    var viewer = window.DocumentPreviewViewer;
    if (!viewer || typeof viewer.printDocument !== "function") return;

    var requestId = getSelectedRequestId();
    if (!requestId) return;

    var status = String(selectedRequest.dataset.status || "").toLowerCase();
    if (status !== "approved") return; /* Only In Process requests can print */

    viewer.printDocument(Number(requestId), triggerButton, function onAfterPrint() {
      /* Open the Complete dialog with the "Was the document printed?" question */
      if (!previewHadError) {
        openManageRequestDialog(true);
      }
    });
  }

  if (cancelManageRequest && manageRequestDialog) {
    cancelManageRequest.addEventListener("click", () => manageRequestDialog.close());
  }

  async function submitManageRequest(action, button) {
    if (manageRequestSubmitting || !selectedRequest) return;
    const message = manageRequestMessage ? manageRequestMessage.value.trim() : "";
    if (!message) {
      manageRequestError.textContent = "Please enter a notification message.";
      showMessage("Message Required", "Please enter a notification message before continuing.");
      manageRequestMessage.focus();
      return;
    }
    manageRequestSubmitting = true;
    processAndNotify.disabled = true;
    completeAndNotify.disabled = true;
    cancelManageRequest.disabled = true;
    button.textContent = action === "approve" ? "Processing..." : "Completing...";
    try {
      const succeeded = await processRequest(message, action);
      if (succeeded && manageRequestDialog.open) manageRequestDialog.close();
    } catch (error) {
      console.error("Manage request error:", error);
      showMessage("Server Error", "Unable to connect to the server. Please check XAMPP.");
    } finally {
      manageRequestSubmitting = false;
      processAndNotify.disabled = false;
      completeAndNotify.disabled = false;
      cancelManageRequest.disabled = false;
      processAndNotify.textContent = "Process and Notify";
      completeAndNotify.textContent = "Complete and Notify";
    }
  }

  if (processAndNotify) processAndNotify.addEventListener("click", () => submitManageRequest("approve", processAndNotify));
  if (completeAndNotify) completeAndNotify.addEventListener("click", () => submitManageRequest("complete", completeAndNotify));

  /* REJECT FLOW */
  if (cancelReject && rejectDialog) {
    cancelReject.addEventListener("click", () => {
      rejectDialog.close();
    });
  }

  if (confirmReject && rejectDialog) {
    confirmReject.addEventListener("click", async () => {
      if (!selectedRequest) return;

      const reason = rejectReasonSelect ? rejectReasonSelect.value.trim() : "";
      const explanation = rejectExplanation ? rejectExplanation.value.trim() : "";

      if (!reason) {
        if (rejectErrorMsg) {
          rejectErrorMsg.textContent = "Please select a reason for rejection.";
          rejectErrorMsg.style.display = "block";
        }
        return;
      }

      if (reason === "Other" && !explanation) {
        if (rejectErrorMsg) {
          rejectErrorMsg.textContent = "Please provide an explanation when selecting 'Other'.";
          rejectErrorMsg.style.display = "block";
        }
        return;
      }

      const rawId = getSelectedRequestId();
      if (!rawId) return;

      confirmReject.disabled = true;
      confirmReject.textContent = "Rejecting...";

      try {
        const fd = new FormData();
        fd.append("action", "reject");
        fd.append("request_id", rawId);
        fd.append("reason", reason);
        fd.append("explanation", explanation);

        const res = await fetch("../../backend/admin/document-request.php", {
          method: "POST",
          body: fd
        });
        const data = await res.json();

        if (!res.ok || !data.success) {
          rejectDialog.close();
          if (res.status === 409) await loadReviewRequests(rawId);
          showMessage("Rejection Failed", data.message || "Unable to reject request.");
          return;
        }

        const fullRemarks = data.remarks || (reason + (explanation ? ": " + explanation : ""));
        await loadReviewRequests(rawId);
        rejectDialog.close();
        showMessage("Success", data.message || "Document request rejected.");
      } catch (err) {
        console.error("Rejection error:", err);
        rejectDialog.close();
        showMessage("Server Error", "Unable to connect to the server. Please check XAMPP.");
      } finally {
        confirmReject.disabled = false;
        confirmReject.textContent = "Confirm Rejection";
      }
    });
  }

  /* REVERT TO IN PROCESS FLOW */
  function openRevertDialog() {
    if (!selectedRequest || !revertDialog) return;
    const status = String(selectedRequest.dataset.status || "").toLowerCase();
    if (status !== "completed") return;

    if (revertReason) revertReason.selectedIndex = 0;
    if (revertDescription) revertDescription.value = "";
    if (revertError) revertError.textContent = "";
    updateRevertSubmitState();
    revertDialog.showModal();
    if (cancelRevert) {
      cancelRevert.focus();
    }
  }

  function getRevertDescription() {
    return revertDescription ? revertDescription.value.trim() : "";
  }

  function updateRevertSubmitState() {
    if (!confirmRevert) return;
    const descriptionLength = getRevertDescription().length;
    const isValid = Boolean(revertReason && revertReason.value) && descriptionLength >= 10 && descriptionLength <= 300;
    confirmRevert.disabled = !isValid || revertSubmitting;
  }

  if (revertReason && revertDescription) {
    revertReason.addEventListener("change", () => {
      revertDescription.value = revertDescriptions[revertReason.value] || "";
      if (revertError) revertError.textContent = "";
      updateRevertSubmitState();
    });
    revertDescription.addEventListener("input", () => {
      if (revertError) revertError.textContent = "";
      updateRevertSubmitState();
    });
  }

  if (cancelRevert && revertDialog) {
    cancelRevert.addEventListener("click", () => {
      revertDialog.close();
    });
  }

  if (revertDialog) {
    revertDialog.addEventListener("click", (event) => {
      if (event.target === revertDialog) revertDialog.close();
    });
  }

  if (confirmRevert && revertDialog) {
    confirmRevert.addEventListener("click", async () => {
      if (revertSubmitting || !selectedRequest) return;

      const rawId = getSelectedRequestId();
      if (!rawId) return;
      const description = getRevertDescription();
      if (!revertReason || !revertReason.value || description.length < 10 || description.length > 300) {
        if (revertError) revertError.textContent = "Choose a reason and enter a description between 10 and 300 characters.";
        updateRevertSubmitState();
        return;
      }

      revertSubmitting = true;
      confirmRevert.disabled = true;
      if (cancelRevert) cancelRevert.disabled = true;
      confirmRevert.textContent = "Reverting...";

      try {
        const fd = new FormData();
        fd.append("action", "revert_to_approved");
        fd.append("request_id", rawId);
        fd.append("reason", revertReason.value);
        fd.append("description", description);

        const res = await fetch("../../backend/admin/document-request.php", {
          method: "POST",
          body: fd
        });
        const data = await res.json();

        revertDialog.close();

        if (!res.ok || !data.success) {
          if (res.status === 409) await loadReviewRequests(rawId);
          showMessage("Revert Failed", data.message || "Unable to revert request.");
          return;
        }

        await loadReviewRequests(rawId);
        showMessage("Success", data.message || "Request reverted to In Process.");
      } catch (err) {
        console.error("Revert error:", err);
        revertDialog.close();
        showMessage("Server Error", "Unable to connect to the server. Please check XAMPP.");
      } finally {
        revertSubmitting = false;
        updateRevertSubmitState();
        if (cancelRevert) cancelRevert.disabled = false;
        confirmRevert.textContent = "Revert";
      }
    });
  }

  /* LOAD LIVE REQUESTS FOR REVIEW PANEL */
  async function loadReviewRequests(focusId = "") {
    try {
      const res = await fetch("../../backend/admin/document-request.php?action=list");
      if (!res.ok) return;
      const data = await res.json();
      if (data.success && data.requests) {
        const tbody = document.querySelector(".request-table tbody");
        if (!tbody) return;

        loadedReviewRequests = data.requests;
        const searchTerm = String(requestSearch?.value || "").trim().toLowerCase();
        const selectedStatus = requestStatusFilter?.value || "active";
        const filteredRequests = loadedReviewRequests.filter((req) => {
          const status = String(req.status || "").toLowerCase();
          const matchesStatus = selectedStatus === "all" || (selectedStatus === "active" ? ["pending", "approved"].includes(status) : status === selectedStatus);
          const searchable = `${req.resident_name || ""} ${req.request_id || ""} ${req.document_name || req.document_type || ""}`.toLowerCase();
          return matchesStatus && (!searchTerm || searchable.includes(searchTerm));
        });
        if (filteredRequests.length === 0) {
          tbody.innerHTML = `<tr><td colspan="4" style="text-align: center; padding: 24px; color: #64748b;">No requests found.</td></tr>`;
          return;
        }

        tbody.innerHTML = "";
        filteredRequests.forEach((req) => {
          const tr = document.createElement("tr");
          tr.dataset.id = "req-" + req.request_id;
          tr.dataset.name = req.resident_name || "Resident";
          tr.dataset.document = req.document_name || req.document_type || "";
          tr.dataset.purpose = req.purpose || "";
          tr.dataset.description = req.description || "No description provided.";
          tr.dataset.date = (req.request_date || req.created_at)
            ? new Date(req.request_date || req.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })
            : "";
          tr.dataset.address = req.address || "Not provided";
          tr.dataset.birthdate = req.birth_date || "Not provided";
          tr.dataset.age = req.age === null || req.age === undefined ? "" : String(req.age);
          tr.dataset.birthplace = req.birth_place || "Not available";
          tr.dataset.residentType = req.resident_type || "";
          tr.dataset.residingSince = req.residing_since || "";
          tr.dataset.lengthOfResidency = req.length_of_residency || "Not available";
          tr.dataset.processedDate = req.processed_date || "";
          tr.dataset.status = (req.status || "pending").toLowerCase();
          tr.dataset.remarks = req.admin_remarks || req.remarks || "";
          tr.dataset.revertHoursLeft = req.revert_hours_left === null || req.revert_hours_left === undefined ? "" : String(req.revert_hours_left);

          const statusRaw = req.status || "pending";
          const visibleStatusClass = statusClass(statusRaw);
          const statusText = statusLabel(statusRaw);

          tr.innerHTML = `
            <td>${escapeHTML(req.resident_name || "Resident")}<small>Request #${req.request_id}</small></td>
            <td>${escapeHTML(tr.dataset.document)}</td>
            <td>${tr.dataset.date}</td>
            <td><span class="status ${visibleStatusClass}">${escapeHTML(statusText)}</span></td>
          `;
          tr.addEventListener("click", () => showRequestDetails(tr));
          tbody.appendChild(tr);
        });

        const newRows = tbody.querySelectorAll("tr");
        if (newRows.length > 0) {
          requestLayout.classList.add("show-details");
          const focusedRow = Array.from(newRows).find((row) => row.dataset.id === "req-" + focusId);
          showRequestDetails(focusedRow || newRows[0]);
        }
      }
    } catch (e) {
      console.error("Live requests load error:", e);
    }
  }

  loadReviewRequests();
  if (requestSearch) requestSearch.addEventListener("input", () => {
    clearTimeout(requestSearchTimer);
    requestSearchTimer = setTimeout(() => loadReviewRequests(), 250);
  });
  if (requestStatusFilter) requestStatusFilter.addEventListener("change", () => loadReviewRequests());
  if (resetRequestFilters) resetRequestFilters.addEventListener("click", () => {
    if (requestSearch) requestSearch.value = "";
    if (requestStatusFilter) requestStatusFilter.value = "active";
    loadReviewRequests();
  });
}

/* ==================================================
   ADMIN REQUEST HISTORY (request-history.html)
================================================== */
const historyTableBody = document.getElementById("historyTableBody");
const historyModal = document.getElementById("historyDetailsModal");
const closeHistoryDetails = document.getElementById("closeHistoryDetails");

if (closeHistoryDetails && historyModal) {
  closeHistoryDetails.addEventListener("click", () => {
    historyModal.close();
  });
}

if (historyTableBody || (!requestLayout && document.querySelector(".request-table tbody"))) {
  async function loadRequestHistory(statusFilter = "all") {
    const tbody = historyTableBody || document.querySelector(".request-table tbody");
    if (!tbody) return;

    try {
      const url = "../../backend/admin/document-request.php?action=history" +
        (statusFilter && statusFilter !== "all" ? "&status=" + encodeURIComponent(statusFilter) : "");
      const res = await fetch(url);
      if (!res.ok) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 24px; color: #ef4444;">Unable to load request history. Please ensure you are logged in as admin.</td></tr>`;
        return;
      }

      const data = await res.json();
      if (!data.success || !data.requests || data.requests.length === 0) {
        tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 24px; color: #64748b;">No document requests found in history.</td></tr>`;
        return;
      }

      tbody.innerHTML = "";
      data.requests.forEach((req) => {
        const tr = document.createElement("tr");

        const statusRaw = req.status || "Pending";
        const statusClass = displayStatusClass(statusRaw);
        const statusText = displayStatusLabel(statusRaw);

        const dateRaw = req.request_date || req.created_at;
        const dateFormatted = dateRaw
          ? new Date(dateRaw).toLocaleDateString("en-US", {
              month: "long",
              day: "numeric",
              year: "numeric"
            })
          : "Recent";

        const reqIdFormatted = "req-" + String(req.request_id).padStart(3, "0");

        tr.innerHTML = `
          <td>${escapeHTML(reqIdFormatted)}</td>
          <td>${escapeHTML(req.resident_name || "Resident")}</td>
          <td>${escapeHTML(req.document_name || req.document_type || "N/A")}</td>
          <td>${escapeHTML(req.purpose || "N/A")}</td>
          <td>${escapeHTML(dateFormatted)}</td>
          <td>
            <span class="status ${statusClass}">${escapeHTML(statusText)}</span>
          </td>
          <td>
            <button type="button" class="view-request" data-id="${req.request_id}">View</button>
          </td>
        `;

        const viewBtn = tr.querySelector(".view-request");
        if (viewBtn) {
          viewBtn.addEventListener("click", () => {
            if (!historyModal) return;

            const modalResident = document.getElementById("modalResident");
            const modalDocument = document.getElementById("modalDocument");
            const modalPurpose = document.getElementById("modalPurpose");
            const modalDescription = document.getElementById("modalDescription");
            const modalStatusBadge = document.getElementById("modalStatusBadge");
            const modalDate = document.getElementById("modalDate");
            const modalRemarksRow = document.getElementById("modalRemarksRow");
            const modalRemarks = document.getElementById("modalRemarks");

            if (modalResident) modalResident.textContent = req.resident_name || "Resident";
            if (modalDocument) modalDocument.textContent = req.document_name || req.document_type || "N/A";
            if (modalPurpose) modalPurpose.textContent = req.purpose || "N/A";
            if (modalDescription) modalDescription.textContent = req.description || "No description provided.";
            if (modalDate) modalDate.textContent = dateFormatted;

            if (modalStatusBadge) {
              modalStatusBadge.textContent = statusText;
              modalStatusBadge.className = "status " + statusClass;
            }

            const remarksText = req.admin_remarks || req.remarks || "";
            if (modalRemarksRow && modalRemarks) {
              if (remarksText) {
                modalRemarksRow.style.display = "block";
                modalRemarks.textContent = statusClass === "cancelled" ? "Cancelled by the resident" : remarksText;
                const modalProcessedDate = document.getElementById("modalProcessedDate");
                if (modalProcessedDate) {
                  modalProcessedDate.textContent = statusClass === "cancelled" && req.processed_date
                    ? "Date: " + formatAdminDate(req.processed_date)
                    : "";
                }
              } else {
                modalRemarksRow.style.display = "none";
              }
            }

            historyModal.showModal();
          });
        }

        tbody.appendChild(tr);
      });
    } catch (err) {
      console.error("Error loading request history:", err);
      tbody.innerHTML = `<tr><td colspan="7" style="text-align: center; padding: 24px; color: #ef4444;">Unable to connect to the server. Please ensure XAMPP is running.</td></tr>`;
    }
  }

  loadRequestHistory();

  const historyStatusFilter = document.getElementById("historyStatusFilter");
  if (historyStatusFilter) {
    historyStatusFilter.addEventListener("change", () => {
      loadRequestHistory(historyStatusFilter.value);
    });
  }
}
