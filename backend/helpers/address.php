<?php

function buildResidentAddress(array $parts): string
{
    $legacyAddressSegment = trim((string)($parts["_legacy_address_segment"] ?? ""));
    $addressParts = [
        trim((string)($parts["house_number"] ?? "")),
        $legacyAddressSegment,
        ($purok = trim((string)($parts["purok"] ?? ""))) !== "" ? "Purok " . $purok : "",
        trim((string)($parts["barangay"] ?? "")),
        trim((string)($parts["city_municipality"] ?? "")),
        trim((string)($parts["province"] ?? "")),
        trim((string)($parts["region"] ?? "")),
        trim((string)($parts["zip_code"] ?? "")),
        trim((string)($parts["country"] ?? ""))
    ];

    return implode(", ", array_filter($addressParts, static fn($part) => $part !== ""));
}

function validateResidentAddressParts(array $parts, bool $requireRegion = true): ?string
{
    $labels = [
        "country" => "Country",
        "region" => "Region",
        "province" => "Province / district",
        "city_municipality" => "City / municipality",
        "barangay" => "Barangay",
        "zip_code" => "ZIP code",
        "purok" => "Purok",
        "house_number" => "House number"
    ];
    $limits = [
        "country" => 100,
        "region" => 100,
        "province" => 100,
        "city_municipality" => 100,
        "barangay" => 100,
        "zip_code" => 4,
        "purok" => 100,
        "house_number" => 100
    ];

    foreach ($labels as $field => $label) {
        $value = trim((string)($parts[$field] ?? ""));
        if ($value === "" && ($field !== "region" || $requireRegion)) {
            return "Please provide {$label}.";
        }
        if (strlen($value) > $limits[$field]) {
            return "{$label} is too long.";
        }
        if (str_contains($value, ",")) {
            return "{$label} cannot contain a comma.";
        }
    }

    if (!preg_match('/^\d{4}$/', trim((string)($parts["zip_code"] ?? "")))) {
        return "Please provide a valid 4-digit ZIP code.";
    }

    if (strlen(buildResidentAddress($parts)) > 255) {
        return "The complete address is too long.";
    }

    return null;
}

function splitResidentAddress(string $address): ?array
{
    $parts = array_map("trim", explode(",", $address));
    if (in_array("", $parts, true)) {
        return null;
    }

    $purokIndexes = [];
    foreach ($parts as $index => $part) {
        if (preg_match('/^Purok\s+(.+)$/i', $part)) {
            $purokIndexes[] = $index;
        }
    }

    if (count($purokIndexes) !== 1) {
        return null;
    }

    $purokIndex = $purokIndexes[0];
    $prefix = array_slice($parts, 0, $purokIndex);
    $suffix = array_slice($parts, $purokIndex + 1);
    if (count($prefix) < 1 || count($prefix) > 2 || !in_array(count($suffix), [5, 6], true)) {
        return null;
    }

    $purok = preg_replace('/^Purok\s+/i', "", $parts[$purokIndex]);
    $zipCode = $suffix[count($suffix) - 2] ?? "";
    $country = $suffix[count($suffix) - 1] ?? "";
    if ($purok === "" || !preg_match('/^\d{4}$/', $zipCode) || $country === "") {
        return null;
    }

    return [
        "house_number" => $prefix[0],
        "_legacy_address_segment" => $prefix[1] ?? "",
        "purok" => $purok,
        "barangay" => $suffix[0],
        "city_municipality" => $suffix[1],
        "province" => $suffix[2],
        "region" => count($suffix) === 6 ? $suffix[3] : "",
        "zip_code" => $zipCode,
        "country" => $country
    ];
}
