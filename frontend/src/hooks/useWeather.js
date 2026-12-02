/**
 * URBAN EYE — useWeather
 *
 * Live conditions for the active junction, pulled from Open-Meteo
 * (free, no API key — same approach as the CARTO map tiles). Refreshes
 * every 10 minutes. If the fetch fails, `status` flips to "error" and
 * the UI shows a small offline notice instead of breaking.
 */

import { useState, useEffect, useRef } from 'react';
import { NODE_LOCATION } from '../config.js';

const REFRESH_MS = 10 * 60 * 1000; // 10 min

const WEATHER_META = {
  0: { icon: '☀️', label: 'Clear sky' },
  1: { icon: '🌤️', label: 'Mostly clear' },
  2: { icon: '⛅', label: 'Partly cloudy' },
  3: { icon: '☁️', label: 'Overcast' },
  45: { icon: '🌫️', label: 'Fog' },
  48: { icon: '🌫️', label: 'Rime fog' },
  51: { icon: '🌦️', label: 'Light drizzle' },
  53: { icon: '🌦️', label: 'Drizzle' },
  55: { icon: '🌧️', label: 'Dense drizzle' },
  61: { icon: '🌧️', label: 'Light rain' },
  63: { icon: '🌧️', label: 'Rain' },
  65: { icon: '⛈️', label: 'Heavy rain' },
  71: { icon: '🌨️', label: 'Light snow' },
  73: { icon: '🌨️', label: 'Snow' },
  75: { icon: '❄️', label: 'Heavy snow' },
  80: { icon: '🌧️', label: 'Rain showers' },
  81: { icon: '🌧️', label: 'Rain showers' },
  82: { icon: '⛈️', label: 'Violent showers' },
  95: { icon: '⛈️', label: 'Thunderstorm' },
  96: { icon: '⛈️', label: 'Thunderstorm w/ hail' },
  99: { icon: '⛈️', label: 'Severe thunderstorm' },
};

export function weatherMeta(code) {
  return WEATHER_META[code] || { icon: '🌡️', label: '—' };
}

export function useWeather(lat = NODE_LOCATION.lat, lng = NODE_LOCATION.lng) {
  const [weather, setWeather] = useState(null);
  const [status, setStatus] = useState('loading'); // loading | ok | error
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    let timer;

    const fetchWeather = async () => {
      try {
        const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lng}` +
          `&current=temperature_2m,relative_humidity_2m,weather_code,wind_speed_10m` +
          `&daily=precipitation_probability_max&timezone=auto`;
        const res = await fetch(url);
        if (!res.ok) throw new Error('bad response');
        const json = await res.json();
        if (!aliveRef.current) return;
        setWeather({
          temp: Math.round(json.current.temperature_2m),
          humidity: Math.round(json.current.relative_humidity_2m),
          wind: Math.round(json.current.wind_speed_10m),
          rainChance: json.daily?.precipitation_probability_max?.[0] ?? null,
          code: json.current.weather_code,
        });
        setStatus('ok');
      } catch {
        if (!aliveRef.current) return;
        setStatus('error');
      } finally {
        timer = setTimeout(fetchWeather, REFRESH_MS);
      }
    };

    fetchWeather();
    return () => { aliveRef.current = false; clearTimeout(timer); };
  }, [lat, lng]);

  return { weather, status };
}
