(function () {
  "use strict";

  const actionLabels = {
    appoint_submitted: "Admin appointment submitted",
    appointment_declined: "Admin appointment declined by resident",
    appointment_cancelled: "Admin appointment cancelled",
    appointment_accepted: "Admin appointment approved",
    appointment_rejected: "Admin appointment rejected",
    admin_activated: "Admin activated",
    admin_deactivated: "Admin deactivated",
    admin_removed: "Admin removed",
    resident_edited: "Resident information updated"
  };

  function setText(id, value) {
    const element = document.getElementById(id);
    if (element) {
      element.textContent = String(value);
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return value || "Date unavailable";
    }

    return date.toLocaleString("en-PH", {
      dateStyle: "medium",
      timeStyle: "short"
    });
  }

  function createCell(value) {
    const cell = document.createElement("td");
    cell.textContent = value;
    return cell;
  }

  function renderAppointments(appointments) {
    const body = document.getElementById("pendingAppointmentsTableBody");
    if (!body) {
      return;
    }

    body.replaceChildren();
    if (!appointments.length) {
      const row = document.createElement("tr");
      const cell = createCell("No pending admin appointments.");
      cell.colSpan = 5;
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }

    appointments.forEach((appointment) => {
      const row = document.createElement("tr");
      const statusCell = document.createElement("td");
      const status = document.createElement("span");
      status.className = "status pending";
      status.textContent = "Pending";
      statusCell.appendChild(status);

      const actionCell = document.createElement("td");
      const reviewLink = document.createElement("a");
      reviewLink.className = "view-request";
      reviewLink.href = "appointments.html";
      reviewLink.textContent = "Review";
      actionCell.appendChild(reviewLink);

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

  function renderActivity(activity) {
    const list = document.getElementById("recentActivityList");
    if (!list) {
      return;
    }

    list.replaceChildren();
    if (!activity.length) {
      const empty = document.createElement("p");
      empty.className = "dashboard-empty-state";
      empty.textContent = "No system activity has been recorded yet.";
      list.appendChild(empty);
      return;
    }

    activity.forEach((item) => {
      const entry = document.createElement("div");
      entry.className = "dashboard-recent-item";
      const title = document.createElement("strong");
      const detail = document.createElement("span");
      const time = document.createElement("time");
      const readableAction = actionLabels[item.action] || "System activity";
      const details = [item.user_name, item.target, item.remarks].filter(Boolean);

      title.textContent = readableAction;
      detail.textContent = details.join(" — ") || "No additional details.";
      time.dateTime = item.created_at || "";
      time.textContent = formatDate(item.created_at);
      entry.append(title, detail, time);
      list.appendChild(entry);
    });
  }

  function showDashboardError(message) {
    ["totalResidents", "activeAdmins", "pendingAppointments", "totalRequests"].forEach((id) => setText(id, "—"));
    renderAppointments([]);

    const activityList = document.getElementById("recentActivityList");
    if (activityList) {
      activityList.replaceChildren();
      const error = document.createElement("p");
      error.className = "dashboard-empty-state";
      error.textContent = "Unable to load recent system activity.";
      activityList.appendChild(error);
    }

    if (window.AppDialog && typeof window.AppDialog.alert === "function") {
      window.AppDialog.alert({
        title: "Dashboard unavailable",
        message,
        type: "error"
      });
    }
  }

  async function loadDashboard() {
    try {
      const response = await fetch("../../backend/superadmin/dashboard.php", {
        credentials: "same-origin"
      });
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.message || "Unable to load the superadmin dashboard.");
      }

      setText("totalResidents", data.counts.total_residents);
      setText("activeAdmins", data.counts.active_admins);
      setText("pendingAppointments", data.counts.pending_appointments);
      setText("totalRequests", data.counts.pending_document_requests);
      renderAppointments(Array.isArray(data.pending_appointments) ? data.pending_appointments : []);
      renderActivity(Array.isArray(data.activity) ? data.activity : []);
    } catch (error) {
      console.error("Superadmin dashboard load failed:", error);
      showDashboardError(error.message || "Please try again later.");
    }
  }

  loadDashboard();
})();
