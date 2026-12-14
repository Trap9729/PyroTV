# PyroTV quick start: set up and update a Raspberry Pi

The short version of [deploy/README.md](../deploy/README.md), which explains the
reasons and the details.

> **Not yet tested on a real Pi.** The scripts were written on a PC. Expect to
> fix things on the first install, and follow "Verify on the Pi" in
> `deploy/README.md`.

Commands are typed on the Pi over SSH unless a step says otherwise.

## The one rule

In the shop, the system part of the card is **read-only**: anything you change
there is gone after a reboot. Films, images and settings live on a separate
`/data` partition and are always saved.

So to change the software or its configuration: **unlock, reboot, change, lock,
reboot.** To add films or change settings in the app, you do not need to unlock.

## Set up a new Pi

### You need

- Raspberry Pi 4B, its power supply, and an SD card (the installer gives the
  system 12 GiB and the rest to your films)
- Touchscreen (HDMI plus USB cable), and optionally a TV
- Internet for the Pi during the install (Ethernet is simplest)
- A PC with Raspberry Pi Imager

### 1. Flash the card (on the PC)

In Imager, choose **Raspberry Pi OS (other)** then
**Raspberry Pi OS (Legacy, 64-bit) Lite**. It must be **Bookworm**. The default
image is a newer release (Trixie) and the installer refuses it.

In the OS customisation, set a user name and password, enable SSH, and set up
Wi-Fi if you are not using Ethernet. Do not use `pyrotv` as the user name: the
installer creates that user for the kiosk, which should not have your sudo
rights.

### 2. Edit one line before the first boot (on the PC)

Put the card back in the PC and open `cmdline.txt` on the `bootfs` drive. Delete
exactly this, keep the file as one line, and save:

```
init=/usr/lib/raspberrypi-sys-mods/firstboot
```

**Do not skip this.** Otherwise the first boot fills the whole card and there is
no room for the films. The only fix then is to flash again.

If `bootfs` has a `custom.toml` file instead of `firstrun.sh`, see step 2 under
"Install from scratch" in `deploy/README.md`.

### 3. Connect and boot

Plug the touchscreen into the micro-HDMI port next to the power socket, the TV
(if any) into the other one, then power on. Wait a minute or two and connect from
the PC:

```bash
ssh <user>@<pi address>
```

### 4. Get the app

```bash
sudo apt update && sudo apt install -y git
git clone https://github.com/Trap9729/PyroTV.git ~/PyroTV
cd ~/PyroTV
```

### 5. Install, unlocked for now

```bash
sudo ./deploy/install.sh --dry-run    # shows the plan, changes nothing
sudo ./deploy/install.sh --dev        # type YES when asked
sudo reboot
```

`--dev` leaves the card writable so you can finish the setup. The touchscreen
should now show the setup wizard.

### 6. Set up sound

List the audio outputs:

```bash
sudo -u pyrotv XDG_RUNTIME_DIR=/run/user/$(id -u pyrotv) pactl list short sinks
```

Put the HDMI name (TV) and the headphone jack name (shop speakers) into
`/etc/pyrotv.env`:

```bash
sudo nano /etc/pyrotv.env       # PYROTV_SINK_HDMI= and PYROTV_SINK_JACK=
sudo systemctl restart pyrotv
```

If you skip this, the app never switches sound between TV and speakers.

### 7. Add the films and images

Put them on a USB stick (exFAT or FAT32), named as in
`catalogue/catalogue.json`. Plug it into the Pi and choose
**Importera från USB** in the setup wizard or in Settings. Only files listed in
the catalogue are copied, and no restart is needed.

Then finish the wizard: shop name, manufacturers and pieces.

### 8. Lock the Pi for the shop

```bash
cd ~/PyroTV
sudo ./deploy/install.sh        # same installer, without --dev
sudo reboot
```

After the reboot, check the result:

```bash
sudo /opt/pyrotv/deploy/overlay.sh status
```

You want the overlay **active** and `/data` shown as **ext4**. If `/data` shows
as `overlay`, stop: films and settings would be lost on reboot.

Before the Pi leaves your workshop, make sure the SSH password is strong, because
phones on the Pi's hotspot can reach SSH. More in "Before the shop install" in
`deploy/README.md`.

## Update a Pi

The Pi needs internet for this. In the shop, plug in Ethernet.

**Before you start**, save the shop's settings to a USB stick: **Spara till USB**
in Settings.

### 1. Unlock

```bash
sudo /opt/pyrotv/deploy/overlay.sh disable && sudo reboot
```

### 2. Update

```bash
cd ~/PyroTV
git log -1 --oneline            # note this, in case you need to go back
sudo ./deploy/update.sh         # downloads the new version and restarts the app
```

### 3. Lock again

```bash
sudo ./deploy/overlay.sh enable && sudo reboot
```

Then check with `sudo /opt/pyrotv/deploy/overlay.sh status`.

### What `update.sh` does and does not do

It updates the app, the catalogue, the service and the kiosk configuration. It
keeps your films, images, settings and `/etc/pyrotv.env`.

It does **not** install new system packages or recreate the hotspot. If a release
needs either, run the full installer instead of `update.sh` in step 2, then
reboot (it locks the Pi itself, so skip step 3):

```bash
cd ~/PyroTV
git pull --ff-only
sudo ./deploy/install.sh
sudo reboot
```

### Only new films?

No unlocking needed: use **Importera från USB** in Settings.

New *pieces* must first be in `catalogue/catalogue.json` in the repository. Update
the Pi as above, then import their films. A catalogue edited only on the Pi is
overwritten by the next update.

### Go back to the previous version

With the Pi unlocked, using the code you noted in step 2:

```bash
cd ~/PyroTV
git checkout <code>
sudo ./deploy/update.sh --no-pull
```

Lock the Pi again. Before the next normal update, run `git checkout main`.

## If something is wrong

| Problem | What to do |
|---|---|
| "PyroTV-tjänsten startar inte" on screen | `journalctl -u pyrotv`, then `findmnt /data` (usually `/data` did not mount) |
| `update.sh` says the overlay is active | Do "Unlock" first |
| A change disappeared after a reboot | The Pi was locked when you made it. Unlock, redo it, lock |
| A film does not show | **Diagnostik** in Settings lists the missing files. Check the name |
| Installer says the root fills the card | Flash again and do step 2 of the setup |
| Taps land in the wrong place | `sudo -u pyrotv python3 /opt/pyrotv/deploy/touch-calibrate.py`, then tap the four corners |
| Pi does not boot | Put the card in a PC and remove `overlayroot=tmpfs:recurse=0` from `cmdline.txt` |

Always lock and unlock with `overlay.sh`, never through `raspi-config`.
