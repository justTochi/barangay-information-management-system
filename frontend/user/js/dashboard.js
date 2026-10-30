/**
 * Resident Dashboard Dynamic Script
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Implements:
 * - Dynamic resident greeting
 * - Real-time request counts & responsive stat cards linking to filtered my-request.html
 * - 5 latest requests table with shared details modal
 * - Loading, empty, and retry states
 */

(function () {
  "use strict";

  const welcomeText = document.getElementById("dashboardWelcomeText");
  const userProfileAvatar = document.querySelector(".user-profile");
  const totalCountLabel = document.getElementById("totalRequestsCount");

  const countPending = document.getElementById("countPending");
  const countInProcess = document.getElementById("countInProcess");
  const countCompleted = document.getElementById("countCompleted");
  const countRejected = document.getElementById("countRejected");

  const recentTableContainer = document.getElementById("recentTableContainer");
  const recentTableBody = document.getElementById("recentTableBody");
  const dashboardStateContainer = document.getElementById("dashboardStateContainer");

  function escapeHTML(str) {
    if (typeof window.escapeHTML === "function") {
      return window.escapeHTML(str);
    }
    return String(str || "").replace(/[&<>'"]/g, (tag) => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
    }[tag] || tag));
  }

  function formatDate(val) {
    if (typeof window.formatDate === "function") {
      return window.formatDate(val);
    }
    if (!val) return "N/A";
    const d = new Date(val);
    return isNaN(d.getTime()) ? String(val) : d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  async function loadDashboard() {
    if (dashboardStateContainer) {
      dashboardStateContainer.classList.remove("is-hidden", "error");
      dashboardStateContainer.innerHTML = `
        <div class="modal-spinner"></div>
        <p>Loading your dashboard overview...</p>
      `;
    }
    if (recentTableContainer) {
      recentTableContainer.classList.add("is-hidden");
    }

    try {
      const res = await fetch("../../backend/user/dashboard.php");
      const data = await res.json();

      if (res.status === 401) {
        window.location.href = "login.html";
        return;
      }

      if (!res.ok || !data.success) {
        showErrorState(data.message || "Failed to load dashboard data.");
        return;
      }

      renderDashboard(data);
    } catch (err) {
      console.error("Dashboard Load Error:", err);
      showErrorState("Unable to connect to the server. Please check your network and try again.");
    }
  }

  function showErrorState(msg) {
    if (!dashboardStateContainer) return;
    dashboardStateContainer.classList.remove("is-hidden");
    dashboardStateContainer.classList.add("error");
    dashboardStateContainer.innerHTML = `
      <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="icon-error-cross">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12.01" y2="16"></line>
      </svg>
      <p>${escapeHTML(msg)}</p>
      <button type="button" class="btn-retry" id="btnRetryDashboard">Retry</button>
    `;
    const retryBtn = document.getElementById("btnRetryDashboard");
    if (retryBtn) retryBtn.addEventListener("click", loadDashboard);
  }

  function renderDashboard(data) {
    // 1. Welcome Message & Profile
    const firstName = data.first_name || "Resident";
    if (welcomeText) {
      welcomeText.textContent = `Welcome back, ${firstName}! Here's an overview of your requests and activities.`;
    }
    if (userProfileAvatar) {
      userProfileAvatar.textContent = firstName.charAt(0).toUpperCase();
    }

    // 2. Counts & Stat Cards
    const counts = data.counts || {};
    const total = Number(counts.total) || 0;
    const pending = Number(counts.pending) || 0;
    const approved = Number(counts.approved) || 0;
    const completed = Number(counts.completed) || 0;
    const rejected = Number(counts.rejected) || 0;

    if (countPending) countPending.textContent = String(pending);
    if (countInProcess) countInProcess.textContent = String(approved);
    if (countCompleted) countCompleted.textContent = String(completed);
    if (countRejected) countRejected.textContent = String(rejected);

    if (totalCountLabel) {
      totalCountLabel.textContent = `${total} request${total === 1 ? "" : "s"} in total`;
    }

    // 3. Recent Requests Table or Empty State
    const recent = Array.isArray(data.recent) ? data.recent : [];

    if (total === 0 || recent.length === 0) {
      if (recentTableContainer) recentTableContainer.classList.add("is-hidden");
      if (dashboardStateContainer) {
        dashboardStateContainer.classList.remove("is-hidden", "error");
        dashboardStateContainer.innerHTML = `
          <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="2">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
            <polyline points="14 2 14 8 20 8"></polyline>
            <line x1="16" y1="13" x2="8" y2="13"></line>
            <line x1="16" y1="17" x2="8" y2="17"></line>
            <polyline points="10 9 9 9 8 9"></polyline>
          </svg>
          <h3>You have no document requests yet.</h3>
          <p>Get started by submitting a request for your barangay certificates or clearances.</p>
          <a href="document-request.html" class="btn-primary-action">Request a Document</a>
        `;
      }
      return;
    }

    // Populate recent table
    if (dashboardStateContainer) dashboardStateContainer.classList.add("is-hidden");
    if (recentTableContainer) recentTableContainer.classList.remove("is-hidden");

    if (recentTableBody) {
      recentTableBody.innerHTML = "";
      recent.forEach((req) => {
        const tr = document.createElement("tr");

        const statusInfo = typeof window.mapStatus === "function"
          ? window.mapStatus(req.status)
          : { display: req.status || "Pending", badgeClass: (req.status || "pending").toLowerCase() };

        const dateStr = formatDate(req.request_date || req.created_at);
        const docName = req.document_name || req.document_type || "N/A";
        const purpose = req.purpose || "N/A";

        tr.innerHTML = `
          <td>#${escapeHTML(String(req.request_id))}</td>
          <td>${escapeHTML(docName)}</td>
          <td>${escapeHTML(purpose)}</td>
          <td>${escapeHTML(dateStr)}</td>
          <td><span class="status ${statusInfo.badgeClass}">${escapeHTML(statusInfo.display)}</span></td>
          <td>
            <button type="button" class="view-request" data-request-id="${escapeHTML(String(req.request_id))}">
              View
            </button>
          </td>
        `;

        const viewBtn = tr.querySelector(".view-request");
        if (viewBtn) {
          viewBtn.addEventListener("click", () => {
            if (typeof window.openDocumentDetailsModal === "function") {
              window.openDocumentDetailsModal(req.request_id);
            }
          });
        }

        recentTableBody.appendChild(tr);
      });
    }
  }

  // Subscribe to cancellation events from modal so dashboard stats refresh automatically
  window.loadDashboardData = loadDashboard;
  window.onDocumentRequestCancelled = loadDashboard;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadDashboard);
  } else {
    loadDashboard();
  }
})();
