(function () {
  "use strict";

  const genders = Object.freeze([
    { value: "Male", label: "Male" },
    { value: "Female", label: "Female" },
    { value: "Other", label: "Other" },
    { value: "Prefer not to say", label: "Prefer not to say" }
  ]);

  function populateGenderSelect(select) {
    const selectedValue = select.value;
    select.replaceChildren();

    const placeholder = document.createElement("option");
    placeholder.value = "";
    placeholder.disabled = true;
    placeholder.selected = true;
    placeholder.hidden = true;
    placeholder.textContent = "Select gender";
    select.appendChild(placeholder);

    genders.forEach((gender) => {
      select.appendChild(new Option(gender.label, gender.value, false, gender.value === selectedValue));
    });
  }

  window.BimsResidentFormOptions = Object.freeze({ genders, populateGenderSelect });

  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll("select[data-gender-options]").forEach(populateGenderSelect);
  });
})();
