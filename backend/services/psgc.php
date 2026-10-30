<?php

/**
 * PSGC (Philippine Standard Geographic Code) Endpoint
 * Barangay Bonifacio Information Management System (BIMS)
 *
 * Provides complete Philippine geographic hierarchy:
 * Region -> Province / NCR District -> City / Municipality -> Barangay
 *
 * Uses verified local PSGC dataset with offline-first reliability.
 */

header("Content-Type: application/json; charset=UTF-8");
header("Cache-Control: public, max-age=3600"); // Allow caching for performance

$action = trim($_GET["action"] ?? "regions");
$selectedRegion = trim($_GET["region"] ?? $_GET["region_code"] ?? "");
$selectedProvince = trim($_GET["province"] ?? $_GET["province_code"] ?? "");
$selectedCity = trim($_GET["city"] ?? $_GET["city_code"] ?? "");

$dataDir = __DIR__ . "/../data/psgc";

function sendJson($data, $statusCode = 200) {
    http_response_code($statusCode);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}

try {
    if (!is_dir($dataDir)) {
        sendJson([
            "success" => false,
            "message" => "PSGC data directory not found. Please verify local dataset installation."
        ], 500);
    }

    // 1. REGIONS
    if ($action === "regions") {
        $filePath = "$dataDir/regions_indexed.json";
        if (!file_exists($filePath)) {
            sendJson([
                "success" => false,
                "message" => "Region dataset unavailable."
            ], 500);
        }

        $regions = json_decode(file_get_contents($filePath), true);
        if (!is_array($regions)) {
            sendJson([
                "success" => false,
                "message" => "Invalid region dataset format."
            ], 500);
        }

        sendJson([
            "success" => true,
            "regions" => $regions
        ]);
    }

    // 2. PROVINCES (Filtered by region if provided, or all provinces)
    if ($action === "provinces") {
        $filePath = "$dataDir/provinces_by_region.json";
        if (!file_exists($filePath)) {
            sendJson([
                "success" => false,
                "message" => "Province dataset unavailable."
            ], 500);
        }

        $provincesByRegion = json_decode(file_get_contents($filePath), true);
        if (!is_array($provincesByRegion)) {
            sendJson([
                "success" => false,
                "message" => "Invalid province dataset format."
            ], 500);
        }

        // If no region specified, return all provinces flattened and sorted
        if ($selectedRegion === "") {
            $allProvinces = [];
            $seenCodes = [];
            foreach ($provincesByRegion as $regProvs) {
                foreach ($regProvs as $prov) {
                    if (!isset($seenCodes[$prov["code"]])) {
                        $seenCodes[$prov["code"]] = true;
                        $allProvinces[] = $prov;
                    }
                }
            }
            usort($allProvinces, fn($a, $b) => strcasecmp($a["name"], $b["name"]));

            sendJson([
                "success" => true,
                "provinces" => $allProvinces
            ]);
        }

        // If region specified, resolve code or name
        $regionCode = $selectedRegion;
        if (!isset($provincesByRegion[$regionCode])) {
            // Check if region was passed by name
            $regionsFile = "$dataDir/regions_indexed.json";
            if (file_exists($regionsFile)) {
                $regionsList = json_decode(file_get_contents($regionsFile), true) ?: [];
                foreach ($regionsList as $r) {
                    if (strcasecmp($r["name"], $selectedRegion) === 0 || strcasecmp($r["code"], $selectedRegion) === 0) {
                        $regionCode = $r["code"];
                        break;
                    }
                }
            }
        }

        $provinces = $provincesByRegion[$regionCode] ?? [];

        sendJson([
            "success" => true,
            "region_code" => $regionCode,
            "provinces" => $provinces
        ]);
    }

    // 3. CITIES / MUNICIPALITIES (Filtered by province)
    if ($action === "cities") {
        if ($selectedProvince === "") {
            sendJson([
                "success" => false,
                "message" => "Province parameter is required.",
                "cities" => []
            ], 400);
        }

        $filePath = "$dataDir/cities_by_province.json";
        if (!file_exists($filePath)) {
            sendJson([
                "success" => false,
                "message" => "City dataset unavailable."
            ], 500);
        }

        $citiesByProvince = json_decode(file_get_contents($filePath), true);
        if (!is_array($citiesByProvince)) {
            sendJson([
                "success" => false,
                "message" => "Invalid city dataset format."
            ], 500);
        }

        // Check if selectedProvince is a code directly
        $provinceCode = $selectedProvince;
        if (!isset($citiesByProvince[$provinceCode])) {
            // Search province by name in provinces_by_region
            $provFile = "$dataDir/provinces_by_region.json";
            if (file_exists($provFile)) {
                $provsByReg = json_decode(file_get_contents($provFile), true) ?: [];
                foreach ($provsByReg as $regCode => $provList) {
                    foreach ($provList as $p) {
                        if (strcasecmp($p["name"], $selectedProvince) === 0 || strcasecmp($p["code"], $selectedProvince) === 0) {
                            $provinceCode = $p["code"];
                            break 2;
                        }
                    }
                }
            }
        }

        $cities = $citiesByProvince[$provinceCode] ?? [];

        sendJson([
            "success" => true,
            "province_code" => $provinceCode,
            "province" => $selectedProvince,
            "cities" => $cities
        ]);
    }

    // 4. BARANGAYS (Filtered by city)
    if ($action === "barangays") {
        if ($selectedCity === "") {
            sendJson([
                "success" => false,
                "message" => "City parameter is required.",
                "barangays" => []
            ], 400);
        }

        $filePath = "$dataDir/barangays_by_city.json";
        if (!file_exists($filePath)) {
            sendJson([
                "success" => false,
                "message" => "Barangay dataset unavailable."
            ], 500);
        }

        $barangaysByCity = json_decode(file_get_contents($filePath), true);
        if (!is_array($barangaysByCity)) {
            sendJson([
                "success" => false,
                "message" => "Invalid barangay dataset format."
            ], 500);
        }

        // Check if selectedCity is a code directly
        $cityCode = $selectedCity;
        if (!isset($barangaysByCity[$cityCode])) {
            // Find city code by name
            $citiesFile = "$dataDir/cities.json";
            if (file_exists($citiesFile)) {
                $rawCities = json_decode(file_get_contents($citiesFile), true) ?: [];
                // If province also provided, filter by province too
                foreach ($rawCities as $c) {
                    if (strcasecmp($c["city_name"], $selectedCity) === 0) {
                        if ($selectedProvince !== "") {
                            if (strcasecmp($c["province_code"], $selectedProvince) === 0) {
                                $cityCode = $c["city_code"];
                                break;
                            }
                        } else {
                            $cityCode = $c["city_code"];
                            break;
                        }
                    }
                }
            }
        }

        $barangays = $barangaysByCity[$cityCode] ?? [];

        sendJson([
            "success" => true,
            "city_code" => $cityCode,
            "city" => $selectedCity,
            "barangays" => $barangays
        ]);
    }

    sendJson([
        "success" => false,
        "message" => "Invalid PSGC action. Supported actions: regions, provinces, cities, barangays."
    ], 400);

} catch (Throwable $e) {
    sendJson([
        "success" => false,
        "message" => "PSGC service error: " . $e->getMessage()
    ], 500);
}
