# scrobbler web

The [scrobbler Discord bot](https://scrobbler.top) in your browser. Everything the bot can show you about your Last.fm listening that makes sense outside Discord, with room to breathe: charts, timelines, streaks, wrapped and more.

---

## What is scrobbler web?

scrobbler web is the web version of the scrobbler bot. It is read-only: nothing you do here changes your Last.fm account or the bot. After linking your Last.fm account through the bot, log in with Discord and every personal command is available on five pages.

- **Web app:** [app.scrobbler.top](https://app.scrobbler.top)
- **Discord Bot Repository:** [scrobbler](https://github.com/itszubariel/scrobbler)
- **Bot Website:** [scrobbler.top](https://scrobbler.top)
- **Invite Bot:** [scrobbler.top/invite](https://scrobbler.top/invite)

---

## Pages and the commands they cover

| Page | Tabs | Bot commands |
|---|---|---|
| **home** | overview, recent, loved, on this day, obsession | `/np`, `/profile`, `/recent`, `/loved`, `/onthisday`, `/obsession` |
| **charts** | top charts, timeline, taste, clock | `/chart`, `/timeline`, `/taste`, `/clock` |
| **insights** | personality, era, milestones, streaks, bingo, roast | `/personality`, `/compat`, `/era`, `/milestone`, `/streak`, `/bingo`, `/roast` |
| **discover** | for you, guess | `/rec`, `/discovery`, `/guess` |
| **wrapped** | a full-page animated story with pause, fullscreen and keyboard controls | `/wrapped` |

`/info` lives everywhere: tap any artist, track, album or genre to open a detail card with stats, tags, bio and a link to Last.fm.

Not here on purpose: `/link`, `/unlink` and `/help`, plus the server commands (`/wk`, `/stats`, `/overlap` and the server charts, taste and timeline), which depend on a Discord server.

Press `Ctrl+K` to jump anywhere, `1` to `5` to switch pages, `t` to toggle the theme and `/` to search.

---

## Getting Started

1. **Invite the bot** - [Add scrobbler to your Discord server](https://scrobbler.top/invite)
2. **Link your account** - Use `/link` command in Discord to connect your Last.fm
3. **Log in** - Visit [app.scrobbler.top](https://app.scrobbler.top) and log in with Discord
4. **Explore** - View your stats, charts, and insights!

---

## Source Availability

This repository is public so all users can verify what the dashboard does and confirm it is safe to use. The source code is **not open source** - you may not copy, self-host, or redistribute it. See [LICENSE.md](LICENSE.md) for details.

---

## Tech Stack

- [React](https://react.dev) 19 with TypeScript
- [Vite](https://vite.dev) for build tooling
- [React Router](https://reactrouter.com) v7 for routing
- [Recharts](https://recharts.org) for data visualizations
- [Netlify Functions](https://www.netlify.com/products/functions/) for serverless backend
- A cached Last.fm proxy function, so the API key stays on the server and responses are shared between users
- [Prisma](https://prisma.io) with PostgreSQL (Supabase) for database
- [Discord OAuth 2.0](https://discord.com/developers/docs/topics/oauth2) for authentication
- [Groq](https://groq.com) (llama-3.3-70b-versatile) for AI-generated user bios
- [Last.fm API](https://www.last.fm/api) for music data
- [Deezer API](https://developers.deezer.com) for artist artwork
- [iTunes Search API](https://developer.apple.com/library/archive/documentation/AudioVideo/Conceptual/iTuneSearchAPI) for album and track artwork

