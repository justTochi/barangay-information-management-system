const officialsLoginForm = document.getElementById("officialsLoginForm");

if (officialsLoginForm) {
  const loginButton = officialsLoginForm.querySelector(".btn-login");
  const passwordToggle = officialsLoginForm.querySelector(".password-toggle");

  if (passwordToggle) {
    passwordToggle.addEventListener("click", () => {
      const passwordInput = passwordToggle.closest(".password-control")?.querySelector("input");
      const icon = passwordToggle.querySelector("i");
      if (!passwordInput || !icon) return;

      const isVisible = passwordInput.type === "password";
      passwordInput.type = isVisible ? "text" : "password";
      passwordToggle.setAttribute("aria-pressed", String(isVisible));
      passwordToggle.setAttribute("aria-label", isVisible ? "Hide password" : "Show password");
      icon.className = isVisible ? "fi fi-rr-eye-crossed" : "fi fi-rr-eye";
    });
  }

  officialsLoginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!officialsLoginForm.checkValidity()) {
      officialsLoginForm.reportValidity();
      return;
    }

    if (loginButton) {
      loginButton.disabled = true;
      loginButton.textContent = "Logging in...";
    }

    try {
      const response = await fetch("../../backend/admin/officials-login.php", {
        method: "POST",
        body: new FormData(officialsLoginForm)
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        await window.AppDialog.alert({
          title: "Login failed",
          message: result.message || "Invalid email or password.",
          type: "error"
        });
        return;
      }

      window.location.href = result.redirect;
    } catch (error) {
      console.error("Officials login error:", error);
      await window.AppDialog.alert({
        title: "Connection error",
        message: "Unable to connect to the server. Please try again.",
        type: "error"
      });
    } finally {
      if (loginButton) {
        loginButton.disabled = false;
        loginButton.textContent = "Log In";
      }
    }
  });
}
