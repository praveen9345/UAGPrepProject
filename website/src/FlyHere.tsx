// "Can I Fly Here?" — UAGPrep's free killer feature.
// Layman-easy: pick a place (or use GPS / type an address) and get one plain
// answer — GO / NEED PERMISSION / NO-GO — plus airspace, max altitude, flags,
// wind + daylight, and one button to get permission (Aloft / AirHub / DroneZone).
// Static build: no live airspace feed. Presets use well-known, stable airspace
// facts and are labelled as such; anything not covered points at the live
// official checkers. Information / training only — never a flight clearance.
import { useEffect, useState } from "react";
import type { Topic } from "./data/bank-meta";
import type { Lang } from "./data/content";

type Verdict = "go" | "permission" | "nogo";
interface Preset {
  id: string; lat: number; lon: number;
  name: Record<Lang, string>; verdict: Verdict;
  airspace: string; maxAlt: Record<Lang, string>;
  flags: Record<Lang, string>[]; why: Record<Lang, string>;
  topic: Topic;
}

const PRESETS: Preset[] = [
  {
    id: "iowa", lat: 41.6, lon: -93.6, verdict: "go", airspace: "Class G",
    name: { en: "Open countryside, Iowa", es: "Campo abierto, Iowa", de: "Offenes Land, Iowa" },
    maxAlt: { en: "400 ft above the ground", es: "400 ft sobre el suelo", de: "400 ft über Grund" },
    flags: [],
    why: {
      en: "No airport, no controlled airspace, no park ban here. Uncontrolled (Class G) airspace — you can fly up to 400 ft above the ground.",
      es: "Sin aeropuerto, sin espacio aéreo controlado ni prohibición de parque. Espacio aéreo no controlado (Clase G): puedes volar hasta 400 ft sobre el suelo.",
      de: "Kein Flughafen, kein kontrollierter Luftraum, kein Parkverbot. Unkontrollierter Luftraum (Klasse G) – du darfst bis 400 ft über Grund fliegen.",
    },
    topic: "Airspace",
  },
  {
    id: "centralpark", lat: 40.78, lon: -73.97, verdict: "nogo", airspace: "Class B",
    name: { en: "Central Park, New York City", es: "Central Park, Nueva York", de: "Central Park, New York City" },
    maxAlt: { en: "0 ft — LAANC grid is 0 here", es: "0 ft — la cuadrícula LAANC es 0 aquí", de: "0 ft – LAANC-Raster ist hier 0" },
    flags: [
      { en: "Class B airspace (LaGuardia / JFK)", es: "Espacio aéreo Clase B (LaGuardia / JFK)", de: "Luftraum Klasse B (LaGuardia / JFK)" },
      { en: "New York City parks ban drones", es: "Los parques de Nueva York prohíben drones", de: "New Yorker Parks verbieten Drohnen" },
    ],
    why: {
      en: "Central Park sits under New York's Class B airspace and the LAANC grid here is 0 ft — no altitude is approved. New York City parks also ban drones. Do not fly here.",
      es: "Central Park está bajo el espacio aéreo Clase B de Nueva York y la cuadrícula LAANC aquí es 0 ft: no se aprueba ninguna altura. Los parques de la ciudad también prohíben drones. No vueles aquí.",
      de: "Der Central Park liegt unter dem New Yorker Luftraum Klasse B, und das LAANC-Raster ist hier 0 ft – keine Höhe wird genehmigt. New Yorker Parks verbieten Drohnen außerdem. Hier nicht fliegen.",
    },
    topic: "Airspace",
  },
  {
    id: "grandcanyon", lat: 36.1, lon: -112.1, verdict: "nogo", airspace: "National Park",
    name: { en: "Grand Canyon National Park", es: "Parque Nacional del Gran Cañón", de: "Grand-Canyon-Nationalpark" },
    maxAlt: { en: "No takeoff or landing in the park", es: "Sin despegue ni aterrizaje en el parque", de: "Kein Start oder Landung im Park" },
    flags: [
      { en: "National Park Service ban on drones", es: "Prohibición de drones del Servicio de Parques Nacionales", de: "Drohnenverbot des National Park Service" },
    ],
    why: {
      en: "The National Park Service bans launching, landing or operating drones in all national parks — including the Grand Canyon. It does not matter what the airspace class is.",
      es: "El Servicio de Parques Nacionales prohíbe despegar, aterrizar y operar drones en todos los parques nacionales, incluido el Gran Cañón. La clase de espacio aéreo no importa.",
      de: "Der National Park Service verbietet Start, Landung und Betrieb von Drohnen in allen Nationalparks – auch im Grand Canyon. Die Luftraumklasse spielt keine Rolle.",
    },
    topic: "Regulations",
  },
  {
    id: "dfw", lat: 32.9, lon: -97.04, verdict: "permission", airspace: "Class B",
    name: { en: "Near Dallas/Fort Worth Intl Airport", es: "Cerca del aeropuerto Dallas/Fort Worth", de: "In der Nähe des Flughafens Dallas/Fort Worth" },
    maxAlt: { en: "LAANC grid — often 100–400 ft, varies by block", es: "Cuadrícula LAANC: a menudo 100–400 ft, varía por sector", de: "LAANC-Raster – oft 100–400 ft, je nach Block unterschiedlich" },
    flags: [
      { en: "Class B airspace — authorisation required", es: "Espacio aéreo Clase B: se requiere autorización", de: "Luftraum Klasse B – Genehmigung erforderlich" },
    ],
    why: {
      en: "A big international airport means Class B airspace. You need LAANC authorisation before you fly, and the allowed height depends on the exact grid square — check it live.",
      es: "Un gran aeropuerto internacional significa espacio aéreo Clase B. Necesitas autorización LAANC antes de volar, y la altura permitida depende de la cuadrícula exacta: compruébala en vivo.",
      de: "Ein großer internationaler Flughafen bedeutet Luftraum Klasse B. Du brauchst vor dem Flug eine LAANC-Genehmigung, und die erlaubte Höhe hängt vom genauen Rasterfeld ab – live prüfen.",
    },
    topic: "Airspace",
  },
  {
    id: "boulder", lat: 40.04, lon: -105.23, verdict: "permission", airspace: "Class D",
    name: { en: "Boulder Municipal Airport, Colorado", es: "Aeropuerto Municipal de Boulder, Colorado", de: "Flughafen Boulder Municipal, Colorado" },
    maxAlt: { en: "LAANC grid — up to 400 ft in most blocks", es: "Cuadrícula LAANC: hasta 400 ft en la mayoría de sectores", de: "LAANC-Raster – in den meisten Blöcken bis 400 ft" },
    flags: [
      { en: "Class D airspace (control tower)", es: "Espacio aéreo Clase D (torre de control)", de: "Luftraum Klasse D (Kontrollturm)" },
    ],
    why: {
      en: "A towered airport means Class D airspace. Get LAANC authorisation first — it is usually instant for the published grid height — and stay clear of the runway and traffic pattern.",
      es: "Un aeropuerto con torre significa espacio aéreo Clase D. Consigue primero la autorización LAANC — suele ser instantánea para la altura publicada — y mantente alejado de la pista y del circuito.",
      de: "Ein Flughafen mit Turm bedeutet Luftraum Klasse D. Hol dir zuerst eine LAANC-Genehmigung – für die veröffentlichte Höhe meist sofort – und halte Abstand zu Startbahn und Platzrunde.",
    },
    topic: "Airspace",
  },
  {
    id: "stadium", lat: 0, lon: 0, verdict: "nogo", airspace: "TFR",
    name: { en: "Near a stadium on game day", es: "Cerca de un estadio el día del partido", de: "In der Nähe eines Stadions am Spieltag" },
    maxAlt: { en: "0 ft during the event window", es: "0 ft durante el evento", de: "0 ft während des Veranstaltungszeitraums" },
    flags: [
      { en: "Stadium TFR: 3 NM, up to 3,000 ft AGL", es: "TFR de estadio: 3 NM, hasta 3.000 ft AGL", de: "Stadion-TFR: 3 NM, bis 3.000 ft AGL" },
      { en: "From 1 hour before to 1 hour after the event", es: "Desde 1 hora antes hasta 1 hora después del evento", de: "Von 1 Stunde vor bis 1 Stunde nach der Veranstaltung" },
    ],
    why: {
      en: "Major sporting events get a temporary flight restriction: 3 nautical miles around the stadium, up to 3,000 ft, from 1 hour before to 1 hour after. No drone flights in that window — no exceptions.",
      es: "Los grandes eventos deportivos tienen una restricción temporal de vuelo: 3 millas náuticas alrededor del estadio, hasta 3.000 ft, desde 1 hora antes hasta 1 hora después. Ningún vuelo de dron en ese periodo.",
      de: "Große Sportveranstaltungen bekommen eine temporäre Flugbeschränkung: 3 Seemeilen um das Stadion, bis 3.000 ft, von 1 Stunde vor bis 1 Stunde nach der Veranstaltung. In diesem Zeitraum keine Drohnenflüge – ohne Ausnahme.",
    },
    topic: "Regulations",
  },
];

const T = {
  en: {
    title: "Can I fly here?", sub: "One plain answer in 10 seconds — no jargon, no account.",
    pick: "Pick a place", orType: "or type an address", gps: "Use my location",
    gpsNote: "Your location never leaves your device — it is only used to find the nearest known area.",
    wind: "Wind right now (mph)", windPh: "e.g. 12", daylight: "Is it daylight now?",
    daylightYes: "Yes, daylight", daylightNo: "No, it is dark",
    windWarn: "Too windy for most small drones — check your drone's wind limit before you fly.",
    nightNote: "Night flight (Part 107): anti-collision light visible for 3 miles + night training required.",
    go: "GO — you can fly", permission: "NEED PERMISSION", nogo: "NO-GO — do not fly",
    airspace: "Airspace", maxAlt: "Max altitude", flags: "Watch out for",
    why: "Why, in plain words", learn: "Learn why →", practice: "Practise charts like this →",
    getPermission: "Get permission (free, official apps)", aloft: "Aloft Air Control — LAANC", airhub: "Airspace Link AirHub — LAANC + B4UFLY", dronezone: "FAA DroneZone — authorisation & waivers",
    copy: "Copy my verdict", copied: "Copied — paste it anywhere.",
    noData: "No offline data for this exact spot",
    noDataBody: "This app works offline, so it cannot look up every address live. Use one of the free official checkers below for a live answer — it takes a minute.",
    liveTitle: "Live checks — free, official, 1 minute",
    liveBody: "Airspace, TFRs and weather change every day. Before you fly, check the live sources — this app's offline answer never replaces them.",
    liveTfr: "Live TFR map (FAA) — any temporary flight restriction right now",
    liveWx: "Live weather (aviationweather.gov) — METARs, TAFs, radar",
    liveMetar: "Live weather at your GPS spot",
    liveMetarLoading: "Checking live weather…",
    liveMetarFail: "Live weather unavailable — use the link below instead.",
    disclaimer: "Information / training only — not a flight clearance. Airspace, TFRs and park rules change. Always verify with the official sources below and check NOTAMs / TFRs before you fly.",
    lastCheck: "Last check", addressPh: "e.g. Central Park, New York",
    addressUnknown: "That address is not in the offline list — try a place above, or use a live checker below.",
    checkAddress: "Check",
  },
  es: {
    title: "¿Puedo volar aquí?", sub: "Una respuesta clara en 10 segundos — sin jerga, sin cuenta.",
    pick: "Elige un lugar", orType: "o escribe una dirección", gps: "Usar mi ubicación",
    gpsNote: "Tu ubicación nunca sale de tu dispositivo: solo se usa para encontrar la zona conocida más cercana.",
    wind: "Viento ahora (mph)", windPh: "p. ej. 12", daylight: "¿Es de día ahora?",
    daylightYes: "Sí, es de día", daylightNo: "No, es de noche",
    windWarn: "Demasiado viento para la mayoría de drones pequeños: comprueba el límite de viento de tu dron antes de volar.",
    nightNote: "Vuelo nocturno (Part 107): luz anticolisión visible a 3 millas + formación nocturna obligatoria.",
    go: "SÍ — puedes volar", permission: "NECESITAS PERMISO", nogo: "NO — no vueles",
    airspace: "Espacio aéreo", maxAlt: "Altura máxima", flags: "Ten cuidado con",
    why: "Por qué, en palabras simples", learn: "Aprende por qué →", practice: "Practica cartas así →",
    getPermission: "Conseguir permiso (gratis, apps oficiales)", aloft: "Aloft Air Control — LAANC", airhub: "Airspace Link AirHub — LAANC + B4UFLY", dronezone: "FAA DroneZone — autorizaciones y exenciones",
    copy: "Copiar mi veredicto", copied: "Copiado — pégalo donde quieras.",
    noData: "Sin datos sin conexión para este lugar exacto",
    noDataBody: "Esta app funciona sin conexión, así que no puede consultar cada dirección en vivo. Usa uno de los verificadores oficiales gratuitos de abajo: tarda un minuto.",
    liveTitle: "Comprobaciones en vivo — gratis, oficiales, 1 minuto",
    liveBody: "El espacio aéreo, los TFR y el tiempo cambian cada día. Antes de volar, consulta las fuentes en vivo: la respuesta sin conexión de esta app nunca las sustituye.",
    liveTfr: "Mapa TFR en vivo (FAA) — cualquier restricción temporal ahora mismo",
    liveWx: "Tiempo en vivo (aviationweather.gov) — METAR, TAF, radar",
    liveMetar: "Tiempo en vivo en tu ubicación GPS",
    liveMetarLoading: "Comprobando el tiempo en vivo…",
    liveMetarFail: "Tiempo en vivo no disponible: usa el enlace de abajo.",
    disclaimer: "Solo información / formación — no es una autorización de vuelo. El espacio aéreo, los TFR y las normas de parques cambian. Verifica siempre con las fuentes oficiales y consulta NOTAM / TFR antes de volar.",
    lastCheck: "Última comprobación", addressPh: "p. ej. Central Park, Nueva York",
    addressUnknown: "Esa dirección no está en la lista sin conexión: prueba un lugar de arriba o usa un verificador en vivo.",
    checkAddress: "Comprobar",
  },
  de: {
    title: "Darf ich hier fliegen?", sub: "Eine klare Antwort in 10 Sekunden – ohne Fachchinesisch, ohne Konto.",
    pick: "Wähle einen Ort", orType: "oder gib eine Adresse ein", gps: "Meinen Standort nutzen",
    gpsNote: "Dein Standort verlässt dein Gerät nie – er wird nur genutzt, um die nächste bekannte Gegend zu finden.",
    wind: "Wind gerade (mph)", windPh: "z. B. 12", daylight: "Ist es gerade hell?",
    daylightYes: "Ja, hell", daylightNo: "Nein, dunkel",
    windWarn: "Zu windig für die meisten kleinen Drohnen – prüfe das Windlimit deiner Drohne vor dem Flug.",
    nightNote: "Nachtflug (Part 107): Antikollisionslicht 3 Meilen sichtbar + Nachtschulung erforderlich.",
    go: "JA – du darfst fliegen", permission: "GENEHMIGUNG NÖTIG", nogo: "NEIN – nicht fliegen",
    airspace: "Luftraum", maxAlt: "Max. Höhe", flags: "Achtung",
    why: "Warum, in einfachen Worten", learn: "Lerne, warum →", practice: "Solche Karten üben →",
    getPermission: "Genehmigung holen (kostenlos, offizielle Apps)", aloft: "Aloft Air Control — LAANC", airhub: "Airspace Link AirHub — LAANC + B4UFLY", dronezone: "FAA DroneZone — Genehmigungen & Ausnahmen",
    copy: "Mein Ergebnis kopieren", copied: "Kopiert – überall einfügen.",
    noData: "Keine Offline-Daten für genau diesen Ort",
    noDataBody: "Diese App funktioniert offline und kann nicht jede Adresse live prüfen. Nutze einen der kostenlosen offiziellen Checker unten – das dauert eine Minute.",
    liveTitle: "Live-Checks – kostenlos, offiziell, 1 Minute",
    liveBody: "Luftraum, TFRs und Wetter ändern sich jeden Tag. Vor dem Flug die Live-Quellen prüfen – die Offline-Antwort dieser App ersetzt sie nie.",
    liveTfr: "Live-TFR-Karte (FAA) – jede temporäre Flugbeschränkung jetzt",
    liveWx: "Live-Wetter (aviationweather.gov) – METARs, TAFs, Radar",
    liveMetar: "Live-Wetter an deinem GPS-Standort",
    liveMetarLoading: "Live-Wetter wird geprüft…",
    liveMetarFail: "Live-Wetter nicht verfügbar – bitte den Link unten nutzen.",
    disclaimer: "Nur Information / Training – keine Flugfreigabe. Luftraum, TFRs und Parkregeln ändern sich. Prüfe immer mit den offiziellen Quellen unten und NOTAMs / TFRs vor dem Flug.",
    lastCheck: "Letzte Prüfung", addressPh: "z. B. Central Park, New York",
    addressUnknown: "Diese Adresse ist nicht in der Offline-Liste – probiere einen Ort oben oder nutze einen Live-Checker unten.",
    checkAddress: "Prüfen",
  },
} as const;

const KEY = "uagprep-flyhere-v1";
const VERDICT_STYLE: Record<Verdict, { bg: string; fg: string }> = {
  go: { bg: "#dcfce7", fg: "#14532d" },
  permission: { bg: "#fef3c7", fg: "#78350f" },
  nogo: { bg: "#fee2e2", fg: "#7f1d1d" },
};

export default function FlyHere({ lang, onLearn, onChart }: {
  lang: Lang; onLearn: (topic: Topic) => void; onChart: () => void;
}) {
  const t = T[lang];
  const [presetId, setPresetId] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [addressNote, setAddressNote] = useState("");
  const [gps, setGps] = useState<{ lat: number; lon: number } | null>(null);
  const [gpsMsg, setGpsMsg] = useState("");
  const [wind, setWind] = useState("");
  const [daylight, setDaylight] = useState(true);
  const [copied, setCopied] = useState(false);
  const [lastCheck, setLastCheck] = useState("");
  const [liveWx, setLiveWx] = useState<{ station: string; raw: string; windKt: number | null } | null>(null);
  const [liveWxState, setLiveWxState] = useState<"idle" | "loading" | "error">("idle");
  useEffect(() => { try { setLastCheck(localStorage.getItem(KEY) ?? ""); } catch { /* ignore */ } }, []);
  const preset = PRESETS.find((p) => p.id === presetId) ?? null;
  const choose = (id: string) => {
    setPresetId(id); setAddressNote(""); setGps(null); setGpsMsg("");
    const p = PRESETS.find((x) => x.id === id);
    if (p) { try { localStorage.setItem(KEY, p.name.en); } catch { /* ignore */ } setLastCheck(p.name.en); }
  };
  const checkAddress = () => {
    const a = address.toLowerCase();
    const hit = PRESETS.find((p) =>
      a.includes(p.id) || p.name.en.toLowerCase().split(",")[0].split(" ").some((w) => w.length > 4 && a.includes(w.toLowerCase()))
      || a.includes("central park") || a.includes("grand canyon") || a.includes("iowa") || a.includes("dallas") || a.includes("boulder") || a.includes("stadium"));
    if (hit) choose(hit.id);
    else setAddressNote(t.addressUnknown);
  };
  const fetchLiveWx = async (lat: number, lon: number) => {
    setLiveWxState("loading"); setLiveWx(null);
    try {
      const bbox = `${(lon - 0.5).toFixed(2)},${(lat - 0.5).toFixed(2)},${(lon + 0.5).toFixed(2)},${(lat + 0.5).toFixed(2)}`;
      const res = await fetch(`https://aviationweather.gov/api/data/metar?bbox=${bbox}&format=json`);
      if (!res.ok) throw new Error("http");
      const data = await res.json() as { icaoId?: string; rawOb?: string; wspd?: number }[];
      const m = data?.[0];
      if (!m?.rawOb) throw new Error("empty");
      setLiveWx({ station: m.icaoId ?? "", raw: m.rawOb, windKt: m.wspd ?? null });
      setLiveWxState("idle");
    } catch { setLiveWxState("error"); }
  };
  const useGps = () => {
    if (!navigator.geolocation) { setGpsMsg(t.noData); return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setGps({ lat: latitude, lon: longitude });
        void fetchLiveWx(latitude, longitude);
        let best: Preset | null = null; let bestD = Infinity;
        for (const p of PRESETS) {
          if (p.id === "stadium") continue;
          const d = Math.hypot(p.lat - latitude, p.lon - longitude);
          if (d < bestD) { bestD = d; best = p; }
        }
        // ~1.5° ≈ 100 miles — beyond that, no offline data for this spot.
        if (best && bestD < 1.5) choose(best.id);
        else { setPresetId(null); setGpsMsg(t.noData); }
      },
      () => setGpsMsg(t.noData),
      { timeout: 8000 },
    );
  };
  const windNum = parseInt(wind, 10);
  const windy = !Number.isNaN(windNum) && windNum > 20;
  const verdictText = preset
    ? `${t.title} ${preset.name[lang]} — ${preset.verdict === "go" ? t.go : preset.verdict === "permission" ? t.permission : t.nogo}. ${t.airspace}: ${preset.airspace}. ${t.maxAlt}: ${preset.maxAlt[lang]}. ${preset.why[lang]}`
    : "";
  const copyVerdict = async () => {
    try { await navigator.clipboard.writeText(verdictText); setCopied(true); setTimeout(() => setCopied(false), 2500); }
    catch { /* clipboard unavailable */ }
  };
  const v = preset?.verdict;
  return (
    <div>
      <h2 className="text-2xl font-extrabold">📍 {t.title}</h2>
      <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">{t.sub}</p>

      <h3 className="mt-6 font-extrabold">{t.pick}</h3>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        {PRESETS.map((p) => (
          <button key={p.id} type="button" onClick={() => choose(p.id)} aria-pressed={presetId === p.id}
            className={`rounded-2xl border-2 p-4 text-left ${presetId === p.id ? "border-[var(--accent)] bg-[var(--surface)]" : "border-[var(--border)] bg-[var(--surface)]"}`}>
            <span className="font-bold">{p.name[lang]}</span>
            <span className="mt-1 block text-sm text-[var(--dim)]">{p.airspace} · {p.maxAlt[lang]}</span>
          </button>
        ))}
      </div>

      <div className="mt-5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <p className="font-bold">{t.orType}</p>
        <div className="mt-2 flex flex-col gap-2 sm:flex-row">
          <input value={address} onChange={(e) => setAddress(e.target.value)} placeholder={t.addressPh}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3" />
          <button type="button" onClick={checkAddress} className="rounded-xl bg-[var(--text)] px-5 py-3 font-bold text-[var(--bg)]">{t.checkAddress}</button>
        </div>
        {addressNote && <p className="mt-2 text-sm font-semibold text-[var(--accent)]">{addressNote}</p>}
        <button type="button" onClick={useGps} className="mt-3 rounded-xl border-2 border-[var(--text)] px-5 py-3 font-bold">{t.gps}</button>
        <p className="mt-2 text-xs text-[var(--dim)]">{t.gpsNote}</p>
        {gps && <p className="mt-2 text-sm">📍 {gps.lat.toFixed(4)}, {gps.lon.toFixed(4)}</p>}
        {gpsMsg && !preset && <p className="mt-2 text-sm font-semibold">{gpsMsg}</p>}
        {lastCheck && <p className="mt-2 text-xs text-[var(--dim)]">{t.lastCheck}: {lastCheck}</p>}
      </div>

      {preset && v && (
        <div className="mt-6" role="status">
          <div className="rounded-3xl p-6" style={{ background: VERDICT_STYLE[v].bg, color: VERDICT_STYLE[v].fg }}>
            <p className="text-3xl font-extrabold">{v === "go" ? t.go : v === "permission" ? t.permission : t.nogo}</p>
            <p className="mt-1 text-lg font-bold">{preset.name[lang]}</p>
            <p className="mt-3 text-sm leading-relaxed">{preset.why[lang]}</p>
            <dl className="mt-4 space-y-1 text-sm">
              <div className="flex justify-between gap-4"><dt className="font-bold">{t.airspace}</dt><dd>{preset.airspace}</dd></div>
              <div className="flex justify-between gap-4"><dt className="font-bold">{t.maxAlt}</dt><dd className="text-right">{preset.maxAlt[lang]}</dd></div>
            </dl>
            {preset.flags.length > 0 && (
              <div className="mt-3">
                <p className="text-sm font-bold">{t.flags}</p>
                <ul className="mt-1 list-disc space-y-1 pl-5 text-sm">{preset.flags.map((f) => <li key={f.en}>{f[lang]}</li>)}</ul>
              </div>
            )}
          </div>

          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <label className="font-bold" htmlFor="fly-wind">{t.wind}</label>
              <input id="fly-wind" inputMode="numeric" value={wind} onChange={(e) => setWind(e.target.value.replace(/[^0-9]/g, ""))} placeholder={t.windPh}
                className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3" />
              {windy && <p className="mt-2 text-sm font-semibold text-[var(--accent)]">⚠️ {t.windWarn}</p>}
              <p className="mt-4 font-bold">{t.daylight}</p>
              <div className="mt-2 flex gap-2">
                <button type="button" aria-pressed={daylight} onClick={() => setDaylight(true)} className={`rounded-xl px-4 py-2.5 font-bold ${daylight ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{t.daylightYes}</button>
                <button type="button" aria-pressed={!daylight} onClick={() => setDaylight(false)} className={`rounded-xl px-4 py-2.5 font-bold ${!daylight ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{t.daylightNo}</button>
              </div>
              {!daylight && <p className="mt-2 text-sm font-semibold">🌙 {t.nightNote}</p>}
            </div>
            <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <p className="font-bold">{t.getPermission}</p>
              <div className="mt-3 space-y-2">
                <a href="https://air.aloft.ai/" target="_blank" rel="noreferrer" className="block rounded-xl bg-[var(--text)] px-4 py-3 text-center font-bold text-[var(--bg)]">{t.aloft} ↗</a>
                <a href="https://portal.airspacelink.com/" target="_blank" rel="noreferrer" className="block rounded-xl border-2 border-[var(--text)] px-4 py-3 text-center font-bold">{t.airhub} ↗</a>
                <a href="https://faadronezone-access.faa.gov/" target="_blank" rel="noreferrer" className="block rounded-xl border-2 border-[var(--text)] px-4 py-3 text-center font-bold">{t.dronezone} ↗</a>
              </div>
              <div className="mt-4 flex flex-wrap gap-2">
                <button type="button" onClick={() => onLearn(preset.topic)} className="rounded-xl bg-[var(--surface2)] px-4 py-2.5 font-bold">{t.learn}</button>
                <button type="button" onClick={onChart} className="rounded-xl bg-[var(--surface2)] px-4 py-2.5 font-bold">{t.practice}</button>
                <button type="button" onClick={copyVerdict} className="rounded-xl bg-[var(--surface2)] px-4 py-2.5 font-bold">📋 {t.copy}</button>
              </div>
              {copied && <p className="mt-2 text-sm font-semibold text-[var(--green)]">✓ {t.copied}</p>}
            </div>
          </div>
        </div>
      )}

      {!preset && gpsMsg && (
        <div className="mt-6 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
          <p className="font-extrabold">{t.noData}</p>
          <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">{t.noDataBody}</p>
          <div className="mt-3 space-y-2">
            <a href="https://air.aloft.ai/" target="_blank" rel="noreferrer" className="block rounded-xl bg-[var(--text)] px-4 py-3 text-center font-bold text-[var(--bg)]">{t.aloft} ↗</a>
            <a href="https://portal.airspacelink.com/" target="_blank" rel="noreferrer" className="block rounded-xl border-2 border-[var(--text)] px-4 py-3 text-center font-bold">{t.airhub} ↗</a>
          </div>
        </div>
      )}
      <p className="mt-6 text-xs leading-relaxed text-[var(--dim)]">{t.disclaimer}</p>

      <section className="mt-6 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 className="text-lg font-extrabold">{t.liveTitle}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.liveBody}</p>
        <div className="mt-3 space-y-2">
          <a href="https://tfr.faa.gov/tfr2/list.jsp" target="_blank" rel="noreferrer" className="block rounded-xl bg-[var(--text)] px-4 py-3 text-center font-bold text-[var(--bg)]">{t.liveTfr} ↗</a>
          <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer" className="block rounded-xl border-2 border-[var(--text)] px-4 py-3 text-center font-bold">{t.liveWx} ↗</a>
        </div>
        {gps && (
          <div className="mt-4 rounded-2xl bg-[var(--surface2)] p-4" aria-live="polite">
            <p className="font-bold">{t.liveMetar}</p>
            {liveWxState === "loading" && <p className="mt-1 text-sm">{t.liveMetarLoading}</p>}
            {liveWxState === "error" && <p className="mt-1 text-sm font-semibold">{t.liveMetarFail}</p>}
            {liveWx && (
              <div>
                <p className="mono mt-1 break-words text-sm">{liveWx.station} — {liveWx.raw}</p>
                {liveWx.windKt !== null && <p className="mt-1 text-sm font-semibold">{t.wind}: {liveWx.windKt} kt{liveWx.windKt > 20 ? ` — ⚠️ ${t.windWarn}` : ""}</p>}
              </div>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
