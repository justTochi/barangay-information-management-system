<?php

/**
 * Database Connection Configuration
 * Barangay Bonifacio Information Management System (BIMS)
 */

try {
    date_default_timezone_set("Asia/Manila");

    $pdo = new PDO(
        "mysql:host=localhost;dbname=bimsdb;charset=utf8mb4",
        "root",
        ""
    );

    $pdo->setAttribute(
        PDO::ATTR_ERRMODE,
        PDO::ERRMODE_EXCEPTION
    );
    $pdo->setAttribute(
        PDO::ATTR_DEFAULT_FETCH_MODE,
        PDO::FETCH_ASSOC
    );
    $pdo->exec("SET time_zone = '+08:00'");
} catch (PDOException $e) {
    http_response_code(500);
    echo json_encode([
        "success" => false,
        "message" => "Database connection error."
    ]);
    exit;
}
