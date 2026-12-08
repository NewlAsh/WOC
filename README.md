# Winter of Code - IIIT Vadodara Coding Club

Static frontend (`public/`) served by a small Express + Postgres backend.

## Run locally
1. Postgres running, `createdb woc`
2. `cp .env.example .env` and fill it in (local `.env` already provided in the zip)
3. `npm install && npm start` -> http://localhost:3000

Tables are created on boot (`schema.sql`). The member account is upserted from
`MEMBER_USERNAME` / `MEMBER_PASSCODE` on every boot (stored as a bcrypt hash),
so changing the env var and restarting changes the passcode.

## API
| Method | Path | Auth | Notes |
|---|---|---|---|
| GET | /api/weeks | public | all 4 weeks: topics, problems, resources |
| POST | /api/login | public | `{username,password}`, sets httpOnly cookie (12h). Rate limited |
| POST | /api/logout | - | clears cookie |
| GET | /api/me | - | `{authenticated}` |
| POST | /api/items | member | `{week:0-3, kind:"topics"|"problems"|"resources", title, url?}` |
| DELETE | /api/items/:id | member | |

## Security notes
- Login: 5 failed attempts / 15 min / IP (successful logins don't count). In-memory store: fine for one instance; use a shared store if you ever scale to several.
- Behind a proxy (Railway), `trust proxy` is on in production so the limiter sees real client IPs. Without it, everyone shares one IP and one bad actor locks out everybody.
- Session cookie is httpOnly + SameSite=Strict + Secure in production. Frontend and API must be same-origin (Express serves both).
- Server validates week, kind, lengths and http(s)-only URLs; SQL is fully parameterised.

## Deploy (Railway)
Add a Postgres plugin, then set env vars on the service:
`DATABASE_URL` (reference the plugin), `MEMBER_PASSCODE`, `JWT_SECRET`, `NODE_ENV=production`.
Start command: `npm start`. Health check: `/healthz`.
