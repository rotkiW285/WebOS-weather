# LG webOS Weather App

A smart weather application integrating OpenWeatherMap forecasts and local sensors from Home Assistant. Designed specifically for LG webOS smart TVs.
![preview](preview.png)
## Requirements

1. **Node.js** environment (version 14.x or newer recommended).
2. LG **webOS CLI** tools. Install globally via npm:
   ```bash
   npm install -g @webos-tools/cli
   ```
3. A registered and active **LG Developer** account.
4. The **Developer Mode** app installed on your TV from the LG Content Store.

## Configuration (config.js)

Before building the app, you need to configure your API keys, coordinates, and Home Assistant connection in `config.js`.

```javascript
const CONFIG = {
  // OpenWeatherMap settings
  OWM_API_KEY: "OWM_API_KEY",
  OWM_LAT: 0.000000,
  OWM_LON: 0.000000,
  OWM_CITY_NAME: "City Name",
  
  // Home Assistant settings
  HA_URL: "http://192.168.X.X:8123", // Use raw local IP to avoid webOS SSL/SNI issues
  HA_TOKEN: "your_long_lived_access_token",
  
  // ...
}
```

### Important Notes on Home Assistant Connection:
- **Use local IP instead of domain:** LG webOS has a very strict web engine. If you use a domain with a Let's Encrypt or self-signed certificate, the TV might reject the connection (`Failed to fetch` / `ERR_SSL_UNRECOGNIZED_NAME_ALERT`). Using the direct `http://<IP>:8123` address bypasses these SSL/SNI problems entirely.
- **CORS requirements:** Home Assistant blocks external requests by default. You MUST enable CORS in your Home Assistant `configuration.yaml` file for this app to fetch data:
  ```yaml
  http:
    cors_allowed_origins:
      - "*"
  ```
  *(Remember to completely restart Home Assistant after adding this to apply the HTTP component changes).*

## TV Preparation (Developer Mode)

1. Install the **Developer Mode** application from the LG Content Store on your TV.
2. Open it and log in with your LG Developer account.
3. Turn on the **Dev Mode Status** toggle (this requires a TV reboot).
4. Turn on the **Key Server** toggle in the same app.

## Connecting your PC to the TV

Your TV and PC must be connected to the same local network (LAN).

1. Add your TV as a new device on your computer (replace the names/IPs with the ones shown in the Developer Mode app on your TV):
   ```bash
   ares-setup-device
   ```
   *An interactive menu will appear. Choose "add", give your device a name (e.g., `my-tv`), and provide its IP address. You can leave the SSH ports empty (defaults to 9922).*

2. Generate an SSH key and pair it with your TV (enable `Key Server` on tv and enter the Passphrase displayed on your TV screen when prompted):
   ```bash
   ares-novacom --getkey -d my-tv
   ```

## Building the Application (.ipk)

To build the `.ipk` package, run the `ares-package` command in the root directory:

```bash
ares-package --no-minify app
```

This command will generate an installation file `com.rotkiw285.weather_1.0.0_all.ipk`.

## Installation and Launch

Install the generated package on your configured TV (make sure to use the exact generated .ipk file name):

```bash
ares-install com.rotkiw285.weather_1.0.0_all.ipk -d my-tv
```

You can launch the app by clicking its tile on the TV's home bar, or directly from your terminal:

```bash
ares-launch com.rotkiw285.weather -d my-tv
```

## Debugging / Console

If you encounter any communication errors (e.g., CORS or SSL issues with Home Assistant), you can access Chrome's Developer Tools directly for your TV using:

```bash
ares-inspect -d my-tv com.rotkiw285.weather
```
This will generate a link. Open it in your computer's browser to get full access to the Console and Network tabs for your running TV app.
