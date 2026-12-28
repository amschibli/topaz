# Topaz on your phone

Your phone opens Topaz in the browser and installs it from there, so there is nothing to look for in an app store. Afterwards it has its own icon,
works without a connection and can remind you.

You need Topaz on a computer or server that stays on, see [Installing Topaz](install.md). The [desktop app](desktop.md) works for one computer only, and
a phone cannot reach it.

A phone also needs an address with **HTTPS**. An address such as `http://192.168.1.20:18000` is not enough: browsers then refuse to install the app and to
work offline, and you cannot log in.

| Way | Good if |
| --- | --- |
| [With Tailscale](#with-tailscale) | you have no domain, or want to be done in ten minutes. Nothing is open to the internet |
| [With your own name](#with-your-own-name) | you have a domain and a reverse proxy, or want to depend on no other company |

## With Tailscale

[Tailscale](https://tailscale.com) connects your own devices with each other, wherever they are, and gives the server a name with a certificate. It is a service of a company, and
you need an account there. Your notes go encrypted from device to device.

1. Install Tailscale on the server and on the phone, and log in with the same account on both.
2. In the admin console of Tailscale, open **DNS**, turn on **MagicDNS** if it is off, and choose **Enable HTTPS** below. The name of the server then stands in a
   public list of certificates. So give it a name first that tells nothing about you.
3. On the server, with Topaz on port 18000:

       sudo tailscale serve --bg 18000

   It answers with the address, such as `https://server.your-tailnet.ts.net`. `tailscale serve status` shows it again, and `sudo tailscale serve reset` ends it.
4. Open this address on the phone, and go on with [Install it](#install-it).

Use `serve` and not `funnel`: that one would open Topaz to the whole internet.

On the phone, the VPN of Tailscale has to be on when Topaz syncs. Without it you can still read and write, and Topaz sends the changes later.

After ten wrong logins, all devices have to wait together, because Topaz sees only one address. To change that, see
[Tell Topaz which proxy to believe](install.md#tell-topaz-which-proxy-to-believe); Tailscale is the proxy here.

## With your own name

1. Put a reverse proxy with a certificate in front of Topaz, see [HTTPS and the reverse proxy](install.md#https-and-the-reverse-proxy).
2. Let the name point to the proxy.
   - **Only at home:** enter the name in the DNS of your network, for example in AdGuard Home, Pi-hole or the router. A certificate for it needs the DNS challenge.
   - **On the way, too:** add a VPN such as WireGuard to your network. Many routers have one built in. This is the better choice than opening a port.
   - **From everywhere without a VPN:** then anybody can reach the login page. Read [SECURITY.md](../SECURITY.md) first, use a long password, and update soon when there is a new version.
3. Open the address on the phone. It has to work without a warning about the certificate.

If the name works on the PC but not on the phone, the phone may ask another DNS server. On Android, look at **Private DNS** in the network settings.

## Install it

**Android, with Chrome:** open the address, then the menu with the three dots, **Install and create shortcut** and **Install**. The words can differ a little.
Afterwards Topaz is in the share menu of other apps, too.

**iPhone and iPad, with Safari:** open the address, then **Share** (in newer versions behind the three dots), **Add to Home Screen**, leave **Open as Web App** on, and **Add**. Log in
again there, because it keeps its own data, apart from Safari.

Then, in Topaz on the phone:

- **Settings → Reminders** turns them on for this device. On an iPhone this only works in the installed app.
- **Settings → Account** has **passkeys**, to log in with fingerprint or face.
- Wait until **Synced** is shown before you leave the network for the first time. After that all notes are on the phone. Pictures and PDF files are loaded
  when they are opened; choose the folders to keep offline in Settings → Sync.

## If something does not work

| What you see | Often the reason |
| --- | --- |
| The page does not open | The VPN is off, or the name is not known to the phone. Try it with Wi-Fi first |
| A warning about the certificate | The certificate is your own or out of date. Offline use needs one the phone trusts |
| No **Install** in the menu | The address begins with `http://`, or a private tab is open |
| The login does not stay | The address begins with `http://` |
| "Topaz cannot be reached at the moment" although the page opens | The proxy asks for a password of its own, or blocks some addresses |
