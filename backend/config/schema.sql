-- phpMyAdmin SQL Dump
-- version 5.2.1
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Schema reference updated: Oct 28, 2026 after the Stage 5 removed-admin status migration
-- Server version: 10.4.32-MariaDB
-- PHP Version: 8.2.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+08:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `bimsdb`
--

-- --------------------------------------------------------

--
-- Table structure for table `tbl_document_requests`
--

CREATE TABLE `tbl_document_requests` (
  `request_id` int(11) NOT NULL,
  `resident_id` int(11) NOT NULL,
  `document_type` varchar(100) NOT NULL,
  `purpose` varchar(255) NOT NULL,
  `description` text DEFAULT NULL,
  `status` enum('pending','approved','rejected','completed','cancelled') NOT NULL DEFAULT 'pending',
  `resident_seen_status` varchar(20) DEFAULT NULL,
  `request_date` timestamp NOT NULL DEFAULT current_timestamp(),
  `processed_date` timestamp NULL DEFAULT NULL,
  `processed_by` int(11) DEFAULT NULL,
  `remarks` text DEFAULT NULL,
  `address_snapshot` varchar(255) NULL,
  `age_snapshot` smallint(5) unsigned NULL,
  `years_residing_snapshot` varchar(20) NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Dumping data for table `tbl_document_requests`
--

INSERT INTO `tbl_document_requests` (`request_id`, `resident_id`, `document_type`, `purpose`, `description`, `status`, `resident_seen_status`, `request_date`, `processed_date`, `processed_by`, `remarks`) VALUES
(1, 5, 'Barangay Clearance', 'Employment', '123', 'rejected', NULL, '2026-10-17 16:12:07', '2026-10-17 16:12:31', 1, 'Incomplete description: Please elaborate on where this document will be used.'),
(2, 5, 'Certificate of Residency', 'Employment', 'Need Certificate of Residency for job requirements.', 'pending', NULL, '2026-10-17 18:35:58', NULL, NULL, NULL),
(3, 5, 'Certificate of Indigency', 'Scholarship', 'Applying for local municipal scholarship.', 'approved', NULL, '2026-10-17 18:35:58', '2026-10-17 12:35:58', 1, NULL),
(4, 5, 'Certificate of Good Moral', 'School Requirement', 'Good moral certificate needed for university admission.', 'completed', NULL, '2026-10-17 18:35:58', '2026-10-17 12:35:58', 1, 'Document prepared and sealed. Ready for pickup at the barangay hall window 2.'),
(13, 5, 'First-Time Job Seeker Certificate', 'Employment', '122', 'pending', NULL, '2026-10-17 19:21:11', NULL, NULL, NULL);

-- --------------------------------------------------------

--
-- Table structure for table `tbl_email_verification`
--

CREATE TABLE `tbl_email_verification` (
  `verification_id` int(11) NOT NULL,
  `pending_id` int(11) DEFAULT NULL,
  `user_id` int(11) DEFAULT NULL,
  `purpose` enum('registration','password_reset') NOT NULL DEFAULT 'registration',
  `target_email` varchar(100) DEFAULT NULL,
  `code_hash` varchar(255) NOT NULL,
  `reset_token_hash` varchar(255) DEFAULT NULL,
  `attempts` int(11) NOT NULL DEFAULT 0,
  `expires_at` datetime NOT NULL,
  `last_sent_at` datetime DEFAULT NULL,
  `send_window_started_at` datetime DEFAULT NULL,
  `send_count_hour` tinyint(3) unsigned DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `tbl_pending_registration`
--

CREATE TABLE `tbl_pending_registration` (
  `pending_id` int(11) NOT NULL,
  `first_name` varchar(50) NOT NULL,
  `middle_name` varchar(50) DEFAULT NULL,
  `last_name` varchar(50) NOT NULL,
  `suffix` varchar(10) DEFAULT NULL,
  `birth_date` date NOT NULL,
  `birth_place` varchar(100) NOT NULL,
  `gender` varchar(20) NOT NULL,
  `civil_status` varchar(20) NOT NULL,
  `email` varchar(100) NOT NULL,
  `phone_number` varchar(20) NOT NULL,
  `address` varchar(255) NOT NULL,
  `password` varchar(255) NOT NULL,
  `proof_file_name` varchar(255) DEFAULT NULL,
  `proof_file_path` varchar(500) DEFAULT NULL,
  `id_file_name` varchar(255) DEFAULT NULL,
  `id_file_path` varchar(500) DEFAULT NULL,
  `email_verified` tinyint(1) NOT NULL DEFAULT 0,
  `email_verified_at` datetime DEFAULT NULL,
  `request_status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `resubmitted_at` datetime DEFAULT NULL,
  `admin_remarks` varchar(500) DEFAULT NULL,
  `reviewed_by` int(11) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `resident_type` enum('new','permanent','temporary','boarding') NOT NULL DEFAULT 'new',
  `residing_since` date DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Table structure for table `tbl_registration_review_history`
--

CREATE TABLE `tbl_registration_review_history` (
  `history_id` int(11) NOT NULL,
  `pending_id` int(11) DEFAULT NULL,
  `status` enum('approved','rejected') NOT NULL,
  `remarks` varchar(500) DEFAULT NULL,
  `reviewed_by` int(11) DEFAULT NULL,
  `reviewed_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Sample pending-registration rows are intentionally omitted. This schema
-- reference must not contain resident emails or password hashes.
--

-- Sanitized INSERT column list:
-- INSERT INTO tbl_pending_registration (first_name, middle_name, last_name, suffix, birth_date, birth_place, gender, civil_status, email, phone_number, address, password, proof_file_name, proof_file_path, id_file_name, id_file_path, email_verified, email_verified_at, request_status, created_at, resubmitted_at, admin_remarks, reviewed_by, reviewed_at, resident_type, residing_since) VALUES (...);

-- --------------------------------------------------------

--
-- Table structure for table `tbl_residents`
--

CREATE TABLE `tbl_residents` (
  `resident_id` int(11) NOT NULL,
  `first_name` varchar(50) NOT NULL,
  `middle_name` varchar(50) DEFAULT NULL,
  `last_name` varchar(50) NOT NULL,
  `suffix` varchar(10) DEFAULT NULL,
  `birth_date` date NOT NULL,
  `birth_place` varchar(100) NOT NULL,
  `gender` varchar(20) NOT NULL,
  `civil_status` varchar(20) NOT NULL,
  `email` varchar(100) NOT NULL,
  `phone_number` varchar(20) NOT NULL,
  `address` varchar(255) NOT NULL,
  `proof_file_name` varchar(255) DEFAULT NULL,
  `proof_file_path` varchar(500) DEFAULT NULL,
  `id_file_name` varchar(255) DEFAULT NULL,
  `id_file_path` varchar(500) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `resident_type` enum('new','permanent','temporary','boarding') NOT NULL DEFAULT 'new',
  `residing_since` date DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Sample resident rows are intentionally omitted. This schema reference must
-- not contain resident emails or password hashes.
--

-- Sanitized INSERT column list:
-- INSERT INTO tbl_residents (first_name, middle_name, last_name, suffix, birth_date, birth_place, gender, civil_status, email, phone_number, address, proof_file_name, proof_file_path, id_file_name, id_file_path, created_at, resident_type, residing_since) VALUES (...);

-- --------------------------------------------------------

--
-- Table structure for table `tbl_users`
--

CREATE TABLE `tbl_users` (
  `user_id` int(11) NOT NULL,
  `password` varchar(255) NOT NULL,
  `role` enum('resident','admin','superadmin') NOT NULL DEFAULT 'resident',
  `account_status` enum('pending','verified','rejected','disabled') NOT NULL DEFAULT 'pending',
  `password_attempt_window_started_at` datetime DEFAULT NULL,
  `password_attempt_count` tinyint(3) unsigned NOT NULL DEFAULT 0,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `resident_id` int(11) NOT NULL,
  `must_change_password` tinyint(4) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `tbl_admin_appointments`
--

CREATE TABLE `tbl_admin_appointments` (
  `appointment_id` int(11) NOT NULL,
  `resident_id` int(11) NOT NULL,
  `admin_user_id` int(11) NOT NULL,
  `login_email` varchar(191) NOT NULL,
  `position` varchar(100) NOT NULL,
  `proof_path` varchar(255) DEFAULT NULL,
  `proof_original_name` varchar(255) DEFAULT NULL,
  `status` enum('awaiting_proof','pending','approved','rejected','removed') NOT NULL DEFAULT 'pending',
  `remarks` text DEFAULT NULL,
  `submitted_by` int(11) DEFAULT NULL,
  `reviewed_by` int(11) DEFAULT NULL,
  `reviewed_at` datetime DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `tbl_activity_log`
--

CREATE TABLE `tbl_activity_log` (
  `log_id` int(11) NOT NULL,
  `user_id` int(11) DEFAULT NULL,
  `action` varchar(50) NOT NULL,
  `target` varchar(100) DEFAULT NULL,
  `remarks` text DEFAULT NULL,
  `created_at` datetime NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

-- --------------------------------------------------------

--
-- Table structure for table `tbl_admin_notice_seen`
--

CREATE TABLE `tbl_admin_notice_seen` (
  `admin_user_id` int(11) NOT NULL,
  `notice_type` varchar(30) NOT NULL,
  `ref_id` int(11) NOT NULL,
  `seen_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`admin_user_id`,`notice_type`,`ref_id`),
  KEY `fk_admin_notice_seen_admin` (`admin_user_id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Table structure for table `tbl_profile_changes`
--

CREATE TABLE `tbl_profile_changes` (
  `change_id` int(11) NOT NULL AUTO_INCREMENT,
  `resident_id` int(11) NOT NULL,
  `user_id` int(11) NOT NULL,
  `changes_json` text NOT NULL,
  `is_identity` tinyint(1) NOT NULL DEFAULT 0,
  `changed_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`change_id`),
  KEY `fk_profile_changes_resident` (`resident_id`),
  KEY `fk_profile_changes_user` (`user_id`),
  CONSTRAINT `fk_profile_changes_resident` FOREIGN KEY (`resident_id`) REFERENCES `tbl_residents` (`resident_id`) ON DELETE CASCADE,
  CONSTRAINT `fk_profile_changes_user` FOREIGN KEY (`user_id`) REFERENCES `tbl_users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Table structure for table `tbl_email_change_requests`
--

CREATE TABLE `tbl_email_change_requests` (
  `id` int(11) NOT NULL AUTO_INCREMENT,
  `user_id` int(11) NOT NULL,
  `new_email` varchar(255) NOT NULL,
  `code_hash` varchar(255) NOT NULL,
  `expires_at` datetime NOT NULL,
  `attempts` tinyint(4) NOT NULL DEFAULT 0,
  `last_sent_at` datetime NOT NULL,
  `send_count_hour` tinyint(4) NOT NULL DEFAULT 1,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  PRIMARY KEY (`id`),
  UNIQUE KEY `uq_email_change_user` (`user_id`),
  CONSTRAINT `fk_email_change_user` FOREIGN KEY (`user_id`) REFERENCES `tbl_users` (`user_id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

--
-- Sample user rows are intentionally omitted. This schema reference must not
-- contain password hashes or account credentials.
--

-- Sanitized INSERT column list:
-- INSERT INTO tbl_users (password, role, account_status, created_at, resident_id, must_change_password) VALUES (...);

--
-- Indexes for dumped tables
--

--
-- Indexes for table `tbl_document_requests`
--
ALTER TABLE `tbl_document_requests`
  ADD PRIMARY KEY (`request_id`),
  ADD KEY `fk_request_resident` (`resident_id`),
  ADD KEY `fk_request_admin` (`processed_by`);

--
-- Indexes for table `tbl_email_verification`
--
ALTER TABLE `tbl_email_verification`
  ADD PRIMARY KEY (`verification_id`),
  ADD KEY `fk_email_verification_pending` (`pending_id`),
  ADD KEY `fk_email_verification_user` (`user_id`);

--
-- Indexes for table `tbl_pending_registration`
--
ALTER TABLE `tbl_pending_registration`
  ADD PRIMARY KEY (`pending_id`),
  ADD KEY `fk_pending_reviewed_by` (`reviewed_by`);

--
-- Indexes for table `tbl_registration_review_history`
--
ALTER TABLE `tbl_registration_review_history`
  ADD PRIMARY KEY (`history_id`),
  ADD KEY `fk_review_history_pending` (`pending_id`),
  ADD KEY `fk_review_history_reviewer` (`reviewed_by`);

--
-- Indexes for table `tbl_residents`
--
ALTER TABLE `tbl_residents`
  ADD PRIMARY KEY (`resident_id`),
  ADD UNIQUE KEY `email` (`email`);

--
-- Indexes for table `tbl_users`
--
ALTER TABLE `tbl_users`
  ADD PRIMARY KEY (`user_id`),
  ADD UNIQUE KEY `uq_users_resident_role` (`resident_id`,`role`);

--
-- Indexes for table `tbl_admin_appointments`
--
ALTER TABLE `tbl_admin_appointments`
  ADD PRIMARY KEY (`appointment_id`),
  ADD UNIQUE KEY `uq_login_email` (`login_email`),
  ADD KEY `fk_appt_resident` (`resident_id`),
  ADD KEY `fk_appt_admin` (`admin_user_id`),
  ADD KEY `fk_appt_submitted_by` (`submitted_by`),
  ADD KEY `fk_appt_reviewed_by` (`reviewed_by`);

--
-- Indexes for table `tbl_activity_log`
--
ALTER TABLE `tbl_activity_log`
  ADD PRIMARY KEY (`log_id`),
  ADD KEY `fk_log_user` (`user_id`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `tbl_document_requests`
--
ALTER TABLE `tbl_document_requests`
  MODIFY `request_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=16;

--
-- AUTO_INCREMENT for table `tbl_email_verification`
--
ALTER TABLE `tbl_email_verification`
  MODIFY `verification_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=8;

--
-- AUTO_INCREMENT for table `tbl_pending_registration`
--
ALTER TABLE `tbl_pending_registration`
  MODIFY `pending_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=13;

--
-- AUTO_INCREMENT for table `tbl_registration_review_history`
--
ALTER TABLE `tbl_registration_review_history`
  MODIFY `history_id` int(11) NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `tbl_residents`
--
ALTER TABLE `tbl_residents`
  MODIFY `resident_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=59;

--
-- AUTO_INCREMENT for table `tbl_users`
--
ALTER TABLE `tbl_users`
  MODIFY `user_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=56;

--
-- AUTO_INCREMENT for table `tbl_admin_appointments`
--
ALTER TABLE `tbl_admin_appointments`
  MODIFY `appointment_id` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=3;

--
-- AUTO_INCREMENT for table `tbl_activity_log`
--
ALTER TABLE `tbl_activity_log`
  MODIFY `log_id` int(11) NOT NULL AUTO_INCREMENT;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `tbl_document_requests`
--
ALTER TABLE `tbl_document_requests`
  ADD CONSTRAINT `fk_request_admin` FOREIGN KEY (`processed_by`) REFERENCES `tbl_users` (`user_id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_request_resident` FOREIGN KEY (`resident_id`) REFERENCES `tbl_residents` (`resident_id`) ON DELETE CASCADE;

--
-- Constraints for table `tbl_email_verification`
--
ALTER TABLE `tbl_email_verification`
  ADD CONSTRAINT `fk_email_verification_pending` FOREIGN KEY (`pending_id`) REFERENCES `tbl_pending_registration` (`pending_id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_email_verification_user` FOREIGN KEY (`user_id`) REFERENCES `tbl_users` (`user_id`) ON DELETE CASCADE;

--
-- Constraints for table `tbl_pending_registration`
--
ALTER TABLE `tbl_pending_registration`
  ADD CONSTRAINT `fk_pending_reviewed_by` FOREIGN KEY (`reviewed_by`) REFERENCES `tbl_users` (`user_id`) ON DELETE SET NULL;

--
-- Constraints for table `tbl_registration_review_history`
--
ALTER TABLE `tbl_registration_review_history`
  ADD CONSTRAINT `fk_review_history_pending` FOREIGN KEY (`pending_id`) REFERENCES `tbl_pending_registration` (`pending_id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_review_history_reviewer` FOREIGN KEY (`reviewed_by`) REFERENCES `tbl_users` (`user_id`) ON DELETE SET NULL;

--
-- Constraints for table `tbl_admin_notice_seen`
--
ALTER TABLE `tbl_admin_notice_seen`
  ADD CONSTRAINT `fk_admin_notice_seen_admin` FOREIGN KEY (`admin_user_id`) REFERENCES `tbl_users` (`user_id`) ON DELETE CASCADE;

--
-- Constraints for table `tbl_users`
--
ALTER TABLE `tbl_users`
  ADD CONSTRAINT `fk_users_resident` FOREIGN KEY (`resident_id`) REFERENCES `tbl_residents` (`resident_id`);

--
-- Constraints for table `tbl_admin_appointments`
--
ALTER TABLE `tbl_admin_appointments`
  ADD CONSTRAINT `fk_appt_admin` FOREIGN KEY (`admin_user_id`) REFERENCES `tbl_users` (`user_id`),
  ADD CONSTRAINT `fk_appt_resident` FOREIGN KEY (`resident_id`) REFERENCES `tbl_residents` (`resident_id`),
  ADD CONSTRAINT `fk_appt_reviewed_by` FOREIGN KEY (`reviewed_by`) REFERENCES `tbl_users` (`user_id`) ON DELETE SET NULL,
  ADD CONSTRAINT `fk_appt_submitted_by` FOREIGN KEY (`submitted_by`) REFERENCES `tbl_users` (`user_id`) ON DELETE SET NULL;

--
-- Constraints for table `tbl_activity_log`
--
ALTER TABLE `tbl_activity_log`
  ADD CONSTRAINT `fk_log_user` FOREIGN KEY (`user_id`) REFERENCES `tbl_users` (`user_id`) ON DELETE SET NULL;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
