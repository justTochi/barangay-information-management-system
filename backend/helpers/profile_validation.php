<?php

function passwordValidationMessage(): string
{
    return "Password must be 8-20 characters and include an uppercase letter, lowercase letter, number, and special character.";
}

function validatePasswordRules(string $password): ?string
{
    if (!preg_match('/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[^A-Za-z\d]).{8,20}$/', $password)) {
        return passwordValidationMessage();
    }

    return null;
}

function residentGenderOptions(): array
{
    return ["Male", "Female", "Other", "Prefer not to say"];
}

function validateProfileField(string $field, $value): ?string
{
    $text = trim((string)$value);
    $limits = [
        "first_name" => 50,
        "middle_name" => 50,
        "last_name" => 50,
        "suffix" => 10,
        "birth_place" => 100,
        "gender" => 20,
        "civil_status" => 20,
        "address" => 255,
        "purok" => 100,
        "house_number" => 100
    ];

    if (array_key_exists($field, $limits)) {
        if ($text === "" && in_array($field, ["first_name", "last_name", "birth_place", "gender", "civil_status", "address", "purok", "house_number"], true)) {
            return "Please complete the {$field} field.";
        }
        if (strlen($text) > $limits[$field]) {
            return ucfirst(str_replace("_", " ", $field)) . " is too long.";
        }
        if (in_array($field, ["purok", "house_number"], true) && str_contains($text, ",")) {
            return ucfirst(str_replace("_", " ", $field)) . " cannot contain a comma.";
        }
    }

    if ($field === "email") {
        if ($text === "" || !filter_var($text, FILTER_VALIDATE_EMAIL) || strlen($text) > 100) {
            return "Please provide a valid email address.";
        }
    }

    if ($field === "phone_number" && !preg_match("/^09[0-9]{9}$/", $text)) {
        return "Please provide a valid 11-digit Philippine mobile number starting with 09.";
    }

    if ($field === "gender" && !in_array(strtolower($text), array_map("strtolower", residentGenderOptions()), true)) {
        return "Please select a valid gender.";
    }

    if ($field === "civil_status" && !in_array(strtolower($text), ["single", "married", "widowed", "separated"], true)) {
        return "Please select a valid civil status.";
    }

    if ($field === "birth_date") {
        $birthDate = DateTime::createFromFormat("Y-m-d", $text);
        $today = new DateTime();
        $minimum = new DateTime("1906-08-22");
        if (!$birthDate || $birthDate->format("Y-m-d") !== $text || $birthDate > $today || $birthDate < $minimum) {
            return "Please enter a valid date of birth.";
        }
    }

    if ($field === "password") {
        return validatePasswordRules((string)$value);
    }

    return null;
}
