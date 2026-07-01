const CONFIG = {
  OWM_API_KEY: "OWM_API_KEY",
  OWM_LAT: 0.000000,
  OWM_LON: 0.000000,
  OWM_CITY_NAME: "City Name",
  OWM_UNITS: "metric",
  OWM_LANG: "pl",

  HA_URL: "HOME_ASSISTANT_URL",
  HA_TOKEN: "HOME_ASSISTANT_TOKEN",

  HA_ENTITIES: [
    { entity_id: "sensor.stacja_pogodowa_temperatura_dwor", label: "Temperatura dwor", unit: "°C", icon: "🌡️" },
    { entity_id: "sensor.stacja_pogodowa_wilgotnosc_dwor", label: "Wilg. dwór", unit: "%", icon: "💧" },
    { entity_id: "sensor.stacja_pogodowa_pm2_5", label: "PM2.5", unit: "µg/m³", icon: "🌫️" },
    { entity_id: "sensor.stacja_pogodowa_pm10", label: "PM10", unit: "µg/m³", icon: "🌫️" }
  ],

  REFRESH_INTERVAL_OWM_MS: 600000,
  REFRESH_INTERVAL_HA_MS: 600000,

  SHOW_SECONDS: true
};