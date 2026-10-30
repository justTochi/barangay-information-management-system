<?php

/**
 * Logout Endpoint
 * Clears and invalidates the session, then redirects to the login page.
 */

session_start();

$role = $_SESSION["role"] ?? "";
$hasOfficialPasswordChangePending = isset($_SESSION["official_pending_user_id"]);

// Unset all session variables
$_SESSION = [];

// Invalidate session cookie if present
if (ini_get("session.use_cookies")) {
    $params = session_get_cookie_params();
    setcookie(
        session_name(),
        "",
        time() - 42000,
        $params["path"],
        $params["domain"],
        $params["secure"],
        $params["httponly"]
    );
}

// Destroy session
session_destroy();

// Redirect officials to their separate login page and residents to theirs.
if (in_array($role, ["admin", "superadmin"], true) || $hasOfficialPasswordChangePending) {
    header("Location: ../../frontend/officials/officials-login.html");
} else {
    header("Location: ../../frontend/user/login.html");
}
exit;
