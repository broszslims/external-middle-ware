# SIIP Platform Service · TypeScript

**Vancouver Island AI Adoption Toolkit** · SIPP / UVic Partnership

A simple TypeScript Express API. No serverless, no platform lock-in — just `npm run dev` and you have an HTTP server running on port 8080.

---

## Project Structure

```
siip-ts/
├── src/
│   ├── server.ts                Express app entry point
│   ├── routes/
│   │   ├── auth.ts              /api/auth/* endpoints
│   │   ├── strategy.ts          /api/strategy/* endpoints
│   │   ├── training.ts          /api/training/* endpoints
│   │   └── automation.ts        /api/automation/* endpoints
│   ├── services/
│   │   └── auth-service.ts      register / login / changePassword logic
│   ├── middleware/
│   │   └── auth.ts              basicAuth() + requireAdmin()
│   ├── lib/
│   │   ├── supabase.ts          Memoized Supabase client
│   │   ├── validation.ts        Zod schemas
│   │   └── errors.ts            AuthError class
│   └── types/
│       └── index.ts             Shared types + UserDto mapper
├── package.json
├── tsconfig.json
├── .env.example
└── README.md
```

---

## Setup

```bash
# 1. Install dependencies
npm install

# 2. Configure env
cp .env.example .env
# Edit .env with your Supabase credentials
```

## Run

```bash
# Dev mode (auto-reload on file changes)
npm run dev

# Production
npm run build
npm start
```

You should see:
```
  ┌───────────────────────────────────────────────────┐
  │   🚀  SIIP Platform Service                       │
  │       Running on http://localhost:8080            │
  └───────────────────────────────────────────────────┘
```

## Test

```bash
# Health check
curl http://localhost:8080/api/auth/health

# Login
curl -X POST http://localhost:8080/api/auth/login \
  -H "Content-Type: application/json" \
  -d '{"email":"communications@victoriachamber.ca","password":"ChangeMe123!"}'

# Use the token from login response
curl http://localhost:8080/api/auth/me \
  -H "Authorization: Basic <token>"
```

---

## API Reference

| Method | Path                          | Auth   |
|--------|-------------------------------|:------:|
| GET    | `/api/auth/health`            | ✗      |
| POST   | `/api/auth/register`          | ✗      |
| POST   | `/api/auth/login`             | ✗      |
| GET    | `/api/auth/me`                | Basic  |
| PUT    | `/api/auth/change-password`   | Basic  |
| POST   | `/api/auth/logout`            | Basic  |
| GET    | `/api/strategy/use-cases`     | Basic  |
| POST   | `/api/strategy/use-cases`     | Basic  |
| GET    | `/api/training/programs`      | ✗      |
| POST   | `/api/training/programs`      | ADMIN  |
| GET    | `/api/automation/templates`   | ✗      |
| POST   | `/api/automation/templates`   | ADMIN  |

---

## Deploy anywhere

This is just a Node.js app. You can deploy it to:
- **Railway** — push to GitHub → connect repo → done
- **Render** — same workflow
- **Fly.io** — `fly launch && fly deploy`
- **Azure App Service** — `az webapp up --runtime "NODE:20-lts"`
- **Any VPS** — `pm2 start dist/server.js`

Required env vars on any platform: `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`.
