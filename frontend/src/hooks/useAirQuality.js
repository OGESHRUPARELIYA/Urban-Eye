/**
 * URBAN EYE — useAirQuality
 *
 * Live AQI + pollutant breakdown for the city, pulled from Open-Meteo's
 * Air Quality API (free, no API key). Refreshes every 10 minutes.
 * Same safety-net shape as useWeather: `status` tells the UI whether to
 * show real numbers, a loading state, or a quiet offline notice.
 */

import { useState, useEffect, useRef } from 'react';
import { NODE_LOCATION } from '../config.js';

const REFRESH_MS = 10 * 60 * 1000; // 10 min

// US AQI breakpoints → category label + theme color
const AQI_BANDS = [
  { max: 50,  label: 'Good',                          color: 'var(--t-00ff88, #00ff88)' },
  { max: 100, label: 'Moderate',                       color: 'var(--t-ffcc00, #ffcc00)' },
  { max: 150, label: 'Unhealthy (Sensitive Groups)',   color: 'var(--t-ff8040, #ff8040)' },
  { max: 200, label: 'Unhealthy',                      color: 'var(--t-ff4444, #ff4444)' },
  { max: 300, label: 'Very Unhealthy',                 color: 'var(--t-c040ff, #c040ff)' },
  { max: Infinity, label: 'Hazardous',                 color: '#880022' },
];

export function aqiMeta(aqi) {
  if (aqi == null) return { label: '—', color: '#556' };
  return AQI_BANDS.find(b => aqi <= b.max) || AQI_BANDS[AQI_BANDS.length - 1];
}

// Weather codes (Open-Meteo WMO) that physically cap how far you can see,
// independent of particulate haze — fog and heavy precipitation block
// sightlines directly. Caps are expressed in km and are deliberately kept
// under the 1km reference distance below, so rain/fog actually pull the
// displayed percentage down instead of being swallowed by the 100% ceiling.
const FOG_CODES   = [45, 48];
const HEAVY_CODES = [65, 82, 95, 96, 99];
const MOD_CODES   = [61, 63, 80, 81];
const LIGHT_CODES = [51, 53, 55, 71, 73];

/**
 * Derives a visibility estimate (km) from particulate concentration and
 * current weather, rather than reading a raw sensor value:
 *  1) Koschmieder-style approximation: denser PM2.5/PM10 haze scatters
 *     light and shortens the sightline (visibility ∝ 1 / particulate load).
 *  2) Weather conditions apply a hard cap on top of that — fog or heavy
 *     rain blocks the view regardless of how clean the air is.
 *  3) High humidity nudges visibility down further (mist/haze forms above
 *     ~80% RH even without active precipitation).
 */
function deriveVisibilityKm({ pm25, pm10, weatherCode, humidity }) {
  const particulateLoad = Math.max(pm25, pm10 * 0.5, 1);
  let km = Math.min(50, 3000 / particulateLoad); // clean-air ceiling ~50km

  let weatherCapKm = km;
  if (FOG_CODES.includes(weatherCode))        weatherCapKm = Math.min(weatherCapKm, 0.15);
  else if (HEAVY_CODES.includes(weatherCode)) weatherCapKm = Math.min(weatherCapKm, 0.35);
  else if (MOD_CODES.includes(weatherCode))   weatherCapKm = Math.min(weatherCapKm, 0.55);
  else if (LIGHT_CODES.includes(weatherCode)) weatherCapKm = Math.min(weatherCapKm, 0.75);

  if (humidity >= 90)      weatherCapKm *= 0.7;
  else if (humidity >= 80) weatherCapKm *= 0.85;

  return Math.max(0, Math.min(km, weatherCapKm));
}

export function useAirQuality(lat = NODE_LOCATION.lat, lng = NODE_LOCATION.lng) {
  const [aqi, setAqi] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ok | error
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    let timer;

    // reference distance for a "100% visibility" reading — 1km radius
    // around the junction, as requested
    const MAX_VISIBILITY_M = 1000;

    const fetchAqi = async () => {
      try {
        const aqUrl = `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${lat}&longitude=${lng}` +
          `&current=us_aqi,pm2_5,pm10,ozone,carbon_monoxide&timezone=auto`;
        const wxUrl = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
          `&current=weather_code,relative_humidity_2m&timezone=auto`;
        const [aqRes, wxRes] = await Promise.all([fetch(aqUrl), fetch(wxUrl)]);
        if (!aqRes.ok || !wxRes.ok) throw new Error('bad response');
        const [json, wxJson] = await Promise.all([aqRes.json(), wxRes.json()]);
        if (!aliveRef.current) return;

        const pm25 = json.current.pm2_5;
        const pm10 = json.current.pm10;
        const weatherCode = wxJson.current?.weather_code;
        const humidity = wxJson.current?.relative_humidity_2m ?? 50;
        const visibilityKm = deriveVisibilityKm({ pm25, pm10, weatherCode, humidity });
        const visibilityM = visibilityKm * 1000;

        setAqi({
          aqi: Math.round(json.current.us_aqi),
          pm25: Math.round(pm25),
          pm10: Math.round(pm10),
          ozone: Math.round(json.current.ozone),
          co: Math.round(json.current.carbon_monoxide),
          visibilityPct: Math.min(100, Math.round((visibilityM / MAX_VISIBILITY_M) * 100)),
        });
        setStatus('ok');
      } catch {
        if (!aliveRef.current) return;
        setStatus('error');
      } finally {
        timer = setTimeout(fetchAqi, REFRESH_MS);
      }
    };

    fetchAqi();
    return () => { aliveRef.current = false; clearTimeout(timer); };
  }, [lat, lng]);

  return { aqi, status };
}
