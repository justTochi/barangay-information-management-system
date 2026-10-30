(function () {
  "use strict";

  const endpoint = "../../backend/user/appointment-proof-upload.php";
  const allowedTypes = ["image/jpeg", "image/png", "application/pdf"];

  function showMessage(title, message, type) {
    return window.AppDialog.alert({ title, message, type });
  }

  function createUploadDialog() {
    const dialog = document.createElement("dialog");
    dialog.className = "appointment-upload-dialog";
    dialog.setAttribute("aria-labelledby", "appointmentUploadTitle");

    const title = document.createElement("h2");
    title.id = "appointmentUploadTitle";
    title.textContent = "Upload appointment proof";

    const description = document.createElement("p");
    description.textContent = "Upload your appointment letter or supporting document for review.";

    const form = document.createElement("form");
    form.enctype = "multipart/form-data";
    form.noValidate = true;

    const label = document.createElement("label");
    label.className = "file-upload";
    label.htmlFor = "appointmentProofFile";
    const fileName = document.createElement("span");
    fileName.className = "appointment-upload-file-name";
    fileName.textContent = "Click here to upload your appointment proof";

    const hint = document.createElement("small");
    hint.className = "appointment-upload-hint";
    hint.textContent = "JPG, PNG, or PDF only. Maximum file size: 5MB.";
    const fileError = document.createElement("small");
    fileError.className = "file-error";
    fileError.setAttribute("role", "alert");
    label.append(fileName, hint, fileError);

    const input = document.createElement("input");
    input.type = "file";
    input.id = "appointmentProofFile";
    input.name = "proof";
    input.className = "upload-field";
    input.accept = ".jpg,.jpeg,.png,.pdf";

    const actions = document.createElement("div");
    actions.className = "appointment-upload-actions";
    const cancelButton = document.createElement("button");
    cancelButton.type = "button";
    cancelButton.className = "secondary";
    cancelButton.textContent = "Cancel";
    const uploadButton = document.createElement("button");
    uploadButton.type = "submit";
    uploadButton.textContent = "Upload";
    actions.append(cancelButton, uploadButton);

    form.append(label, input, actions);
    dialog.append(title, description, form);
    document.body.appendChild(dialog);

    function resetUploadForm() {
      form.reset();
      fileName.textContent = "Click here to upload your appointment proof";
      label.classList.remove("has-error");
      fileError.textContent = "";
    }

    function setUploadError(message) {
      label.classList.toggle("has-error", Boolean(message));
      fileError.textContent = message;
    }

    function getFileError(file) {
      if (!file) {
        return "Select an appointment proof file.";
      }
      if (!allowedTypes.includes(file.type)) {
        return "Choose a JPG, PNG, or PDF file.";
      }
      if (file.size > 5 * 1024 * 1024) {
        return "The appointment proof must be 5MB or smaller.";
      }
      return "";
    }

    cancelButton.addEventListener("click", () => dialog.close());
    dialog.addEventListener("close", resetUploadForm);
    input.addEventListener("change", () => {
      const file = input.files[0];
      if (!file) {
        fileName.textContent = "Click here to upload your appointment proof";
        setUploadError("");
        return;
      }
      const fileErrorMessage = getFileError(file);
      if (fileErrorMessage) {
        input.value = "";
        fileName.textContent = "Click here to upload your appointment proof";
        setUploadError(fileErrorMessage);
        return;
      }
      fileName.textContent = file.name;
      setUploadError("");
    });
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const file = input.files[0];
      const fileErrorMessage = getFileError(file);
      if (fileErrorMessage) {
        setUploadError(fileErrorMessage);
        return;
      }

      input.disabled = true;
      cancelButton.disabled = true;
      uploadButton.disabled = true;
      try {
        const formData = new FormData();
        formData.append("action", "upload");
        formData.append("proof", file);
        const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", body: formData });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Unable to upload the appointment proof.");
        dialog.close();
        document.querySelector(".appointment-notice")?.remove();
        await showMessage("Proof uploaded", data.message, "success");
      } catch (error) {
        await showMessage("Upload failed", error.message || "Please try again later.", "error");
      } finally {
        input.disabled = false;
        cancelButton.disabled = false;
        uploadButton.disabled = false;
      }
    });

    return { dialog, input };
  }

  function renderNotice() {
    const main = document.querySelector("main.main-section");
    if (!main || document.querySelector(".appointment-notice")) return;

    const notice = document.createElement("section");
    notice.className = "appointment-notice";
    notice.setAttribute("aria-labelledby", "appointmentNoticeTitle");
    const content = document.createElement("div");
    const title = document.createElement("h2");
    title.id = "appointmentNoticeTitle";
    title.textContent = "Admin appointment";
    const message = document.createElement("p");
    message.textContent = "Barangay Bonifacio would like to appoint you as a BIMS admin.";
    content.append(title, message);

    const actions = document.createElement("div");
    actions.className = "appointment-notice-actions";
    const acceptButton = document.createElement("button");
    acceptButton.type = "button";
    acceptButton.textContent = "Accept and upload proof";
    const declineButton = document.createElement("button");
    declineButton.type = "button";
    declineButton.className = "secondary";
    declineButton.textContent = "Decline";
    actions.append(acceptButton, declineButton);
    notice.append(content, actions);
    main.prepend(notice);

    const upload = createUploadDialog();
    acceptButton.addEventListener("click", () => {
      upload.dialog.showModal();
      upload.input.focus();
    });
    declineButton.addEventListener("click", async () => {
      if (acceptButton.disabled || declineButton.disabled) return;
      const confirmed = await window.AppDialog.confirm({
        title: "Decline admin appointment",
        message: "Are you sure you want to decline the appointment as a BIMS admin? You can be appointed again later.",
        type: "warning",
        cancelText: "Cancel",
        confirmText: "Yes, decline",
        focusCancel: true
      });
      if (!confirmed) return;

      acceptButton.disabled = true;
      declineButton.disabled = true;
      try {
        const formData = new FormData();
        formData.set("action", "decline");
        const response = await fetch(endpoint, { method: "POST", credentials: "same-origin", body: formData });
        const data = await response.json();
        if (!response.ok || !data.success) throw new Error(data.message || "Unable to decline the appointment.");
        notice.remove();
        await showMessage("Appointment declined", data.message, "success");
      } catch (error) {
        await showMessage("Appointment not declined", error.message || "Please try again later.", "error");
      } finally {
        acceptButton.disabled = false;
        declineButton.disabled = false;
      }
    });
  }

  async function loadAppointmentNotice() {
    try {
      const response = await fetch(endpoint, { credentials: "same-origin" });
      const data = await response.json();
      if (!response.ok || !data.success || !data.appointment) return;
      renderNotice();
    } catch (error) {
      console.error("Appointment notice unavailable:", error);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", loadAppointmentNotice, { once: true });
  } else {
    loadAppointmentNotice();
  }
})();
