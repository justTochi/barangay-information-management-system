/**
 * User & Resident Client-Side Logic
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Integrates:
 * - 8-step registration wizard with smooth step navigation and validation
 * - Dynamic PSGC Philippine address dropdown hierarchy (Province -> City -> Barangay)
 * - Real-time AJAX email uniqueness validation
 * - OTP email verification dialog & resend functionality
 * - Login form handler with email/password authentication
 * - Live session checking & user profile badge updates
 */

// ==================================================
// 1. NINE-STEP REGISTRATION WIZARD
// ==================================================
const regForm = document.getElementById("regForm");

if (regForm) {
  const REGISTER_ENDPOINT = "../../backend/user/register.php";
  const PSGC_ENDPOINT = "../../backend/services/psgc.php";

  const steps = Array.from(regForm.querySelectorAll(".form-step")).sort(
    (a, b) => Number(a.dataset.step) - Number(b.dataset.step)
  );
  const stepsViewport = regForm.querySelector(".form-steps");
  const previousButton = regForm.querySelector("[data-previous]");
  const nextButton = regForm.querySelector("[data-next]");
  const submitButton = regForm.querySelector("[data-submit]");
  const formActions = regForm.querySelector(".form-actions");
  const progressTrack = document.getElementById("progressTrack");
  const progressFill = document.getElementById("progressFill");
  const reviewDetails = document.getElementById("review-details");

  let currentStep = 0;
  let isBusy = false;
  const maxFileSize = 5 * 1024 * 1024; // 5 MB
  const allowedFileTypes = ["image/jpeg", "image/png", "image/webp"];
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const PATTERN_MESSAGES = {
    phone_number: "Enter an 11-digit mobile number starting with 09 (e.g. 09123456789).",
    zip_code: "Enter a 4-digit ZIP code."
  };

  const birthDateInput = document.getElementById("birth_date");
  const emailInput = document.getElementById("email");
  const emailFeedback = document.getElementById("email-feedback");
  const password = document.getElementById("password");
  const confirmPassword = document.getElementById("confirm_password");

  const proofInput = document.getElementById("proof_of_residency");
  const identificationInput = document.getElementById("valid_id");
  const residencyText = document.getElementById("residency-text");
  const identificationText = document.getElementById("identification-text");
  let residencyDefaultText = residencyText ? residencyText.textContent : "";
  let identificationDefaultText = identificationText ? identificationText.textContent : "";

  const isResubmission = new URLSearchParams(window.location.search).get("mode") === "resubmit";
  const registerCard = document.getElementById("registerCard");
  let submitLabel = submitButton ? submitButton.textContent : "Submit Registration";

  // Place of Birth PSGC Select Elements
  const birthProvinceSelect = document.getElementById("birth_province");
  const birthCitySelect = document.getElementById("birth_city");
  const birthPlaceHidden = document.getElementById("birth_place");
  const psgcErrorBirthplace = document.getElementById("psgc-error-birthplace");

  // Address PSGC Select Elements
  const regionSelect = document.getElementById("region");
  const provinceSelect = document.getElementById("province");
  const zipCodeInput = document.getElementById("zip_code");
  const citySelect = document.getElementById("city_municipality");
  const barangaySelect = document.getElementById("barangay");
  const psgcErrorArea = document.getElementById("psgc-error-area");
  const psgcErrorBrgy = document.getElementById("psgc-error-brgy");

  // --------------------------------------------------
  // Inline field errors (one .field-error under each field)
  // --------------------------------------------------
  regForm.querySelectorAll(".form-group").forEach((group) => {
    if (!group.querySelector(".field-error")) {
      const error = document.createElement("span");
      error.className = "field-error";
      error.setAttribute("role", "alert");
      group.append(error);
    }
  });

  function clearError(input) {
    const group = input.closest(".form-group");
    if (!group) return;
    group.classList.remove("has-error");
    const error = group.querySelector(".field-error");
    if (error) error.textContent = "";
    if (input === emailInput && emailFeedback) {
      emailFeedback.classList.remove("is-available", "is-taken", "is-error");
      emailFeedback.textContent = "";
    }
  }

  function showError(input, message) {
    const group = input.closest(".form-group");
    if (!group) return;
    group.classList.add("has-error");
    if (input === emailInput && emailFeedback) {
      emailFeedback.classList.remove("is-available", "is-taken");
      emailFeedback.classList.add("is-error");
      emailFeedback.textContent = message;
      return;
    }
    let error = group.querySelector(".field-error");
    if (!error) {
      error = document.createElement("span");
      error.className = "field-error";
      error.setAttribute("role", "alert");
      group.append(error);
    }
    error.textContent = message;
  }

  regForm.querySelectorAll("input, select").forEach((field) => {
    const clear = () => clearError(field);
    field.addEventListener("input", clear);
    field.addEventListener("change", clear);
  });

  // Native select popups choose their own direction. Keep each original select
  // for its existing validation, PSGC population, and submitted form value, but
  // show a registration-only menu that is always positioned below its button.
  function initializeDownwardDropdowns() {
    const openMenus = new Set();

    function closeMenu(dropdown) {
      if (!dropdown) return;
      dropdown.menu.classList.remove("is-open");
      dropdown.button.setAttribute("aria-expanded", "false");
      openMenus.delete(dropdown);
    }

    function closeAllMenus(except) {
      Array.from(openMenus).forEach((dropdown) => {
        if (dropdown !== except) closeMenu(dropdown);
      });
    }

    regForm.querySelectorAll("select").forEach((select, index) => {
      if (select.dataset.downwardDropdownReady === "true") return;
      select.dataset.downwardDropdownReady = "true";
      select.classList.add("registration-select-native");
      select.tabIndex = -1;
      select.setAttribute("aria-hidden", "true");

      const wrapper = document.createElement("div");
      wrapper.className = "registration-select";
      const button = document.createElement("button");
      button.type = "button";
      button.className = "registration-select-control";
      button.setAttribute("aria-haspopup", "listbox");
      button.setAttribute("aria-expanded", "false");

      const menu = document.createElement("ul");
      menu.className = "registration-dropdown-menu";
      menu.id = `registration-dropdown-menu-${index}`;
      menu.setAttribute("role", "listbox");
      menu.setAttribute("aria-label", select.labels?.[0]?.textContent?.trim() || "Select an option");
      button.setAttribute("aria-controls", menu.id);

      wrapper.appendChild(button);
      select.parentNode.insertBefore(wrapper, select);
      document.body.appendChild(menu);

      const dropdown = { select, button, menu, wrapper };

      function syncButton() {
        const selectedOption = select.options[select.selectedIndex];
        button.textContent = selectedOption ? selectedOption.textContent : "Select an option";
        button.disabled = select.disabled;
      }

      function chooseOption(optionIndex) {
        const option = select.options[optionIndex];
        if (!option || option.disabled) return;
        select.selectedIndex = optionIndex;
        select.dispatchEvent(new Event("input", { bubbles: true }));
        select.dispatchEvent(new Event("change", { bubbles: true }));
        syncButton();
        closeMenu(dropdown);
        button.focus();
      }

      function rebuildMenu() {
        menu.replaceChildren();
        Array.from(select.options).forEach((option, optionIndex) => {
          if (option.hidden) return;
          const optionButton = document.createElement("button");
          optionButton.type = "button";
          optionButton.className = "registration-dropdown-option";
          optionButton.setAttribute("role", "option");
          optionButton.setAttribute("aria-selected", String(option.selected));
          optionButton.disabled = option.disabled;
          optionButton.textContent = option.textContent;
          if (option.selected) optionButton.classList.add("is-selected");
          optionButton.addEventListener("click", () => chooseOption(optionIndex));
          menu.appendChild(optionButton);
        });
      }

      function openMenu() {
        if (button.disabled) return;
        closeAllMenus(dropdown);
        rebuildMenu();
        const rect = button.getBoundingClientRect();
        menu.style.top = `${rect.bottom + 6}px`;
        menu.style.left = `${rect.left}px`;
        menu.style.width = `${rect.width}px`;
        menu.style.maxHeight = `${Math.max(120, window.innerHeight - rect.bottom - 14)}px`;
        menu.classList.add("is-open");
        button.setAttribute("aria-expanded", "true");
        openMenus.add(dropdown);
      }

      button.addEventListener("click", () => {
        if (menu.classList.contains("is-open")) closeMenu(dropdown);
        else openMenu();
      });

      button.addEventListener("keydown", (event) => {
        if (["Enter", " ", "ArrowDown", "ArrowUp"].includes(event.key)) {
          event.preventDefault();
          openMenu();
          const selected = menu.querySelector(".is-selected:not(:disabled)");
          (selected || menu.querySelector(".registration-dropdown-option:not(:disabled)"))?.focus();
        }
      });

      menu.addEventListener("keydown", (event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          closeMenu(dropdown);
          button.focus();
        }
      });

      select.addEventListener("change", syncButton);
      new MutationObserver(syncButton).observe(select, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ["disabled", "selected"]
      });
      syncButton();
    });

    document.addEventListener("click", (event) => {
      Array.from(openMenus).forEach((dropdown) => {
        if (!dropdown.wrapper.contains(event.target) && !dropdown.menu.contains(event.target)) closeMenu(dropdown);
      });
    });
    window.addEventListener("resize", () => closeAllMenus());
    document.addEventListener("keydown", (event) => {
      if (event.key === "Escape") closeAllMenus();
    });
  }

  // --------------------------------------------------
  // Step navigation
  // --------------------------------------------------
  function showStep(step) {
    if (step < 0 || step >= steps.length) return;
    currentStep = step;
    const last = steps.length - 1;

    steps.forEach((card, index) => card.classList.toggle("is-active", index === step));
    previousButton.hidden = step === 0;
    nextButton.hidden = step === last;
    submitButton.hidden = step !== last;
    formActions.classList.toggle("is-first-step", step === 0);

    if (progressFill) progressFill.style.width = `${((step + 1) / steps.length) * 100}%`;
    if (progressTrack) progressTrack.setAttribute("aria-valuenow", String(step + 1));

    if (step === last) renderReview();
    if (stepsViewport) stepsViewport.scrollTop = 0;
  }

  // Birth date constraints (1906-08-22 to today)
  if (birthDateInput) {
    const today = new Date();
    const yyyy = today.getFullYear();
    const mm = String(today.getMonth() + 1).padStart(2, "0");
    const dd = String(today.getDate()).padStart(2, "0");

    birthDateInput.max = `${yyyy}-${mm}-${dd}`;
    birthDateInput.min = "1906-08-22";
  }

  // --------------------------------------------------
  // Validation
  // --------------------------------------------------
  function messageFor(input) {
    if (input.type === "file" || input.type === "hidden") return "";

    const isSelect = input.tagName === "SELECT";
    const value = input.value.trim();

    if (input.validity && input.validity.badInput) {
      return input.type === "date" ? "Please enter a valid date." : "Enter a whole number.";
    }
    if (input.required && (isSelect ? !input.value : !value)) {
      return isSelect ? "Please select an option." : "This field is required.";
    }
    if (!value) return "";

    if (input.type === "email" && !EMAIL_PATTERN.test(value)) return "Enter a valid email address.";

    if (input.type === "number") {
      if (!/^\d+$/.test(value)) return "Enter a whole number.";
      const number = Number(value);
      const min = input.min !== "" ? Number(input.min) : -Infinity;
      const max = input.max !== "" ? Number(input.max) : Infinity;
      if (number < min || number > max) return `Enter a number from ${input.min} to ${input.max}.`;
    }

    if (input.type === "date") {
      if ((input.min && value < input.min) || (input.max && value > input.max)) {
        return "Please enter a valid birth date.";
      }
    }

    if (input.validity && input.validity.patternMismatch) {
      return PATTERN_MESSAGES[input.id] || "Enter a valid value.";
    }
    return "";
  }

  // File validator helper
  function fileMessage(input, label) {
    const file = input && input.files && input.files[0];
    if (!file) return input && input.required ? `Please upload ${label}.` : "";

    if (file.size > maxFileSize) return "File must not exceed 5MB.";

    const extension = file.name.split(".").pop().toLowerCase();
    const validExtension = ["jpg", "jpeg", "png", "webp"].includes(extension);
    const validMime = !file.type || allowedFileTypes.includes(file.type);
    if (!validExtension || !validMime) return "Only PNG, JPG, JPEG, or WEBP image files are allowed.";
    return "";
  }

  // This is display-only. The original File object and its complete name remain
  // in the file input and are sent unchanged during registration.
  function shortenUploadFileName(fileName) {
    const name = String(fileName || "");
    const extensionStart = name.lastIndexOf(".");
    const hasExtension = extensionStart > 0 && extensionStart < name.length - 1;
    const baseName = hasExtension ? name.slice(0, extensionStart) : name;
    const extension = hasExtension ? name.slice(extensionStart) : "";
    const maximumBaseLength = 30;

    if (baseName.length <= maximumBaseLength) return name;
    const shortenedBase = baseName.slice(0, maximumBaseLength).replace(/[.\s]+$/, "");
    return `${shortenedBase}...${extension.slice(1)}`;
  }

  function passwordRuleResult(value) {
    const rules = window.BimsPasswordRules;
    if (rules && typeof rules.validate === "function") return rules.validate(value);
    const ok = value.length >= 8 && value.length <= 20;
    return { valid: ok, message: ok ? "" : "Password must be 8 - 20 characters." };
  }

  // Synchronous validation of one step. Returns true when the step is valid.
  function validateStepFields(stepIndex) {
    const card = steps[stepIndex];
    if (!card) return false;
    const stepNumber = Number(card.dataset.step);
    const errors = new Map();
    const add = (input, message) => {
      if (input && message && !errors.has(input)) errors.set(input, message);
    };

    card.querySelectorAll("input, select, textarea").forEach((input) => {
      clearError(input);
      add(input, messageFor(input));
    });

    if (stepNumber === 2) {
      updateBirthPlaceHidden();
    }

    if (stepNumber === 7) {
      add(proofInput, fileMessage(proofInput, "your proof of residency"));
      add(identificationInput, fileMessage(identificationInput, "your valid ID"));
    }

    if (stepNumber === 8 && !isResubmission) {
      if (!errors.has(password)) {
        const rule = passwordRuleResult(password.value);
        if (!rule.valid) add(password, rule.message || "Password does not meet the requirements.");
      }
      if (!errors.has(confirmPassword) && password.value !== confirmPassword.value) {
        add(confirmPassword, "Passwords do not match.");
      }
    }

    let firstInvalid = null;
    errors.forEach((message, input) => {
      showError(input, message);
      if (!firstInvalid) firstInvalid = input;
    });
    if (firstInvalid && typeof firstInvalid.focus === "function" && firstInvalid.type !== "file") {
      firstInvalid.focus({ preventScroll: false });
    }
    return errors.size === 0;
  }

  async function validateStep(stepIndex) {
    if (!validateStepFields(stepIndex)) return false;

    // Step 8 also needs the live email-uniqueness answer from the database.
    const stepNumber = Number(steps[stepIndex].dataset.step);
    if (stepNumber === 8 && !isResubmission) {
      const available = await checkEmailAvailability();
      if (!available) {
        emailInput.closest(".form-group")?.classList.add("has-error");
        emailInput.focus();
        return false;
      }
    }
    return true;
  }

  // --------------------------------------------------
  // Real-time AJAX email uniqueness check
  // --------------------------------------------------
  let emailCheckTimeout = null;
  let emailCheckSequence = 0;
  let isEmailValid = true;

  async function checkEmailAvailability() {
    if (!emailInput || isResubmission) return true;

    const email = emailInput.value.trim();
    if (!email || !EMAIL_PATTERN.test(email)) {
      if (emailFeedback) emailFeedback.textContent = "";
      return false;
    }

    const sequence = ++emailCheckSequence;
    try {
      const formData = new FormData();
      formData.append("action", "check_email");
      formData.append("email", email);

      const res = await fetch(REGISTER_ENDPOINT, { method: "POST", body: formData });
      if (!res.ok) return true; // Fail gracefully; the server re-checks on submit

      const data = await res.json();
      if (sequence !== emailCheckSequence) return isEmailValid; // a newer check superseded this one
      if (!data.success) return true;

      if (!data.available) {
        isEmailValid = false;
        if (emailFeedback) {
          emailFeedback.classList.remove("is-available", "is-error");
          emailFeedback.classList.add("is-taken");
          emailFeedback.textContent = data.message || "This email is already registered.";
        }
        emailInput.closest(".form-group")?.classList.add("has-error");
        return false;
      }

      isEmailValid = true;
      clearError(emailInput);
      if (emailFeedback) {
        emailFeedback.classList.remove("is-taken", "is-error");
        emailFeedback.classList.add("is-available");
        emailFeedback.textContent = "Email is available.";
      }
      return true;
    } catch (err) {
      // Allow user to proceed if the network check is unavailable
      isEmailValid = true;
      return true;
    }
  }

  if (emailInput) {
    emailInput.addEventListener("input", () => {
      clearTimeout(emailCheckTimeout);
      isEmailValid = true;
      if (emailFeedback) {
        emailFeedback.classList.remove("is-available", "is-taken", "is-error");
        emailFeedback.textContent = "";
      }
      emailCheckTimeout = setTimeout(checkEmailAvailability, 500);
    });

    emailInput.addEventListener("blur", () => {
      clearTimeout(emailCheckTimeout);
      checkEmailAvailability();
    });
  }

  // Clear stale password errors as the user types
  if (password && confirmPassword) {
    password.addEventListener("input", () => clearError(confirmPassword));
  }

  // ==================================================
  // PSGC ADDRESS SELECTORS INITIALIZATION (4 TIERS)
  // ==================================================
  function showPsgcError(container, message, retryFn) {
    if (!container) return;
    container.innerHTML = "";
    container.style.display = "block";
    const textNode = document.createTextNode(message + " ");
    container.appendChild(textNode);
    if (retryFn) {
      const retryBtn = document.createElement("button");
      retryBtn.type = "button";
      retryBtn.textContent = "Retry";
      retryBtn.className = "psgc-retry-btn";
      retryBtn.addEventListener("click", () => {
        container.style.display = "none";
        retryFn();
      });
      container.appendChild(retryBtn);
    }
  }

  function clearPsgcError(container) {
    if (container) {
      container.innerHTML = "";
      container.style.display = "none";
    }
  }

  // ==================================================
  // PLACE OF BIRTH CASCADING SELECTORS
  // ==================================================
  async function loadBirthProvinces() {
    if (!birthProvinceSelect) return;
    clearPsgcError(psgcErrorBirthplace);
    birthProvinceSelect.innerHTML = '<option value="" disabled selected hidden>Loading Provinces...</option>';
    birthProvinceSelect.disabled = true;

    if (birthCitySelect) {
      birthCitySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
      birthCitySelect.selectedIndex = 0;
      birthCitySelect.disabled = true;
    }

    try {
      const res = await fetch(`${PSGC_ENDPOINT}?action=provinces`);
      if (!res.ok) throw new Error("Server returned HTTP " + res.status);

      const result = await res.json();
      if (!result.success || !Array.isArray(result.provinces)) {
        throw new Error(result.message || "Invalid provinces response");
      }

      birthProvinceSelect.innerHTML = '<option value="" disabled selected hidden>Select Birth Province</option>';
      result.provinces.forEach((prov) => {
        const opt = document.createElement("option");
        opt.value = prov.name;
        opt.dataset.code = prov.code;
        opt.textContent = prov.name;
        birthProvinceSelect.appendChild(opt);
      });

      birthProvinceSelect.disabled = false;
    } catch (err) {
      console.error("Unable to load birth provinces via PSGC service:", err);
      birthProvinceSelect.innerHTML = '<option value="" disabled selected hidden>Error loading provinces</option>';
      birthProvinceSelect.disabled = true;
      showPsgcError(
        psgcErrorBirthplace,
        "Unable to load Philippine provinces for birthplace.",
        () => loadBirthProvinces()
      );
    }
  }

  async function loadBirthCities(provinceIdentifier) {
    if (!birthCitySelect) return;
    clearPsgcError(psgcErrorBirthplace);

    birthCitySelect.innerHTML = '<option value="" disabled selected hidden>Loading Cities/Municipalities...</option>';
    birthCitySelect.disabled = true;

    if (birthPlaceHidden) birthPlaceHidden.value = "";

    try {
      const res = await fetch(`${PSGC_ENDPOINT}?action=cities&province=${encodeURIComponent(provinceIdentifier)}`);
      if (!res.ok) throw new Error("Server returned HTTP " + res.status);

      const result = await res.json();
      if (!result.success || !Array.isArray(result.cities)) {
        throw new Error(result.message || "Invalid cities response");
      }

      birthCitySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
      result.cities.forEach((city) => {
        const opt = document.createElement("option");
        opt.value = city.name;
        opt.dataset.code = city.code;
        opt.textContent = city.name;
        birthCitySelect.appendChild(opt);
      });

      birthCitySelect.disabled = false;
    } catch (err) {
      console.error("Unable to load birth cities via PSGC service:", err);
      birthCitySelect.innerHTML = '<option value="" disabled selected hidden>Error loading cities</option>';
      birthCitySelect.disabled = true;
      showPsgcError(
        psgcErrorBirthplace,
        "Unable to load cities for selected birthplace province.",
        () => loadBirthCities(provinceIdentifier)
      );
    }
  }

  function updateBirthPlaceHidden() {
    if (!birthPlaceHidden) return;
    const provName = birthProvinceSelect?.value || "";
    const cityName = birthCitySelect?.value || "";
    if (provName && cityName) {
      birthPlaceHidden.value = `${cityName}, ${provName}`;
    } else {
      birthPlaceHidden.value = "";
    }
  }

  if (birthProvinceSelect) {
    birthProvinceSelect.addEventListener("change", () => {
      const selectedOpt = birthProvinceSelect.options[birthProvinceSelect.selectedIndex];
      const provCode = selectedOpt ? (selectedOpt.dataset.code || selectedOpt.value) : "";
      if (birthCitySelect) clearError(birthCitySelect);
      if (provCode) {
        loadBirthCities(provCode);
      } else if (birthCitySelect) {
        birthCitySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
        birthCitySelect.selectedIndex = 0;
        birthCitySelect.disabled = true;
      }
      updateBirthPlaceHidden();
    });
  }

  if (birthCitySelect) {
    birthCitySelect.addEventListener("change", () => {
      updateBirthPlaceHidden();
    });
  }

  // ==================================================
  // DEFAULT ADDRESS CONFIGURATION & PSGC CASCADE
  // Defaults: Region III, Bataan, ZIP 2110, Dinalupihan, Bonifacio
  // ==================================================
  const DEFAULT_REGION_CODE = "03"; // Region III (Central Luzon)
  const DEFAULT_PROVINCE_CODE = "0308"; // Bataan
  const DEFAULT_CITY_CODE = "030804"; // Dinalupihan
  const DEFAULT_BARANGAY_CODE = "030804003"; // Bonifacio (Pob.)
  const DEFAULT_ZIP_CODE = "2110";

  let hasUserChangedRegion = false;
  let hasUserChangedProvince = false;
  let hasUserChangedCity = false;
  let hasUserChangedBarangay = false;

  async function loadRegions(targetRegionCode = DEFAULT_REGION_CODE) {
    if (!regionSelect) return;
    clearPsgcError(psgcErrorArea);
    regionSelect.innerHTML = '<option value="" disabled selected hidden>Loading Regions...</option>';
    regionSelect.disabled = true;

    try {
      const res = await fetch(`${PSGC_ENDPOINT}?action=regions`);
      if (!res.ok) throw new Error("Server returned HTTP " + res.status);

      const result = await res.json();
      if (!result.success || !Array.isArray(result.regions)) {
        throw new Error(result.message || "Invalid regions response");
      }

      regionSelect.innerHTML = '<option value="" disabled selected hidden>Select Region</option>';
      let defaultOpt = null;

      result.regions.forEach((r) => {
        const opt = document.createElement("option");
        opt.value = r.name;
        opt.dataset.code = r.code;
        opt.textContent = r.name;
        regionSelect.appendChild(opt);

        if (!hasUserChangedRegion && targetRegionCode) {
          if (
            r.code === targetRegionCode ||
            r.name === targetRegionCode ||
            (targetRegionCode === "03" && (r.name.includes("Region III") || r.name.includes("Central Luzon")))
          ) {
            defaultOpt = opt;
          }
        }
      });

      regionSelect.disabled = false;

      if (defaultOpt) {
        defaultOpt.selected = true;
        await loadProvinces(defaultOpt.dataset.code || defaultOpt.value, DEFAULT_PROVINCE_CODE);
      }
    } catch (err) {
      console.error("Unable to load regions via PSGC service:", err);
      regionSelect.innerHTML = '<option value="" disabled selected hidden>Error loading regions</option>';
      regionSelect.disabled = true;
      showPsgcError(
        psgcErrorArea,
        "Unable to load Philippine regions.",
        () => loadRegions(targetRegionCode)
      );
    }
  }

  async function loadProvinces(regionIdentifier, targetProvinceCode = null) {
    if (!provinceSelect) return;
    clearPsgcError(psgcErrorArea);

    provinceSelect.innerHTML = '<option value="" disabled selected hidden>Loading Provinces...</option>';
    provinceSelect.disabled = true;

    if (citySelect) {
      citySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
      citySelect.selectedIndex = 0;
      citySelect.disabled = true;
    }
    if (barangaySelect) {
      barangaySelect.innerHTML = '<option value="" disabled selected hidden>Select Barangay</option>';
      barangaySelect.selectedIndex = 0;
      barangaySelect.disabled = true;
    }

    try {
      const res = await fetch(`${PSGC_ENDPOINT}?action=provinces&region=${encodeURIComponent(regionIdentifier)}`);
      if (!res.ok) throw new Error("Server returned HTTP " + res.status);

      const result = await res.json();
      if (!result.success || !Array.isArray(result.provinces)) {
        throw new Error(result.message || "Invalid provinces response");
      }

      provinceSelect.innerHTML = '<option value="" disabled selected hidden>Select Province / District</option>';
      let defaultOpt = null;

      result.provinces.forEach((prov) => {
        const opt = document.createElement("option");
        opt.value = prov.name;
        opt.dataset.code = prov.code;
        opt.textContent = prov.name;
        provinceSelect.appendChild(opt);

        if (!hasUserChangedProvince && targetProvinceCode) {
          if (prov.code === targetProvinceCode || prov.name.toLowerCase() === targetProvinceCode.toLowerCase()) {
            defaultOpt = opt;
          }
        }
      });

      provinceSelect.disabled = false;

      if (defaultOpt) {
        defaultOpt.selected = true;
        const targetCity = (targetProvinceCode === DEFAULT_PROVINCE_CODE || targetProvinceCode === "Bataan") ? DEFAULT_CITY_CODE : null;
        await loadCities(defaultOpt.dataset.code || defaultOpt.value, targetCity);
      }
    } catch (err) {
      console.error("Unable to load provinces via PSGC service:", err);
      provinceSelect.innerHTML = '<option value="" disabled selected hidden>Error loading provinces</option>';
      provinceSelect.disabled = true;
      showPsgcError(
        psgcErrorArea,
        "Unable to load provinces/districts.",
        () => loadProvinces(regionIdentifier, targetProvinceCode)
      );
    }
  }

  async function loadCities(provinceIdentifier, targetCityCode = null) {
    if (!citySelect) return;
    clearPsgcError(psgcErrorBrgy);

    citySelect.innerHTML = '<option value="" disabled selected hidden>Loading Cities/Municipalities...</option>';
    citySelect.disabled = true;

    if (barangaySelect) {
      barangaySelect.innerHTML = '<option value="" disabled selected hidden>Select Barangay</option>';
      barangaySelect.selectedIndex = 0;
      barangaySelect.disabled = true;
    }

    try {
      const res = await fetch(`${PSGC_ENDPOINT}?action=cities&province=${encodeURIComponent(provinceIdentifier)}`);
      if (!res.ok) throw new Error("Server returned HTTP " + res.status);

      const result = await res.json();
      if (!result.success || !Array.isArray(result.cities)) {
        throw new Error(result.message || "Invalid cities response");
      }

      citySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
      let defaultOpt = null;

      result.cities.forEach((city) => {
        const opt = document.createElement("option");
        opt.value = city.name;
        opt.dataset.code = city.code;
        opt.textContent = city.name;
        citySelect.appendChild(opt);

        if (!hasUserChangedCity && targetCityCode) {
          if (city.code === targetCityCode || city.name.toLowerCase() === targetCityCode.toLowerCase()) {
            defaultOpt = opt;
          }
        }
      });

      citySelect.disabled = false;

      if (defaultOpt) {
        defaultOpt.selected = true;
        const targetBrgy = (targetCityCode === DEFAULT_CITY_CODE || targetCityCode === "Dinalupihan") ? DEFAULT_BARANGAY_CODE : null;
        await loadBarangays(defaultOpt.dataset.code || defaultOpt.value, targetBrgy);
      }
    } catch (err) {
      console.error("Unable to load cities via PSGC service:", err);
      citySelect.innerHTML = '<option value="" disabled selected hidden>Error loading cities</option>';
      citySelect.disabled = true;
      showPsgcError(
        psgcErrorBrgy,
        "Unable to load cities/municipalities.",
        () => loadCities(provinceIdentifier, targetCityCode)
      );
    }
  }

  async function loadBarangays(cityIdentifier, targetBarangayCode = null) {
    if (!barangaySelect) return;
    clearPsgcError(psgcErrorBrgy);

    barangaySelect.innerHTML = '<option value="" disabled selected hidden>Loading Barangays...</option>';
    barangaySelect.disabled = true;

    try {
      const res = await fetch(`${PSGC_ENDPOINT}?action=barangays&city=${encodeURIComponent(cityIdentifier)}`);
      if (!res.ok) throw new Error("Server returned HTTP " + res.status);

      const result = await res.json();
      if (!result.success || !Array.isArray(result.barangays)) {
        throw new Error(result.message || "Invalid barangays response");
      }

      barangaySelect.innerHTML = '<option value="" disabled selected hidden>Select Barangay</option>';
      let defaultOpt = null;

      result.barangays.forEach((brgy) => {
        const opt = document.createElement("option");
        opt.value = brgy.name;
        opt.dataset.code = brgy.code;
        opt.textContent = brgy.name;
        barangaySelect.appendChild(opt);

        if (!hasUserChangedBarangay && targetBarangayCode) {
          if (
            brgy.code === targetBarangayCode ||
            brgy.name.toLowerCase().startsWith("bonifacio") ||
            brgy.name.toLowerCase() === targetBarangayCode.toLowerCase()
          ) {
            defaultOpt = opt;
          }
        }
      });

      barangaySelect.disabled = false;

      if (defaultOpt) {
        defaultOpt.selected = true;
      }
    } catch (err) {
      console.error("Unable to load barangays via PSGC service:", err);
      barangaySelect.innerHTML = '<option value="" disabled selected hidden>Error loading barangays</option>';
      barangaySelect.disabled = true;
      showPsgcError(
        psgcErrorBrgy,
        "Unable to load barangays.",
        () => loadBarangays(cityIdentifier, targetBarangayCode)
      );
    }
  }

  // Cascading change event listeners
  if (regionSelect) {
    regionSelect.addEventListener("change", () => {
      hasUserChangedRegion = true;
      hasUserChangedProvince = true;
      hasUserChangedCity = true;
      hasUserChangedBarangay = true;
      const selectedOpt = regionSelect.options[regionSelect.selectedIndex];
      const regionCode = selectedOpt ? (selectedOpt.dataset.code || selectedOpt.value) : "";
      if (regionCode) {
        loadProvinces(regionCode, null);
      } else {
        if (provinceSelect) {
          provinceSelect.innerHTML = '<option value="" disabled selected hidden>Select Province / District</option>';
          provinceSelect.selectedIndex = 0;
          provinceSelect.disabled = true;
        }
        if (citySelect) {
          citySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
          citySelect.selectedIndex = 0;
          citySelect.disabled = true;
        }
        if (barangaySelect) {
          barangaySelect.innerHTML = '<option value="" disabled selected hidden>Select Barangay</option>';
          barangaySelect.selectedIndex = 0;
          barangaySelect.disabled = true;
        }
      }
    });
  }

  if (provinceSelect) {
    provinceSelect.addEventListener("change", () => {
      hasUserChangedProvince = true;
      hasUserChangedCity = true;
      hasUserChangedBarangay = true;
      const selectedOpt = provinceSelect.options[provinceSelect.selectedIndex];
      const provCode = selectedOpt ? (selectedOpt.dataset.code || selectedOpt.value) : "";
      if (provCode) {
        loadCities(provCode, null);
      } else {
        if (citySelect) {
          citySelect.innerHTML = '<option value="" disabled selected hidden>Select City or Municipality</option>';
          citySelect.selectedIndex = 0;
          citySelect.disabled = true;
        }
        if (barangaySelect) {
          barangaySelect.innerHTML = '<option value="" disabled selected hidden>Select Barangay</option>';
          barangaySelect.selectedIndex = 0;
          barangaySelect.disabled = true;
        }
      }
    });
  }

  if (citySelect) {
    citySelect.addEventListener("change", () => {
      hasUserChangedCity = true;
      hasUserChangedBarangay = true;
      const selectedOpt = citySelect.options[citySelect.selectedIndex];
      const cityCode = selectedOpt ? (selectedOpt.dataset.code || selectedOpt.value) : "";
      if (cityCode) {
        loadBarangays(cityCode, null);
      } else {
        if (barangaySelect) {
          barangaySelect.innerHTML = '<option value="" disabled selected hidden>Select Barangay</option>';
          barangaySelect.selectedIndex = 0;
          barangaySelect.disabled = true;
        }
      }
    });
  }

  if (barangaySelect) {
    barangaySelect.addEventListener("change", () => {
      hasUserChangedBarangay = true;
    });
  }

  // Preselect default ZIP code if empty
  if (zipCodeInput && !zipCodeInput.value.trim()) {
    zipCodeInput.value = DEFAULT_ZIP_CODE;
  }

  // The gender list comes from the shared resident-form-options.js
  const genderSelect = document.getElementById("gender");
  if (genderSelect && genderSelect.options.length === 0 && window.BimsResidentFormOptions) {
    window.BimsResidentFormOptions.populateGenderSelect(genderSelect);
  }
  initializeDownwardDropdowns();

  // ==================================================
  // RESUBMISSION OF A REJECTED APPLICATION
  // ==================================================
  async function loadResubmission() {
    const response = await fetch(REGISTER_ENDPOINT, {
      method: "POST",
      body: new URLSearchParams({ action: "resubmission_load" })
    });
    const result = await response.json();
    if (!response.ok || !result.success) {
      await AppDialog.alert({ title: "Resubmission unavailable", message: result.message || "Unable to load your rejected application.", type: "error" });
      window.location.href = "login.html";
      return;
    }

    const application = result.application;
    if (window.BimsResidentFormOptions) window.BimsResidentFormOptions.populateGenderSelect(document.getElementById("gender"));
    const setValue = (name, value) => {
      const field = regForm.elements.namedItem(name);
      if (field && value !== null && value !== undefined) field.value = value;
    };

    ["first_name", "middle_name", "last_name", "suffix", "birth_date", "gender", "civil_status", "phone_number", "resident_type"].forEach((name) => setValue(name, application[name] || ""));
    setValue("email", application.email);
    const address = application.address_parts || {};
    Object.keys(address).forEach((name) => setValue(name, address[name] || ""));

    const birthParts = String(application.birth_place || "").split(/,|\//).map((part) => part.trim()).filter(Boolean);
    await loadBirthProvinces();
    if (birthParts.length >= 2) {
      const province = Array.from(birthProvinceSelect.options).find((option) => option.value.toLowerCase() === birthParts[birthParts.length - 1].toLowerCase());
      if (province) {
        province.selected = true;
        await loadBirthCities(province.dataset.code || province.value);
        const city = Array.from(birthCitySelect.options).find((option) => option.value.toLowerCase() === birthParts[0].toLowerCase());
        if (city) city.selected = true;
        updateBirthPlaceHidden();
      }
    }

    await loadRegions(address.region || "");
    const region = Array.from(regionSelect.options).find((option) => option.value.toLowerCase() === String(address.region || "").toLowerCase());
    if (region) {
      region.selected = true;
      await loadProvinces(region.dataset.code || region.value, address.province || "");
      const province = Array.from(provinceSelect.options).find((option) => option.value.toLowerCase() === String(address.province || "").toLowerCase());
      if (province) {
        province.selected = true;
        await loadCities(province.dataset.code || province.value, address.city_municipality || "");
        const city = Array.from(citySelect.options).find((option) => option.value.toLowerCase() === String(address.city_municipality || "").toLowerCase());
        if (city) {
          city.selected = true;
          await loadBarangays(city.dataset.code || city.value, address.barangay || "");
        }
      }
    }

    const notice = document.getElementById("resubmissionNotice");
    const remarks = document.getElementById("resubmissionRemarks");
    if (notice) {
      notice.hidden = false;
      registerCard?.classList.add("is-resubmission");
      document.body.classList.add("is-resubmission");
    }
    if (remarks) remarks.textContent = application.admin_remarks || "No remarks provided.";

    emailInput.readOnly = true;
    password.required = false;
    confirmPassword.required = false;
    password.closest(".form-group").hidden = true;
    confirmPassword.closest(".form-group").hidden = true;
    proofInput.required = false;
    identificationInput.required = false;
    window.BimsRequiredIndicators?.update(regForm);

    residencyDefaultText = "Please upload your proof of residency";
    identificationDefaultText = "Please upload your Valid Identification Card (ID)";
    if (residencyText) residencyText.textContent = application.proof_file_name ? `Current file retained: ${application.proof_file_name}. Select a replacement if needed.` : residencyDefaultText;
    if (identificationText) identificationText.textContent = application.id_file_name ? `Current file retained: ${application.id_file_name}. Select a replacement if needed.` : identificationDefaultText;

    const title = document.getElementById("register-title");
    if (title) title.textContent = "Resubmit Registration";
    const instructions = document.querySelector(".review-instructions");
    if (instructions) instructions.textContent = "Review your corrected information before resubmitting. Existing documents will be retained unless replaced.";
    submitLabel = "Resubmit Application";
    submitButton.textContent = submitLabel;
  }

  // Initial startup loads: Place of Birth provinces & default address cascade
  if (isResubmission) {
    loadResubmission().catch(async (error) => {
      console.error("Resubmission loading error:", error);
      await AppDialog.alert({ title: "Connection error", message: "Unable to load your application. Please try again.", type: "error" });
    });
  } else {
    loadBirthProvinces();
    loadRegions(DEFAULT_REGION_CODE);
  }

  // ==================================================
  // STEP 9: REVIEW
  // ==================================================
  function getFieldValue(name) {
    const field = regForm.elements.namedItem(name);
    if (!field) return "";
    if (field.tagName === "SELECT") {
      return field.options[field.selectedIndex]?.text || "";
    }
    return field.value.trim();
  }

  const DOCUMENT_ICON = `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
      <polyline points="14 2 14 8 20 8"></polyline>
      <line x1="16" y1="13" x2="8" y2="13"></line>
      <line x1="16" y1="17" x2="8" y2="17"></line>
    </svg>`;

  function createReviewCard(titleText, items) {
    const card = document.createElement("div");
    card.className = "review-card";

    const header = document.createElement("div");
    header.className = "review-card-header";
    const title = document.createElement("h4");
    title.className = "review-card-title";
    title.textContent = titleText;
    header.appendChild(title);
    card.appendChild(header);

    const body = document.createElement("div");
    body.className = "review-card-body";
    const grid = document.createElement("div");
    grid.className = "review-grid";

    items.forEach(({ label, value, isFullWidth, isBadge, isDoc }) => {
      const item = document.createElement("div");
      item.className = "review-item" + (isFullWidth ? " full-width" : "");

      const lbl = document.createElement("span");
      lbl.className = "review-label";
      lbl.textContent = label;
      item.appendChild(lbl);

      if (isDoc) {
        const docBadge = document.createElement("span");
        docBadge.className = "review-doc-badge";
        docBadge.innerHTML = DOCUMENT_ICON;
        const docName = document.createElement("span");
        docName.textContent = value || "No file selected";
        docBadge.appendChild(docName);
        item.appendChild(docBadge);
      } else {
        const val = document.createElement("span");
        val.className = "review-value" + (isBadge ? " badge-value" : "") + (!value || value === "Not provided" ? " muted-text" : "");
        val.textContent = value || "Not provided";
        item.appendChild(val);
      }

      grid.appendChild(item);
    });

    body.appendChild(grid);
    card.appendChild(body);
    return card;
  }

  function renderReview() {
    if (!reviewDetails) return;
    reviewDetails.replaceChildren();

    const suffixVal = getFieldValue("suffix") || "None";
    const middleNameVal = getFieldValue("middle_name") || "Not provided";
    const yearsLivedRaw = getFieldValue("years_lived");
    const yearsLivedVal = yearsLivedRaw !== "" ? `${yearsLivedRaw} year(s)` : "0 year(s)";
    const monthsLivedVal = getFieldValue("months_lived") || "0 months";

    let birthPlaceDisplay = "";
    if (birthCitySelect && birthProvinceSelect && birthCitySelect.value && birthProvinceSelect.value) {
      birthPlaceDisplay = `${birthCitySelect.value}, ${birthProvinceSelect.value}`;
    } else {
      birthPlaceDisplay = getFieldValue("birth_place") || "Not provided";
    }

    reviewDetails.appendChild(createReviewCard("Name", [
      { label: "First Name", value: getFieldValue("first_name") },
      { label: "Middle Name", value: middleNameVal },
      { label: "Last Name", value: getFieldValue("last_name") },
      { label: "Suffix", value: suffixVal }
    ]));

    reviewDetails.appendChild(createReviewCard("Birth Details", [
      { label: "Date of Birth", value: getFieldValue("birth_date") },
      { label: "Place of Birth", value: birthPlaceDisplay, isFullWidth: true }
    ]));

    reviewDetails.appendChild(createReviewCard("Personal & Contact Details", [
      { label: "Gender", value: getFieldValue("gender") },
      { label: "Civil Status", value: getFieldValue("civil_status") },
      { label: "Phone Number", value: getFieldValue("phone_number"), isFullWidth: true }
    ]));

    reviewDetails.appendChild(createReviewCard("Address Information", [
      { label: "Country", value: getFieldValue("country") || "Philippines" },
      { label: "Region", value: getFieldValue("region") },
      { label: "Province / District", value: getFieldValue("province") },
      { label: "ZIP Code", value: getFieldValue("zip_code") },
      { label: "City or Municipality", value: getFieldValue("city_municipality") },
      { label: "Barangay", value: getFieldValue("barangay") },
      { label: "Purok", value: getFieldValue("purok") },
      { label: "House Number", value: getFieldValue("house_number") }
    ]));

    reviewDetails.appendChild(createReviewCard("Residency Information", [
      { label: "Resident Type", value: getFieldValue("resident_type"), isBadge: true },
      { label: "Years Lived in Barangay", value: yearsLivedVal },
      { label: "Additional Months Lived", value: monthsLivedVal }
    ]));

    const retainedProof = isResubmission && !proofInput?.files?.[0] ? "Existing file retained" : "";
    const retainedId = isResubmission && !identificationInput?.files?.[0] ? "Existing file retained" : "";
    reviewDetails.appendChild(createReviewCard("Uploaded Documents", [
      { label: "Proof of Residency", value: proofInput?.files?.[0]?.name || retainedProof, isDoc: true, isFullWidth: true },
      { label: "Valid Identification Card (ID)", value: identificationInput?.files?.[0]?.name || retainedId, isDoc: true, isFullWidth: true }
    ]));

    // Email only - the password is never displayed
    reviewDetails.appendChild(createReviewCard("Account Information", [
      { label: "Email Address", value: getFieldValue("email"), isFullWidth: true }
    ]));
  }

  // ==================================================
  // BUTTONS
  // ==================================================
  async function goNext() {
    if (isBusy) return;
    isBusy = true;
    try {
      if (!(await validateStep(currentStep))) return;
      if (currentStep < steps.length - 1) showStep(currentStep + 1);
    } finally {
      isBusy = false;
    }
  }

  nextButton.addEventListener("click", goNext);

  previousButton.addEventListener("click", () => {
    if (isBusy) return;
    if (currentStep > 0) showStep(currentStep - 1);
  });

  // File label updates
  function bindFileInput(input, textElement, getDefault, errorLabel) {
    if (!input) return;
    input.addEventListener("change", () => {
      if (textElement) textElement.textContent = input.files[0] ? shortenUploadFileName(input.files[0].name) : getDefault();
      clearError(input);
      const message = fileMessage(input, errorLabel);
      if (message) showError(input, message);
      if (currentStep === steps.length - 1) renderReview();
    });
  }
  bindFileInput(proofInput, residencyText, () => residencyDefaultText, "your proof of residency");
  bindFileInput(identificationInput, identificationText, () => identificationDefaultText, "your valid ID");

  // ==================================================
  // DIALOGS: ERROR + EMAIL VERIFICATION (OTP)
  // ==================================================
  async function showRegistrationError(message) {
    const dialog = document.getElementById("registration-error");
    const messageElement = document.getElementById("registration-error-message");
    if (dialog && messageElement) {
      messageElement.textContent = message;
      dialog.showModal();
    } else {
      await AppDialog.alert({
        title: "Registration error",
        message,
        type: "error",
      });
    }
  }

  async function openRegistrationVerification(cooldownSeconds) {
    if (!window.VerifyEmailDialog) {
      await showRegistrationError("Verification dialog is unavailable. Please reload the page and try again.");
      return false;
    }
    const verified = await window.VerifyEmailDialog.open({
      cooldownSeconds: cooldownSeconds ?? 0,
      onVerify: async (code, signal) => {
        const verificationData = new FormData();
        verificationData.append("action", "verify");
        verificationData.append("code", code);
        const verificationResponse = await fetch(REGISTER_ENDPOINT, {
          method: "POST",
          body: verificationData,
          signal
        });
        const verificationResultData = await verificationResponse.json();
        return {
          ok: verificationResponse.ok && verificationResultData.success === true,
          message: verificationResultData.message,
          attemptsLeft: verificationResultData.attempts_left,
          locked: verificationResultData.attempts_left === 0,
          expired: /expired/i.test(verificationResultData.message || "")
        };
      },
      onResend: async (signal) => {
        const resendData = new FormData();
        resendData.append("action", "resend");
        const resendResponse = await fetch(REGISTER_ENDPOINT, {
          method: "POST",
          body: resendData,
          signal
        });
        const resendResult = await resendResponse.json();
        return {
          ok: resendResponse.ok && resendResult.success === true,
          message: resendResult.message,
          cooldownSeconds: resendResult.resend_after_seconds ?? resendResult.remaining ?? 0
        };
      }
    });
    if (verified) document.getElementById("registration-complete").showModal();
    return verified;
  }

  async function reopenRegistrationVerification() {
    if (isResubmission) return;
    try {
      const response = await fetch(REGISTER_ENDPOINT, {
        method: "POST",
        body: new URLSearchParams({ action: "verification_status" }),
        credentials: "same-origin"
      });
      const result = await response.json();
      if (response.ok && result.success && result.active) {
        await openRegistrationVerification(result.resend_after_seconds ?? 0);
      }
    } catch (error) {
      console.error("Registration verification status error:", error);
    }
  }

  // ==================================================
  // FINAL SUBMISSION
  // ==================================================
  regForm.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (isBusy) return;

    // Pressing Enter on an earlier step just moves to the next step.
    if (currentStep !== steps.length - 1) {
      goNext();
      return;
    }

    // Re-check every step before sending anything to the server.
    for (let index = 0; index < steps.length - 1; index += 1) {
      if (!validateStepFields(index)) {
        showStep(index);
        validateStepFields(index); // show the messages on the step we jumped to
        return;
      }
    }

    updateBirthPlaceHidden();
    const formData = new FormData(regForm);
    formData.append("action", isResubmission ? "resubmit" : "register");

    isBusy = true;
    submitButton.disabled = true;
    submitButton.textContent = "Submitting...";

    try {
      const response = await fetch(REGISTER_ENDPOINT, {
        method: "POST",
        body: formData
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        await showRegistrationError(result.message || "Registration submission failed.");
        return;
      }

      if (isResubmission) {
        document.getElementById("registration-complete-title").textContent = "Application Resubmitted";
        document.getElementById("registration-complete-message").textContent = result.message;
        document.getElementById("completeOkBtn").textContent = "Back to Login";
        document.getElementById("registration-complete").showModal();
      } else {
        await openRegistrationVerification(result.resend_after_seconds ?? 0);
      }
    } catch (error) {
      console.error("Submission error:", error);
      await showRegistrationError("Unable to connect to the server. Please verify your connection.");
    } finally {
      isBusy = false;
      submitButton.disabled = false;
      submitButton.textContent = submitLabel;
    }
  });

  const registrationComplete = document.getElementById("registration-complete");

  if (registrationComplete) {
    registrationComplete.addEventListener("close", () => {
      window.location.href = "login.html";
    });

    const completeOkBtn = document.getElementById("completeOkBtn");
    if (completeOkBtn) {
      completeOkBtn.addEventListener("click", () => {
        window.location.href = "login.html";
      });
    }
  }

  showStep(0);
  reopenRegistrationVerification();
}

// ==================================================
// 2. USER LOGIN FORM HANDLER
// ==================================================
document.querySelectorAll(".password-toggle").forEach((toggleBtn) => {
  toggleBtn.addEventListener("click", () => {
    const targetInput = toggleBtn.closest(".password-control")?.querySelector("input");
    const icon = toggleBtn.querySelector("i");
    if (!targetInput || !icon) return;

    const isVisible = targetInput.type === "password";
    targetInput.type = isVisible ? "text" : "password";
    toggleBtn.setAttribute("aria-pressed", String(isVisible));
    toggleBtn.setAttribute("aria-label", isVisible ? "Hide password" : "Show password");
    icon.className = isVisible ? "fi fi-rr-eye-crossed" : "fi fi-rr-eye";
  });
});

const loginForm = document.getElementById("loginForm");

if (loginForm) {
  const loginSuccess = document.getElementById("login-success");
  const loginSuccessMessage = document.getElementById("login-success-message");
  const loginError = document.getElementById("login-error");
  const loginErrorMessage = document.getElementById("login-error-message");
  const loginSuccessForm = document.getElementById("login-success-form");
  const loginButton = loginForm.querySelector(".btn-login");

  loginForm.addEventListener("submit", async (event) => {
    event.preventDefault();

    if (!loginForm.checkValidity()) {
      loginForm.reportValidity();
      return;
    }

    const formData = new FormData(loginForm);

    if (loginButton) {
      loginButton.disabled = true;
      loginButton.textContent = "Logging in...";
    }

    try {
      const response = await fetch("../../backend/user/login.php", {
        method: "POST",
        body: formData
      });

      const result = await response.json();

      if (!response.ok || !result.success) {
        if (loginError && loginErrorMessage) {
          loginErrorMessage.textContent = result.message || "Login failed.";
          loginError.showModal();
        } else {
          await AppDialog.alert({
            title: "Login failed",
            message: result.message || "Login failed.",
            type: "error",
          });
        }
        return;
      }

      loginForm.dataset.role = result.role || "";

      if (loginSuccess && loginSuccessMessage) {
        loginSuccessMessage.textContent = result.message || "Login successful.";
        loginSuccess.showModal();
      } else {
        if (result.role === "admin") {
          window.location.href = "../admin/admin-dashboard.html";
        } else {
          window.location.href = "user-dashboard.html";
        }
      }
    } catch (error) {
      console.error("Login error:", error);
      if (loginError && loginErrorMessage) {
        loginErrorMessage.textContent = "Unable to connect to the server. Please try again.";
        loginError.showModal();
      } else {
        await AppDialog.alert({
          title: "Connection error",
          message: "Unable to connect to the server. Please try again.",
          type: "error",
        });
      }
    } finally {
      if (loginButton) {
        loginButton.disabled = false;
        loginButton.textContent = "Log In";
      }
    }
  });

      if (loginSuccessForm) {
    loginSuccessForm.addEventListener("submit", (event) => {
      event.preventDefault();
      const role = loginForm.dataset.role;
      if (role === "resubmission") {
        window.location.href = "register.html?mode=resubmit";
      } else if (role === "admin") {
        window.location.href = "../admin/admin-dashboard.html";
      } else {
        window.location.href = "user-dashboard.html";
      }
    });
  }
}

// ==================================================
// 2.1 FORGOT PASSWORD HANDLER
// ==================================================
(function initForgotPassword() {
  const forgotPasswordSection = document.getElementById("forgotPasswordSection");
  const forgotPasswordModal = document.getElementById("forgotPasswordModal");
  const closeForgotPasswordBtn = document.getElementById("closeForgotPassword");
  const toForgotPasswordBtn = document.getElementById("toForgotPassword");

  if (!forgotPasswordSection || !forgotPasswordModal || !toForgotPasswordBtn) {
    return;
  }

  // Stages
  const fpStageEmail = document.getElementById("fpStageEmail");
  const fpStagePassword = document.getElementById("fpStagePassword");

  // Forms
  const fpEmailForm = document.getElementById("fpEmailForm");
  const fpPasswordForm = document.getElementById("fpPasswordForm");

  // Inputs
  const fpEmailInput = document.getElementById("fpEmailInput");
  const fpNewPassword = document.getElementById("fpNewPassword");
  const fpConfirmPassword = document.getElementById("fpConfirmPassword");

  // Errors
  const fpEmailError = document.getElementById("fpEmailError");
  const fpNewPasswordError = document.getElementById("fpNewPasswordError");
  const fpConfirmPasswordError = document.getElementById("fpConfirmPasswordError");

  // Buttons
  const fpSendCodeBtn = document.getElementById("fpSendCodeBtn");
  const fpSubmitPasswordBtn = document.getElementById("fpSubmitPasswordBtn");

  // Internal state
  const fpState = {
    email: "",
    resetToken: ""
  };

  function clearAllErrors() {
    if (fpEmailError) fpEmailError.textContent = "";
    if (fpNewPasswordError) fpNewPasswordError.textContent = "";
    if (fpConfirmPasswordError) fpConfirmPasswordError.textContent = "";
  }

  function setStage(stage) {
    clearAllErrors();
    if (fpStageEmail) fpStageEmail.hidden = stage !== 1;
    if (fpStagePassword) fpStagePassword.hidden = stage !== 3;

    if (stage === 1 && fpEmailInput) {
      setTimeout(() => fpEmailInput.focus(), 50);
    } else if (stage === 3 && fpNewPassword) {
      setTimeout(() => fpNewPassword.focus(), 50);
    }
  }

  function resetForgotPasswordState() {
    fpState.email = "";
    fpState.resetToken = "";
    if (fpEmailForm) fpEmailForm.reset();
    if (fpPasswordForm) fpPasswordForm.reset();
    if (fpStageEmail) fpStageEmail.hidden = false;
    if (fpStagePassword) fpStagePassword.hidden = true;
    document.querySelectorAll(".password-toggle-btn").forEach((toggleBtn) => {
      const targetInput = document.getElementById(toggleBtn.dataset.target);
      if (targetInput) targetInput.type = "password";
      toggleBtn.setAttribute("aria-pressed", "false");
      toggleBtn.setAttribute("aria-label", toggleBtn.dataset.target === "fpConfirmPassword" ? "Show confirm password" : "Show password");
      const icon = toggleBtn.querySelector("i");
      if (icon) icon.className = "fi fi-rr-eye";
    });
    clearAllErrors();
  }

  async function showForgotPasswordDialog(title, message, type = "error") {
    if (window.AppDialog && typeof window.AppDialog.alert === "function") {
      await window.AppDialog.alert({ title, message, type });
    }
  }

  async function showForgotPasswordView() {
    resetForgotPasswordState();
    forgotPasswordModal.showModal();
    setStage(1);
  }

  function showLoginView() {
    if (forgotPasswordModal.open) {
      forgotPasswordModal.close();
    }
    resetForgotPasswordState();
  }

  // Toggle show/hide password buttons
  document.querySelectorAll(".password-toggle-btn").forEach((toggleBtn) => {
    toggleBtn.addEventListener("click", () => {
      const targetId = toggleBtn.dataset.target;
      const targetInput = document.getElementById(targetId);
      if (!targetInput) return;

      const isVisible = targetInput.type === "password";
      targetInput.type = isVisible ? "text" : "password";
      toggleBtn.setAttribute("aria-pressed", String(isVisible));
      toggleBtn.setAttribute("aria-label", isVisible
        ? (targetId === "fpConfirmPassword" ? "Hide confirm password" : "Hide password")
        : (targetId === "fpConfirmPassword" ? "Show confirm password" : "Show password"));
      const icon = toggleBtn.querySelector("i");
      if (icon) icon.className = isVisible ? "fi fi-rr-eye-crossed" : "fi fi-rr-eye";
    });
  });

  // Switch to Forgot Password
  toForgotPasswordBtn.addEventListener("click", (e) => {
    e.preventDefault();
    showForgotPasswordView();
  });

  if (closeForgotPasswordBtn) {
    closeForgotPasswordBtn.addEventListener("click", showLoginView);
  }

  forgotPasswordModal.addEventListener("cancel", (event) => {
    event.preventDefault();
  });

  forgotPasswordModal.addEventListener("close", resetForgotPasswordState);

  async function openForgotVerificationDialog(message, cooldownSeconds, initialMessage) {
    if (!window.VerifyEmailDialog || typeof window.VerifyEmailDialog.open !== "function") {
      await showForgotPasswordDialog("Unable to verify email", "The verification dialog is unavailable. Please reload the page.");
      return false;
    }

    return window.VerifyEmailDialog.open({
      title: "Verify your email",
      message: message || "Enter the 6-digit code sent to your email.",
      cooldownSeconds: cooldownSeconds ?? 0,
      initialMessage,
      onVerify: async (code, signal) => {
        const formData = new FormData();
        formData.append("action", "verify_code");
        formData.append("code", code);
        formData.append("email", fpState.email);

        try {
          const res = await fetch("../../backend/user/forgot_password.php", {
            method: "POST",
            body: formData,
            signal
          });
          const data = await res.json();
          const ok = res.ok && Boolean(data.success);
          if (ok) fpState.resetToken = data.reset_token || "";
          return {
            ok,
            message: data.message || (ok ? "Email verified." : "Invalid or expired verification code."),
            attemptsLeft: data.attempts_left,
            locked: data.attempts_left === 0,
            expired: /expired/i.test(data.message || "")
          };
        } catch (err) {
          console.error("Forgot password code verification error:", err);
          return { ok: false, message: "Unable to connect to the server. Please try again." };
        }
      },
      onResend: async (signal) => {
        const formData = new FormData();
        formData.append("action", "resend_code");
        formData.append("email", fpState.email);

        try {
          const res = await fetch("../../backend/user/forgot_password.php", {
            method: "POST",
            body: formData,
            signal
          });
          const data = await res.json();
          return {
            ok: res.ok && Boolean(data.success),
            message: data.message || (res.ok ? "A verification code has been sent to your email." : "Unable to resend verification code."),
            cooldownSeconds: data.resend_after_seconds ?? data.remaining ?? 0
          };
        } catch (err) {
          console.error("Forgot password resend error:", err);
          return { ok: false, message: "Unable to resend verification code. Please try again." };
        }
      }
    });
  }

  // STAGE 1: Request code
  if (fpEmailForm) {
    fpEmailForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAllErrors();

      const email = fpEmailInput ? fpEmailInput.value.trim() : "";
      if (!email || !fpEmailInput.checkValidity()) {
        if (fpEmailError) fpEmailError.textContent = "Please enter a valid email address.";
        if (fpEmailInput) fpEmailInput.focus();
        return;
      }

      if (fpSendCodeBtn) {
        fpSendCodeBtn.disabled = true;
        fpSendCodeBtn.textContent = "Sending Code...";
      }

      try {
        const formData = new FormData();
        formData.append("action", "request_code");
        formData.append("email", email);

        const res = await fetch("../../backend/user/forgot_password.php", {
          method: "POST",
          body: formData
        });

        const data = await res.json();

        if (res.status === 429 || data.cooldown) {
          fpState.email = email;
          const verified = await openForgotVerificationDialog(
            "Enter the 6-digit code sent to your email.",
            data.resend_after_seconds ?? data.remaining ?? 0,
            data.message
          );
          if (!verified) setStage(1);
          return;
        }

        if (!res.ok && !data.success) {
          if (fpEmailError) fpEmailError.textContent = data.message || "Unable to send verification code.";
          await showForgotPasswordDialog("Unable to send code", data.message || "Unable to send verification code.");
          return;
        }

        fpState.email = email;
        const verified = await openForgotVerificationDialog("Enter the 6-digit code sent to your email.", data.resend_after_seconds ?? 0);
        if (verified) setStage(3);
        else setStage(1);
      } catch (err) {
        console.error("Forgot password request error:", err);
        if (fpEmailError) fpEmailError.textContent = "Unable to connect to the server. Please try again.";
        await showForgotPasswordDialog("Connection error", "Unable to connect to the server. Please try again.");
      } finally {
        if (fpSendCodeBtn) {
          fpSendCodeBtn.disabled = false;
          fpSendCodeBtn.textContent = "Send Verification Code";
        }
      }
    });
  }

  // STAGE 3: Reset password
  if (fpPasswordForm) {
    fpPasswordForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      clearAllErrors();

      const newPass = fpNewPassword ? fpNewPassword.value : "";
      const confirmPass = fpConfirmPassword ? fpConfirmPassword.value : "";

      const passwordRule = window.BimsPasswordRules.validate(newPass);
      if (!passwordRule.valid) {
        if (fpNewPasswordError) fpNewPasswordError.textContent = passwordRule.message;
        if (fpNewPassword) fpNewPassword.focus();
        return;
      }

      if (newPass !== confirmPass) {
        if (fpConfirmPasswordError) fpConfirmPasswordError.textContent = "Passwords do not match.";
        if (fpConfirmPassword) fpConfirmPassword.focus();
        return;
      }

      if (fpSubmitPasswordBtn) {
        fpSubmitPasswordBtn.disabled = true;
        fpSubmitPasswordBtn.textContent = "Resetting Password...";
      }

      try {
        const formData = new FormData();
        formData.append("action", "reset_password");
        formData.append("reset_token", fpState.resetToken);
        formData.append("new_password", newPass);
        formData.append("confirm_password", confirmPass);

        const res = await fetch("../../backend/user/forgot_password.php", {
          method: "POST",
          body: formData
        });

        const data = await res.json();

        if (!res.ok || !data.success) {
          if (fpConfirmPasswordError) {
            fpConfirmPasswordError.textContent = data.message || "Password reset failed. Please try again.";
          }
          await showForgotPasswordDialog("Password reset failed", data.message || "Password reset failed. Please try again.");
          return;
        }

        // STAGE 4: Success notification
        showLoginView();

        if (window.AppDialog && typeof window.AppDialog.alert === "function") {
          await AppDialog.alert({
            title: "Password Reset Successful",
            message: data.message || "Your password has been reset successfully. You can now log in with your new password.",
            type: "success",
            okText: "Back to Login"
          });
        } else {
          const loginSuccess = document.getElementById("login-success");
          const loginSuccessMessage = document.getElementById("login-success-message");
          if (loginSuccess && loginSuccessMessage) {
            loginSuccessMessage.textContent = data.message || "Password reset successful. Please log in.";
            loginSuccess.showModal();
          }
        }
      } catch (err) {
        console.error("Forgot password reset error:", err);
        if (fpConfirmPasswordError) {
          fpConfirmPasswordError.textContent = "Unable to connect to the server. Please try again.";
        }
        await showForgotPasswordDialog("Connection error", "Unable to connect to the server. Please try again.");
      } finally {
        if (fpSubmitPasswordBtn) {
          fpSubmitPasswordBtn.disabled = false;
          fpSubmitPasswordBtn.textContent = "Reset Password";
        }
      }
    });
  }
})();

// ==================================================
// 3. SESSION STATUS VERIFICATION
// ==================================================
(async function checkUserSession() {
  const userDisplay = document.querySelector(".user-display");
  const loginFormElement = document.getElementById("loginForm");

  try {
    const res = await fetch("../../backend/user/check_session.php");
    if (!res.ok) return;

    const data = await res.json();

    if (userDisplay) {
      if (!data.authenticated) {
        window.location.href = "login.html";
        return;
      }

      const strongName = userDisplay.querySelector(".user-info strong");
      const profileInit = userDisplay.querySelector(".user-profile");

      if (strongName && data.username) {
        strongName.textContent = data.username;
      }

      if (profileInit && data.username) {
        profileInit.textContent = data.username.charAt(0).toUpperCase();
      }
    }

    if (loginFormElement && data.authenticated) {
      if (data.role === "admin") {
        window.location.href = "../admin/admin-dashboard.html";
      } else if (data.role === "resident") {
        window.location.href = "user-dashboard.html";
      }
    }
  } catch (err) {
    // Fail gracefully
  }
})();

// ==================================================
// 4. RESIDENT MY REQUESTS & DETAILS MODAL
// ==================================================
(function initMyRequestsModule() {
  const tableContainer = document.querySelector(".request-table-container");
  const myRequestTable = document.getElementById("myRequestTable");
  const tableBody = document.getElementById("myRequestsTableBody");
  const tableStateContainer = document.getElementById("tableStateContainer");
  const modal = document.getElementById("docRequestModal");
  const modalBody = document.getElementById("modalBody");
  const closeBtn = document.getElementById("closeDocModal");
  const footerCloseBtn = document.getElementById("footerCloseDocModal");
  const documentGrid = document.querySelector(".document-grid");
  const noRequestDialog = document.getElementById("noRequestDialog");
  const noRequestMessage = document.getElementById("noRequestMessage");
  const noRequestOkBtn = document.getElementById("noRequestOkBtn");
  const activeRequestDialog = document.getElementById("activeRequestDialog");
  const activeRequestMessage = document.getElementById("activeRequestMessage");
  const activeRequestViewBtn = document.getElementById("activeRequestViewBtn");
  const activeRequestCloseBtn = document.getElementById("activeRequestCloseBtn");
  let currentActiveRequestIdForDialog = null;

  // In-memory cache for dynamic requests loaded from backend
  const requestCache = new Map();
  let cachedResidentRequests = [];

  // Alias safety helper
  function getDocumentAliases(docName) {
    const name = String(docName || "").trim().toLowerCase();
    if (name === "certificate of residency" || name === "proof of residency") {
      return ["certificate of residency", "proof of residency"];
    }
    if (name === "barangay certificate of indigency" || name === "certificate of indigency") {
      return ["barangay certificate of indigency", "certificate of indigency"];
    }
    return [name];
  }

  function areSameDocument(docA, docB) {
    const aliasesA = getDocumentAliases(docA);
    const aliasesB = getDocumentAliases(docB);
    return aliasesA.some((a) => aliasesB.includes(a));
  }

  /* --------------------------------------------------
     1. Status Mapping (Database -> Resident-Facing Display)
     Tracker step order: Pending -> Approved / Rejected -> In Process -> Completed
     pending   -> Step 1 active (Pending)
     approved  -> Step 2 completed (Approved), Step 3 active (In Process)
     rejected  -> Step 2 active (Rejected)
     completed -> Steps 1-4 completed (Pending, Approved, In Process, Completed)
  -------------------------------------------------- */
  function mapStatus(rawStatus) {
    const s = String(rawStatus || "").trim().toLowerCase();
    if (s === "pending") {
      return { raw: "pending", display: "Pending", badgeClass: "pending", step: 1 };
    }
    if (s === "approved" || s === "processing" || s === "in process" || s === "in-process") {
      return { raw: "approved", display: "In Process", badgeClass: "in-process", step: 2 };
    }
    if (s === "rejected") {
      return { raw: "rejected", display: "Rejected", badgeClass: "rejected", step: 3 };
    }
    if (s === "completed") {
      return { raw: "completed", display: "Completed", badgeClass: "completed", step: 4 };
    }
    if (s === "cancelled") {
      return { raw: "cancelled", display: "Cancelled", badgeClass: "cancelled", step: 0 };
    }
    return { raw: s, display: rawStatus || "Pending", badgeClass: "pending", step: 1 };
  }

  /* --------------------------------------------------
     2. Four-Step Status Tracker Generator
  -------------------------------------------------- */
  function renderStatusTracker(statusInfo, remarks, processedDate, requestDate) {
    const isCancelled = statusInfo.raw === "cancelled";
    const isPending = statusInfo.step === 1 && !isCancelled;
    const isInProcess = statusInfo.step === 2;
    const isRejected = statusInfo.step === 3 && statusInfo.raw === "rejected";
    const isCompleted = statusInfo.step === 4;

    const checkmarkSvg = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <polyline points="20 6 9 17 4 12"></polyline>
      </svg>`;

    const crossSvg = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#ef4444" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>`;

    const grayCrossSvg = `
      <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#6b7280" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
        <line x1="18" y1="6" x2="6" y2="18"></line>
        <line x1="6" y1="6" x2="18" y2="18"></line>
      </svg>`;

    if (isCancelled) {
      const cancelledDateText = processedDate ? formatDate(processedDate) : (requestDate ? formatDate(requestDate) : "Recently");
      return `
        <div class="tracker-card">
          <div class="tracker-card-header">
            <h3>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
              </svg>
              Request Status Tracker
            </h3>
            <span class="status ${statusInfo.badgeClass} current-status-tag">${escapeHTML(statusInfo.display)}</span>
          </div>

          <div class="tracker-steps">
            <div class="tracker-step cancelled" aria-current="step">
              <div class="step-indicator">${grayCrossSvg}</div>
              <div class="step-label-group">
                <span class="step-title">Cancelled</span>
              </div>
            </div>

            <div class="tracker-connector"></div>

            <div class="tracker-step upcoming">
              <div class="step-indicator"></div>
              <div class="step-label-group">
                <span class="step-title">Approved / Rejected</span>
              </div>
            </div>

            <div class="tracker-connector"></div>

            <div class="tracker-step upcoming">
              <div class="step-indicator"></div>
              <div class="step-label-group">
                <span class="step-title">In Process</span>
              </div>
            </div>

            <div class="tracker-connector"></div>

            <div class="tracker-step upcoming">
              <div class="step-indicator"></div>
              <div class="step-label-group">
                <span class="step-title">Completed</span>
              </div>
            </div>
          </div>

          <div class="tracker-cancelled-banner">
            <div class="tracker-cancelled-icon">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
                <circle cx="12" cy="12" r="10"></circle>
                <line x1="15" y1="9" x2="9" y2="15"></line>
                <line x1="9" y1="9" x2="15" y2="15"></line>
              </svg>
            </div>
            <div class="tracker-cancelled-body">
              <strong>Request Cancelled</strong>
              <p>You cancelled this request on ${escapeHTML(cancelledDateText)}.</p>
            </div>
          </div>
        </div>
      `;
    }

    // Step 1: Pending
    let step1Class = "tracker-step";
    let step1Icon = "";
    let step1Aria = "";
    if (isPending) {
      step1Class += " active";
      step1Aria = ' aria-current="step"';
    } else {
      step1Class += " completed";
      step1Icon = checkmarkSvg;
    }

    // Connector 1 (Step 1 to Step 2)
    let conn1Class = "tracker-connector";
    if (isInProcess || isCompleted) {
      conn1Class += " completed";
    }

    // Step 2: Approved / Rejected
    let step2Class = "tracker-step";
    let step2Icon = "";
    let step2Title = "Approved / Rejected";
    let step2Aria = "";
    if (isRejected) {
      step2Class += " rejected";
      step2Aria = ' aria-current="step"';
      step2Icon = crossSvg;
      step2Title = "Rejected";
    } else if (isInProcess || isCompleted) {
      step2Class += " completed";
      step2Icon = checkmarkSvg;
      step2Title = "Approved";
    } else {
      step2Class += " upcoming";
    }

    // Connector 2 (Step 2 to Step 3)
    let conn2Class = "tracker-connector";
    if (isCompleted) {
      conn2Class += " completed";
    }

    // Step 3: In Process
    let step3Class = "tracker-step";
    let step3Icon = "";
    let step3Title = "In Process";
    let step3Aria = "";
    if (isInProcess) {
      step3Class += " active";
      step3Aria = ' aria-current="step"';
    } else if (isCompleted) {
      step3Class += " completed";
      step3Icon = checkmarkSvg;
    } else {
      step3Class += " upcoming";
    }

    // Connector 3 (Step 3 to Step 4)
    let conn3Class = "tracker-connector";
    if (isCompleted) {
      conn3Class += " completed";
    }

    // Step 4: Completed
    let step4Class = "tracker-step";
    let step4Icon = "";
    let step4Title = "Completed";
    let step4Aria = "";
    if (isCompleted) {
      step4Class += " completed";
      step4Aria = ' aria-current="step"';
      step4Icon = checkmarkSvg;
    } else {
      step4Class += " upcoming";
    }

    // Rejection banner when rejected
    let rejectionBannerHtml = "";
    if (isRejected) {
      const reasonText = (remarks && String(remarks).trim())
        ? escapeHTML(String(remarks).trim())
        : "No rejection reason provided.";
      rejectionBannerHtml = `
        <div class="tracker-rejection-banner">
          <div class="tracker-rejection-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <circle cx="12" cy="12" r="10"></circle>
              <line x1="12" y1="8" x2="12" y2="12"></line>
              <line x1="12" y1="16" x2="12.01" y2="16"></line>
            </svg>
          </div>
          <div class="tracker-rejection-body">
            <strong>Reason for Rejection &amp; Remarks</strong>
            <p>${reasonText}</p>
          </div>
        </div>
      `;
    }

    return `
      <div class="tracker-card">
        <div class="tracker-card-header">
          <h3>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="22 12 18 12 15 21 9 3 6 12 2 12"></polyline>
            </svg>
            Request Status Tracker
          </h3>
          <span class="status ${statusInfo.badgeClass} current-status-tag">${escapeHTML(statusInfo.display)}</span>
        </div>

        <div class="tracker-steps">
          <div class="${step1Class}"${step1Aria}>
            <div class="step-indicator">${step1Icon}</div>
            <div class="step-label-group">
              <span class="step-title">Pending</span>
            </div>
          </div>

          <div class="${conn1Class}"></div>

          <div class="${step2Class}"${step2Aria}>
            <div class="step-indicator">${step2Icon}</div>
            <div class="step-label-group">
              <span class="step-title">${step2Title}</span>
            </div>
          </div>

          <div class="${conn2Class}"></div>

          <div class="${step3Class}"${step3Aria}>
            <div class="step-indicator">${step3Icon}</div>
            <div class="step-label-group">
              <span class="step-title">${step3Title}</span>
            </div>
          </div>

          <div class="${conn3Class}"></div>

          <div class="${step4Class}"${step4Aria}>
            <div class="step-indicator">${step4Icon}</div>
            <div class="step-label-group">
              <span class="step-title">${step4Title}</span>
            </div>
          </div>
        </div>

        ${rejectionBannerHtml}
      </div>
    `;
  }

  /* --------------------------------------------------
     3. Render Modal Content
  -------------------------------------------------- */
  function renderModalContent(req) {
    const statusInfo = mapStatus(req.status);
    const remarks = req.remarks || req.admin_remarks || "";
    const isCancelled = statusInfo.raw === "cancelled";
    const isPending = statusInfo.raw === "pending";

    const formattedRequestDate = formatDate(req.request_date || req.created_at);
    const formattedProcessedDate = req.processed_date ? formatDate(req.processed_date) : null;

    const trackerHtml = renderStatusTracker(statusInfo, remarks, req.processed_date, req.request_date || req.created_at);

    let adminRemarksHtml = "";
    if (statusInfo.raw !== "rejected" && !isCancelled && remarks && String(remarks).trim() !== "") {
      adminRemarksHtml = `
        <div class="doc-info-section">
          <h4>Administrator Remarks / Instructions</h4>
          <div class="doc-desc-box">${escapeHTML(String(remarks).trim())}</div>
        </div>
      `;
    }

    let additionalDetailsHtml = "";
    if (req.description && String(req.description).trim() !== "") {
      additionalDetailsHtml = `
        <div class="doc-info-section">
          <h4>Additional Details</h4>
          <div class="doc-desc-box">${escapeHTML(String(req.description).trim())}</div>
        </div>
      `;
    }

    let processedDateLabel = "Processed Date";
    let processedDateHtml = "";

    if (isCancelled) {
      processedDateLabel = "Cancelled on";
      processedDateHtml = formattedProcessedDate
        ? `<strong>${escapeHTML(formattedProcessedDate)}</strong>`
        : `<strong>${escapeHTML(formattedRequestDate)}</strong>`;
    } else if (formattedProcessedDate) {
      processedDateHtml = `<strong>${escapeHTML(formattedProcessedDate)}</strong>`;
    } else {
      processedDateHtml = `<strong class="text-under-review">Under Review</strong>`;
    }

    let cancelActionFooter = "";
    if (isPending) {
      const docNameAttr = escapeHTML(req.document_name || req.document_type || "Document");
      cancelActionFooter = `
        <div class="modal-actions-footer">
          <button type="button" class="btn-cancel-request" id="btnCancelRequest" data-request-id="${escapeHTML(String(req.request_id || req.id))}" data-document="${docNameAttr}">
            Cancel Request
          </button>
        </div>
      `;
    }

    return `
      ${trackerHtml}

      <div class="doc-info-section">
        <h4>Document Information</h4>
        <div class="info-row">
          <div class="info-item">
            <span>Request ID</span>
            <strong>#${escapeHTML(String(req.request_id || req.id || "N/A"))}</strong>
          </div>
          <div class="info-item">
            <span>Document Type</span>
            <strong>${escapeHTML(req.document_name || req.document_type || "N/A")}</strong>
          </div>
          <div class="info-item">
            <span>Purpose of Request</span>
            <strong>${escapeHTML(req.purpose || "N/A")}</strong>
          </div>
        </div>

        <div class="info-row info-row-spaced">
          <div class="info-item">
            <span>Date Requested</span>
            <strong>${escapeHTML(formattedRequestDate)}</strong>
          </div>
          <div class="info-item">
            <span>${escapeHTML(processedDateLabel)}</span>
            ${processedDateHtml}
          </div>
          <div class="info-item">
            <span>Processed By</span>
            <strong id="processedByValue"></strong>
          </div>
        </div>
      </div>

      ${additionalDetailsHtml}

      ${adminRemarksHtml}

      <div id="documentPreviewMount" hidden></div>

      ${cancelActionFooter}
    `;
  }

  /**
   * Fill the "Processed By" value inside an already-rendered modal body.
   * Uses textContent so a name coming from the server is never parsed as HTML.
   * Shows "-" when the server did not send a name (pending / cancelled).
   */
  function fillProcessedBy(container, req) {
    const valueEl = container && container.querySelector("#processedByValue");
    if (!valueEl) return;

    const name = req && req.processed_by_name ? String(req.processed_by_name).trim() : "";
    valueEl.textContent = name || "-";
  }

  function mountDocumentPreview(request) {
    const mount = document.getElementById("documentPreviewMount");
    const requestId = Number(request && (request.request_id || request.id));
    if (!mount || !Number.isInteger(requestId) || requestId < 1) return;

    const viewer = window.DocumentPreviewViewer;
    if (!viewer || typeof viewer.mountPreview !== "function") return;

    viewer.mountPreview({
      mount,
      requestId,
      status: request.status,
      title: `${request.document_name || request.document_type || "Document"} Preview`,
      canPrint: false,
    });
  }

  /* --------------------------------------------------
     CONFIRM DIALOG & CANCEL REQUEST HANDLER
  -------------------------------------------------- */
  function getOrCreateCancelDialog() {
    let dialog = document.getElementById("cancelRequestDialog");
    if (!dialog) {
      dialog = document.createElement("dialog");
      dialog.id = "cancelRequestDialog";
      dialog.className = "message-dialog";
      dialog.innerHTML = `
        <h2 id="cancelDialogTitle">Cancel this request?</h2>
        <p id="cancelDialogMessage"></p>
        <form method="dialog">
          <button type="button" id="cancelDialogKeepBtn" class="secondary">Keep Request</button>
          <button type="button" id="cancelDialogConfirmBtn" class="danger">Yes, Cancel Request</button>
        </form>
      `;
      document.body.appendChild(dialog);
    }
    return dialog;
  }

  let pendingCancelRequestId = null;
  let pendingCancelDocName = "";

  function handleCancelButtonClick(btn) {
    const reqId = btn.dataset.requestId;
    const docName = btn.dataset.document || "this document";
    if (!reqId) return;

    pendingCancelRequestId = reqId;
    pendingCancelDocName = docName;

    const dialog = getOrCreateCancelDialog();
    const titleEl = dialog.querySelector("h2");
    const msgEl = dialog.querySelector("p");
    const keepBtn = dialog.querySelector("#cancelDialogKeepBtn");
    const confirmBtn = dialog.querySelector("#cancelDialogConfirmBtn");

    if (titleEl) titleEl.textContent = "Cancel this request?";
    if (msgEl) msgEl.textContent = `Your request for ${docName} will be cancelled. You can submit a new request later.`;

    if (keepBtn) {
      keepBtn.disabled = false;
      keepBtn.onclick = () => dialog.close();
    }

    if (confirmBtn) {
      confirmBtn.disabled = false;
      confirmBtn.textContent = "Yes, Cancel Request";
      confirmBtn.onclick = async () => {
        confirmBtn.disabled = true;
        if (keepBtn) keepBtn.disabled = true;
        confirmBtn.textContent = "Cancelling...";

        try {
          const fd = new FormData();
          fd.append("action", "cancel");
          fd.append("request_id", pendingCancelRequestId);

          const res = await fetch("../../backend/user/document-request.php", {
            method: "POST",
            body: fd
          });

          const data = await res.json();

          if (res.status === 409) {
            dialog.close();
            await AppDialog.alert({
              title: "Request cannot be cancelled",
              message: data.message || "This request can no longer be cancelled because it is already being processed.",
              type: "warning",
            });
            if (pendingCancelRequestId) openModal(pendingCancelRequestId);
            if (typeof fetchAndRenderCardStatuses === "function") fetchAndRenderCardStatuses();
            if (typeof loadRequestsFromBackend === "function") loadRequestsFromBackend();
            return;
          }

          if (!res.ok || !data.success) {
            dialog.close();
            await AppDialog.alert({
              title: "Cancellation failed",
              message: data.message || "Unable to cancel request. Please try again.",
              type: "error",
            });
            return;
          }

          dialog.close();

          // On success: show cancelled request in modal
          if (data.request && modalBody) {
            modalBody.innerHTML = renderModalContent(data.request);
            fillProcessedBy(modalBody, data.request);
            mountDocumentPreview(data.request);
          }

          // Refresh cards and table
          if (typeof fetchAndRenderCardStatuses === "function") {
            fetchAndRenderCardStatuses();
          }
          if (typeof loadRequestsFromBackend === "function") {
            loadRequestsFromBackend();
          }
        } catch (err) {
          console.error("Cancel Request Error:", err);
          dialog.close();
          await AppDialog.alert({
            title: "Network error",
            message: "A network error occurred while cancelling the request.",
            type: "error",
          });
        }
      };
    }

    dialog.showModal();
  }

  if (modalBody) {
    modalBody.addEventListener("click", (e) => {
      const cancelBtn = e.target.closest(".btn-cancel-request");
      if (cancelBtn) {
        e.preventDefault();
        handleCancelButtonClick(cancelBtn);
      }
    });
  }

  /* --------------------------------------------------
     4. Modal Open & Close Handlers
  -------------------------------------------------- */
  async function openModal(requestId) {
    if (!modal || !modalBody) return;

    modal.classList.add("show");
    document.body.classList.add("modal-open");

    // Loading State
    modalBody.innerHTML = `
      <div class="modal-loading-state">
        <div class="modal-spinner"></div>
        <p>Loading document request details...</p>
      </div>
    `;

    try {
      const res = await fetch(`../../backend/user/document-request.php?request_id=${encodeURIComponent(requestId)}`);
      const data = await res.json();

      if (res.ok && data.success && data.request) {
        modalBody.innerHTML = renderModalContent(data.request);
        fillProcessedBy(modalBody, data.request);
        mountDocumentPreview(data.request);
        return;
      }

      modalBody.innerHTML = `
        <div class="modal-error-state">
          <p>${escapeHTML(data.message || "Failed to retrieve request details.")}</p>
        </div>
      `;
    } catch (err) {
      modalBody.innerHTML = `
        <div class="modal-error-state">
          <p>Unable to connect to the server. Please try again later.</p>
        </div>
      `;
    }
  }

  function closeModal() {
    if (!modal) return;
    modal.classList.remove("show");
    document.body.classList.remove("modal-open");
  }

  if (modal) {
    if (closeBtn) closeBtn.addEventListener("click", closeModal);
    if (footerCloseBtn) footerCloseBtn.addEventListener("click", closeModal);

    modal.addEventListener("click", (e) => {
      if (e.target === modal) closeModal();
    });

    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && modal.classList.contains("show")) {
        closeModal();
      }
    });
  }

  /* --------------------------------------------------
     5. Document Request Page: Badges, Dialog & Handlers
  -------------------------------------------------- */
  function findActiveRequestForDocument(docName) {
    if (!docName || !Array.isArray(cachedResidentRequests)) return null;
    return cachedResidentRequests.find((req) => {
      const isDocMatch = areSameDocument(docName, req.document_type || req.document_name);
      const s = String(req.status || "").trim().toLowerCase();
      const isActive = (s === "pending" || s === "approved" || s === "processing" || s === "in process" || s === "in-process");
      return isDocMatch && isActive;
    }) || null;
  }

  async function showActiveRequestDialog(message, docNameOrId) {
    if (!activeRequestDialog) {
      await AppDialog.alert({
        title: "Request already active",
        message,
        type: "warning",
      });
      return;
    }

    if (activeRequestMessage) {
      activeRequestMessage.textContent = message;
    }

    if (typeof docNameOrId === "number" || /^\d+$/.test(String(docNameOrId || ""))) {
      currentActiveRequestIdForDialog = Number(docNameOrId);
    } else if (typeof docNameOrId === "string" && docNameOrId) {
      const activeReq = findActiveRequestForDocument(docNameOrId);
      currentActiveRequestIdForDialog = activeReq ? (activeReq.request_id || activeReq.id) : null;
    } else {
      currentActiveRequestIdForDialog = null;
    }

    activeRequestDialog.showModal();
  }

  window.showActiveRequestDialog = showActiveRequestDialog;

  if (activeRequestDialog) {
    if (activeRequestCloseBtn) {
      activeRequestCloseBtn.addEventListener("click", () => {
        activeRequestDialog.close();
      });
    }

    if (activeRequestViewBtn) {
      activeRequestViewBtn.addEventListener("click", () => {
        activeRequestDialog.close();
        if (currentActiveRequestIdForDialog) {
          openModal(currentActiveRequestIdForDialog);
        } else {
          window.location.href = "my-request.html";
        }
      });
    }

    activeRequestDialog.addEventListener("click", (e) => {
      const rect = activeRequestDialog.getBoundingClientRect();
      const isInDialog = (
        rect.top <= e.clientY &&
        e.clientY <= rect.top + rect.height &&
        rect.left <= e.clientX &&
        e.clientX <= rect.left + rect.width
      );
      if (!isInDialog) {
        activeRequestDialog.close();
      }
    });
  }

  async function fetchAndRenderCardStatuses() {
    if (!documentGrid) return;

    try {
      const res = await fetch("../../backend/user/document-request.php");
      if (!res.ok) return;
      const data = await res.json();
      if (!data.success || !Array.isArray(data.requests)) return;

      cachedResidentRequests = data.requests;

      const cards = documentGrid.querySelectorAll(".document-card");
      cards.forEach((card) => {
        const docName = (card.dataset.document || card.querySelector("h3")?.textContent || "").trim();
        if (!docName) return;

        const activeReq = findActiveRequestForDocument(docName);
        let badge = card.querySelector(".card-status-badge");
        if (!badge) {
          badge = document.createElement("div");
          badge.className = "card-status-badge is-hidden";
          const buttonsContainer = card.querySelector(".document-buttons");
          if (buttonsContainer) {
            card.insertBefore(badge, buttonsContainer);
          } else {
            card.appendChild(badge);
          }
        }

        if (activeReq) {
          card.dataset.activeRequestId = String(activeReq.request_id || activeReq.id);
          card.dataset.activeStatus = activeReq.status;

          const s = String(activeReq.status || "").trim().toLowerCase();
          if (s === "approved" || s === "processing" || s === "in process" || s === "in-process") {
            badge.className = "card-status-badge in-process";
            badge.textContent = "In Process";
          } else {
            badge.className = "card-status-badge pending";
            badge.textContent = "Pending request";
          }
          badge.classList.remove("is-hidden");
        } else {
          delete card.dataset.activeRequestId;
          delete card.dataset.activeStatus;
          badge.className = "card-status-badge is-hidden";
          badge.textContent = "";
        }
      });
    } catch (err) {
      console.error("Error fetching resident requests for cards:", err);
    }
  }

  window.refreshCardStatuses = fetchAndRenderCardStatuses;

  // Intercept openRequestModal to block if an active request exists
  const originalOpenRequestModal = window.openRequestModal;
  window.openRequestModal = function(documentName) {
    const activeReq = findActiveRequestForDocument(documentName);
    if (activeReq) {
      const s = String(activeReq.status || "").trim().toLowerCase();
      const statusLabel = (s === "approved" || s === "processing" || s === "in process" || s === "in-process")
        ? "In Process"
        : "Pending";
      const msg = `You already have a ${statusLabel} request for ${documentName}. You can request it again once it is Completed or Rejected.`;
      showActiveRequestDialog(msg, activeReq.request_id || activeReq.id);
      return;
    }

    if (typeof originalOpenRequestModal === "function") {
      originalOpenRequestModal(documentName);
    } else {
      const requestForm = document.getElementById("requestForm");
      const documentNameInput = document.getElementById("documentName");
      const requestModal = document.getElementById("requestModal");
      if (requestForm) requestForm.reset();
      if (documentNameInput) documentNameInput.value = documentName;
      if (requestModal) requestModal.classList.add("show");
    }
  };

  if (documentGrid) {
    fetchAndRenderCardStatuses();

    documentGrid.addEventListener("click", async (event) => {
      // 1. "View My Request" button
      const viewBtn = event.target.closest(".view-button");
      if (viewBtn) {
        event.preventDefault();
        event.stopPropagation();

        const card = viewBtn.closest(".document-card");
        let docName = (viewBtn.dataset.document || (card ? card.querySelector("h3")?.textContent : "") || "").trim();
        if (!docName) return;

        const origText = viewBtn.textContent;
        viewBtn.disabled = true;
        viewBtn.textContent = "Checking...";

        try {
          const res = await fetch(`../../backend/user/document-request.php?document_type=${encodeURIComponent(docName)}`);
          const data = await res.json();

          if (res.ok && data.success && data.request) {
            if (modal && modalBody) {
              modalBody.innerHTML = renderModalContent(data.request);
              fillProcessedBy(modalBody, data.request);
              mountDocumentPreview(data.request);
              modal.classList.add("show");
              document.body.classList.add("modal-open");
            }
          } else {
            // Resident has no request for this document -> show dialog
            if (noRequestDialog && noRequestMessage) {
              const dialogTitle = noRequestDialog.querySelector("h2");
              if (dialogTitle) dialogTitle.textContent = "No Request Found";
              noRequestMessage.textContent = `You don't have any request for ${docName} yet.`;
              noRequestDialog.showModal();
            } else {
              await AppDialog.alert({
                title: "No request found",
                message: `You don't have any request for ${docName} yet.`,
                type: "info",
              });
            }
          }
        } catch (err) {
          console.error("View Request Error:", err);
          if (noRequestDialog && noRequestMessage) {
            const dialogTitle = noRequestDialog.querySelector("h2");
            if (dialogTitle) dialogTitle.textContent = "Error";
            noRequestMessage.textContent = "Unable to load your request. Please try again.";
            noRequestDialog.showModal();
          } else {
            await AppDialog.alert({
              title: "Unable to load request",
              message: "Unable to load your request. Please try again.",
              type: "error",
            });
          }
        } finally {
          viewBtn.disabled = false;
          viewBtn.textContent = origText;
        }
        return;
      }

      // 2. "Request" button
      const reqBtn = event.target.closest(".request-doc-btn") || event.target.closest("button:not(.view-button)");
      if (reqBtn && reqBtn.closest(".document-card")) {
        event.preventDefault();
        event.stopPropagation();

        const card = reqBtn.closest(".document-card");
        const docName = (reqBtn.dataset.document || card?.dataset.document || card?.querySelector("h3")?.textContent || "").trim();
        if (!docName) return;

        const activeReq = findActiveRequestForDocument(docName);
        if (activeReq) {
          const s = String(activeReq.status || "").trim().toLowerCase();
          const statusLabel = (s === "approved" || s === "processing" || s === "in process" || s === "in-process")
            ? "In Process"
            : "Pending";
          const msg = `You already have a ${statusLabel} request for ${docName}. You can request it again once it is Completed or Rejected.`;
          showActiveRequestDialog(msg, activeReq.request_id || activeReq.id);
          return;
        }

        // When the latest request is Completed or Rejected, or there is none, open form as before
        if (typeof window.openRequestModal === "function") {
          window.openRequestModal(docName);
        }
      }
    });

    if (noRequestDialog) {
      if (noRequestOkBtn) {
        noRequestOkBtn.addEventListener("click", () => {
          noRequestDialog.close();
        });
      }

      noRequestDialog.addEventListener("click", (e) => {
        const rect = noRequestDialog.getBoundingClientRect();
        const isInDialog = (
          rect.top <= e.clientY &&
          e.clientY <= rect.top + rect.height &&
          rect.left <= e.clientX &&
          e.clientX <= rect.left + rect.width
        );
        if (!isInDialog) {
          noRequestDialog.close();
        }
      });
    }
  }

  /* --------------------------------------------------
     6. My Requests Page: Search, Table & Event Delegation
  -------------------------------------------------- */
  const searchInput = document.getElementById("myRequestSearch");
  let loadedRequests = [];

  function renderTableRows(requests) {
    if (!tableBody || !myRequestTable || !tableStateContainer) return;

    if (loadedRequests.length === 0) {
      // User has no requests at all in database
      myRequestTable.classList.add("is-hidden");
      tableStateContainer.classList.remove("is-hidden", "error");
      tableStateContainer.innerHTML = `
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="2">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"></path>
          <polyline points="14 2 14 8 20 8"></polyline>
          <line x1="16" y1="13" x2="8" y2="13"></line>
          <line x1="16" y1="17" x2="8" y2="17"></line>
          <polyline points="10 9 9 9 8 9"></polyline>
        </svg>
        <h3>No Document Requests Found</h3>
        <p>You have not submitted any document requests yet.</p>
        <a href="document-request.html" class="btn-primary-action">Request Documents</a>
      `;
      return;
    }

    if (requests.length === 0) {
      // Search produced 0 matches
      myRequestTable.classList.add("is-hidden");
      tableStateContainer.classList.remove("is-hidden", "error");
      tableStateContainer.innerHTML = `
        <svg width="44" height="44" viewBox="0 0 24 24" fill="none" stroke="#9ca3af" stroke-width="2">
          <circle cx="11" cy="11" r="8"></circle>
          <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
        </svg>
        <h3>No Requests Found</h3>
        <p>No requests matched your search.</p>
      `;
      return;
    }

    // Populate table with matching requests
    tableBody.innerHTML = "";
    requests.forEach((req) => {
      requestCache.set(Number(req.request_id), req);
      const statusInfo = mapStatus(req.status);
      const dateStr = formatDateShort(req.request_date || req.created_at);

      const tr = document.createElement("tr");
      tr.dataset.id = req.request_id;

      const tdId = document.createElement("td");
      tdId.textContent = `#${req.request_id}`;

      const tdDoc = document.createElement("td");
      tdDoc.textContent = req.document_name || req.document_type || "N/A";

      const tdPurpose = document.createElement("td");
      tdPurpose.textContent = req.purpose || "N/A";

      const tdDate = document.createElement("td");
      tdDate.textContent = dateStr;

      const tdStatus = document.createElement("td");
      const statusSpan = document.createElement("span");
      statusSpan.className = `status ${statusInfo.badgeClass}`;
      statusSpan.textContent = statusInfo.display;
      tdStatus.appendChild(statusSpan);

      const tdAction = document.createElement("td");
      const viewBtn = document.createElement("button");
      viewBtn.type = "button";
      viewBtn.className = "view-request";
      viewBtn.dataset.requestId = String(req.request_id);
      viewBtn.textContent = "View";
      tdAction.appendChild(viewBtn);

      tr.appendChild(tdId);
      tr.appendChild(tdDoc);
      tr.appendChild(tdPurpose);
      tr.appendChild(tdDate);
      tr.appendChild(tdStatus);
      tr.appendChild(tdAction);

      tableBody.appendChild(tr);
    });

    tableStateContainer.classList.add("is-hidden");
    myRequestTable.classList.remove("is-hidden");
  }

  function filterRequests() {
    const query = (searchInput?.value || "").trim().toLowerCase();

    if (!query) {
      renderTableRows(loadedRequests);
      return;
    }

    const words = query.split(/\s+/).filter(Boolean);

    const filtered = loadedRequests.filter((req) => {
      const statusInfo = mapStatus(req.status);
      const shortDate = formatDateShort(req.request_date || req.created_at).toLowerCase();
      const longDate = formatDate(req.request_date || req.created_at).toLowerCase();
      const rawDate = String(req.request_date || req.created_at || "").toLowerCase();

      const idStr = String(req.request_id || "").toLowerCase();
      const hashIdStr = `#${idStr}`;
      const docStr = String(req.document_name || req.document_type || "").toLowerCase();
      const purposeStr = String(req.purpose || "").toLowerCase();
      const statusDisplay = statusInfo.display.toLowerCase();
      const rawStatus = String(req.status || "").toLowerCase();

      // Split text into words, and each word must match at least one column
      return words.every((word) => {
        const cleanWord = word.startsWith("#") ? word.slice(1) : word;
        return (
          idStr.includes(word) ||
          (cleanWord && idStr.includes(cleanWord)) ||
          hashIdStr.includes(word) ||
          docStr.includes(word) ||
          purposeStr.includes(word) ||
          statusDisplay.includes(word) ||
          rawStatus.includes(word) ||
          shortDate.includes(word) ||
          longDate.includes(word) ||
          rawDate.includes(word)
        );
      });
    });

    renderTableRows(filtered);
  }

  if (searchInput) {
    searchInput.addEventListener("input", filterRequests);
    searchInput.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        searchInput.value = "";
        filterRequests();
      }
    });
  }

  if (tableContainer) {
    tableContainer.addEventListener("click", (event) => {
      const btn = event.target.closest(".view-request");
      if (!btn) return;

      event.preventDefault();
      const reqId = btn.dataset.requestId;
      if (reqId) {
        openModal(reqId);
      }
    });

    // Check URL parameters for status filter (e.g. ?status=pending from Dashboard cards)
    if (searchInput) {
      const urlParams = new URLSearchParams(window.location.search);
      const statusParam = (urlParams.get("status") || "").trim().toLowerCase();
      if (statusParam) {
        if (statusParam === "approved" || statusParam === "in process" || statusParam === "in-process") {
          searchInput.value = "In Process";
        } else if (statusParam === "pending") {
          searchInput.value = "Pending";
        } else if (statusParam === "completed") {
          searchInput.value = "Completed";
        } else if (statusParam === "rejected") {
          searchInput.value = "Rejected";
        } else if (statusParam === "cancelled") {
          searchInput.value = "Cancelled";
        } else {
          searchInput.value = statusParam;
        }
      }
    }

    loadRequestsFromBackend();
  }

  /* --------------------------------------------------
     7. Load Actual Requests from Database
  -------------------------------------------------- */
  async function loadRequestsFromBackend() {
    if (!tableStateContainer || !myRequestTable || !tableBody) return;

    // Show loading state
    myRequestTable.classList.add("is-hidden");
    tableStateContainer.classList.remove("is-hidden", "error");
    tableStateContainer.innerHTML = `
      <div class="modal-spinner"></div>
      <p>Loading your document requests...</p>
    `;

    try {
      const res = await fetch("../../backend/user/document-request.php");
      const data = await res.json();

      if (!res.ok || !data.success) {
        tableStateContainer.classList.add("error");
        tableStateContainer.innerHTML = `
          <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="icon-error-cross">
            <circle cx="12" cy="12" r="10"></circle>
            <line x1="12" y1="8" x2="12" y2="12"></line>
            <line x1="12" y1="16" x2="12.01" y2="16"></line>
          </svg>
          <p>${escapeHTML(data.message || "Unable to load document requests.")}</p>
          <button type="button" class="btn-retry" id="retryFetchRequests">Retry</button>
        `;
        const retryBtn = document.getElementById("retryFetchRequests");
        if (retryBtn) retryBtn.addEventListener("click", loadRequestsFromBackend);
        return;
      }

      loadedRequests = Array.isArray(data.requests) ? data.requests : [];
      filterRequests();
    } catch (err) {
      tableStateContainer.classList.add("error");
      tableStateContainer.innerHTML = `
        <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" class="icon-error-cross">
          <circle cx="12" cy="12" r="10"></circle>
          <line x1="12" y1="8" x2="12" y2="12"></line>
          <line x1="12" y1="16" x2="12.01" y2="16"></line>
        </svg>
        <p>Unable to connect to the server. Please try again later.</p>
        <button type="button" class="btn-retry" id="retryFetchRequests">Retry</button>
      `;
      const retryBtn = document.getElementById("retryFetchRequests");
      if (retryBtn) retryBtn.addEventListener("click", loadRequestsFromBackend);
    }
  }

  function formatDate(dateVal) {
    if (!dateVal) return "N/A";
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return String(dateVal);
      return d.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit"
      });
    } catch (e) {
      return String(dateVal);
    }
  }

  function formatDateShort(dateVal) {
    if (!dateVal) return "Recent";
    try {
      const d = new Date(dateVal);
      if (isNaN(d.getTime())) return String(dateVal);
      return d.toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric"
      });
    } catch (e) {
      return String(dateVal);
    }
  }
})();

// Helper to escape HTML characters
function escapeHTML(str) {
  return String(str || "").replace(/[&<>'"]/g, (tag) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "'": "&#39;", '"': "&quot;"
  }[tag] || tag));
}
