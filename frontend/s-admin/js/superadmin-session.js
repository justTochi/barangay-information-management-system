(function () {
  "use strict";

  async function requireSuperadminSession() {
    try {
      const response = await fetch("../../backend/user/check_session.php", {
        credentials: "same-origin"
      });
      const session = response.ok ? await response.json() : null;

      if (!session || !session.authenticated || session.role !== "superadmin") {
        window.location.replace("../officials/officials-login.html");
      }
    } catch (error) {
      console.error("Superadmin session check failed:", error);
      window.location.replace("../officials/officials-login.html");
    }
  }

  requireSuperadminSession();
})();
