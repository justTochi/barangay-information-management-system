<?php

/**
 * Admin Request History Endpoint
 * Delegates to document-request.php with action=history
 */

$_GET["action"] = $_GET["action"] ?? "history";
require_once __DIR__ . "/document-request.php";
