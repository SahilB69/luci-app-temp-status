# luci-app-temp-status

Temperature sensors data for the LuCI status page (OpenWrt >= 22.03), customized from [gSpotx2f/luci-app-temp-status](https://github.com/gSpotx2f/luci-app-temp-status).

**Dependencies:** `ucode`, `ucode-mod-fs`

## Changes from upstream

- **English-only:** Removed non-English `po/` translation files.
- **Cleaner sensor detection & naming:**
  - Skips `phy0` (`*phy0`) sensors.
  - Renames `phy1` (`*phy1`) to `wifi`.
  - Renames `cpu_thermal` / `cpu-thermal` to `cpu`.
  - Omits the `/ temp1` suffix when a sensor has a single `temp*_input` source.

## Manual installation

Copy `root/*` and `htdocs/*` to the router (`/` and `/www/` respectively), then clear LuCI's cache and restart `rpcd`:

```sh
cp -a root/. /
cp -a htdocs/. /www/
rm -rf /tmp/luci-indexcache* /tmp/luci-modulecache
/etc/init.d/rpcd restart
```
