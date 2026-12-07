# QuadLink frontend

React + Vite frontend based on the student and organizer designs in `design/`.

## Run locally

```sh
npm install
npm run dev
```

The app uses `VITE_API_BASE_URL` for the backend (defaults to `https://campus-bm1q.onrender.com`). Enter a database User ID to load that user's registrations or register for an event. The API screenshot does not include an endpoint for listing users, so the User ID field is editable.

Student routes: `GET /api/events`, `GET /api/events/{id}`, `POST /api/registrations`, and `GET /api/me/registrations?user_id=…`. Organizers can sign in with a Supabase account to use `POST /api/events` and `GET /api/events/{id}/registrations`.

The Admin reports workspace signs in with Supabase Auth and calls the protected `GET /api/admin/reports` endpoint. Create `.env.local` from `.env.example` and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. The signed-in Supabase Auth user must have the server-managed `app_metadata.role` claim set to `admin`. The backend also needs `SUPABASE_SECRET_KEY` in its private environment. Never put that server key in this folder or a `VITE_` variable. The attendee roster route now requires a valid token from the owning organizer or an admin.

Event creation also requires running `backend/migrations/20261207_add_event_details.sql` in Supabase and assigning organizer accounts the server-managed `app_metadata.role` value `organizer`. See `backend/README.md` for the backend deployment requirements.
