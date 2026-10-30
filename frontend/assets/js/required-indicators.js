(function () {
  "use strict";

  function labelForControl(root, control) {
    const labels = root.querySelectorAll("label");
    return Array.from(labels).find((label) => label.htmlFor === control.id || label.contains(control)) || null;
  }

  function update(root) {
    const scope = root || document;
    scope.querySelectorAll("input, select, textarea").forEach((control) => {
      if (!control.id) return;
      const label = labelForControl(scope, control);
      if (!label) return;

      const marker = label.querySelector(".required-marker");
      const isProfileControl = Boolean(control.closest(".profile-left"));
      if (label.classList.contains("file-upload") || control.disabled || (isProfileControl && control.readOnly)) {
        if (marker) marker.remove();
        return;
      }
      if (!control.required) {
        if (marker) marker.remove();
        return;
      }
      if (marker) return;

      let labelText = label.querySelector(".field-label");
      if (!labelText) {
        labelText = document.createElement("span");
        labelText.className = "field-label";
        const textNodes = Array.from(label.childNodes).filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent.trim() !== "");
        textNodes.forEach((node) => labelText.appendChild(node));
        const firstControl = label.querySelector("input, select, textarea");
        label.insertBefore(labelText, firstControl || label.firstChild);
      }

      const requiredMarker = document.createElement("span");
      requiredMarker.className = "required-marker";
      requiredMarker.setAttribute("aria-hidden", "true");
      requiredMarker.textContent = " *";
      labelText.appendChild(requiredMarker);
    });
  }

  window.BimsRequiredIndicators = Object.freeze({ update });
  document.addEventListener("DOMContentLoaded", () => update(document));
})();
