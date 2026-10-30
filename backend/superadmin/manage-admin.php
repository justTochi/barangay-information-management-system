<?php

header("Content-Type: application/json; charset=UTF-8");
session_start();

require_once __DIR__ . "/../config/database.php";
require_once __DIR__ . "/access.php";

function adminFullName(array $admin): string
{
    return trim(implode(" ", array_filter([
        trim((string)($admin["first_name"] ?? "")),
        trim((string)($admin["middle_name"] ?? "")),
        trim((string)($admin["last_name"] ?? "")),
        trim((string)($admin["suffix"] ?? ""))
    ]))) ?: "Admin unavailable";
}

function accountStateLabel(string $status): string
{
    return $status === "verified" ? "Active" : "Deactivated";
}

try {
    $superadmin = requireVerifiedSuperadminAccount($pdo);

    if ($_SERVER["REQUEST_METHOD"] === "GET") {
        $appointmentId = filter_input(INPUT_GET, "appointment_id", FILTER_VALIDATE_INT);
        if ($appointmentId) {
            $detailStmt = $pdo->prepare(
                "SELECT a.appointment_id, a.admin_user_id, a.login_email, a.proof_path,
                        COALESCE(a.reviewed_at, a.created_at) AS appointed_at,
                        u.account_status,
                        r.first_name, r.middle_name, r.last_name, r.suffix,
                        (SELECT COUNT(*)
                         FROM tbl_users active_admins
                         WHERE active_admins.role = 'admin'
                           AND active_admins.account_status = 'verified') AS active_admin_count
                 FROM tbl_admin_appointments a
                 INNER JOIN tbl_users u ON u.user_id = a.admin_user_id
                 INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
                 WHERE a.appointment_id = :appointment_id
                   AND a.status = 'approved'
                   AND u.role = 'admin'
                   AND NOT EXISTS (
                       SELECT 1
                       FROM tbl_admin_appointments newer
                       WHERE newer.admin_user_id = a.admin_user_id
                         AND newer.appointment_id > a.appointment_id
                   )
                 LIMIT 1"
            );
            $detailStmt->execute(["appointment_id" => $appointmentId]);
            $admin = $detailStmt->fetch(PDO::FETCH_ASSOC);
            if (!$admin) {
                sendSuperadminError(404, "Admin appointment not found.");
            }

            echo json_encode([
                "success" => true,
                "admin" => [
                    "appointment_id" => (int)$admin["appointment_id"],
                    "admin_user_id" => (int)$admin["admin_user_id"],
                    "name" => adminFullName($admin),
                    "login_email" => (string)$admin["login_email"],
                    "date_appointed" => (string)$admin["appointed_at"],
                    "state" => accountStateLabel((string)$admin["account_status"]),
                    "has_proof" => !empty($admin["proof_path"]) && $admin["proof_path"] !== "seed",
                    "is_last_active_admin" => $admin["account_status"] === "verified" && (int)$admin["active_admin_count"] === 1
                ]
            ]);
            exit;
        }

        $page = max(1, (int)($_GET["page"] ?? 1));
        $perPage = min(50, max(5, (int)($_GET["per_page"] ?? 10)));
        $search = trim((string)($_GET["search"] ?? ""));
        $state = (string)($_GET["state"] ?? "all");
        if (!in_array($state, ["all", "active", "deactivated"], true)) {
            sendSuperadminError(400, "Invalid admin state filter.");
        }

        $where = ["a.status = 'approved'", "u.role = 'admin'"];
        $params = [];
        if ($state === "active") {
            $where[] = "u.account_status = 'verified'";
        } elseif ($state === "deactivated") {
            $where[] = "u.account_status = 'disabled'";
        }
        if ($search !== "") {
            $where[] = "CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix) LIKE :search";
            $params["search"] = "%{$search}%";
        }
        $whereSql = implode(" AND ", $where);
        $latestAppointments = "SELECT admin_user_id, MAX(appointment_id) AS appointment_id FROM tbl_admin_appointments GROUP BY admin_user_id";

        $countStmt = $pdo->prepare(
            "SELECT COUNT(*)
             FROM tbl_admin_appointments a
             INNER JOIN ({$latestAppointments}) latest ON latest.appointment_id = a.appointment_id
             INNER JOIN tbl_users u ON u.user_id = a.admin_user_id
             INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
             WHERE {$whereSql}"
        );
        $countStmt->execute($params);
        $total = (int)$countStmt->fetchColumn();
        $totalPages = max(1, (int)ceil($total / $perPage));
        $page = min($page, $totalPages);
        $offset = ($page - 1) * $perPage;

        $listStmt = $pdo->prepare(
            "SELECT a.appointment_id, a.admin_user_id,
                    COALESCE(a.reviewed_at, a.created_at) AS date_appointed,
                    u.account_status,
                    COALESCE(NULLIF(TRIM(CONCAT_WS(' ', r.first_name, r.middle_name, r.last_name, r.suffix)), ''), 'Admin unavailable') AS resident_name
             FROM tbl_admin_appointments a
             INNER JOIN ({$latestAppointments}) latest ON latest.appointment_id = a.appointment_id
             INNER JOIN tbl_users u ON u.user_id = a.admin_user_id
             INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
             WHERE {$whereSql}
             ORDER BY date_appointed DESC, a.appointment_id DESC
             LIMIT :limit OFFSET :offset"
        );
        foreach ($params as $name => $value) {
            $listStmt->bindValue(":" . $name, $value, PDO::PARAM_STR);
        }
        $listStmt->bindValue(":limit", $perPage, PDO::PARAM_INT);
        $listStmt->bindValue(":offset", $offset, PDO::PARAM_INT);
        $listStmt->execute();
        $admins = $listStmt->fetchAll(PDO::FETCH_ASSOC);
        foreach ($admins as &$admin) {
            $admin["admin_user_id"] = (int)$admin["admin_user_id"];
            $admin["appointment_id"] = (int)$admin["appointment_id"];
            $admin["state"] = accountStateLabel((string)$admin["account_status"]);
            unset($admin["account_status"]);
        }
        unset($admin);

        echo json_encode([
            "success" => true,
            "admins" => $admins,
            "total" => $total,
            "page" => $page,
            "per_page" => $perPage,
            "total_pages" => $totalPages
        ]);
        exit;
    }

    if ($_SERVER["REQUEST_METHOD"] !== "POST") {
        sendSuperadminError(405, "Invalid request method.");
    }

    $appointmentId = filter_input(INPUT_POST, "appointment_id", FILTER_VALIDATE_INT);
    $action = (string)($_POST["action"] ?? "");
    $remarks = trim((string)($_POST["remarks"] ?? ""));
    if (!$appointmentId || $appointmentId < 1 || !in_array($action, ["activate", "deactivate", "remove"], true) || $remarks === "" || mb_strlen($remarks) > 500) {
        sendSuperadminError(400, "Provide a valid admin action and remarks of up to 500 characters.");
    }

    $pdo->beginTransaction();
    try {
        $adminStmt = $pdo->prepare(
            "SELECT a.appointment_id, a.resident_id, a.admin_user_id, a.status,
                    u.role, u.account_status,
                    r.first_name, r.middle_name, r.last_name, r.suffix
             FROM tbl_admin_appointments a
             INNER JOIN tbl_users u ON u.user_id = a.admin_user_id
             INNER JOIN tbl_residents r ON r.resident_id = a.resident_id
             WHERE a.appointment_id = :appointment_id
             LIMIT 1
             FOR UPDATE"
        );
        $adminStmt->execute(["appointment_id" => $appointmentId]);
        $admin = $adminStmt->fetch(PDO::FETCH_ASSOC);
        if (!$admin || $admin["role"] !== "admin" || $admin["status"] !== "approved") {
            throw new RuntimeException("This admin is no longer available for management.");
        }
        if ((int)$admin["admin_user_id"] === $superadmin["user_id"] || (int)$admin["resident_id"] === $superadmin["resident_id"]) {
            throw new RuntimeException("You cannot manage your own account or resident record.");
        }

        $latestStmt = $pdo->prepare(
            "SELECT appointment_id
             FROM tbl_admin_appointments
             WHERE admin_user_id = :admin_user_id
             ORDER BY appointment_id DESC
             LIMIT 1
             FOR UPDATE"
        );
        $latestStmt->execute(["admin_user_id" => (int)$admin["admin_user_id"]]);
        if ((int)$latestStmt->fetchColumn() !== (int)$admin["appointment_id"]) {
            throw new RuntimeException("A newer appointment already exists for this admin.");
        }

        if ($action === "activate" && $admin["account_status"] !== "disabled") {
            throw new RuntimeException("Only a deactivated admin can be activated.");
        }
        if ($action === "deactivate" && $admin["account_status"] !== "verified") {
            throw new RuntimeException("Only an active admin can be deactivated.");
        }

        if ($action === "remove") {
            $appointmentUpdate = $pdo->prepare(
                "UPDATE tbl_admin_appointments
                 SET status = 'removed', remarks = :remarks, reviewed_by = :reviewed_by, reviewed_at = NOW()
                 WHERE appointment_id = :appointment_id
                   AND status = 'approved'"
            );
            $appointmentUpdate->execute([
                "remarks" => $remarks,
                "reviewed_by" => $superadmin["user_id"],
                "appointment_id" => (int)$admin["appointment_id"]
            ]);
            if ($appointmentUpdate->rowCount() !== 1) {
                throw new RuntimeException("This admin is no longer available for removal.");
            }
            $newStatus = "disabled";
            $activityAction = "admin_removed";
            $message = "Admin removed. Their account can no longer log in.";
        } else {
            $newStatus = $action === "activate" ? "verified" : "disabled";
            $activityAction = $action === "activate" ? "admin_activated" : "admin_deactivated";
            $message = $action === "activate" ? "Admin activated." : "Admin deactivated. Access ends immediately.";
        }

        $accountUpdate = $pdo->prepare(
            "UPDATE tbl_users
             SET account_status = :account_status
             WHERE user_id = :admin_user_id
               AND resident_id = :resident_id
               AND role = 'admin'"
        );
        $accountUpdate->execute([
            "account_status" => $newStatus,
            "admin_user_id" => (int)$admin["admin_user_id"],
            "resident_id" => (int)$admin["resident_id"]
        ]);
        if ($accountUpdate->rowCount() !== 1 && $admin["account_status"] !== $newStatus) {
            throw new RuntimeException("The admin account could not be updated.");
        }

        $activityStmt = $pdo->prepare(
            "INSERT INTO tbl_activity_log (user_id, action, target, remarks)
             VALUES (:user_id, :action, :target, :remarks)"
        );
        $activityStmt->execute([
            "user_id" => $superadmin["user_id"],
            "action" => $activityAction,
            "target" => adminFullName($admin),
            "remarks" => $remarks
        ]);
        $pdo->commit();

        echo json_encode(["success" => true, "message" => $message]);
    } catch (RuntimeException $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        sendSuperadminError(409, $exception->getMessage());
    } catch (Throwable $exception) {
        if ($pdo->inTransaction()) {
            $pdo->rollBack();
        }
        throw $exception;
    }
} catch (PDOException $exception) {
    error_log("Manage Admin Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to manage the admin account.");
} catch (Throwable $exception) {
    error_log("Manage Admin Error: " . $exception->getMessage());
    sendSuperadminError(500, "Unable to manage the admin account.");
}
