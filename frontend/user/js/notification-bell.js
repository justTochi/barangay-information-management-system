/**
 * Shared resident and administrator notification bell.
 * Set data-notification-mode="admin" on .notif-wrap for administrator notices.
 */
(function () {
  "use strict";

  const POLL_INTERVAL_MS = 60000;
  const bellButton = document.getElementById("notifBellBtn");
  const notificationDot = document.getElementById("notifDot");
  const notificationPanel = document.getElementById("notifPanel");
  const notificationWrap = bellButton ? bellButton.closest(".notif-wrap") : null;
  const isAdmin = notificationWrap && notificationWrap.dataset.notificationMode === "admin";
  const endpoint = isAdmin
    ? "../../backend/admin/notifications.php"
    : "../../backend/user/notification-seen.php";
  let notifications = [];
  let pollingTimer = null;
  let activeRefresh = null;

  if (!bellButton || !notificationDot || !notificationPanel || !notificationWrap) return;

  function formatNotificationDate(value) {
    if (!value) return "Recent";
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return String(value);
    return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  }

  function setDotVisibility(unseenCount) {
    notificationDot.hidden = Number(unseenCount) < 1;
  }

  function renderPanelMessage(message, className) {
    const messageElement = document.createElement("p");
    messageElement.className = className;
    messageElement.textContent = message;
    notificationPanel.replaceChildren(messageElement);
  }

  function notificationLink(item) {
    if (!isAdmin) return "my-request.html";
    return item.type === "new_registration" ? "user-verification.html" : (item.link || "admin-docsreq.html");
  }

  function renderNotifications() {
    if (notifications.length === 0) {
      renderPanelMessage("No new notifications.", "notif-empty");
      return;
    }

    const list = document.createElement("div");
    list.className = "notif-list";

    notifications.forEach((item) => {
      const status = String(item.status || "").toLowerCase();
      if (!isAdmin && !["approved", "rejected", "completed"].includes(status)) return;

      const link = document.createElement("a");
      link.className = "notif-item";
      link.href = notificationLink(item);
      if (Number(item.is_unseen) === 1) link.classList.add("is-unseen");

      const title = document.createElement("strong");
      title.className = "notif-document";
      title.textContent = isAdmin ? (item.title || "New activity") : (item.document_type || "Document request");

      const meta = document.createElement("span");
      meta.className = "notif-meta";

      if (isAdmin) {
        const detail = document.createElement("span");
        detail.textContent = item.detail || "";
        meta.appendChild(detail);
      } else {
        const statusLabel = document.createElement("span");
        statusLabel.className = `notif-status ${status}`;
        statusLabel.textContent = status === "approved" ? "In Process" : status === "rejected" ? "Rejected" : "Completed";
        meta.appendChild(statusLabel);
      }

      const dateLabel = document.createElement("span");
      dateLabel.className = "notif-date";
      dateLabel.textContent = formatNotificationDate(item.created_at || item.notification_date || item.processed_date || item.request_date);
      meta.appendChild(dateLabel);
      link.append(title, meta);
      list.appendChild(link);
    });

    if (list.childElementCount === 0) {
      renderPanelMessage("No new notifications.", "notif-empty");
      return;
    }

    notificationPanel.replaceChildren(list);
  }

  function refreshNotifications() {
    if (activeRefresh) return activeRefresh;
    activeRefresh = (async () => {
      try {
        const response = await fetch(endpoint, { credentials: "same-origin" });
        const data = await response.json();
        if (response.status === 401) {
          window.location.href = isAdmin ? "../user/login.html" : "login.html";
          return;
        }
        if (!response.ok || !data.success) {
          if (!notificationPanel.hidden) renderPanelMessage(data.message || "Unable to load notifications.", "notif-empty notif-error");
          return;
        }

        notifications = Array.isArray(data.items) ? data.items : [];
        if (isAdmin) notifications.forEach((item) => { item.is_unseen = 1; });
        setDotVisibility(isAdmin ? data.unseen_total : data.unseen_count);
        if (!notificationPanel.hidden) renderNotifications();
      } catch (error) {
        if (!notificationPanel.hidden) renderPanelMessage("Unable to load notifications.", "notif-empty notif-error");
      } finally {
        activeRefresh = null;
      }
    })();
    return activeRefresh;
  }

  function visibleUnseenItems() {
    return notifications.filter((item) => Number(item.is_unseen) === 1).map((item) => {
      if (isAdmin) return { type: String(item.type || ""), ref_id: Number(item.ref_id) };
      return { request_id: Number(item.request_id), status: String(item.status || "").toLowerCase() };
    }).filter((item) => isAdmin
      ? Number.isInteger(item.ref_id) && item.ref_id > 0 && ["new_request", "cancelled_request", "new_registration"].includes(item.type)
      : Number.isInteger(item.request_id) && item.request_id > 0 && ["approved", "rejected", "completed"].includes(item.status));
  }

  async function markVisibleNotificationsSeen() {
    const unseenItems = visibleUnseenItems();
    if (unseenItems.length === 0) return;
    setDotVisibility(0);
    notifications.forEach((item) => { item.is_unseen = 0; });
    renderNotifications();

    const batchSize = isAdmin ? 10 : 50;
    const requests = [];
    for (let start = 0; start < unseenItems.length; start += batchSize) {
      const body = isAdmin
        ? { action: "mark_seen", items: unseenItems.slice(start, start + batchSize) }
        : { items: unseenItems.slice(start, start + batchSize) };
      requests.push(fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "same-origin",
        body: JSON.stringify(body)
      }));
    }

    try {
      await Promise.all(requests);
      if (!isAdmin) await refreshNotifications();
    } catch (error) {
      await refreshNotifications();
    }
  }

  function openPanel() {
    notificationPanel.hidden = false;
    bellButton.setAttribute("aria-expanded", "true");
    renderNotifications();
    refreshNotifications().then(markVisibleNotificationsSeen);
  }

  function closePanel(restoreFocus) {
    if (notificationPanel.hidden) return;
    notificationPanel.hidden = true;
    bellButton.setAttribute("aria-expanded", "false");
    if (restoreFocus) bellButton.focus();
  }

  function startPolling() {
    if (pollingTimer !== null || document.visibilityState !== "visible") return;
    pollingTimer = window.setInterval(refreshNotifications, POLL_INTERVAL_MS);
  }

  function stopPolling() {
    if (pollingTimer === null) return;
    window.clearInterval(pollingTimer);
    pollingTimer = null;
  }

  bellButton.addEventListener("click", () => notificationPanel.hidden ? openPanel() : closePanel(true));
  document.addEventListener("click", (event) => {
    if (!notificationPanel.hidden && !notificationWrap.contains(event.target)) closePanel(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !notificationPanel.hidden) {
      event.preventDefault();
      closePanel(true);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      stopPolling();
      return;
    }
    refreshNotifications();
    startPolling();
  });
  window.addEventListener("focus", refreshNotifications);

  refreshNotifications();
  startPolling();
})();
