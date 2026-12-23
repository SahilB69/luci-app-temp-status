# luci-app-temp-status

Temperature sensors data for the LuCI status page (OpenWrt >= 22.03), customized from [gSpotx2f/luci-app-temp-status](https://github.com/gSpotx2f/luci-app-temp-status).

**Dependencies:** `ucode`, `ucode-mod-fs`

## Changes from upstream

- **English-only:** Removed non-English `po/` translation files.
- **Cleaner sensor detection & naming:**
  - Skips `phy0` (`*phy0`) sensors (hardcoded; note this hides the only Wi-Fi sensor on single-radio devices).
  - Renames `cpu_thermal` / `cpu-thermal` to `cpu`.
- **Hardening & bug fixes:**
  - Restricts `getTempData` RPC paths to `/sys/class/hwmon/hwmon*/temp*_input` and `/sys/class/thermal/thermal_zone*/temp`.
  - Removes `chdir()` side effects inside `rpcd` and removes the legacy `getTempStatus` method.
  - Fixes unescaped sensor tooltips, scoped CSS, SVG duplicate IDs, graph polling/math edge cases, and mobile layout.

## Installation

**From GitHub Releases (OpenWrt 25.12 / `apk`):**

```sh
wget -O /tmp/luci-app-temp-status.apk https://github.com/SahilB69/luci-app-temp-status/releases/download/latest/luci-app-temp-status.apk
apk add --allow-untrusted /tmp/luci-app-temp-status.apk
rm -f /tmp/luci-app-temp-status.apk
/etc/init.d/rpcd restart
```

**Manual installation:**

Copy `root/*` and `htdocs/*` to the router (`/` and `/www/` respectively), then clear LuCI's cache and restart `rpcd`:

```sh
cp -a root/. /
cp -a htdocs/. /www/
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache
/etc/init.d/rpcd restart
```
