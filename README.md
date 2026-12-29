# GitHub Usersearch

A single-page dashboard for exploring GitHub profiles and chatting with an AI assistant, built with **Next.js 16 (App Router)**, TypeScript, and Tailwind CSS.

- Search any public GitHub user: avatar, bio, company, location, followers, and activity heatmap.
- View the top repositories (by stars) or all non-fork, non-archived public repos, with a "Show all" toggle.
- Compare two GitHub users side by side (followers, following, public repos, top repo).
- Analyze 2, 3, 4, 6, 9, or 12 calendar months of GitHub commit contributions, daily activity, and repository attribution; export the report as PNG or PDF.
- AI chat panel that streams markdown answers from Groq (via `groq-sdk`).
- Saved profile shortcuts stored in `localStorage`, dark/light theme toggle, and GitHub API rate-limit awareness.

## Tech stack

| Layer | Tools |
| --- | --- |
| Framework | Next.js 16, React 19 |
| Language | TypeScript (strict) |
| Styling | Tailwind CSS v4, `@tailwindcss/typography`, `next-themes` |
| Motion | `framer-motion` |
| Markdown | `react-markdown` |
| AI | `groq-sdk` (Groq) |
| Data | GitHub REST and GraphQL APIs |
| Charts / exports | Recharts, `html-to-image`, jsPDF |
| Tooling | ESLint (next config), TypeScript, Turbopack build |

## Project structure

```
src/
  app/
    layout.tsx                 Root layout, fonts, providers, metadata
    page.tsx                   Entry point rendering <Dashboard />
    api/
      chat/route.ts            Streaming chat endpoint (Groq)
      github/[username]/route.ts  Proxy for GitHub profile data
      github/[username]/analytics/route.ts  Monthly commit analytics endpoint
  components/
    dashboard.tsx              Layout (search + chat sidebar, header, footer)
    github-explorer.tsx        Search form, saved profiles, rate-limit banner
    github-profile-panel.tsx   Profile header, heatmap, repository list
    monthly-commit-analytics.tsx  Commit summary, chart, calendar, exports
    compare-users.tsx          Side-by-side profile comparison
    chat-assistant.tsx         Streaming markdown chat UI
    github-skeleton.tsx        Loading placeholder
    rate-limit-banner.tsx      Shows remaining GitHub API quota
    theme-toggle.tsx           Light/dark switcher
    providers.tsx              next-themes provider
  lib/
    github.ts                  GitHub REST client, pagination, rate-limit parsing
    github-analytics.ts        GitHub GraphQL monthly contribution analytics
    constants.ts               Default username, top-repo limit
    types/github.ts            TypeScript types for profile/repos
    types/analytics.ts         Monthly analytics response types
  styles/globals.css           Tailwind entry styles
```

## Requirements

- Node.js 20+ (Next.js 16 requires a current LTS or newer Node)
- npm
- GitHub API access (unauthenticated profile search is limited to 60 requests/hour per IP)
- A GitHub token in `GITHUB_TOKEN` for monthly analytics (GraphQL requires authentication)
- Optional: a Groq API key for real AI chat

## Getting started

1. **Clone / enter the project**

   ```bash
   cd Github_User_Profile_Show
   ```

2. **Install dependencies**

   ```bash
   npm install
   ```

   `package-lock.json` is committed, so `npm ci` also works in CI.

3. **Configure environment**

   Create a `.env.local` file in the project root:

   ```dotenv
   GITHUB_TOKEN=ghp_xxxxxxxxxxxxxxxx
   GROQ_API_KEY=your_groq_api_key
   GROQ_MODEL=llama-3.3-70b-versatile
   ```

   | Variable | Required | Description |
   | --- | --- | --- |
   | `GITHUB_TOKEN` | Yes, for analytics | GitHub PAT used server-side for monthly contribution GraphQL queries. Raises the REST API limit from 60 to 5,000 requests/hour. |
   | `GROQ_API_KEY` | Yes, for AI chat | Groq API key. Without it the chat endpoint returns a configuration error. |
   | `GROQ_MODEL` | No | Groq model id (defaults to `llama-3.3-70b-versatile`). |

4. **Run the development server**

   ```bash
   npm run dev
   ```

   Open <http://localhost:3000>. The page reloads on edits and supports hot reload.

5. **Production build and run**

   ```bash
   npm run build
   npm run start
   ```

   The production server also listens on port 3000 by default; use `npm run start -- -p 3005` to choose another port.

## Scripts

| Script | Command | Description |
| --- | --- | --- |
| `dev` | `next dev` | Development server with hot reload |
| `build` | `next build` | Production build (Turbopack + typecheck) |
| `start` | `next start` | Serve the production build |
| `lint` | `eslint` | Run ESLint over the project |

## API routes

### `GET /api/github/[username]`

Fetches a GitHub user plus their public repositories and returns a JSON payload:

```json
{
  "user": { "login": "torvalds", "public_repos": 100, "followers": 200000, "...": "..." },
  "repos": [ "...top 8 by stars..." ],
  "allRepos": [ "...non-fork, non-archived, sorted by stars..." ],
  "rateLimit": { "remaining": 58, "limit": 60, "reset": 1798543094000 }
}
```

Notes:

- Repos are fetched in pages of 100 up to 20 pages (2,000 repos) and cached for 60s via Next's fetch cache.
- Forks and archived repos are excluded from `repos`/`allRepos`; lists are sorted by stars then name.
- Errors return HTTP 400 (empty username), 404 (unknown user), 403 (rate limit or access denied), or the upstream status with an `error` message and `rateLimit` object.

### `GET /api/github/[username]/analytics?months=4`

Returns monthly commit-contribution counts, the GitHub daily contribution calendar, and repository-level commit attribution for one of the supported periods: `2`, `3`, `4`, `6`, `9`, or `12` calendar months. The default is 4 months. Month boundaries use UTC calendar months; the current month is included through today.

- Uses the server-side `GITHUB_TOKEN` with GitHub GraphQL `contributionsCollection`.
- `totalCommitContributions` is kept separate from contribution-calendar totals; the heatmap counts all contribution types and must not be interpreted as commits.
- Repository breakdown is GitHub-attributed commit contributions in public repositories only. Private activity and commits without a linked author email may not be available. GitHub caps this field at 100 repositories, and the response flags when that cap is reached; it is not cursor-paginated.
- Returns HTTP 400 for unsupported month selections, 404 for an unknown user, and clear errors for missing/invalid tokens or GitHub API failures. Responses are not cached.

### `POST /api/chat`

Body: `{ "messages": [{ "role": "user" | "assistant", "content": "string" }] }` (the last message must be from the user).

- Streams a plain-text response as it is generated.
- Without `GROQ_API_KEY`, returns HTTP 503 with a configuration error.
- Returns `400` when the payload is empty or ends with an assistant message.

## Features and behavior

- **Default user** `nur21horin` loads automatically on first visit (`src/lib/constants.ts`).
- **Monthly commit analytics** defaults to 4 calendar months and offers 2, 3, 4, 6, 9, and 12 month ranges, daily contribution activity, monthly commit statistics, repository attribution, and PNG/PDF export.
- **Saved profiles**: up to 12 entries kept in `localStorage` under `gh-usersearch-saved-v1`; clicking one reloads it.
- **Repositories**: `TOP_REPO_COUNT` (8) are shown by default; "Show all N repositories" loads the full filtered list in a scrollable grid.
- **Activity chart** uses the third-party `ghchart.rshah.org` heatmap, not the GitHub API.
- **Rate-limit banner** appears when quota data is available and warns when fewer than 15 requests remain.
- **Theme**: follows the OS by default, toggled manually in the header; persisted via `next-themes`.

## Deployment

The app is a standard Next.js project and can be deployed to Vercel or any Node-compatible host:

```bash
npm run build
npm run start
```

Set `GITHUB_TOKEN` and `GROQ_API_KEY` as environment variables in your host's dashboard. The token stays server-side and is not exposed in browser code. No database or persistent storage is required; saved profiles are browser-local only.

## Troubleshooting

- **"GitHub API rate limit exceeded"** — add a `GITHUB_TOKEN`, or wait for the hourly reset shown in the banner.
- **Monthly analytics unavailable** — set a valid `GITHUB_TOKEN` in the project-root `.env` or `.env.local`, restart the server, and check the analytics error for GitHub GraphQL permission or rate-limit details.
- **Chat cannot reach Groq** — confirm `GROQ_API_KEY` is set in the project-root `.env` or `.env.local` file, then restart the dev server. The endpoint displays Groq API errors if the key or model is rejected.
- **Build fails on TypeScript** — run `npx tsc --noEmit` to see diagnostics; the project uses strict mode.

## License

Not specified in the repository. Add a license file before publishing if needed.