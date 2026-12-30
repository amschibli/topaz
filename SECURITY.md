# Security

## Reporting a problem

Please don't open a public issue. Use **Report a vulnerability** in the Security tab of this repository on GitHub, and describe how to reproduce it.
Fixes go into the newest version only.

## What Topaz protects, and what it doesn't

- **Whoever controls the server can read everything.** Notes that Topaz keeps itself are plain files on its disk. Passwords for Nextcloud and keys for AI services are encrypted in the database, but the key that
  unlocks them lies next to it, because the server needs both. The same goes for the nightly backups. The encrypted copy in another place only opens with your passphrase.
- **Notes are stored unencrypted in each browser**, so that they work offline. Logging out removes them. Use the disk encryption of your devices.
- **Accounts are made for people who trust each other.** The addresses of notes, calendars, copies, AI servers and connections (grammar, issues, mail, own tools) are called from the server, so whoever is
  logged in can make it connect to any address it can reach. Before you let others in, restrict that with a firewall.
- **Logins** are limited to ten wrong attempts in five minutes for each address. This only counts real clients if
  [the proxy is set up right](docs/install.md#tell-topaz-which-proxy-to-believe); `deploy/check-login-limit.sh` checks it. Passkeys are possible, but there is no second step after the password.
- **Notes can contain instructions** that somebody else wrote, above all those made from mails. An AI that reads them could follow them. Changes suggested by the AI in Topaz are never
  written without your approval (except when you explicitly enable Claude Code's desktop full-mode auto mode for a chat), and other tools with an access token follow their own rules.
- **Tools for the AI** (your MCP servers) ask before each use, because a note or an answer could talk the AI into using them, or into sending them something from your notes. Always allow only those
  that just read. See [docs/own-tools.md](docs/own-tools.md#what-can-go-wrong).

If you can, keep Topaz inside your own network or behind a VPN. Checks that must stay are in `server/test/security.test.ts` and `web/test/security.test.ts`.
