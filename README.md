# Admin dashboard

A small Node.js + PostgreSQL admin dashboard with a separate static frontend.

## Structure

```
backend/   Express API, PostgreSQL access, login, and database bootstrap
frontend/  Login and dashboard UI
```

## Run it

1. Copy `backend/.env.example` to `backend/.env` and set your local PostgreSQL connection details and first admin credentials.
2. Install the API dependencies:

   ```powershell
   cd backend
   npm install
   ```

3. Start the API:

   ```powershell
   npm run dev
   ```

4. Open `frontend/index.html` in a browser, or serve it with any static server. The API allows requests from `http://localhost:5500`, `http://127.0.0.1:5500`, `http://localhost:5173`, and local file previews.

On its first successful database connection, the API creates the `admins` and `audit_logs` tables and creates the account configured by `ADMIN_EMAIL` and `ADMIN_PASSWORD`.

## API endpoints

- `POST /api/auth/login`
- `GET /api/auth/me`
- `GET /api/dashboard/overview`
- `POST /api/auth/logout`
- `GET /api/health`

## Dashboard access control

The master dashboard uses role-based access control (RBAC). On startup it creates three system roles:

- **Master administrator** — every dashboard permission and a switcher to both dashboard views.
- **User manager** — Master dashboard access for users and roles.
- **Seller administrator** — Seller dashboard access for clients, revenue, deadlines, and invoices.
- **Viewer** — read-only Master dashboard access.

Permissions are stored independently from roles, so new menus and features can be added later without changing the user model. The Master dashboard provides **User Management** and **Roles & Permissions**. The Seller dashboard shows only clients owned by the signed-in seller. Use **Manajemen klien** to create and edit client projects, set a revenue value and deadline, create draft invoices, then mark them as sent to the client.

