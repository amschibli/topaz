# Contributing

Needs Node 24. Node 22.18 or newer also works, but gets no more security updates after April 2027.

    npm install
    npm run dev

Open port 18000 (it listens on 0.0.0.0) and log in with `demo` / `demo-password`. This runs three processes:

| Port | What |
| --- | --- |
| 0.0.0.0:18000 | Web app, forwards `/api` |
| 127.0.0.1:18001 | Mock WebDAV server with the notes in `server/fixtures/vault`. In memory, resets on restart |
| 127.0.0.1:18003 | Made-up school calendar: `anna@school.example` / `school-password` |
| 127.0.0.1:18005 | Made-up LanguageTool, GitHub, GitLab and Forgejo, scripts (`/tool/host`, `/tool/upper`…) and an MCP server (`/mcp`): token `mock-token` |
| 127.0.0.1:18006 | Made-up mailbox: `anna@mail.example` / `mail-password`, without encryption |
| 127.0.0.1:18002 | API, with a mock AI on a random local port |

The development API is locked to these mock servers and cannot be connected to a real vault, mailbox or account. Anyone in your network can log in there and change
the test notes, but gets no other files of this folder than those the browser needs.
To open it through a reverse proxy, set `DEV_ALLOWED_HOSTS=notes.example.com`.

Installing the app and starting it offline only work with the built version over HTTPS or on localhost.
To try that with the same test notes, stop the dev server and run `npm run demo`. It also uses 0.0.0.0:18000.

    npm test            # unit and sync tests
    npm run typecheck
    npm run smoke       # browser check, needs a running dev or demo server and `npx playwright install chromium-headless-shell`

The logo is drawn in `scripts/icons.mjs`. After a change, `node scripts/icons.mjs` makes all icons from it.

GitHub runs all of this on every push, and also builds and starts the Docker image (`.github/workflows/checks.yml`).
Once a week Dependabot suggests newer packages, and once a month newer actions and a newer base image (`.github/dependabot.yml`). The checks run on
each suggestion, and nothing changes until you merge it. A new major version of Node is not suggested: change it in the `Dockerfile`, in
`checks.yml` and with `@types/node`, all together.

A new version is a tag. GitHub then runs all checks once more, starts the image on both kinds of processor, and publishes it as
`ghcr.io/amschibli/topaz` with this number and as `latest` (`.github/workflows/publish.yml`):

    git tag v1.0.0
    git push origin v1.0.0

The same tag makes the programs for Windows, macOS and Linux and puts them on the page of releases (`.github/workflows/desktop.yml`).
They are the same server and the same page inside Electron, in `desktop/`, which has packages of its own:

    npm run build                # the page, in the main folder
    cd desktop
    npm install
    npm start                    # uses the notes of your own desktop app
    npm run pack                 # makes the program for this system, in out/
    npm run check                # uses it like a person would, in a new folder with made-up notes

The programs are not signed, because the certificates cost money every year. The version of Electron is in `desktop/package.json`.

The app for Android is in `android/`, also with packages of its own. How it works and is checked is in [docs/android.md](docs/android.md).

The image also contains Debian and Node. So publish a new version now and then, even if nothing has changed here, to pass on their security updates.

Texts of the app are written in English in the code, as `` t`Deleted “${name}”.` ``, and in German in `web/src/de.ts`. The tests fail if a
text is not marked, has no German version or is no longer used. Messages of the server stay English and are translated in the browser.

## Good to know before you change something

- Notes must never get lost. Every write to WebDAV carries the ETag the change started from, see *How saving works* in the README.
- An older version has to start with the database of a newer one, so that an update can be taken back. Only add new tables, never columns, and don't change what is there.
- Tests and examples use made-up data only. For addresses take `example.com`, `192.0.2.x`, `198.51.100.x` or `203.0.113.x`, which belong to nobody.
- Settings of your own installation belong in `.env`, `compose.override.yaml` or `deploy/deploy.conf`. Git ignores all three.
