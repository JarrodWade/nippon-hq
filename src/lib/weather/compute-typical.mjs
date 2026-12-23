#!/usr/bin/env node
/**
 * Recompute typical May/July figures from Open-Meteo archive (2014–2023).
 * Run from repo root: node src/lib/weather/compute-typical.mjs
 */
const cities = [
  { name: "Tokyo", lat: 35.6895, lon: 139.6917 },
  { name: "Kyoto", lat: 35.0116, lon: 135.7681 },
  { name: "Osaka", lat: 34.6937, lon: 135.5023 },
];
const fromYear = 2014;
const toYear = 2023;

async function monthStats(lat, lon, month) {
  const dailyMax = [];
  const dailyMin = [];
  const monthlyRain = [];
  for (let year = fromYear; year <= toYear; year++) {
    const dim = new Date(year, month, 0).getDate();
    const start = `${year}-${String(month).padStart(2, "0")}-01`;
    const end = `${year}-${String(month).padStart(2, "0")}-${String(dim).padStart(2, "0")}`;
    const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${lat}&longitude=${lon}&start_date=${start}&end_date=${end}&daily=temperature_2m_max,temperature_2m_min,precipitation_sum&timezone=Asia%2FTokyo`;
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    const j = await res.json();
    const d = j.daily;
    for (let i = 0; i < d.time.length; i++) {
      dailyMax.push(d.temperature_2m_max[i]);
      dailyMin.push(d.temperature_2m_min[i]);
    }
    monthlyRain.push(d.precipitation_sum.reduce((a, b) => a + b, 0));
  }
  const avg = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const round1 = (n) => Math.round(n * 10) / 10;
  return {
    highC: round1(avg(dailyMax)),
    lowC: round1(avg(dailyMin)),
    rainfallMm: round1(avg(monthlyRain)),
  };
}

const out = {};
for (const c of cities) {
  out[c.name] = {
    May: await monthStats(c.lat, c.lon, 5),
    July: await monthStats(c.lat, c.lon, 7),
  };
  console.error("done", c.name);
}
console.log(JSON.stringify({ fromYear, toYear, cities: out }, null, 2));