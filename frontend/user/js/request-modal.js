/**
 * Shared Document Request Details Modal & Status Tracker
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Used by:
 * - document-request.html
 * - my-request.html
 * - user-dashboard.html
 */

(function () {
  "use strict";

  // Helper to escape HTML characters safely
  function escapeHTML(str) {
    return String(str || "").replace(/[&<>'"]/g, (tag) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
    }[tag] || tag));
  }

  function formatDate(dateVal) {
    if (!dateVal) return "N/A";
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return String(dateVal);
      return d.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return String(dateVal);
    }
  }

  function formatDateShort(dateVal) {
    if (!dateVal) return "Recent";
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return String(dateVal);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      });
    } catch (e) {
      return String(dateVal);
    }
  }

  const seenRequestKeys = new Set();
  const pendingSeenRequests = new Map();

  function getSeenRequestKey(requestId, status) {
    return `${Number(requestId)}:${String(status || "").toLowerCase()}`;
  }

  function normalizeSeenItems(items) {
    if (!Array.isArray(items)) return [];

    const uniqueItems = [];
    const itemKeys = new Set();

    items.forEach((item) => {
      const requestId = Number(item && item.request_id);
      const status = String(item && item.status || "").trim().toLowerCase();
      const key = getSeenRequestKey(requestId, status);

      if (
        !Number.isInteger(requestId) ||
        requestId < 1 ||
        !["approved", "rejected", "completed"].includes(status) ||
        itemKeys.has(key)
      ) {
        return;
      }

      itemKeys.add(key);
      uniqueItems.push({ request_id: requestId, status });
    });

    return uniqueItems;
  }

  function markDocumentRequestsSeen(items) {
    const normalizedItems = normalizeSeenItems(items);
    if (normalizedItems.length === 0) {
      return Promise.resolve({ success: false, updated: 0 });
    }

    const requestsToSend = [];
    const resultPromises = [];

    normalizedItems.forEach((item) => {
      const key = getSeenRequestKey(item.request_id, item.status);

      if (seenRequestKeys.has(key)) {
        resultPromises.push(Promise.resolve({ success: true, updated: 0 }));
      } else if (pendingSeenRequests.has(key)) {
        resultPromises.push(pendingSeenRequests.get(key));
      } else {
        requestsToSend.push(item);
      }
    });

    if (requestsToSend.length > 0) {
      const requestPromise = fetch("../../backend/user/notification-seen.php", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify({ items: requestsToSend }),
        keepalive: true
      })
        .then(async (response) => {
          let data = {};
          try {
            data = await response.json();
          } catch (error) {
            data = {};
          }

          const success = response.ok && data.success === true;
          if (success) {
            requestsToSend.forEach((item) => {
              seenRequestKeys.add(getSeenRequestKey(item.request_id, item.status));
            });
          }

          return {
            success,
            updated: Number(data.updated) || 0
          };
        })
        .catch(() => ({ success: false, updated: 0 }))
        .finally(() => {
          requestsToSend.forEach((item) => {
            pendingSeenRequests.delete(getSeenRequestKey(item.request_id, item.status));
          });
        });

      requestsToSend.forEach((item) => {
        pendingSeenRequests.set(getSeenRequestKey(item.request_id, item.status), requestPromise);
      });
      resultPromises.push(requestPromise);
    }

    return Promise.all(resultPromises).then((results) => ({
      success: results.length > 0 && results.every((result) => result.success),
      updated: results.reduce((total, result) => total + result.updated, 0)
    }));
  }

  function markDocumentRequestSeen(requestId, status) {
    return markDocumentRequestsSeen([{ request_id: requestId, status }]);
  }

  function mapStatus(rawStatus) {
    const s = String(rawStatus || "").trim().toLowerCase();
    if (s === "pending") {
      return { raw: "pending", display: "Pending", badgeClass: "pending", step: 1 };
    }
    if (s === "approved" || s === "processing" || s === "in process" || s === "in-process") {
      return { raw: "approved", display: "In Process", badgeClass: "in-process", step: 2 };
    }
    if (s === "rejected") {
      return { raw: "rejected", display: "Rejected", badgeClass: "rejected", step: 3 };
    }
    if (s === "completed") {
      return { raw: "completed", display: "Completed", badgeClass: "completed", step: 4 };
    }
    if (s === "cancelled") {
      return { raw: "cancelled", display: "Cancelled", badgeClass: "cancelled", step: 0 };
    }
    return { raw: s, display: rawStatus || "Pending", badgeClass: "pending", step: 1 };
  }

  /* --------------------------------------------------
     Four-Step Status Tracker Generator
  -------------------------------------------------- */
  function renderStatusTracker(statusInfo, remarks, processedDate, requestDate) {
    const isCancelled = statusInfo.raw === "cancelled";
    const isPending = statusInfo.step === 1 && !isCancelled;
    const isInProcess = statusInfo.step === 2;
    const isRejected = statusInfo.step === 3 && statusInfo.raw === "rejected";
    const isCompleted = statusInfo.step === 4;

    const checkmarkSvg = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>`;

    const crossSvg = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>`;

    const grayCrossSvg = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>`;

    if (isCancelled) {
      const cancelledDateText = processedDate ? formatDate(processedDate) : (requestDate ? formatDate(requestDate) : "Recently");
      return `
        <div class="tracker-card">
          <div class="tracker-card-header">
            <h3>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
              </svg>
              Request Status Tracker
            </h3>
            <span class="status ${statusInfo.badgeClass} current-status-tag">${escapeHTML(statusInfo.display)}</span>
          </div>

          <div class="tracker-steps">
            <div class="tracker-step cancelled" aria-current="step">
              <div class="step-indicator">${grayCrossSvg}</div>
              <div class="step-label-group">
                <span class="step-title">Cancelled</span>
              </div>
            </div>

            <div class="tracker-connector"></div>

            <div class="tracker-step upcoming">
              <div class="step-indicator"></div>
              <div class="step-label-group">
                <span class="step-title">Approved / Rejected</span>
              </div>
            </div>

            <div class="tracker-connector"></div>

            <div class="tracker-step upcoming">
              <div class="step-indicator"></div>
              <div class="step-label-group">
                <span class="step-title">In Process</span>
              </div>
            </div>

            <div class="tracker-connector"></div>

            <div class="tracker-step upcoming">
              <div class="step-indicator"></div>
              <div class="step-label-group">
                <span class="step-title">Completed</span>
              </div>
            </div>
          </div>

          <div class="tracker-cancelled-banner">
            <div class="tracker-cancelled-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="15" y1="9" x2="9" y2="15"></line>
                <line x1="9" y1="9" x2="15" y2="15"></line>
              </svg>
            </div>
            <div class="tracker-cancelled-body">
              <strong>Request Cancelled</strong>
              <p>You cancelled this request on ${escapeHTML(cancelledDateText)}.</p>
            </div>
          </div>
        </div>
      `;
    }

    // Step 1: Pending
    let step1Class = "tracker-step";
    let step1Icon = "";
    let step1Aria = "";
    if (isPending) {
      step1Class += " active";
      step1Aria = ' aria-current="step"';
    } else {
      step1Class += " completed";
      step1Icon = checkmarkSvg;
    }

    // Connector 1 (Step 1 to Step 2)
    let conn1Class = "tracker-connector";
    if (isInProcess || isCompleted) {
      conn1Class += " completed";
    }

    // Step 2: Approved / Rejected
    let step2Class = "tracker-step";
    let step2Icon = "";
    let step2Title = "Approved / Rejected";
    let step2Aria = "";
    if (isRejected) {
      step2Class += " rejected";
      step2Aria = ' aria-current="step"';
      step2Icon = crossSvg;
      step2Title = "Rejected";
    } else if (isInProcess || isCompleted) {
      step2Class += " completed";
      step2Icon = checkmarkSvg;
      step2Title = "Approved";
    } else {
      step2Class += " upcoming";
    }

    // Connector 2 (Step 2 to Step 3)
    let conn2Class = "tracker-connector";
    if (isCompleted) {
      conn2Class += " completed";
    }

    // Step 3: In Process
    let step3Class = "tracker-step";
    let step3Icon = "";
    let step3Title = "In Process";
    let step3Aria = "";
    if (isInProcess) {
      step3Class += " active";
      step3Aria = ' aria-current="step"';
    } else if (isCompleted) {
      step3Class += " completed";
      step3Icon = checkmarkSvg;
    } else {
      step3Class += " upcoming";
    }

    // Connector 3 (Step 3 to Step 4)
    let conn3Class = "tracker-connector";
    if (isCompleted) {
      conn3Class += " completed";
    }

    // Step 4: Completed
    let step4Class = "tracker-step";
    let step4Icon = "";
    let step4Title = "Completed";
    let step4Aria = "";
    if (isCompleted) {
      step4Class += " completed";
      step4Aria = ' aria-current="step"';
      step4Icon = checkmarkSvg;
    } else {
      step4Class += " upcoming";
    }

    // Rejection banner when rejected
    let rejectionBannerHtml = "";
    if (isRejected) {
      const reasonText = (remarks && String(remarks).trim())
        ? escapeHTML(String(remarks).trim())
        : "No rejection reason provided.";
      rejectionBannerHtml = `
        <div class="tracker-rejection-banner">
          <div class="tracker-rejection-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <div class="tracker-rejection-body">
            <strong>Reason for Rejection &amp; Remarks</strong>
            <p>${reasonText}</p>
          </div>
        </div>
      `;
    }

    return `
      <div class="tracker-card">
        <div class="tracker-card-header">
          <h3>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
            </svg>
            Request Status Tracker
          </h3>
          <span class="status ${statusInfo.badgeClass} current-status-tag">${escapeHTML(statusInfo.display)}</span>
        </div>

        <div class="tracker-steps">
          <div class="${step1Class}"${step1Aria}>
            <div class="step-indicator">${step1Icon}</div>
            <div class="step-label-group">
              <span class="step-title">Pending</span>
            </div>
          </div>

          <div class="${conn1Class}"></div>

          <div class="${step2Class}"${step2Aria}>
            <div class="step-indicator">${step2Icon}</div>
            <div class="step-label-group">
              <span class="step-title">${step2Title}</span>
            </div>
          </div>

          <div class="${conn2Class}"></div>

          <div class="${step3Class}"${step3Aria}>
            <div class="step-indicator">${step3Icon}</div>
            <div class="step-label-group">
              <span class="step-title">${step3Title}</span>
            </div>
          </div>

          <div class="${conn3Class}"></div>

          <div class="${step4Class}"${step4Aria}>
            <div class="step-indicator">${step4Icon}</div>
            <div class="step-label-group">
              <span class="step-title">${step4Title}</span>
            </div>
          </div>
        </div>

        ${rejectionBannerHtml}
      </div>
    `;
  }

  /* --------------------------------------------------
     Render Modal Content
  -------------------------------------------------- */
  function renderModalContent(req) {
    const statusInfo = mapStatus(req.status);
    const remarks = req.remarks || req.admin_remarks || "";
    const isCancelled = statusInfo.raw === "cancelled";
    const isPending = statusInfo.raw === "pending";

    const formattedRequestDate = formatDate(req.request_date || req.created_at);
    const formattedProcessedDate = req.processed_date ? formatDate(req.processed_date) : null;

    const trackerHtml = renderStatusTracker(statusInfo, remarks, req.processed_date, req.request_date || req.created_at);

    let adminRemarksHtml = "";
    if (statusInfo.raw !== "rejected" && !isCancelled && remarks && String(remarks).trim() !== "") {
      adminRemarksHtml = `
        <div class="doc-info-section">
          <h4>Message from the Barangay</h4>
          <div class="doc-desc-box">${escapeHTML(String(remarks).trim())}</div>
        </div>
      `;
    }

    let additionalDetailsHtml = "";
    if (req.description && String(req.description).trim() !== "") {
      additionalDetailsHtml = `
        <div class="doc-info-section">
          <h4>Additional Details</h4>
          <div class="doc-desc-box">${escapeHTML(String(req.description).trim())}</div>
        </div>
      `;
    }

    let processedDateLabel = "Processed Date";
    let processedDateHtml = "";

    if (isCancelled) {
      processedDateLabel = "Cancelled on";
      processedDateHtml = formattedProcessedDate
        ? `<strong>${escapeHTML(formattedProcessedDate)}</strong>`
        : `<strong>${escapeHTML(formattedRequestDate)}</strong>`;
    } else if (formattedProcessedDate) {
      processedDateHtml = `<strong>${escapeHTML(formattedProcessedDate)}</strong>`;
    } else {
      processedDateHtml = `<strong class="text-under-review">Under Review</strong>`;
    }

    let cancelActionFooter = "";
    if (isPending) {
      const docNameAttr = escapeHTML(req.document_name || req.document_type || "Document");
      cancelActionFooter = `
        <div class="modal-actions-footer">
          <button type="button" class="btn-cancel-request" id="btnCancelRequest" data-request-id="${escapeHTML(String(req.request_id || req.id))}" data-document="${docNameAttr}">
            Cancel Request
          </button>
        </div>
      `;
    }

    return `
      ${trackerHtml}

      <div class="doc-info-section">
        <h4>Document Information</h4>
        <div class="info-row">
          <div class="info-item">
            <span>Request ID</span>
            <strong>#${escapeHTML(String(req.request_id || req.id || "N/A"))}</strong>
          </div>
          <div class="info-item">
            <span>Document Type</span>
            <strong>${escapeHTML(req.document_name || req.document_type || "N/A")}</strong>
          </div>
          <div class="info-item">
            <span>Purpose of Request</span>
            <strong>${escapeHTML(req.purpose || "N/A")}</strong>
          </div>
        </div>

        <div class="info-row info-row-spaced">
          <div class="info-item">
            <span>Date Requested</span>
            <strong>${escapeHTML(formattedRequestDate)}</strong>
          </div>
          <div class="info-item">
            <span>${escapeHTML(processedDateLabel)}</span>
            ${processedDateHtml}
          </div>
          <div class="info-item">
            <span>Processed By</span>
            <strong id="processedByValue"></strong>
          </div>
        </div>
      </div>

      ${additionalDetailsHtml}

      ${adminRemarksHtml}

      <div id="documentPreviewMount" hidden></div>

      ${cancelActionFooter}
    `;
  }

  /**
   * Fill the "Processed By" value inside an already-rendered modal body.
   * Uses textContent so a name coming from the server is never parsed as HTML.
   * Shows "-" when the server did not send a name (pending / cancelled).
   */
  function fillProcessedBy(container, req) {
    const valueEl = container && container.querySelector("#processedByValue");
    if (!valueEl) return;

    const name = req && req.processed_by_name ? String(req.processed_by_name).trim() : "";
    valueEl.textContent = name || "-";
  }

  function mountResidentDocumentPreview(request) {
    const mount = document.getElementById("documentPreviewMount");
    const requestId = Number(request && (request.request_id || request.id));
    if (!mount || !Number.isInteger(requestId) || requestId < 1) return;

    const viewer = window.DocumentPreviewViewer;
    if (!viewer || typeof viewer.mountPreview !== "function") return;

    viewer.mountPreview({
      mount,
      requestId,
      status: request.status,
      title: `${request.document_name || request.document_type || "Document"} Preview`,
      canPrint: false,
    });
  }

  /* --------------------------------------------------
     Modal Elements & Handlers
  -------------------------------------------------- */
  const modal = document.getElementById("docRequestModal");
  const modalBody = document.getElementById("modalBody");
  const closeBtn = document.getElementById("closeDocModal");

  function getOrCreateCancelDialog() {
    let dialog = document.getElementById("cancelRequestDialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "cancelRequestDialog";
      dialog.className = "message-dialog";
      dialog.innerHTML = `
        <h2 id="cancelDialogTitle">Cancel this request?</h2>
        <p id="cancelDialogMessage"></p>
        <form method="dialog">
          <button type="button" id="cancelDialogKeepBtn" class="secondary">Keep Request</button>
          <button type="button" id="cancelDialogConfirmBtn" class="danger">Yes, Cancel Request</button>
        </form>
      `;
      document.body.appendChild(dialog);
    }
    return dialog;
  }

  let pendingCancelRequestId = null;

  function handleCancelButtonClick(btn) {
    const reqId = btn.dataset.requestId;
    const docName = btn.dataset.document || "this document";
    if (!reqId) return;

    pendingCancelRequestId = reqId;

    const dialog = getOrCreateCancelDialog();
    const titleEl = dialog.querySelector("h2");
    const msgEl = dialog.querySelector("p");
    const keepBtn = dialog.querySelector("#cancelDialogKeepBtn");
    const confirmBtn = dialog.querySelector("#cancelDialogConfirmBtn");

    if (titleEl) titleEl.textContent = "Cancel this request?";
    if (msgEl) msgEl.textContent = `Your request for ${docName} will be cancelled. You can submit a new request later.`;

    if (keepBtn) {
      keepBtn.disabled = false;
      keepBtn.onclick = () => dialog.close();
    }

    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "Yes, Cancel Request";
      confirmBtn.onclick = async () => {
        confirmBtn.disabled = true;
        if (keepBtn) keepBtn.disabled = true;
        confirmBtn.textContent = "Cancelling...";

        try {
          const fd = new FormData();
          fd.append("action", "cancel");
          fd.append("request_id", pendingCancelRequestId);

          const res = await fetch("../../backend/user/document-request.php", {
            method: "POST",
            body: fd
          });

          const data = await res.json();

          if (res.status === 409) {
            dialog.close();
            await AppDialog.alert({
              title: "Request cannot be cancelled",
              message: data.message || "This request can no longer be cancelled because it is already being processed.",
              type: "warning",
            });
            if (pendingCancelRequestId) openModal(pendingCancelRequestId);
            notifySubscribersOfCancellation();
            return;
          }

          if (!res.ok || !data.success) {
            dialog.close();
            await AppDialog.alert({
              title: "Cancellation failed",
              message: data.message || "Unable to cancel request. Please try again.",
              type: "error",
            });
            return;
          }

          dialog.close();

          // On success: show cancelled request in modal
          if (data.request && modalBody) {
            modalBody.innerHTML = renderModalContent(data.request);
            fillProcessedBy(modalBody, data.request);
            mountResidentDocumentPreview(data.request);
          }

          notifySubscribersOfCancellation();
        } catch (err) {
          console.error("Cancel Request Error:", err);
          dialog.close();
          await AppDialog.alert({
            title: "Network error",
            message: "A network error occurred while cancelling the request.",
            type: "error",
          });
        }
      };
    }

    dialog.showModal();
  }

  function notifySubscribersOfCancellation() {
    if (typeof window.onDocumentRequestCancelled === "function") {
      window.onDocumentRequestCancelled();
    }
    if (typeof window.refreshCardStatuses === "function") {
      window.refreshCardStatuses();
    }
    if (typeof window.loadDashboardData === "function") {
      window.loadDashboardData();
    }
  }

  async function openModal(requestId) {
    const curModal = document.getElementById("docRequestModal");
    const curBody = document.getElementById("modalBody");
    if (!curModal || !curBody) return;

    curModal.classList.add("show");
    document.body.classList.add("modal-open");

    // Loading State
    curBody.innerHTML = `
      <div class="modal-loading-state">
        <div class="modal-spinner"></div>
        <p>Loading document request details...</p>
      </div>
    `;

    try {
      const res = await fetch(`../../backend/user/document-request.php?request_id=${encodeURIComponent(requestId)}`);
      const data = await res.json();

      if (res.ok && data.success && data.request) {
        curBody.innerHTML = renderModalContent(data.request);
        fillProcessedBy(curBody, data.request);
        mountResidentDocumentPreview(data.request);

        const modalStatus = String(data.request.status || "").trim().toLowerCase();
        if (["rejected", "completed"].includes(modalStatus)) {
          markDocumentRequestSeen(data.request.request_id ?? data.request.id, modalStatus);
        }
        return;
      }

      curBody.innerHTML = `
        <div class="modal-error-state">
          <p>${escapeHTML(data.message || "Failed to retrieve request details.")}</p>
        </div>
      `;
    } catch (err) {
      curBody.innerHTML = `
        <div class="modal-error-state">
          <p>Unable to connect to the server. Please try again later.</p>
        </div>
      `;
    }
  }

  function closeModal() {
    const curModal = document.getElementById("docRequestModal");
    if (!curModal) return;
    curModal.classList.remove("show");
    document.body.classList.remove("modal-open");
  }

  // Setup listeners when DOM is loaded
  function initModalListeners() {
    const m = document.getElementById("docRequestModal");
    const mb = document.getElementById("modalBody");
    const cb = document.getElementById("closeDocModal");

    if (cb) {
      cb.addEventListener("click", closeModal);
    }

    if (m) {
      m.addEventListener("click", (e) => {
        if (e.target === m) closeModal();
      });
    }

    if (mb) {
      mb.addEventListener("click", (e) => {
        const cancelBtn = e.target.closest(".btn-cancel-request");
        if (cancelBtn) {
          e.preventDefault();
          handleCancelButtonClick(cancelBtn);
        }
      });
    }

    window.addEventListener("keydown", (e) => {
      const cur = document.getElementById("docRequestModal");
      if (e.key === "Escape" && cur && cur.classList.contains("show")) {
        closeModal();
      }
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initModalListeners);
  } else {
    initModalListeners();
  }

  // Expose to window for all pages
  window.openDocumentDetailsModal = openModal;
  window.closeDocumentDetailsModal = closeModal;
  window.mapStatus = mapStatus;
  window.renderModalContent = renderModalContent;
  window.renderStatusTracker = renderStatusTracker;
  window.escapeHTML = escapeHTML;
  window.formatDate = formatDate;
  window.formatDateShort = formatDateShort;
  window.markDocumentRequestsSeen = markDocumentRequestsSeen;
  window.markDocumentRequestSeen = markDocumentRequestSeen;
})();
