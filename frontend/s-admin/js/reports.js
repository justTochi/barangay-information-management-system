(function () {
  "use strict";

  const endpoint = "../../backend/superadmin/reports.php";
  const actionLabels = {
    appoint_submitted: "Admin appointment submitted", appointment_declined: "Admin appointment declined by resident",
    appointment_cancelled: "Admin appointment cancelled", proof_uploaded: "Appointment proof uploaded by resident",
    appointment_accepted: "Admin appointment approved", appointment_rejected: "Admin appointment rejected",
    admin_activated: "Admin activated", admin_deactivated: "Admin deactivated",
    admin_removed: "Admin removed", resident_edited: "Resident information updated"
  };
  const state = { activityPage: 1 };
  const status = document.getElementById("reportsStatus");

  function setStatus(message, error) {
    status.textContent = message || "";
    status.classList.toggle("error", Boolean(error));
  }

  function query(report, values) {
    const params = new URLSearchParams({ report });
    Object.entries(values || {}).forEach(([key, value]) => { if (value) params.set(key, value); });
    return `${endpoint}?${params.toString()}`;
  }

  function renderRows(id, values, label) {
    const body = document.getElementById(id);
    body.replaceChildren();
    const entries = Object.entries(values || {});
    if (!entries.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 2;
      cell.textContent = "No report data found.";
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }
    entries.forEach(([key, value]) => {
      const row = document.createElement("tr");
      const name = document.createElement("td");
      const count = document.createElement("td");
      name.textContent = label ? label(key) : key;
      count.textContent = String(value);
      row.append(name, count);
      body.appendChild(row);
    });
  }

  function setExport(id, exportName, values) {
    document.getElementById(id).href = query("export", { export: exportName, ...values });
    document.getElementById(`${id}Excel`).href = query("export", { export: exportName, format: "xlsx", ...values });
  }

  async function exportExcel(event) {
    event.preventDefault();
    const link = event.currentTarget;
    try {
      const response = await fetch(link.href, { credentials: "same-origin", cache: "no-store" });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.message || "Unable to create the Excel export.");
      }
      const file = await response.blob();
      const disposition = response.headers.get("Content-Disposition") || "";
      const filename = (disposition.match(/filename="([^"]+)"/) || [])[1] || "bims-report.xlsx";
      const download = document.createElement("a");
      download.href = URL.createObjectURL(file);
      download.download = filename;
      document.body.appendChild(download);
      download.click();
      download.remove();
      URL.revokeObjectURL(download.href);
    } catch (error) {
      if (window.AppDialog && typeof window.AppDialog.alert === "function") {
        await window.AppDialog.alert({ title: "Excel export", message: error.message || "Unable to create the Excel export.", type: "error" });
      } else {
        setStatus(error.message || "Unable to create the Excel export.", true);
      }
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? (value || "—") : date.toLocaleString("en-PH", { dateStyle: "medium", timeStyle: "short" });
  }

  async function requestReport(report, values) {
    const response = await fetch(query(report, values), { credentials: "same-origin", cache: "no-store" });
    const data = await response.json();
    if (!response.ok || !data.success) throw new Error(data.message || "Unable to load this report.");
    return data.data;
  }

  async function loadResidents() {
    const data = await requestReport("residents");
    document.getElementById("residentReportTotal").textContent = String(data.total || 0);
    renderRows("residentTypeReportBody", data.by_resident_type, (value) => value.charAt(0).toUpperCase() + value.slice(1));
    renderRows("residentPurokReportBody", data.by_purok);
    renderRows("residentAgeReportBody", data.by_age_group);
  }

  function documentFilters() { return { date_from: document.getElementById("documentDateFrom").value, date_to: document.getElementById("documentDateTo").value }; }

  async function loadDocuments() {
    const filters = documentFilters();
    const data = await requestReport("documents", filters);
    document.getElementById("documentReportTotal").textContent = String(data.total || 0);
    renderRows("documentTypeReportBody", data.by_document_type);
    renderRows("documentStatusReportBody", data.by_status, (value) => value === "approved" ? "In Process" : value.charAt(0).toUpperCase() + value.slice(1));
    renderRows("documentMonthReportBody", data.by_month);
    setExport("exportDocuments", "documents", filters);
  }

  function activityFilters() { return { action: document.getElementById("activityAction").value, date_from: document.getElementById("activityDateFrom").value, date_to: document.getElementById("activityDateTo").value }; }

  function renderActivity(items) {
    const body = document.getElementById("activityReportBody");
    body.replaceChildren();
    if (!items.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 5;
      cell.textContent = "No activity found for these filters.";
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }
    items.forEach((item) => {
      const row = document.createElement("tr");
      [formatDate(item.created_at), actionLabels[item.action] || "System activity", item.actor_name || "Unknown user", item.target || "—", item.remarks || "—"].forEach((value) => {
        const cell = document.createElement("td");
        cell.textContent = value;
        row.appendChild(cell);
      });
      body.appendChild(row);
    });
  }

  async function loadActivity() {
    const filters = { ...activityFilters(), page: String(state.activityPage) };
    const data = await requestReport("activity", filters);
    state.activityPage = data.page || 1;
    document.getElementById("activityReportTotal").textContent = `${data.total || 0} ${(data.total || 0) === 1 ? "activity entry" : "activity entries"}`;
    document.getElementById("activityPageInfo").textContent = data.total ? `Page ${data.page} of ${data.total_pages}` : "No activity found.";
    document.getElementById("previousActivity").disabled = state.activityPage <= 1 || !data.total;
    document.getElementById("nextActivity").disabled = state.activityPage >= data.total_pages || !data.total;
    renderActivity(Array.isArray(data.activity) ? data.activity : []);
    setExport("exportActivity", "activity", activityFilters());
  }

  async function loadAll() {
    setStatus("Loading reports...");
    try {
      await Promise.all([loadResidents(), loadDocuments(), loadActivity()]);
      setStatus("");
    } catch (error) {
      setStatus(error.message || "Unable to load reports.", true);
    }
  }

  document.getElementById("documentReportFilters").addEventListener("submit", (event) => { event.preventDefault(); loadDocuments().catch((error) => setStatus(error.message, true)); });
  document.getElementById("clearDocumentDates").addEventListener("click", () => { document.getElementById("documentReportFilters").reset(); loadDocuments().catch((error) => setStatus(error.message, true)); });
  document.getElementById("activityReportFilters").addEventListener("submit", (event) => { event.preventDefault(); state.activityPage = 1; loadActivity().catch((error) => setStatus(error.message, true)); });
  document.getElementById("clearActivityFilters").addEventListener("click", () => { document.getElementById("activityReportFilters").reset(); state.activityPage = 1; loadActivity().catch((error) => setStatus(error.message, true)); });
  document.getElementById("previousActivity").addEventListener("click", () => { if (state.activityPage > 1) { state.activityPage -= 1; loadActivity().catch((error) => setStatus(error.message, true)); } });
  document.getElementById("nextActivity").addEventListener("click", () => { state.activityPage += 1; loadActivity().catch((error) => setStatus(error.message, true)); });
  document.getElementById("printReports").addEventListener("click", () => window.print());
  document.querySelectorAll(".reports-export-excel").forEach((link) => link.addEventListener("click", exportExcel));
  loadAll();
})();
