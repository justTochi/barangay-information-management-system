const officialsChangePasswordForm = document.getElementById("officialsChangePasswordForm");

async function checkOfficialsPasswordChangeSession() {
  try {
    const response = await fetch("../../backend/user/check_session.php");
    const result = await response.json();

    if (!result.password_change_required) {
      window.location.replace("officials-login.html");
    }
  } catch (error) {
    console.error("Officials password-change session check failed:", error);
    window.location.replace("officials-login.html");
  }
}

if (officialsChangePasswordForm) {
  const newPasswordInput = document.getElementById("officialsNewPassword");
  const confirmPasswordInput = document.getElementById("officialsConfirmPassword");
  const submitButton = officialsChangePasswordForm.querySelector("button[type='submit']");

  document.querySelectorAll(".password-toggle-btn").forEach((toggleButton) => {
    toggleButton.addEventListener("click", () => {
      const targetInput = document.getElementById(toggleButton.dataset.target);
      if (!targetInput) return;

      const isHidden = targetInput.type === "password";
      targetInput.type = isHidden ? "text" : "password";
      toggleButton.textContent = isHidden ? "Hide" : "Show";
    });
  });

  officialsChangePasswordForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    const passwordRule = window.BimsPasswordRules.validate(newPasswordInput.value);
    if (!passwordRule.valid) {
      await window.AppDialog.alert({
        title: "Password requirements",
        message: passwordRule.message,
        type: "warning"
      });
      newPasswordInput.focus();
      return;
    }

    if (newPasswordInput.value !== confirmPasswordInput.value) {
      await window.AppDialog.alert({
        title: "Passwords do not match",
        message: "Enter the same new password in both fields.",
        type: "warning"
      });
      confirmPasswordInput.focus();
      return;
    }

    if (submitButton) {
      submitButton.disabled = true;
      submitButton.textContent = "Changing Password...";
    }

    try {
      const response = await fetch("../../backend/admin/officials-change-password.php", {
        method: "POST",
        body: new FormData(officialsChangePasswordForm)
      });
      const result = await response.json();

      if (!response.ok || !result.success) {
        await window.AppDialog.alert({
          title: "Password change failed",
          message: result.message || "Unable to change the password. Please try again.",
          type: "error"
        });
        return;
      }

      await window.AppDialog.alert({
        title: "Password changed",
        message: result.message || "Password changed successfully.",
        type: "success"
      });
      window.location.href = result.redirect;
    } catch (error) {
      console.error("Officials password change error:", error);
      await window.AppDialog.alert({
        title: "Connection error",
        message: "Unable to connect to the server. Please try again.",
        type: "error"
      });
    } finally {
      if (submitButton) {
        submitButton.disabled = false;
        submitButton.textContent = "Change Password";
      }
    }
  });

  checkOfficialsPasswordChangeSession();
}
