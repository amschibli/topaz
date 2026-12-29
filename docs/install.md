# Installing Topaz

To use Topaz on one computer only, take the [desktop app](desktop.md). It needs nothing of what is below.

You need a computer that stays on. The notes can be on it, too, or in a folder on Nextcloud or another WebDAV server. To use Topaz on other devices
than that computer, you also need a name with HTTPS, see [HTTPS and the reverse proxy](#https-and-the-reverse-proxy).

| Way | Good if |
| --- | --- |
| [The finished image](#the-finished-image) | you have Docker, on a PC or a server. The easiest way |
| [Docker Compose](#docker-compose) | you want to build Topaz yourself, for example with your own changes |
| [Over SSH with the deploy script](#over-ssh-with-the-deploy-script) | Topaz runs on another machine, and a failed update should go back by itself |
| [Without Docker](#without-docker) | you only want Node, for example with systemd |
| [Only the image](#only-the-image) | you have your own way to run containers |

Building takes about 2 GB of memory, running far less. The finished image needs no building.

At the first start Topaz prints a **setup code** into its log. Open the app, enter the code and create your account. Nobody without
access to the log can do that before you. Then connect the folder with your notes.

On the PC, open the address in Chrome or Edge and choose Install to get Topaz as an app. For the phone, see [Topaz on your phone](phone.md).

## The finished image

GitHub builds an image of each version, for ordinary PCs and servers and for ARM, such as a Raspberry Pi with a 64-bit system.

    mkdir topaz
    cd topaz
    curl -fLO https://raw.githubusercontent.com/amschibli/topaz/main/examples/compose.yaml
    docker compose up -d --wait
    docker compose logs topaz         # shows the setup code

Open `http://localhost:18000` on the same computer. Address, port and proxy are in `compose.yaml`; after a change, run `docker compose up -d --wait` again.

- **To update:** `docker compose pull`, then `docker compose up -d --wait`.
- **To go back:** replace `latest` in `compose.yaml` with the number of an earlier version, such as `1.0.0`, then `docker compose up -d --wait`.
- **The data** is in the Docker volume `topaz_data`. `docker compose down` keeps it, `docker compose down -v` deletes it.
- **Coming from a clone of the project?** On the same computer the data stays, because the volume has the same name. Make a backup first, and stop the old one with `docker compose down`.

## Docker Compose

    git clone https://github.com/amschibli/topaz topaz
    cd topaz
    cp .env.example .env              # address, port and proxy; the values in there are fine to try it out
    docker compose up -d --build --wait
    docker compose logs | grep 'Setup code'

Open `http://localhost:18000` on the same computer.

- **To update:** `git pull`, then `docker compose up -d --build --wait`.
- **To go back:** `git checkout` the commit from before, then the same command. An older version can work with the data of a newer one.
- **Changes only for your server**, such as host names, labels or folders, belong in `compose.override.yaml`. Copy
  `compose.override.example.yaml` to begin. Git ignores that file and `.env`, so updates do not touch them.
- **The data** is in the Docker volume `topaz_data`. `docker compose down` keeps it, `docker compose down -v` deletes it.

## Over SSH with the deploy script

`deploy/deploy.sh` runs on your computer and needs only `git`, `ssh` and `tar` there. The server needs Docker.

    cp deploy/deploy.conf.example deploy/deploy.conf     # then fill in your server
    deploy/deploy.sh setup                               # only if the server has no Docker yet, for Debian 12 and 13
    deploy/deploy.sh                                     # builds and starts Topaz, prints the setup code

It sends the last commit of your clone, with the settings from `deploy/deploy.conf` and your `compose.override.yaml` if there is one. Both files stay out
of Git. If the server can only be reached through another machine, enter that one as `JUMP`.

To **update**: `git pull && deploy/deploy.sh`. The script first builds the new version while the old one goes on running. Then it stops the old
one for a few seconds, copies the database (to `/data/before-update`), starts the new one and asks it for the app. If anything of that
fails, the old version comes back with the copied data, and the script shows the reason. It also finishes if your connection breaks; what
it did is in `update.log` in the folder on the server.

If you only notice later that something is wrong, `deploy/deploy.sh back` starts the version from before the last update again, with
everything you have written since. The same command once more takes you forward again.

## Without Docker

Topaz needs Node 24. Node 22.18 or newer also works, but gets no more security updates after April 2027. As root on a Linux server with systemd:

    git clone https://github.com/amschibli/topaz /opt/topaz
    cd /opt/topaz
    npm ci
    npm run build
    useradd --system --home-dir /var/lib/topaz --shell /usr/sbin/nologin topaz
    cp deploy/topaz.service /etc/systemd/system/
    systemctl daemon-reload
    systemctl enable --now topaz
    journalctl -u topaz | grep 'Setup code'

Accounts and settings are in `/var/lib/topaz`. Your own [settings](#settings) belong in `/etc/topaz.env`, one `NAME=VALUE` per line. `node` has to be in
`/usr/bin` or `/usr/local/bin`; a Node from a version manager in somebody's home folder is not found.

- **To update:** `git pull && npm ci && npm run build && systemctl restart topaz`.
- **Password forgotten:** `cd /opt/topaz && runuser -u topaz -- env TOPAZ_DATA=/var/lib/topaz node server/src/password.ts` shows a new one.
- **Without systemd:** `npm run build`, then `npm start`. The data is then in `data` in the folder of the project, unless you set `TOPAZ_DATA`.

## Only the image

    docker run -d --name topaz --restart unless-stopped --cap-drop ALL -p 127.0.0.1:18000:18000 -v topaz-data:/data ghcr.io/amschibli/topaz
    docker logs topaz | grep 'Setup code'

What another platform has to know: the app listens on port 18000, everything it must keep is in `/data`, it runs as user 1000 and
needs no special rights. The image has a health check. Run only one container for each `/data`, because the database is a file.

## HTTPS and the reverse proxy

Browsers only allow installing the app, working offline, the microphone, passkeys and reminders over HTTPS, and Topaz only sends its login
cookie over HTTPS. `localhost` is the exception in Chrome, Edge and Firefox. So for all other devices, put a reverse proxy with a certificate in front of it.

| Proxy | Example |
| --- | --- |
| nginx | [`deploy/proxy/nginx.conf`](../deploy/proxy/nginx.conf) |
| Caddy | [`deploy/proxy/Caddyfile`](../deploy/proxy/Caddyfile) |
| Traefik | [`deploy/proxy/traefik.yaml`](../deploy/proxy/traefik.yaml) |
| Nginx Proxy Manager | [`deploy/proxy/nginx-proxy-manager.conf`](../deploy/proxy/nginx-proxy-manager.conf), and the settings below |

With another proxy, look at four things: uploads up to 200 MB, answers that pause for up to 10 minutes, answers that arrive bit by bit and must not
be collected first, and `X-Forwarded-For` with the real address of the client.

**Nginx Proxy Manager:** scheme `http`, address and port of Topaz, **Cache Assets** off, **Block Common Exploits** off (it rejects some
note names), a certificate with **Force SSL**. Paste the example into the Advanced tab. Without it, NPM believes a made-up `X-Real-IP` header
from any private address, which gets around the login limit and the access lists.

### Tell Topaz which proxy to believe

After ten wrong logins an address has to wait five minutes. For that, Topaz has to know the address of the client, which only the proxy sees. Set
`TOPAZ_TRUST_PROXY` (`PROXY` in `deploy/deploy.conf`) to the address of the proxy **as Topaz sees it**. Without it, all devices share one limit.

To find it, leave it empty at first, open Topaz once through the proxy, and look for `remoteAddress` in the log:

    docker compose logs | grep -o '"remoteAddress":"[^"]*"' | sort | uniq -c

| Where the proxy runs | What Topaz sees |
| --- | --- |
| On another machine | the address of that machine |
| On the same machine, Topaz without Docker | `127.0.0.1` |
| On the same machine, Topaz in Docker | the gateway of the Docker network |
| In Docker too, in the same network | an address that can change, so take the range of the network, such as `172.18.0.0/16` |

Several addresses or ranges can be given with commas. If the proxy is on another machine, also set `TOPAZ_BIND` to `0.0.0.0`, let only the proxy reach
the port, and don't translate addresses (NAT) between the two.

**Check it** from any machine that can reach the name: `deploy/check-login-limit.sh https://topaz.example.com`

### Only in your own network

Topaz does not have to be reachable from the internet. Let the name point to the proxy only in your internal DNS, get the certificate by DNS challenge, and
use a VPN such as WireGuard on the way. If the proxy has an access list, allow networks and not user names: password prompts get in the way of the installed app.
Read [SECURITY.md](../SECURITY.md) before you put it on the internet.

### Connections

If there is a firewall between the parts:

| From | To | For |
| --- | --- | --- |
| The proxy | Topaz, TCP 18000 | the app |
| Topaz | Nextcloud or the WebDAV server, usually TCP 443 | notes and calendar |
| Topaz | the internet, TCP 443, and DNS | AI services, push services of the browsers |
| Topaz | servers of other calendar accounts, usually TCP 443 | more calendars |
| Topaz | your own AI servers, for example TCP 11434 (Ollama) | AI in your network |
| Topaz | your LanguageTool server, for example TCP 8010 | grammar and style |
| Topaz | GitHub, GitLab or Forgejo, usually TCP 443 | issues |
| Topaz | your mail server, TCP 993 or 143 | mails that become notes |
| The server, for building | the internet, TCP 80 and 443, and DNS | Debian, Docker and npm packages |
| Your computer | the server, TCP 22 | the deploy script |

### Grammar server

For the check of grammar and style, Topaz needs a LanguageTool server. The easiest way is to run one next to it: `compose.override.example.yaml` has the lines for it, with the image
[erikvl87/languagetool](https://github.com/Erikvl87/docker-languagetool). It needs about 1 GB of memory. Then enter `http://languagetool:8010` in Topaz, under Settings → Connections.
No port has to be open to the outside, because only Topaz talks to it.

### Claude Code as the AI

Topaz can ask Claude Code on the server instead of an API, with your own sign-in there, for example your Claude subscription. This is off unless you turn it on, and only
**one account** can use it. Anthropic does not allow requests of other people to go through your subscription. The usual image does not have Claude Code in it.

1. Add this to `compose.override.yaml`, with the name of your account in Topaz:

       services:
         topaz:
           build:
             target: with-claude-code
           environment:
             TOPAZ_CLAUDE_CODE: anna
             CLAUDE_CONFIG_DIR: /data/claude-code

2. Start it with `docker compose up -d --build`.
3. Sign in with `docker compose exec topaz claude auth login`. It shows an address to open in your browser. Topaz has no part in this and never sees the sign-in.
4. In Topaz, choose **Claude Code** under Settings → AI.

This builds from the source code. If you use the finished image, replace `build` with these lines, and leave out `image`:

           build:
             dockerfile_inline: |
               FROM ghcr.io/amschibli/topaz
               USER root
               RUN npm install -g @anthropic-ai/claude-code
               USER node

- The sign-in is in the folder `claude-code` of the data volume. Whoever can read it can use your subscription, so keep the volume private.
- For a newer Claude Code, use `docker compose build --no-cache` and start again.
- Without Docker, install Claude Code for the user that runs Topaz, sign in as this user, and set `TOPAZ_CLAUDE_CODE`. If it is not found, also set `TOPAZ_CLAUDE_CODE_PATH`.
- Each answer starts the program, which needs a few hundred MB of memory for that time.

## Settings

These are for the server. Everything else is set in the app.

| Variable | Default | Meaning |
| --- | --- | --- |
| `TOPAZ_TRUST_PROXY` | off | Address of your reverse proxy, see [above](#tell-topaz-which-proxy-to-believe) |
| `TOPAZ_BACKUP_KEEP` | `7` | Days for which nightly backups are kept, `0` for none |
| `TOPAZ_BACKUP_DIR` | `backups` in `TOPAZ_DATA` | Where to put them, for example on another disk |
| `TOPAZ_CLAUDE_CODE` | off | The one account that may use the Claude Code of the server, see [above](#claude-code-as-the-ai) |
| `TOPAZ_CLAUDE_CODE_PATH` | searched | Where the program `claude` is, if Topaz does not find it |
| `TOPAZ_BIND`, `TOPAZ_PORT` | `127.0.0.1`, `18000` | Only for Docker Compose: where the server accepts connections |
| `HOST`, `PORT` | `127.0.0.1`, `18000` | Only without Docker: where to listen |
| `TOPAZ_DATA` | `./data` | Only without Docker: accounts, and the encrypted passwords and keys with the key file that unlocks them. Keep it private |
| `TOPAZ_INSECURE_COOKIE` | off | `1` allows logging in over plain HTTP. For tests only |

`compose.yaml` passes on the first two. Others can be added in `compose.override.yaml`.

## Docker in an LXC container

This works, for example on Proxmox, also in an unprivileged container. It needs the features `nesting=1` and `keyctl=1`. If Docker reports
`ip_unprivileged_port_start: permission denied`, update the host (package `lxc-pve`), then restart the container. Turning off AppArmor, as often
suggested, also works but weakens the isolation.
