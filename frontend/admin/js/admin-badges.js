/**
 * Admin sidebar work-queue badges.
 * Counts are not affected by per-admin notification seen state.
 */
(function () {
  "use strict";

  const endpoint = "../../backend/admin/notifications.php";
  const badgeDefinitions = [
    {
      href: "admin-docsreq.html",
      countKey: "pending_requests",
      label: "pending requests"
    },
    {
      href: "user-verification.html",
      countKey: "pending_registrations",
      label: "pending registrations"
    }
  ];

  let pollTimer = null;
  let pollingStopped = false;

  function getSidebarLink(href) {
    return document.querySelector(`.sidebar a[href="${href}"]`);
  }

  function getOrCreateBadge(link) {
    let badge = link.querySelector(".admin-sidebar-badge");
    if (!badge) {
      badge = document.createElement("span");
      badge.className = "admin-sidebar-badge";
      badge.setAttribute("aria-hidden", "true");
      link.appendChild(badge);
    }
    return badge;
  }

  function updateBadge(definition, value) {
    const link = getSidebarLink(definition.href);
    if (!link) return;

    const count = Math.max(0, Number(value) || 0);
    const badge = getOrCreateBadge(link);
    badge.textContent = count > 99 ? "99+" : String(count);
    badge.hidden = count === 0;
    link.classList.add("admin-sidebar-link");
    link.setAttribute("aria-label", `${count} ${definition.label}`);
  }

  function stopPolling() {
    if (pollTimer !== null) {
      window.clearTimeout(pollTimer);
      pollTimer = null;
    }
  }

  async function loadBadges() {
    const response = await fetch(endpoint);
    const data = await response.json();
    if (!response.ok || !data.success) {
      throw new Error("Unable to load administrator counts.");
    }

    const counts = data.counts || {};
    badgeDefinitions.forEach((definition) => {
      updateBadge(definition, counts[definition.countKey]);
    });
  }

  function schedulePolling() {
    stopPolling();
    if (pollingStopped || document.visibilityState !== "visible") return;

    pollTimer = window.setTimeout(async () => {
      pollTimer = null;
      try {
        await loadBadges();
        schedulePolling();
      } catch (error) {
        pollingStopped = true;
        stopPolling();
      }
    }, 60000);
  }

  async function initializeBadges() {
    try {
      await loadBadges();
      schedulePolling();
    } catch (error) {
      pollingStopped = true;
      stopPolling();
    }
  }

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") {
      stopPolling();
      return;
    }

    if (!pollingStopped) {
      initializeBadges();
    }
  });

  initializeBadges();
})();
