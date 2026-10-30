<?php

/**
 * Returns a human-readable length of residency from a YYYY-MM-DD date.
 */
function calculateLengthOfResidency(?string $residingSince, ?DateTimeInterface $today = null): string
{
    $value = trim((string)$residingSince);
    if ($value === "") {
        return "Not available";
    }

    $start = DateTimeImmutable::createFromFormat("!Y-m-d", $value);
    $errors = DateTimeImmutable::getLastErrors();
    if (!$start || ($errors !== false && ($errors["warning_count"] > 0 || $errors["error_count"] > 0))) {
        return "Not available";
    }

    $end = $today instanceof DateTimeInterface
        ? DateTimeImmutable::createFromInterface($today)
        : new DateTimeImmutable("today");

    if ($start > $end) {
        return "Not available";
    }

    $difference = $start->diff($end);
    if ($difference->y >= 1) {
        $years = $difference->y . " " . ($difference->y === 1 ? "year" : "years");
        return $difference->m > 0
            ? $years . ", " . $difference->m . " " . ($difference->m === 1 ? "month" : "months")
            : $years;
    }

    if ($difference->m >= 1) {
        return $difference->m . " " . ($difference->m === 1 ? "month" : "months");
    }

    if ($difference->d >= 1) {
        return $difference->d . " " . ($difference->d === 1 ? "day" : "days");
    }

    return "Less than a day";
}
