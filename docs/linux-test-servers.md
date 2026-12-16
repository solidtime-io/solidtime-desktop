# Linux test servers

Throwaway Hetzner Cloud VMs for testing activity tracking on real Linux desktops, reached from a Mac over RDP through an SSH tunnel. RDP is never exposed publicly: the firewall only allows port 22.

| Server | Desktop | RDP server | Local port |
| --- | --- | --- | --- |
| `st-linux-test` | Ubuntu 24.04, GNOME 46, Wayland | gnome-remote-desktop (system mode, GDM remote login) | 33389 |
| `st-kde-test` | Ubuntu 26.04 + `kubuntu-desktop`, Plasma 6.6, Wayland | KRdp 6.6.4 (patched, see below) | 33390 |

Both use the `hcloud` CLI context `solidtime`, type cpx32 in nbg1 (about €0.068/h plus €0.60/month for the IPv4). Servers bill until deleted, even when powered off.

## Local files (per server)

- `~/.ssh/<server>`: SSH key used only for that server (also uploaded to Hetzner under the same name).
- `~/.ssh/<server>.conf`: SSH config with `UserKnownHostsFile ~/.ssh/known_hosts_<server>` and the RDP `LocalForward`.
- `~/.ssh/<server>-password.txt` (mode 600): password of the `tester` user. Never paste it anywhere.

Example config (`~/.ssh/st-kde-test.conf`):

```
Host st-kde-test
  HostName <ip from `hcloud server list`>
  User root
  IdentityFile ~/.ssh/st-kde-test
  IdentitiesOnly yes
  UserKnownHostsFile ~/.ssh/known_hosts_st_kde_test
  StrictHostKeyChecking accept-new
  LocalForward 33390 127.0.0.1:3389
  ExitOnForwardFailure yes
  ServerAliveInterval 30
```

## Connecting

```bash
ssh -F ~/.ssh/st-kde-test.conf -N st-kde-test   # keep running: opens the tunnel
sdl-freerdp /v:127.0.0.1:33390 /u:tester /p:"$(cat ~/.ssh/st-kde-test-password.txt)" /cert:ignore /size:1600x1000 /smart-sizing +clipboard
```

For a root shell use `ssh -F ~/.ssh/st-kde-test.conf -o ClearAllForwardings=yes st-kde-test`.

Client notes:

- Use `sdl-freerdp` from Homebrew (FreeRDP 3.26 works).
- Microsoft's Windows App fails on both: on GNOME at the GDM session handover, on KRdp at NLA (`Could not find user in SAM database`). FreeRDP 3.33 fails KRdp's NLA the same way.
- KRdp cannot change resolution on the fly, so `/dynamic-resolution` does nothing. Use `/smart-sizing` and set the server's output to a matching mode (see below).
- Close FreeRDP windows you opened for testing. A forgotten client holds the RDP session and the next connection shows a black screen.

## Building solidtime on a server

From a checkout (any worktree), on the server: Node 22 from NodeSource, then

```bash
git archive --format=tar.gz -o /tmp/solidtime.tar.gz origin/main     # on the Mac
scp -F ~/.ssh/st-kde-test.conf -o ClearAllForwardings=yes /tmp/solidtime.tar.gz st-kde-test:/root/
# on the server
mkdir -p /root/solidtime && tar xzf /root/solidtime.tar.gz -C /root/solidtime && cd /root/solidtime
npm ci --min-release-age=0
npx electron-vite build
npx electron-builder --linux deb --x64 --publish never   # ends with "Cannot read properties of null (reading 'channel')"; dist/solidtime-amd64.deb is already written
apt-get install -y ./dist/solidtime-amd64.deb
```

The "Unsupported provider" updater error in the app log is expected for `--publish never` builds.

Start solidtime inside the logged-in desktop session from an SSH shell (inherits the session's Wayland and D-Bus environment):

```bash
sudo -u tester XDG_RUNTIME_DIR=/run/user/1000 DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus \
  systemd-run --user --unit=solidtime-$(date +%s) /opt/solidtime/solidtime        # .deb
#  ... /usr/bin/flatpak run io.solidtime.Solidtime                                # Flatpak
```

Logs: `~tester/.config/solidtime/logs/main.log` (.deb) or `~tester/.var/app/io.solidtime.Solidtime/config/solidtime/logs/main.log` (Flatpak).

## st-kde-test (KDE Plasma Wayland)

KDE tracking (`src/main/activity/kwinBackend.ts`) is used when `XDG_SESSION_TYPE=wayland` and `XDG_CURRENT_DESKTOP` contains `KDE`. It loads its own KWin script over the session D-Bus (`org.kde.KWin /Scripting`), so nothing extra needs installing. It needs a real Plasma Wayland session, which rules out xrdp (X11).

Setup, as root:

```bash
apt-get update && apt-get -y upgrade
apt-get install -y kubuntu-desktop krdp ufw flatpak
useradd -m -s /bin/bash -G sudo tester && chpasswd <<< "tester:<password>"
ufw default deny incoming && ufw allow 22/tcp && ufw --force enable
systemctl set-default graphical.target
```

Session (all files owned by `tester`):

- `/etc/sddm.conf.d/autologin.conf`: `[Autologin] User=tester Session=plasma Relogin=true`, so a Plasma Wayland session is always running.
- `~/.config/kscreenlockerrc`: `Autolock=false`, `LockOnResume=false`. `~/.config/powerdevilrc`: no display off, no suspend.
- `~/.config/kxkbrc`: `Options=altwin:ctrl_win`, so the Mac's Cmd key works as Ctrl (copy/paste).
- Output size: `kscreen-doctor output.1.addCustomMode.1600.1000.60000.full`, then `kscreen-doctor output.1.mode.<id>` (run as tester with `WAYLAND_DISPLAY=wayland-0`).

KRdp runs as tester's user unit `app-org.kde.krdpserver.service` (enabled via a symlink in `~/.config/systemd/user/plasma-workspace.target.wants/`), with a drop-in `~/.config/systemd/user/app-org.kde.krdpserver.service.d/override.conf`:

```ini
[Service]
EnvironmentFile=%h/.config/krdp.env
ExecStart=
ExecStart=/usr/bin/krdpserver --address 127.0.0.1 --port 3389 --certificate %h/.local/share/krdp/krdp.crt --certificate-key %h/.local/share/krdp/krdp.key -u ${KRDP_USER} -p ${KRDP_PW}
Restart=always
RestartSec=3
```

- `~/.config/krdp.env` (mode 600): `KRDP_USER=tester` and `KRDP_PW=<password>`.
- KRdp refuses to start without a TLS certificate: `openssl req -x509 -newkey rsa:2048 -nodes -days 3650 -subj /CN=st-kde-test -keyout krdp.key -out krdp.crt`.
- Pre-authorize the portal so no permission dialog appears: `flatpak permission-set kde-authorized remote-desktop org.kde.krdpserver yes` and the same for `screencast` (as tester, with the session bus).

KRdp modes, as tested:

- Portal mode (default): picture and input work, but stock KRdp never sets `cursor_mode`, so the portal default (hidden) leaves the client with no cursor.
- `--plasma`: black screen unless `--monitor 0` is given; with it the cursor shows but mouse input did not work.

Fix used: rebuild KRdp with one line in `src/PortalSession.cpp`, just before `SelectSources`:

```cpp
parameters.insert(QStringLiteral("cursor_mode"), 4u); // METADATA: send cursor to client
```

```bash
# Hetzner's mirror has no source packages, so add Ubuntu's archive as deb-src
cat > /etc/apt/sources.list.d/ubuntu-src.sources <<EOF
Types: deb-src
URIs: http://archive.ubuntu.com/ubuntu
Suites: resolute resolute-updates
Components: main universe
Signed-By: /usr/share/keyrings/ubuntu-archive-keyring.gpg
EOF
apt-get update && mkdir -p /root/krdp-src && cd /root/krdp-src
apt-get source krdp && apt-get build-dep -y krdp
# apply the patch above, then
cd krdp-*/ && dpkg-buildpackage -b -uc -us -j4
dpkg -i ../krdp_*_amd64.deb && apt-mark hold krdp
```

## st-linux-test (GNOME Wayland)

- Ubuntu 24.04 + `ubuntu-desktop-minimal`, GNOME Shell 46.
- RDP via `gnome-remote-desktop --system` with GDM headless remote login for user `tester`. Microsoft's Windows App fails at GNOME's session handover, so use `sdl-freerdp` on local port 33389.
- Hetzner firewall `flatpak-test-ssh-only` allows only port 22.

## Snapshots and cleanup

```bash
hcloud server create-image --type snapshot --description "st-kde-test clean" st-kde-test
hcloud server delete st-kde-test
hcloud ssh-key delete st-kde-test
```
