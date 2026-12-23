# DailyFlow — Task Assignment & Monitoring System

A simple, modern web application where **1 Manager** assigns daily tasks to **15 Team Members**, members submit progress percentages, statuses, and work explanations, and the manager monitors everyone's work from one central dashboard.

## Technology Stack
- **Frontend:** React.js + Vite, Tailwind CSS v4, React Router DOM, Axios, Lucide React, Recharts, Firebase Web SDK
- **Backend:** Python Flask, Flask-CORS, Firebase Admin SDK
- **Database & Auth:** Firebase Firestore & Firebase Authentication

## Project Structure
```
DailyFlow/
├── frontend/
│   ├── src/
│   │   ├── components/
│   │   ├── context/
│   │   ├── hooks/
│   │   ├── layouts/
│   │   ├── pages/
│   │   ├── services/
│   │   ├── App.jsx
│   │   ├── index.css
│   │   └── main.jsx
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js
├── backend/
│   ├── app/
│   │   ├── middleware/auth_middleware.py
│   │   ├── routes/{auth.py,tasks.py,members.py,dashboard.py}
│   │   ├── services/firebase_service.py
│   │   ├── __init__.py
│   │   └── config.py
│   ├── tests/test_api.py
│   ├── .env.example
│   ├── requirements.txt
│   ├── run.py
│   └── seed_data.py
├── firebase/
│   ├── firestore.rules
│   └── firestore.indexes.json
├── .gitignore
└── README.md
```

## Setup Instructions (Windows PowerShell)

### 1. Firebase Project Setup
1. Create a project in the [Firebase Console](https://console.firebase.google.com/).
2. Enable **Authentication → Sign-in method → Email/Password**.
3. Create a **Firestore Database** in production or test mode.
4. Deploy `firebase/firestore.rules` and `firebase/firestore.indexes.json` (or copy rules into the Firestore Rules tab).
5. Under **Project Settings → Service accounts**, click **Generate new private key** and save it as `DailyFlow/backend/serviceAccountKey.json`.
6. Under **Project Settings → General → Your apps**, register a Web App and copy its Firebase config values.

### 2. Backend Setup
```powershell
cd DailyFlow\backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
# Ensure serviceAccountKey.json is in DailyFlow\backend\ (or update FIREBASE_CREDENTIALS_PATH in .env)
```

Optional — seed 1 Manager + 15 Team Members + sample tasks into Firebase Auth & Firestore:
```powershell
python seed_data.py
```
> Default seeded password: `DailyFlow@123` (or set `SEED_DEFAULT_PASSWORD` env var).  
> Manager account: `manager@dailyflow.app`

Run the Flask API server:
```powershell
python run.py
```

### 3. Frontend Setup
```powershell
cd DailyFlow\frontend
npm install
Copy-Item .env.example .env
# Fill in VITE_FIREBASE_* values inside .env
npm run dev
```
Open `http://localhost:5173`.

### 4. Running Automated Backend Tests
```powershell
cd DailyFlow\backend
.\.venv\Scripts\python.exe -m pytest tests -v
```

## Role & Security Design
- Public registration (`POST /api/auth/register`) strictly assigns `role: "member"` and ignores any client-supplied role.
- Manager access is granted only via Admin SDK (`seed_data.py`) or directly in the Firestore `users` collection (`role: "manager"`).
- Every protected Flask endpoint verifies the Firebase ID token (`Authorization: Bearer <token>`) and enforces role & task ownership rules.
