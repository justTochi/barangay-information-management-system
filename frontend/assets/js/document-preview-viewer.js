/**
 * Shared lazy document preview thumbnail and image viewer.
 * Used by the admin request panel and the resident My Requests modal.
 */
(function () {
  "use strict";

  const previewCache = new Map();
  const previewEndpoint = "../../backend/document-preview.php";
  const pdfEndpoint = "../../backend/document-pdf.php";
  let viewer = null;

  function getPreviewResource(requestId) {
    if (!previewCache.has(requestId)) {
      previewCache.set(requestId, { objectUrl: "", promise: null });
    }

    return previewCache.get(requestId);
  }

  function getErrorMessage(response, fallbackMessage) {
    return response.text()
      .then((message) => message.trim() || fallbackMessage)
      .catch(() => fallbackMessage);
  }

  function showPreviewError(message) {
    if (window.AppDialog && typeof window.AppDialog.alert === "function") {
      window.AppDialog.alert({
        title: "Document preview unavailable",
        message,
        type: "error",
      });
      return;
    }

    console.error("Document preview error:", message);
  }

  function showPrintError(message) {
    if (window.AppDialog && typeof window.AppDialog.alert === "function") {
      window.AppDialog.alert({
        title: "Unable to print document",
        message,
        type: "error",
      });
      return;
    }

    console.error("Document print error:", message);
  }

  async function loadPreview(requestId) {
    const resource = getPreviewResource(requestId);
    if (resource.objectUrl) {
      return resource.objectUrl;
    }
    if (resource.promise) {
      return resource.promise;
    }

    resource.promise = fetch(`${previewEndpoint}?request_id=${encodeURIComponent(requestId)}`, {
      credentials: "same-origin",
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) {
          throw new Error(await getErrorMessage(response, `Unable to load the preview (HTTP ${response.status}).`));
        }

        const contentType = (response.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
        if (contentType !== "image/png") {
          throw new Error("The document preview did not return an image.");
        }

        const previewBlob = await response.blob();
        resource.objectUrl = URL.createObjectURL(previewBlob);
        return resource.objectUrl;
      })
      .finally(() => {
        resource.promise = null;
      });

    return resource.promise;
  }

  function createViewer(mount) {
    const target = mount instanceof HTMLElement ? mount : document.body;
    if (viewer) {
      if (viewer.overlay.parentElement !== target) {
        target.appendChild(viewer.overlay);
      }
      return viewer;
    }

    const overlay = document.createElement("div");
    overlay.className = "document-viewer";
    overlay.setAttribute("role", "dialog");
    overlay.setAttribute("aria-modal", "true");
    overlay.setAttribute("aria-labelledby", "generatedDocumentViewerTitle");

    const content = document.createElement("div");
    content.className = "document-viewer-content";
    const header = document.createElement("div");
    header.className = "document-viewer-header";
    const title = document.createElement("h3");
    title.id = "generatedDocumentViewerTitle";
    title.textContent = "Document Preview";
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.className = "close-document-viewer";
    closeButton.setAttribute("aria-label", "Close document viewer");
    closeButton.textContent = "×";
    header.append(title, closeButton);

    const imageContainer = document.createElement("div");
    imageContainer.className = "document-image-container";
    const image = document.createElement("img");
    image.hidden = true;
    image.alt = "Document preview";
    const state = document.createElement("p");
    state.className = "document-viewer-state";
    state.hidden = true;
    imageContainer.append(image, state);

    const controls = document.createElement("div");
    controls.className = "document-viewer-controls";
    const zoomOut = document.createElement("button");
    zoomOut.type = "button";
    zoomOut.textContent = "−";
    zoomOut.setAttribute("aria-label", "Zoom out");
    const zoomLevel = document.createElement("span");
    zoomLevel.textContent = "100%";
    const zoomIn = document.createElement("button");
    zoomIn.type = "button";
    zoomIn.textContent = "+";
    zoomIn.setAttribute("aria-label", "Zoom in");
    const printSlot = document.createElement("span");
    printSlot.className = "document-viewer-print-slot";
    controls.append(zoomOut, zoomLevel, zoomIn, printSlot);
    content.append(header, imageContainer, controls);
    overlay.appendChild(content);
    target.appendChild(overlay);

    const viewerState = {
      overlay,
      title,
      image,
      state,
      zoomLevel,
      printSlot,
      zoom: 1,
      transientObjectUrl: "",
      onClose: null,
    };

    function updateZoom() {
      viewerState.image.style.transform = `scale(${viewerState.zoom})`;
      viewerState.zoomLevel.textContent = `${Math.round(viewerState.zoom * 100)}%`;
    }

    function closeViewer() {
      const onClose = viewerState.onClose;
      viewerState.onClose = null;
      viewerState.overlay.classList.remove("show");
      viewerState.image.removeAttribute("src");
      viewerState.image.hidden = true;
      viewerState.state.hidden = true;
      if (viewerState.transientObjectUrl) {
        URL.revokeObjectURL(viewerState.transientObjectUrl);
        viewerState.transientObjectUrl = "";
      }
      viewerState.zoom = 1;
      updateZoom();
      if (typeof onClose === "function") {
        onClose();
      }
    }

    closeButton.addEventListener("click", closeViewer);
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) {
        closeViewer();
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape" && overlay.classList.contains("show")) {
        event.preventDefault();
        event.stopPropagation();
        closeViewer();
      }
    });
    zoomIn.addEventListener("click", () => {
      viewerState.zoom = Math.min(4, Math.round((viewerState.zoom + 0.25) * 100) / 100);
      updateZoom();
    });
    zoomOut.addEventListener("click", () => {
      viewerState.zoom = Math.max(0.5, Math.round((viewerState.zoom - 0.25) * 100) / 100);
      updateZoom();
    });

    viewerState.close = closeViewer;
    viewerState.updateZoom = updateZoom;
    viewer = viewerState;
    return viewer;
  }

  function printDocument(requestId, triggerButton, onAfterPrint) {
    var previewUrl = previewEndpoint + "?request_id=" + encodeURIComponent(requestId);
    var fallbackUrl = pdfEndpoint + "?request_id=" + encodeURIComponent(requestId) + "&mode=print";

    // Show loading state on the trigger button if provided
    var originalText = "";
    if (triggerButton) {
      originalText = triggerButton.textContent;
      triggerButton.textContent = "Loading…";
      triggerButton.disabled = true;
    }

    function restoreButton() {
      if (triggerButton) {
        triggerButton.textContent = originalText;
        triggerButton.disabled = false;
      }
    }

    function openFallback(message) {
      restoreButton();
      window.open(fallbackUrl, "_blank", "noopener");
      showPrintError(message + " The document was opened in a new tab instead.");
    }

    // Build the iframe
    var printFrame = document.createElement("iframe");
    printFrame.className = "document-print-frame";
    printFrame.setAttribute("aria-hidden", "true");
    printFrame.tabIndex = -1;
    document.body.appendChild(printFrame);

    var frameDoc;
    try {
      frameDoc = printFrame.contentDocument || printFrame.contentWindow.document;
    } catch (err) {
      printFrame.remove();
      openFallback("The browser blocked the print frame.");
      return;
    }

    // Write a minimal A4 print document with the preview image
    var htmlContent =
      "<!doctype html><html><head><style>" +
      "@page { size: A4; margin: 0 } " +
      "html, body { margin: 0; padding: 0 } " +
      "img { display: block; width: 210mm; height: 296mm; object-fit: contain; page-break-after: avoid }" +
      "</style></head><body>" +
      '<img id="docImg" alt="Document">' +
      "</body></html>";

    frameDoc.open();
    frameDoc.write(htmlContent);
    frameDoc.close();

    var img = frameDoc.getElementById("docImg");
    if (!img) {
      printFrame.remove();
      openFallback("Unable to prepare the print frame.");
      return;
    }

    // Clean up after printing (or after 60-second timeout)
    var cleanedUp = false;
    var cleanupTimer = null;

    function cleanup() {
      if (cleanedUp) return;
      cleanedUp = true;
      if (cleanupTimer) {
        clearTimeout(cleanupTimer);
        cleanupTimer = null;
      }
      restoreButton();
      // Small delay to let the print dialog finish closing
      setTimeout(function () { printFrame.remove(); }, 500);
      // Invoke the optional callback once after printing finishes
      if (typeof onAfterPrint === "function") {
        setTimeout(function () { onAfterPrint(); }, 350);
      }
    }

    img.addEventListener("load", function () {
      restoreButton();
      try {
        var frameWindow = printFrame.contentWindow;
        if (!frameWindow || typeof frameWindow.print !== "function") {
          throw new Error("Print is not available in the frame.");
        }

        // Listen for onafterprint to remove the iframe
        frameWindow.addEventListener("afterprint", cleanup);
        // Fallback: remove after 60 seconds if onafterprint never fires
        cleanupTimer = setTimeout(cleanup, 60000);

        frameWindow.focus();
        frameWindow.print();
      } catch (err) {
        printFrame.remove();
        openFallback("The browser blocked printing from the document viewer.");
      }
    });

    img.addEventListener("error", function () {
      printFrame.remove();
      openFallback("Unable to load the document image for printing.");
    });

    // Start loading the preview image
    img.src = previewUrl;
  }

  function configurePrint(viewerState, requestId, canPrint, onPrint) {
    viewerState.printSlot.replaceChildren();
    if (!canPrint) {
      return;
    }

    const printButton = createPrintButton(requestId, "document-viewer-print", onPrint);
    viewerState.printSlot.appendChild(printButton);
  }

  function createPrintButton(requestId, className, onPrint) {
    const printButton = document.createElement("button");
    printButton.type = "button";
    printButton.className = className;
    printButton.textContent = "Print";
    printButton.addEventListener("click", function () {
      if (typeof onPrint === "function") {
        onPrint(printButton);
        return;
      }
      printDocument(requestId, printButton);
    });
    return printButton;
  }

  function createThumbnail(options) {
    const requestId = Number(options && options.requestId);
    const title = String(options && options.title || "Document Preview");
    const canPrint = options && options.canPrint === true;
    const showThumbnailPrint = options && options.showThumbnailPrint !== false;
    const onPrint = options && options.onPrint;
    if (!Number.isInteger(requestId) || requestId < 1) {
      return null;
    }

    const section = document.createElement("section");
    section.className = "document-preview-section";
    const heading = document.createElement("h4");
    heading.textContent = "Document Preview";
    const previewButton = document.createElement("button");
    previewButton.type = "button";
    previewButton.className = "proof-image document-viewer-trigger document-preview-trigger";
    previewButton.setAttribute("title", "View document");
    previewButton.setAttribute("aria-label", "View document");
    const previewImage = document.createElement("img");
    previewImage.alt = title;
    previewImage.hidden = true;
    const previewState = document.createElement("span");
    previewState.className = "document-preview-state";
    previewState.textContent = "Preparing document preview…";
    previewButton.append(previewImage, previewState);
    section.append(heading, previewButton);

    if (canPrint && showThumbnailPrint) {
      section.appendChild(createPrintButton(requestId, "document-preview-print", onPrint));
    }

    let loadStarted = false;
    let errorShown = false;
    let observer = null;

    function setThumbnailState(message, loading) {
      previewState.textContent = message;
      previewState.hidden = false;
      previewState.classList.toggle("is-loading", Boolean(loading));
    }

    async function loadThumbnail() {
      if (!loadStarted) {
        loadStarted = true;
      }

      setThumbnailState("Preparing document preview…", true);
      try {
        const objectUrl = await loadPreview(requestId);
        previewImage.src = objectUrl;
        previewImage.hidden = false;
        previewState.hidden = true;
        return objectUrl;
      } catch (error) {
        const message = error && error.message ? error.message : "Unable to load the document preview.";
        setThumbnailState("Document preview unavailable", false);
        if (!errorShown) {
          errorShown = true;
          showPreviewError(message);
        }
        throw error;
      }
    }

    async function openViewer() {
      const viewerState = createViewer();
      viewerState.title.textContent = title;
      viewerState.overlay.classList.add("show");
      viewerState.image.hidden = true;
      viewerState.state.hidden = false;
      viewerState.state.classList.remove("error");
      viewerState.state.textContent = "Preparing document preview…";
      viewerState.zoom = 1;
      viewerState.updateZoom();
      configurePrint(viewerState, requestId, canPrint, onPrint);

      try {
        const objectUrl = await loadThumbnail();
        if (!viewerState.overlay.classList.contains("show")) {
          return;
        }
        viewerState.image.src = objectUrl;
        viewerState.image.alt = title;
        viewerState.image.hidden = false;
        viewerState.state.hidden = true;
      } catch (error) {
        if (!viewerState.overlay.classList.contains("show")) {
          return;
        }
        viewerState.state.textContent = "Document preview unavailable.";
        viewerState.state.classList.add("error");
      }
    }

    function loadWhenVisible() {
      if (typeof IntersectionObserver !== "function") {
        window.requestAnimationFrame(() => {
          if (section.isConnected) {
            loadThumbnail().catch(() => {});
          }
        });
        return;
      }

      observer = new IntersectionObserver((entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) {
          return;
        }
        observer.disconnect();
        observer = null;
        loadThumbnail().catch(() => {});
      }, { threshold: 0.1 });
      observer.observe(section);
    }

    previewButton.addEventListener("click", () => {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      openViewer();
    });

    return { element: section, loadWhenVisible };
  }

  async function openSource(options) {
    const sourceUrl = String(options && options.sourceUrl || "").trim();
    const title = String(options && options.title || "Document Preview");
    const onError = options && options.onError;
    const onClose = options && options.onClose;
    if (!sourceUrl) {
      return false;
    }

    const viewerState = createViewer(options && options.mount);
    if (viewerState.transientObjectUrl) {
      URL.revokeObjectURL(viewerState.transientObjectUrl);
      viewerState.transientObjectUrl = "";
    }
    viewerState.title.textContent = title;
    viewerState.onClose = typeof onClose === "function" ? onClose : null;
    viewerState.overlay.classList.add("show");
    viewerState.image.hidden = true;
    viewerState.state.hidden = false;
    viewerState.state.classList.remove("error");
    viewerState.state.textContent = "Preparing document preview…";
    viewerState.zoom = 1;
    viewerState.updateZoom();
    viewerState.printSlot.replaceChildren();

    try {
      const response = await fetch(sourceUrl, {
        credentials: "same-origin",
        cache: "no-store",
      });
      if (!response.ok) {
        throw new Error(await getErrorMessage(response, `Unable to load the preview (HTTP ${response.status}).`));
      }

      const contentType = (response.headers.get("Content-Type") || "").split(";")[0].toLowerCase();
      if (!contentType.startsWith("image/")) {
        throw new Error("The document preview did not return an image.");
      }

      viewerState.transientObjectUrl = URL.createObjectURL(await response.blob());
      if (!viewerState.overlay.classList.contains("show")) {
        URL.revokeObjectURL(viewerState.transientObjectUrl);
        viewerState.transientObjectUrl = "";
        return false;
      }
      viewerState.image.src = viewerState.transientObjectUrl;
      viewerState.image.alt = title;
      viewerState.image.hidden = false;
      viewerState.state.hidden = true;
      return true;
    } catch (error) {
      if (viewerState.overlay.classList.contains("show")) {
        viewerState.state.textContent = "Document preview unavailable.";
        viewerState.state.classList.add("error");
      }
      if (typeof onError === "function") {
        onError(error);
      } else {
        showPreviewError(error && error.message ? error.message : "Unable to load the document preview.");
      }
      return false;
    }
  }

  function mountPreview(options) {
    const mount = options && options.mount;
    const requestId = Number(options && options.requestId);
    const status = String(options && options.status || "").trim().toLowerCase();
    const allowedStatuses = Array.isArray(options && options.allowedStatuses)
      ? options.allowedStatuses.map(function (s) { return String(s).toLowerCase(); })
      : ["completed"];

    if (!(mount instanceof HTMLElement)) {
      return false;
    }

    mount.replaceChildren();
    if (!Number.isInteger(requestId) || requestId < 1 || allowedStatuses.indexOf(status) === -1) {
      mount.hidden = true;
      return false;
    }

    const preview = createThumbnail({
      requestId,
      title: options.title,
      canPrint: options.canPrint === true,
      showThumbnailPrint: options.showThumbnailPrint,
      onPrint: options.onPrint,
    });
    if (!preview) {
      mount.hidden = true;
      return false;
    }

    mount.hidden = false;
    mount.appendChild(preview.element);
    preview.loadWhenVisible();
    return true;
  }

  window.DocumentPreviewViewer = Object.freeze({ createThumbnail, mountPreview, openSource, printDocument });
})();
