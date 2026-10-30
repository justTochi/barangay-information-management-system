(function () {
  "use strict";

  const endpoint = "../../backend/admin/residents.php";
  const elements = {
    form: document.getElementById("residentFilters"),
    search: document.getElementById("residentSearch"),
    residentType: document.getElementById("residentType"),
    clear: document.getElementById("clearResidentFilters"),
    status: document.getElementById("residentStatus"),
    total: document.getElementById("residentTotal"),
    tableBody: document.getElementById("residentsTableBody"),
    previous: document.getElementById("previousResidents"),
    next: document.getElementById("nextResidents"),
    pageSummary: document.getElementById("residentPageSummary"),
    detailsDialog: document.getElementById("residentDetailsDialog"),
    detailsContent: document.getElementById("residentDetailsContent"),
    dialogName: document.getElementById("residentDialogName"),
    closeDetails: document.getElementById("closeResidentDetails"),
    documentViewer: document.getElementById("documentViewer"),
    documentTitle: document.getElementById("documentViewerTitle"),
    documentImage: document.getElementById("documentViewerImage"),
    documentState: document.getElementById("documentViewerState"),
    closeDocument: document.getElementById("closeDocumentViewer"),
    documentFrame: document.getElementById("documentImageContainer"),
    documentZoomOut: document.getElementById("zoomOut"),
    documentZoomIn: document.getElementById("zoomIn"),
    documentZoomReset: document.getElementById("resetZoom"),
    documentZoomLevel: document.getElementById("zoomLevel")
  };

  const state = {
    page: 1,
    totalPages: 1,
    documentZoom: 1,
    documentPanX: 0,
    documentPanY: 0,
    dragging: false,
    dragStartX: 0,
    dragStartY: 0,
    documentObjectUrl: ""
  };
  let searchTimer = null;

  fetch("../../backend/user/check_session.php", { credentials: "same-origin" })
    .then(function (response) { return response.ok ? response.json() : null; })
    .then(function (session) {
      if (session && (!session.authenticated || session.role !== "admin")) {
        window.location.href = "../user/login.html";
      }
    })
    .catch(function () {
      // The API independently enforces administrator access.
    });

  function text(value, fallback) {
    return value === null || value === undefined || value === "" ? (fallback || "N/A") : String(value);
  }

  function setStatus(message, isError) {
    elements.status.textContent = message || "";
    elements.status.classList.toggle("error", Boolean(isError));
  }

  function createCell(value, className) {
    const cell = document.createElement("td");
    cell.textContent = text(value);
    if (className) cell.className = className;
    return cell;
  }

  function renderResidents(residents) {
    elements.tableBody.textContent = "";

    if (!residents.length) {
      const row = document.createElement("tr");
      const cell = document.createElement("td");
      cell.colSpan = 8;
      cell.className = "resident-empty-cell";
      cell.textContent = "No residents matched the current search or filters.";
      row.appendChild(cell);
      elements.tableBody.appendChild(row);
      return;
    }

    residents.forEach(function (resident) {
      const row = document.createElement("tr");
      row.appendChild(createCell(resident.resident_id));
      row.appendChild(createCell(resident.full_name, "resident-name"));
      row.appendChild(createCell(resident.age === null ? "N/A" : resident.age + " years"));
      row.appendChild(createCell(resident.gender));
      row.appendChild(createCell(resident.phone_number));
      row.appendChild(createCell(resident.resident_type));

      const statusCell = document.createElement("td");
      const badge = document.createElement("span");
      badge.className = "status " + (resident.account_status || "");
      badge.textContent = text(resident.account_status, "Unavailable");
      statusCell.appendChild(badge);
      row.appendChild(statusCell);

      const actionCell = document.createElement("td");
      const viewButton = document.createElement("button");
      viewButton.type = "button";
      viewButton.className = "resident-view-button";
      viewButton.textContent = "View Details";
      viewButton.addEventListener("click", function () {
        loadResidentDetails(resident.resident_id);
      });
      actionCell.appendChild(viewButton);
      row.appendChild(actionCell);
      elements.tableBody.appendChild(row);
    });
  }

  async function loadResidents() {
    setStatus("Loading residents...");
    elements.tableBody.textContent = "";
    const params = new URLSearchParams({
      action: "list",
      page: state.page,
      per_page: 10,
      search: elements.search.value.trim(),
      resident_type: elements.residentType.value
    });

    try {
      const response = await fetch(endpoint + "?" + params.toString(), { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load residents.");

      state.page = data.page;
      state.totalPages = data.total_pages;
      elements.total.textContent = data.total + (data.total === 1 ? " resident" : " residents");
      elements.pageSummary.textContent = "Page " + data.page + " of " + data.total_pages;
      elements.previous.disabled = data.page <= 1;
      elements.next.disabled = data.page >= data.total_pages;
      renderResidents(data.residents || []);
      setStatus("");
    } catch (error) {
      elements.tableBody.textContent = "";
      setStatus(error.message || "Unable to load residents.", true);
      elements.total.textContent = "Unable to load total";
      elements.pageSummary.textContent = "Page unavailable";
      elements.previous.disabled = true;
      elements.next.disabled = true;
    }
  }

  function addDetailSection(title, fields) {
    const section = document.createElement("section");
    section.className = "resident-detail-section";
    const heading = document.createElement("h3");
    heading.textContent = title;
    section.appendChild(heading);
    const grid = document.createElement("div");
    grid.className = "resident-detail-grid";

    fields.forEach(function (field) {
      const item = document.createElement("div");
      item.className = "resident-detail-item";
      const label = document.createElement("span");
      label.textContent = field[0];
      const value = document.createElement("strong");
      value.textContent = text(field[1]);
      item.append(label, value);
      grid.appendChild(item);
    });

    section.appendChild(grid);
    elements.detailsContent.appendChild(section);
  }

  function addDocumentSection(resident) {
    const section = document.createElement("section");
    section.className = "resident-detail-section proof-section";
    const heading = document.createElement("h3");
    heading.textContent = "Submitted Proof";
    section.appendChild(heading);
    const previews = document.createElement("div");
    previews.className = "proof-images";

    [["proof", "Proof of Residency", resident.has_proof_document], ["id", "Valid ID", resident.has_id_document]].forEach(function (documentInfo) {
      const box = document.createElement("div");
      box.className = "proof-box";
      const label = document.createElement("span");
      label.textContent = documentInfo[1];
      box.appendChild(label);

      if (!documentInfo[2]) {
        const placeholder = document.createElement("div");
        placeholder.className = "proof-placeholder";
        placeholder.textContent = "No document uploaded";
        box.appendChild(placeholder);
        previews.appendChild(box);
        return;
      }

      const previewButton = document.createElement("button");
      previewButton.type = "button";
      previewButton.className = "proof-image document-viewer-trigger";
      previewButton.setAttribute("aria-label", "Open " + documentInfo[1]);
      const previewImage = document.createElement("img");
      previewImage.alt = documentInfo[1];
      previewImage.src = endpoint + "?action=document&resident_id=" + encodeURIComponent(resident.resident_id) + "&type=" + encodeURIComponent(documentInfo[0]);
      previewImage.addEventListener("error", function () {
        previewImage.hidden = true;
        previewButton.classList.add("document-preview-file");
      });
      previewButton.appendChild(previewImage);
      previewButton.addEventListener("click", function () {
        openResidentDocument(resident.resident_id, documentInfo[0], documentInfo[1]);
      });
      box.appendChild(previewButton);
      previews.appendChild(box);
    });

    section.appendChild(previews);
    elements.detailsContent.appendChild(section);
  }

  async function loadResidentDetails(residentId) {
    elements.detailsContent.textContent = "Loading resident details...";
    elements.dialogName.textContent = "Resident information";
    elements.detailsDialog.hidden = false;
    elements.detailsDialog.showModal();

    try {
      const response = await fetch(endpoint + "?action=details&resident_id=" + encodeURIComponent(residentId), { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.message || "Unable to load resident details.");
      const resident = data.resident;
      elements.dialogName.textContent = text(resident.full_name);
      elements.detailsContent.textContent = "";

      addDetailSection("Personal Information", [
        ["Resident ID", resident.resident_id], ["First Name", resident.first_name], ["Middle Name", resident.middle_name],
        ["Last Name", resident.last_name], ["Suffix", resident.suffix], ["Date of Birth", resident.birth_date],
        ["Age", resident.age_label], ["Place of Birth", resident.birth_place], ["Gender", resident.gender],
        ["Civil Status", resident.civil_status], ["Phone Number", resident.phone_number], ["Email Address", resident.email]
      ]);
      addDetailSection("Address Information", [["Address", resident.address]]);
      addDetailSection("Residency Information", [["Resident Type", resident.resident_type], ["Residing Since", resident.residing_since]]);
      addDetailSection("Account Information", [["Account Status", resident.account_status], ["Account Created", resident.account_created_at], ["Resident Record Created", resident.resident_created_at]]);
      addDocumentSection(resident);
    } catch (error) {
      elements.detailsContent.textContent = error.message || "Unable to load resident details.";
    }
  }

  function updateDocumentTransform() {
    elements.documentImage.style.transform = "translate(" + state.documentPanX + "px, " + state.documentPanY + "px) scale(" + state.documentZoom + ")";
    elements.documentZoomLevel.textContent = Math.round(state.documentZoom * 100) + "%";
  }

  function clearDocumentSource() {
    if (state.documentObjectUrl) {
      URL.revokeObjectURL(state.documentObjectUrl);
      state.documentObjectUrl = "";
    }
    elements.documentImage.removeAttribute("src");
    elements.documentImage.hidden = true;
    elements.documentState.hidden = true;
    elements.documentState.textContent = "";
    elements.documentState.classList.remove("error");
  }

  function showDocumentState(message, isError) {
    clearDocumentSource();
    elements.documentState.textContent = message;
    elements.documentState.hidden = false;
    elements.documentState.classList.toggle("error", Boolean(isError));
  }

  function resetDocumentView() {
    state.documentZoom = 1;
    state.documentPanX = 0;
    state.documentPanY = 0;
    updateDocumentTransform();
  }

  function handleDocumentViewerClosed() {
    state.documentZoom = 1;
    state.documentPanX = 0;
    state.documentPanY = 0;
    clearDocumentSource();
    elements.documentImage.style.transform = "";
    elements.documentZoomLevel.textContent = "100%";
    elements.documentFrame.classList.remove("is-dragging");
    state.dragging = false;
  }

  function closeDocumentViewer() {
    if (elements.documentViewer.open) {
      elements.documentViewer.close();
    } else {
      handleDocumentViewerClosed();
    }
  }

  async function openResidentDocument(residentId, type, title) {
    const imageUrl = endpoint + "?action=document&resident_id=" + encodeURIComponent(residentId) + "&type=" + encodeURIComponent(type);
    elements.documentTitle.textContent = title;
    if (!elements.documentViewer.open) {
      elements.documentViewer.showModal();
    }
    showDocumentState("Loading document...", false);
    try {
      const response = await fetch(imageUrl, { credentials: "same-origin" });
      if (!response.ok) {
        throw new Error(response.status === 404 ? "File not found." : response.status === 415 ? "Unsupported file type. Only JPG, PNG and WebP images are allowed." : "Unable to load this document.");
      }
      const contentType = (response.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
      const documentBlob = await response.blob();
      if (!contentType.startsWith("image/")) {
        throw new Error("Unsupported file type. Only JPG, PNG and WebP images are allowed.");
      }
      clearDocumentSource();
      state.documentObjectUrl = URL.createObjectURL(documentBlob);
      resetDocumentView();
      elements.documentImage.src = state.documentObjectUrl;
      elements.documentImage.alt = title;
      elements.documentImage.hidden = false;
    } catch (error) {
      showDocumentState(error.message || "Unable to load this document.", true);
    }
  }

  elements.form.addEventListener("submit", function (event) {
    event.preventDefault();
    state.page = 1;
    loadResidents();
  });
  elements.search.addEventListener("input", function () {
    window.clearTimeout(searchTimer);
    searchTimer = window.setTimeout(function () {
      state.page = 1;
      loadResidents();
    }, 250);
  });
  elements.residentType.addEventListener("change", function () {
    state.page = 1;
    loadResidents();
  });
  elements.clear.addEventListener("click", function () {
    window.clearTimeout(searchTimer);
    elements.form.reset();
    state.page = 1;
    loadResidents();
  });
  elements.previous.addEventListener("click", function () {
    if (state.page > 1) { state.page -= 1; loadResidents(); }
  });
  elements.next.addEventListener("click", function () {
    if (state.page < state.totalPages) { state.page += 1; loadResidents(); }
  });
  elements.closeDetails.addEventListener("click", function () {
    if (elements.detailsDialog.open) elements.detailsDialog.close();
    elements.detailsDialog.hidden = true;
  });
  elements.detailsDialog.addEventListener("click", function (event) {
    if (event.target === elements.detailsDialog) {
      if (elements.detailsDialog.open) elements.detailsDialog.close();
      elements.detailsDialog.hidden = true;
    }
  });
  elements.detailsDialog.addEventListener("close", function () {
    elements.detailsDialog.hidden = true;
  });

  /* Document viewer event listeners */
  elements.closeDocument.addEventListener("click", closeDocumentViewer);

  /* Clicking the dark area around the content closes only the viewer */
  elements.documentViewer.addEventListener("click", function (event) {
    if (event.target === elements.documentViewer) {
      closeDocumentViewer();
    }
  });

  /* Esc closes only the viewer; stop cancel event from reaching resident details dialog */
  elements.documentViewer.addEventListener("cancel", function (event) {
    event.stopPropagation();
  });

  elements.documentViewer.addEventListener("keydown", function (event) {
    if (event.key === "Escape") {
      event.stopPropagation();
    }
  });

  /* On close: reset zoom to 100%, clear the pan, and removeAttribute("src") on the image */
  elements.documentViewer.addEventListener("close", function (event) {
    event.stopPropagation();
    handleDocumentViewerClosed();
  });

  elements.documentZoomIn.addEventListener("click", function () {
    if (state.documentZoom < 4) {
      state.documentZoom = Math.min(4, Math.round((state.documentZoom + 0.25) * 100) / 100);
      updateDocumentTransform();
    }
  });

  elements.documentZoomOut.addEventListener("click", function () {
    if (state.documentZoom > 0.5) {
      state.documentZoom = Math.max(0.5, Math.round((state.documentZoom - 0.25) * 100) / 100);
      if (state.documentZoom <= 1) {
        state.documentPanX = 0;
        state.documentPanY = 0;
      }
      updateDocumentTransform();
    }
  });

  elements.documentZoomReset.addEventListener("click", resetDocumentView);

  elements.documentFrame.addEventListener("wheel", function (event) {
    event.preventDefault();
    if (event.deltaY < 0) {
      if (state.documentZoom < 4) state.documentZoom += 0.1;
    } else if (state.documentZoom > 0.5) {
      state.documentZoom -= 0.1;
    }
    state.documentZoom = Math.round(state.documentZoom * 10) / 10;
    if (state.documentZoom <= 1) {
      state.documentPanX = 0;
      state.documentPanY = 0;
    }
    updateDocumentTransform();
  }, { passive: false });

  elements.documentFrame.addEventListener("pointerdown", function (event) {
    if (state.documentZoom <= 1 || !elements.documentImage.src) return;
    state.dragging = true;
    state.dragStartX = event.clientX - state.documentPanX;
    state.dragStartY = event.clientY - state.documentPanY;
    elements.documentFrame.setPointerCapture(event.pointerId);
    elements.documentFrame.classList.add("is-dragging");
  });

  elements.documentFrame.addEventListener("pointermove", function (event) {
    if (!state.dragging) return;
    state.documentPanX = event.clientX - state.dragStartX;
    state.documentPanY = event.clientY - state.dragStartY;
    updateDocumentTransform();
  });

  elements.documentFrame.addEventListener("pointerup", function () {
    state.dragging = false;
    elements.documentFrame.classList.remove("is-dragging");
  });

  elements.documentFrame.addEventListener("pointercancel", function () {
    state.dragging = false;
    elements.documentFrame.classList.remove("is-dragging");
  });

  loadResidents();
})();
