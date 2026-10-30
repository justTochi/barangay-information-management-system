# Barangay Bonifacio Information Management System (BIMS)

A web-based information and document request management system for Barangay Bonifacio.

---

## Project Structure

This project follows a professional software engineering architecture separating the **Frontend** presentation layer from the **Backend** business logic, and further isolating the **Admin** and **Resident/User** modules.

```text
brgy-system (5)/
├── index.php                      # Root entry router (redirects to frontend/user/index.html)
├── index.html                     # Fallback static redirect
├── AGENTS.md                      # Mandatory agent rules
├── README.md                      # This file
├── SUMMARY.md                     # Project memory
├── composer.json                  # PHP dependency definitions
├── composer.lock                  # Locked package versions
├── vendor/                        # Composer package autoload & dependencies
├── pull-folder/                   # Empty. Ignore it.
│
├── frontend/                      # Presentation Layer (Client-side HTML, CSS, JS)
│   ├── assets/                    # Shared static assets
│   │   ├── css/
│   │   │   └── style.css          # Main system stylesheet
│   │   ├── js/                    # Shared JS: app-dialog.js, verify-dialog.js,
│   │   │                          # password-validation.js, resident-form-options.js,
│   │   │                          # required-indicators.js, document-preview-viewer.js
│   │   └── images/                # Logos and sample images
│   │
│   ├── user/                      # Resident / Public Pages & Client Logic
│   │   ├── index.html             # Public landing page
│   │   ├── login.html             # User login portal
│   │   ├── register.html          # Resident registration multi-step wizard & OTP dialog
│   │   ├── user-dashboard.html    # Resident overview dashboard
│   │   ├── document-request.html  # Document request form & modal
│   │   ├── my-request.html        # Resident request status & history
│   │   ├── my-profile.html        # Resident profile view & edit
│   │   └── js/
│   │       ├── script.js          # User-side JS: form stepper, auth, OTP handling
│   │       ├── dashboard.js       # Resident dashboard panels
│   │       ├── request-modal.js   # Request details / status tracker modal
│   │       └── profile.js         # Profile view and edit logic
│   │
│   └── admin/                     # Administrator Pages & Portal Logic
│       ├── admin-landing.html     # Admin landing portal
│       ├── admin-dashboard.html   # Admin overview statistics
│       ├── admin-docsreq.html     # Document request review & approval panel
│       ├── request-history.html   # Historical logs of processed requests
│       ├── user-verification.html# Resident application review & document inspection
│       ├── residents.html         # Read-only resident directory
│       ├── css/
│       │   ├── residents.css
│       │   └── admin-notifications.css
│       └── js/
│           ├── script.js          # Admin document review & remarks logic
│           ├── user-verification.js # Resident verification, preview modal, & decision API
│           ├── residents.js       # Resident directory listing
│           ├── admin-dashboard.js # Admin dashboard charts and stats
│           ├── admin-notifications.js # Admin notification panel
│           ├── admin-badges.js    # Sidebar badges
│           └── logout.js          # Admin logout
│
└── backend/                       # Server-Side Business Logic & API Endpoints
    ├── config/
    │   ├── database.php           # PDO MySQL database connection
    │   ├── schema.sql             # SQL table definitions (e.g. tbl_document_requests)
    │   └── migration_*.sql        # Incremental schema migrations
    │
    ├── services/                  # Helper utilities & external services
    │   ├── emailNoti.php          # PHPMailer email dispatch service
    │   ├── emailVer.php           # 6-digit OTP verification & rate-limiting logic
    │   └── psgc.php               # Cascading Philippine address API
    │
    ├── helpers/                   # Shared backend helpers
    │   ├── resident_access.php
    │   ├── residency.php
    │   ├── profile_validation.php
    │   └── address.php
    │
    ├── user/                      # Endpoints for Resident / Authentication
    │   ├── login.php              # Auth validation & session creator
    │   ├── logout.php             # Session destroyer & cookie cleanup
    │   ├── check_session.php      # Live session status & role verification API
    │   ├── register.php           # Registration handler, file uploader & OTP trigger
    │   ├── forgot_password.php    # Password reset request and reset
    │   ├── dashboard.php          # Resident dashboard data
    │   ├── profile.php            # Resident profile read and update
    │   ├── notification-seen.php  # Marks resident notifications as seen
    │   └── document-request.php   # Document request submission & user history API
    │
    ├── admin/                     # Endpoints for Administrator actions
    │   ├── user-verification.php  # Resident application listing, viewing & approval API
    │   ├── document-request.php   # Admin document request listing, approve/reject/complete/revert
    │   ├── request-history.php    # History of processed requests
    │   ├── residents.php          # Resident directory listing
    │   ├── dashboard.php          # Admin dashboard statistics
    │   └── notifications.php      # Admin notifications
    │
    ├── document-data.php          # Loads request + resident data for a document
    ├── document-build.php         # Fills the template PDF (FPDI + TCPDF)
    ├── document-access.php        # Shared auth and status rules for documents
    ├── document-preview.php       # PNG preview (Ghostscript)
    ├── document-pdf.php           # PDF download/print (admin only)
    ├── data/psgc/*.json           # Region, province, city, barangay reference data
    ├── data/documents/
    │   ├── templates/*.pdf        # 5 background PDF templates
    │   ├── config/document-fields.php  # Field x/y coordinates per template
    │   └── samples/*.png          # Sample rendered documents
    └── uploads/
        └── pending/               # Uploaded resident ID cards and residency proofs
```

---

### Additional current folders and files

- `frontend/officials/`: `officials-login.html`, `change-password.html`, `js/officials-login.js`, and `js/officials-change-password.js`.
- `frontend/s-admin/`: `s-admin-dashboard.html`, `appoint-admin.html`, `appointments.html`, `manage-admin.html`, `residents.html`, `reports.html`, `css/style.css`, `css/admins.css`, and `js/superadmin-session.js`, `js/s-dashboard.js`, `js/appoint-admin.js`.
- `backend/migrations/`: `superadmin_v2.sql`, `superadmin_v2_rollback.sql`, `superadmin_v2_drop.sql`, and `appointment_awaiting_proof.sql`.
- `backend/superadmin/`: `access.php`, `dashboard.php`, `eligible-residents.php`, `submit-appointment.php`, `appointment-proof.php`, and `cancel-appointment.php`.
- `backend/user/appointment-proof-upload.php`: resident appointment-proof upload/status endpoint.

## Printing note

With no printer connected, the browser only offers **save as PDF**. This is a
browser limitation, not a bug in the project. Pick "Microsoft Print to PDF" or
"Save as PDF" in the print dialog to keep a copy.

---

## Key Design Principles

1. **Separation of Concerns:**
   - Frontend files (HTML, CSS, client-side JS) are kept strictly separate from backend processing scripts.
   - All server-side business logic and secure credentials reside in `backend/`.

2. **Role-Based Isolation:**
   - Both the frontend and backend are cleanly divided into `admin/` and `user/` directories, preventing accidental cross-exposure of administrator features to regular residents.

3. **Centralized Configuration & Services:**
   - Database credentials and connection pooling reside in `backend/config/database.php`.
   - Shared mail delivery and OTP verification logic are modularized under `backend/services/`.

4. **Preserved Compatibility:**
   - All relative API calls (`fetch`), stylesheet paths, image sources, and database queries have been updated to seamlessly work within this professional layout.
