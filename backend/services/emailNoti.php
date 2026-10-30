<?php

use PHPMailer\PHPMailer\PHPMailer;
use PHPMailer\PHPMailer\Exception;

// Robust Composer autoload resolution
$autoloadCandidates = [
    __DIR__ . "/../../vendor/autoload.php",
    __DIR__ . "/../vendor/autoload.php",
    __DIR__ . "/vendor/autoload.php"
];
foreach ($autoloadCandidates as $file) {
    if (file_exists($file)) {
        require_once $file;
        break;
    }
}


function createMailer()
{
    $mail = new PHPMailer(true);

    $mail->isSMTP();
    $mail->Host = "smtp.gmail.com";
    $mail->SMTPAuth = true;

    $mail->Username = "bims.notifications.system@gmail.com";
    $mail->Password = "kmzu hgnz rdhh qyol";

    $mail->SMTPSecure = PHPMailer::ENCRYPTION_STARTTLS;
    $mail->Port = 587;

    $mail->setFrom("bims.notifications.system@gmail.com", "BIMS");
    $mail->isHTML(true);

    return $mail;
}


function sendEmail($email, $subject, $body, $altBody)
{
    $mail = null;
    try {
        $mail = createMailer();

        $mail->addAddress($email);
        $mail->Subject = str_replace(["\r", "\n"], "", (string)$subject);
        $mail->Body    = $body;
        $mail->AltBody = $altBody;

        $mail->send();

        return true;

    } catch (Throwable $e) {
        $errorInfo = $mail instanceof PHPMailer ? trim((string)$mail->ErrorInfo) : "";
        error_log("Email Error: " . $e->getMessage() . ($errorInfo !== "" ? " | SMTP: " . $errorInfo : ""));
        return false;
    }
}

function sendVerificationCodeEmail($email, $subject, $intro, $code, $expiresInMinutes, $securityNote)
{
    $safeIntro = htmlspecialchars($intro, ENT_QUOTES, "UTF-8");
    $safeCode = htmlspecialchars((string)$code, ENT_QUOTES, "UTF-8");
    $safeSecurityNote = htmlspecialchars($securityNote, ENT_QUOTES, "UTF-8");
    $minutes = (int)$expiresInMinutes;

    $body = "<h2>Barangay Bonifacio Information Management System (BIMS)</h2>"
        . "<p>Hello,</p>"
        . "<p>{$safeIntro}</p>"
        . "<p>Your verification code is:</p>"
        . "<div style=\"display:inline-block;padding:14px 20px;background:#f1f5f9;border:1px solid #cbd5e1;border-radius:8px;color:#0f172a;font-family:monospace;font-size:28px;font-weight:700;letter-spacing:8px;\">{$safeCode}</div>"
        . "<p>This code expires in {$minutes} minutes.</p>"
        . "<p>You have a maximum of 5 verification attempts.</p>"
        . "<p>{$safeSecurityNote}</p>"
        . "<p><strong>Barangay Bonifacio</strong></p>";

    $altBody = "Barangay Bonifacio Information Management System (BIMS)\n\n"
        . "{$intro}\n\n"
        . "Your verification code is: {$code}\n"
        . "This code expires in {$minutes} minutes.\n"
        . "You have a maximum of 5 verification attempts.\n\n"
        . $securityNote;

    return sendEmail($email, $subject, $body, $altBody);
}


function sendRegistrationPendingEmail($email)
{
    return sendEmail(
        $email,
        "BIMS Registration Successful",
        "
            <h2>Registration Successful</h2>
            <p>Hello,</p>
            <p>
                Your registration for the Barangay Information Management System
                has been successfully submitted.
            </p>
            <p>
                Please wait for further notice regarding administrator approval
                of your registration.
            </p>
            <p>Thank you for registering with BIMS.</p>
            <p><strong>Barangay Bonifacio</strong></p>
        ",
        "Your registration has been successfully submitted. " .
        "Please wait for further notice regarding administrator approval. " .
        "Thank you for registering with BIMS."
    );
}

function sendRegistrationResubmittedEmail($email, $firstName)
{
    $safeFirstName = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "BIMS Registration Resubmitted",
        "<h2>Application Resubmitted</h2>"
        . "<p>Hello {$safeFirstName},</p>"
        . "<p>Your corrected BIMS registration application was received and is now pending review by the barangay administrator.</p>"
        . "<p>You will be notified when a decision is made.</p>",
        "Hello {$firstName}, your corrected BIMS registration application was received and is pending review."
    );
}


function sendRegistrationApprovedEmail($email, $firstName)
{
    $name = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "BIMS Registration Approved",
        "
            <h2>Registration Approved</h2>
            <p>Hello $name,</p>
            <p>
                Your registration for the Barangay Information Management System
                has been approved.
            </p>
            <p>You can now log in using your registered email address and password.</p>
            <p><strong>Barangay Bonifacio</strong></p>
        ",
        "Hello $firstName, your BIMS registration has been approved. " .
        "You can now log in using your registered email address and password."
    );
}


function sendRegistrationRejectedEmail($email, $firstName, $remarks)
{
    $name   = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");
    $reason = htmlspecialchars($remarks, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "BIMS Registration Update",
        "
            <h2>Registration Update</h2>
            <p>Hello $name,</p>
            <p>
                We are sorry to inform you that your registration for the
                Barangay Information Management System could not be approved
                at this time.
            </p>
            <p><strong>Reason:</strong> $reason</p>
            <p>
                We understand this may be disappointing. You are welcome to
                register again with corrected information and documents, and
                we will gladly review your application.
            </p>
            <p>Thank you for your patience and understanding.</p>
            <p><strong>Barangay Bonifacio</strong></p>
        ",
        "Hello $firstName, we are sorry to inform you that your BIMS " .
        "registration could not be approved at this time. " .
        "Reason: $remarks. " .
        "You are welcome to register again with corrected information " .
        "and documents. Thank you for your patience and understanding."
    );
}


function sendAppointmentProofRequestEmail($email)
{
    $message = "Barangay Bonifacio would like to appoint you as a BIMS admin. Please log in to your resident account to accept by uploading your appointment letter or supporting document, or to decline the appointment. No password is sent in this email. - Barangay Bonifacio";

    return sendEmail(
        $email,
        "Barangay Bonifacio: BIMS Admin Appointment",
        "<h2>Admin Appointment Request</h2>"
        . "<p>Barangay Bonifacio would like to appoint you as a BIMS admin.</p>"
        . "<p>Please log in to your resident account to accept by uploading your appointment letter or supporting document, or to decline the appointment.</p>"
        . "<p>No password is sent in this email.</p>"
        . "<p><strong>Barangay Bonifacio</strong></p>",
        $message
    );
}


function sendAppointmentCancellationEmail($email)
{
    return sendEmail(
        $email,
        "BIMS Admin Appointment Update",
        "<h2>Admin Appointment Update</h2>"
        . "<p>Your admin appointment has been cancelled.</p>"
        . "<p>No appointment-proof upload is needed.</p>"
        . "<p><strong>Barangay Bonifacio</strong></p>",
        "Your admin appointment has been cancelled. No appointment-proof upload is needed."
    );
}

function sendAppointmentApprovalEmail($email, $loginEmail, $temporaryPassword)
{
    $safeLoginEmail = htmlspecialchars($loginEmail, ENT_QUOTES, "UTF-8");
    $safeTemporaryPassword = htmlspecialchars($temporaryPassword, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "Barangay Bonifacio: BIMS Admin Appointment Approved",
        "<h2>Admin Appointment Approved</h2>"
        . "<p>Your BIMS admin appointment has been approved.</p>"
        . "<p>Log in on the officials page using the following temporary credentials:</p>"
        . "<p><strong>Official login email:</strong> {$safeLoginEmail}<br>"
        . "<strong>Temporary password:</strong> {$safeTemporaryPassword}</p>"
        . "<p>You will be required to change your password at first login.</p>"
        . "<p><strong>Barangay Bonifacio</strong></p>",
        "Your BIMS admin appointment has been approved. Official login email: {$loginEmail}. "
        . "Temporary password: {$temporaryPassword}. Log in on the officials page and change your password at first login."
    );
}

function sendAppointmentRejectionEmail($email, $remarks)
{
    $safeRemarks = htmlspecialchars($remarks, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "Barangay Bonifacio: BIMS Admin Appointment Update",
        "<h2>Admin Appointment Update</h2>"
        . "<p>Your BIMS admin appointment was not approved.</p>"
        . "<p><strong>Remarks:</strong> {$safeRemarks}</p>"
        . "<p>You may be appointed again in the future.</p>"
        . "<p><strong>Barangay Bonifacio</strong></p>",
        "Your BIMS admin appointment was not approved. Remarks: {$remarks}. You may be appointed again in the future."
    );
}


function sendDocumentRequestApprovedEmail($email, $firstName, $documentType, $message = "")
{
    $name = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");
    $doc  = htmlspecialchars($documentType, ENT_QUOTES, "UTF-8");
    $safeMessage = htmlspecialchars($message, ENT_QUOTES, "UTF-8");
    $messageHtml = $safeMessage !== "" ? "<p><strong>Message from the Barangay Office:</strong><br>$safeMessage</p>" : "";
    $messageText = $message !== "" ? " Message from the Barangay Office: $message" : "";

    return sendEmail(
        $email,
        "Document Request Approved - Barangay Bonifacio",
        "
            <h2>Document Request Approved</h2>
            <p>Hello $name,</p>
            <p>
                Your request for <strong>$doc</strong> has been approved by the Barangay Office.
            </p>
            <p>
                Our staff is currently preparing your official document. You will receive another notification once your document is ready for collection at the Barangay Hall.
            </p>
            $messageHtml
            <p>Thank you for using the Barangay Information Management System.</p>
            <p><strong>Barangay Bonifacio</strong></p>
        ",
        "Hello $firstName, your request for $documentType has been approved by the Barangay Office. " .
        "Our staff is currently preparing your official document. You will be notified once it is ready for collection. " .
        $messageText . " Thank you, Barangay Bonifacio."
    );
}


function sendDocumentRequestUpdateEmail($email, $firstName, $documentType, $requestId, $message)
{
    $name = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");
    $doc = htmlspecialchars($documentType, ENT_QUOTES, "UTF-8");
    $requestNumber = htmlspecialchars((string)$requestId, ENT_QUOTES, "UTF-8");
    $safeMessage = htmlspecialchars($message, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "Document Request Update - Barangay Bonifacio",
        "
            <h2>Document Request Update</h2>
            <p>Hello $name,</p>
            <p>Your request for <strong>$doc</strong> (Request #$requestNumber) is still being processed.</p>
            <p><strong>Message from the Barangay Office:</strong><br>$safeMessage</p>
            <p>Thank you, Barangay Bonifacio.</p>
        ",
        "Hello $firstName, your request for $documentType (Request #$requestId) is still being processed. " .
        "Message from the Barangay Office: $message"
    );
}


function sendDocumentRequestRejectedEmail($email, $firstName, $documentType, $rejectionReason, $explanation)
{
    $name   = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");
    $doc    = htmlspecialchars($documentType, ENT_QUOTES, "UTF-8");
    $reason = htmlspecialchars($rejectionReason, ENT_QUOTES, "UTF-8");
    $exp    = htmlspecialchars($explanation, ENT_QUOTES, "UTF-8");

    return sendEmail(
        $email,
        "Document Request Update - Barangay Bonifacio",
        "
            <h2>Document Request Update</h2>
            <p>Hello $name,</p>
            <p>
                We regret to inform you that your request for <strong>$doc</strong> could not be processed at this time.
            </p>
            <p><strong>Reason for Rejection:</strong> $reason</p>
            " . ($exp !== "" ? "<p><strong>Details / Instructions:</strong> $exp</p>" : "") . "
            <p>
                Please review the instructions above and feel free to submit a new request with the required corrections via your resident portal.
            </p>
            <p>Thank you for your understanding.</p>
            <p><strong>Barangay Bonifacio</strong></p>
        ",
        "Hello $firstName, we regret to inform you that your request for $documentType was rejected. " .
        "Reason: $rejectionReason. Details: $explanation. " .
        "Please submit a new request with the required corrections. Thank you, Barangay Bonifacio."
    );
}


function sendDocumentRequestCompletedEmail($email, $firstName, $documentType, $message = "")
{
    $name = htmlspecialchars($firstName, ENT_QUOTES, "UTF-8");
    $doc  = htmlspecialchars($documentType, ENT_QUOTES, "UTF-8");
    $safeMessage = htmlspecialchars($message, ENT_QUOTES, "UTF-8");
    $messageHtml = $safeMessage !== "" ? "<p><strong>Message from the Barangay Office:</strong><br>$safeMessage</p>" : "";
    $messageText = $message !== "" ? " Message from the Barangay Office: $message" : "";

    return sendEmail(
        $email,
        "Document Ready for Collection - Barangay Bonifacio",
        "
            <h2>Your Document is Ready for Collection</h2>
            <p>Hello $name,</p>
            <p>
                Great news! Your requested document (<strong>$doc</strong>) has been completed and is now ready for pickup at the Barangay Hall.
            </p>
            <p>
                <strong>Pickup Instructions:</strong><br>
                - Visit the Barangay Hall during regular office hours (Monday - Friday, 8:00 AM - 5:00 PM).<br>
                - Present at least one (1) valid government-issued ID.<br>
                - Mention your name and document reference at the document issuing desk.
            </p>
            $messageHtml
            <p>Thank you for using BIMS.</p>
            <p><strong>Barangay Bonifacio</strong></p>
        ",
        "Hello $firstName, your requested document ($documentType) is ready for pickup at the Barangay Hall. " .
        "Please visit during regular office hours and present a valid ID." .
        $messageText . " Thank you, Barangay Bonifacio."
    );
}

?>
