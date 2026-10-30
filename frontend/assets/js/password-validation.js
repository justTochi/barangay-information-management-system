(function () {
  "use strict";

  const message = "Password must be 8-20 characters and include an uppercase letter, lowercase letter, number, and special character.";
  const pattern = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,20}$/;

  window.BimsPasswordRules = Object.freeze({
    message,
    validate(password) {
      return { valid: pattern.test(String(password || "")), message };
    }
  });
})();
