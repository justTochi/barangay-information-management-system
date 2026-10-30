(function () {
  "use strict";

  const endpoint = "../../backend/admin/dashboard.php";
  const statElements = {
    totalResidents: document.getElementById("totalResidents"),
    pendingApplications: document.getElementById("pendingApplications"),
    totalRequests: document.getElementById("totalRequests"),
    pendingRequests: document.getElementById("pendingRequests"),
    inProcessRequests: document.getElementById("inProcessRequests"),
    completedRequests: document.getElementById("completedRequests"),
    rejectedRequests: document.getElementById("rejectedRequests"),
    cancelledRequests: document.getElementById("cancelledRequests")
  };
  const message = document.getElementById("dashboardSummaryMessage");
  const statusBar = document.getElementById("requestStatusBar");
  const statusLegend = document.getElementById("requestStatusLegend");
  const recentActivity = document.getElementById("dashboardRecentActivity");

  const statusItems = [
    { key: "pending", label: "Pending", className: "pending" },
    { key: "in_process", label: "In Process", className: "in-process" },
    { key: "completed", label: "Completed", className: "completed" },
    { key: "rejected", label: "Rejected", className: "rejected" },
    { key: "cancelled", label: "Cancelled", className: "cancelled" }
  ];

  function setCount(element, value) {
    if (element) element.textContent = String(Number(value) || 0);
  }

  function showError() {
    if (!message) return;
    message.hidden = false;
    message.textContent = "Unable to load dashboard summaries. Please try again later.";
  }

  function renderStatusOverview(requests) {
    const total = Number(requests.total) || 0;
    if (!statusBar || !statusLegend) return;
    statusBar.replaceChildren();
    statusLegend.replaceChildren();

    statusItems.forEach((item) => {
      const count = Number(requests[item.key]) || 0;
      const segment = document.createElement("span");
      segment.className = `dashboard-status-segment ${item.className}`;
      segment.style.flexBasis = total > 0 ? `${(count / total) * 100}%` : "0%";
      segment.title = `${item.label}: ${count}`;
      segment.setAttribute("aria-hidden", "true");
      statusBar.appendChild(segment);

      const legendItem = document.createElement("div");
      legendItem.className = "dashboard-status-legend-item";
      const swatch = document.createElement("span");
      swatch.className = `dashboard-status-swatch ${item.className}`;
      swatch.setAttribute("aria-hidden", "true");
      const label = document.createElement("span");
      label.textContent = item.label;
      const value = document.createElement("strong");
      value.textContent = String(count);
      legendItem.append(swatch, label, value);
      statusLegend.appendChild(legendItem);
    });

    statusBar.setAttribute("aria-label", total > 0
      ? `Request status distribution: ${total} total requests`
      : "No document requests yet");
  }

  function formatActivityDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "Date unavailable";
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function renderRecentActivity(items) {
    if (!recentActivity) return;
    recentActivity.replaceChildren();
    if (!Array.isArray(items) || items.length === 0) {
      const empty = document.createElement("p");
      empty.className = "dashboard-empty-state";
      empty.textContent = "No recent activity to display.";
      recentActivity.appendChild(empty);
      return;
    }

    items.forEach((item) => {
      const entry = document.createElement("article");
      entry.className = "dashboard-recent-item";
      const title = document.createElement("strong");
      title.textContent = String(item.title || "Activity update");
      const detail = document.createElement("span");
      detail.textContent = String(item.detail || "");
      const time = document.createElement("time");
      time.dateTime = String(item.created_at || "");
      time.textContent = formatActivityDate(item.created_at);
      entry.append(title, detail, time);
      recentActivity.appendChild(entry);
    });
  }

  async function loadDashboardSummary() {
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error("Dashboard summary unavailable");

      const residents = result.residents || {};
      const requests = result.requests || {};
      setCount(statElements.totalResidents, residents.total);
      setCount(statElements.pendingApplications, residents.pending_applications);
      setCount(statElements.totalRequests, requests.total);
      setCount(statElements.pendingRequests, requests.pending);
      setCount(statElements.inProcessRequests, requests.in_process);
      setCount(statElements.completedRequests, requests.completed);
      setCount(statElements.rejectedRequests, requests.rejected);
      setCount(statElements.cancelledRequests, requests.cancelled);
      renderStatusOverview(requests);
      renderRecentActivity(result.recent_activity);
    } catch (error) {
      console.error("Dashboard summary error:", error);
      showError();
    }
  }

  loadDashboardSummary();
})();
