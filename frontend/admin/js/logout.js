(function () {
  "use strict";

  document.querySelectorAll(".logout-link").forEach((logoutLink) => {
    logoutLink.addEventListener("click", async (event) => {
      event.preventDefault();

      if (!window.AppDialog) {
        return;
      }

      const confirmed = await window.AppDialog.confirm({
        title: "Log out?",
        message: "Are you sure you want to log out?",
        confirmText: "Log out",
        cancelText: "Cancel",
        focusCancel: true,
      });

      if (confirmed) {
        window.location.href = logoutLink.href;
      }
    });
  });
})();
