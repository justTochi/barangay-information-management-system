<?php

header("Content-Type: application/json");

session_start();

require_once __DIR__ . "/../config/database.php";

/* =========================
   ONLY ACCEPT POST REQUESTS
========================= */

if ($_SERVER["REQUEST_METHOD"] !== "POST") {
    http_response_code(405);

    echo json_encode([
        "success" => false,
        "message" => "Invalid request method."
    ]);

    exit;
}


/* =========================
   GET FORM DATA
========================= */

$loginIdentifier = trim($_POST["email"] ?? $_POST["username"] ?? "");
$password = $_POST["password"] ?? "";


/* =========================
   BASIC VALIDATION
========================= */

if ($loginIdentifier === "" || $password === "") {
    http_response_code(400);

    echo json_encode([
        "success" => false,
        "message" => "Please enter your email and password."
    ]);

    exit;
}


/* =========================
   FIND ACTIVE USER (JOIN WITH RESIDENTS)
========================= */

$stmt = $pdo->prepare(
    "SELECT u.user_id, u.password, u.role, u.account_status,
            r.resident_id, r.first_name, r.last_name, r.email
     FROM tbl_users u
     JOIN tbl_residents r ON r.resident_id = u.resident_id
     WHERE LOWER(r.email) = LOWER(:email)
       AND u.role = 'resident'
     LIMIT 1"
);

$stmt->execute([
    "email" => $loginIdentifier
]);

$user = $stmt->fetch(PDO::FETCH_ASSOC);


/* =========================
   USER NOT FOUND
   CHECK PENDING REGISTRATION
========================= */

if (!$user) {

    $stmt = $pdo->prepare(
        "SELECT pending_id, email, password,
                email_verified, request_status
         FROM tbl_pending_registration
         WHERE LOWER(email) = LOWER(:email)
         ORDER BY pending_id DESC
         LIMIT 1"
    );

    $stmt->execute([
        "email" => $loginIdentifier
    ]);

    $pending = $stmt->fetch(PDO::FETCH_ASSOC);


    /* =========================
       PENDING REGISTRATION FOUND
    ========================= */

    if ($pending) {

        if (!password_verify($password, $pending["password"])) {
            http_response_code(401);

            echo json_encode([
                "success" => false,
                "message" => "Invalid email or password."
            ]);

            exit;
        }


        /* =========================
           EMAIL NOT VERIFIED
        ========================= */

        if ((int)$pending["email_verified"] === 0) {
            http_response_code(403);

            echo json_encode([
                "success" => false,
                "message" => "Your email has not been verified yet. Please verify your email before logging in."
            ]);

            exit;
        }


        /* =========================
           EMAIL VERIFIED
           WAITING FOR ADMIN
        ========================= */

        if (
            (int)$pending["email_verified"] === 1 &&
            $pending["request_status"] === "pending"
        ) {
            http_response_code(403);

            echo json_encode([
                "success" => false,
                "message" => "Your account is still pending administrator approval. Please wait until your registration has been approved."
            ]);

            exit;
        }


        /* =========================
           REGISTRATION REJECTED
        ========================= */

        if ($pending["request_status"] === "rejected") {
            unset($_SESSION["user_id"], $_SESSION["username"], $_SESSION["email"], $_SESSION["role"]);
            $_SESSION["rejected_pending_id"] = (int)$pending["pending_id"];
            $_SESSION["rejected_email"] = $pending["email"];
            echo json_encode([
                "success" => true,
                "role" => "resubmission",
                "status" => "rejected",
                "message" => "Your registration was rejected. You can review the administrator's remarks and resubmit your application."
            ]);

            exit;
        }
    }


    /* =========================
       NO USER OR PENDING ACCOUNT
    ========================= */

    http_response_code(401);

    echo json_encode([
        "success" => false,
        "message" => "Invalid email or password."
    ]);

    exit;
}


/* =========================
   CHECK PASSWORD
========================= */

if (!password_verify($password, $user["password"])) {
    http_response_code(401);

    echo json_encode([
        "success" => false,
        "message" => "Invalid email or password."
    ]);

    exit;
}


/* =========================
   CHECK ACCOUNT STATUS
========================= */

if ($user["account_status"] === "pending") {
    http_response_code(403);

    echo json_encode([
        "success" => false,
        "message" => "Your account is still pending administrator approval."
    ]);

    exit;
}


if ($user["account_status"] === "rejected") {
    http_response_code(403);

    echo json_encode([
        "success" => false,
        "message" => "Your account has been rejected."
    ]);

    exit;
}

if ($user["account_status"] === "disabled") {
    http_response_code(401);

    echo json_encode([
        "success" => false,
        "message" => "Invalid email or password."
    ]);

    exit;
}


$displayName = trim(($user["first_name"] ?? "") . " " . ($user["last_name"] ?? ""));
if ($displayName === "") {
    $displayName = ($user["role"] === "admin") ? "Administrator" : "Resident";
}

$_SESSION["user_id"] = (int)$user["user_id"];
$_SESSION["username"] = $displayName;
$_SESSION["email"] = $user["email"];
$_SESSION["role"] = $user["role"];


/* =========================
   LOGIN SUCCESS
========================= */

echo json_encode([
    "success" => true,
    "message" => "Login successful.",
    "username" => $displayName,
    "role" => $user["role"]
]);

exit;
