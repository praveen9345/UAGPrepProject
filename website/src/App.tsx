import { Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
// Static build: the SDK safe-area scrim is replaced by a plain fixed div
// that covers the device status-bar inset (collapses to 0 on desktop).
function SafeAreaTopScrim({ backgroundColor }: { backgroundColor?: string }) {
  return (
    <div
      aria-hidden
      style={{
        position: "fixed", top: 0, left: 0, right: 0, zIndex: 40,
        pointerEvents: "none", height: "env(safe-area-inset-top, 0px)",
        backgroundColor: backgroundColor ?? "var(--bg)",
      }}
    />
  );
}
import { api, type ApiResponse } from "./api";
import * as pay from "./pay";
import { BANK_TARGET, FREE_COUNT, FREE_TOPIC_COUNTS, TOPICS, TOPIC_COUNTS, TOPIC_WEIGHT, buildMockFrom, shuffle, type Question, type Topic } from "./data/bank-meta";
// 600-question bank loads lazily on first session start (out of initial JS).
let bankPromise: Promise<typeof import("./data/questions")> | null = null;
const loadBank = () => (bankPromise ??= import("./data/questions"));
import { LANGS, TOPIC_LABELS, UI, chartSpotsFor, legendFor, lessonsFor, metarsFor, type Lang } from "./data/content";
import chicagoExcerpt from "./assets/chicago-sectional-excerpt.avif";
import denverExcerpt from "./assets/denver-sectional-excerpt.avif";
import newyorkExcerpt from "./assets/newyork-sectional-excerpt.avif";
import losangelesExcerpt from "./assets/losangeles-sectional-excerpt.avif";
import dallasExcerpt from "./assets/dallas-sectional-excerpt.avif";
const FlyHere = lazy(() => import("./FlyHere")); // code-split: only loaded when opened
import logo from "./assets/logo.webp";

type State = ApiResponse<typeof api, "getState">;
type View = "home" | "learn" | "chart" | "fly" | "practice" | "mock" | "progress";
interface Session { title: string; mode: string; topic: string; questions: Question[]; timed: boolean; }

const pct = (c: number, t: number) => (t === 0 ? 0 : Math.round((c / t) * 100));
const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
const fmt = (tpl: string | undefined, vars: Record<string, string | number>) =>
  Object.entries(vars).reduce((acc, [k, v]) => acc.replaceAll(`{${k}}`, String(v)), tpl ?? "");
const topicLabel = (lang: Lang, topic: string) => TOPIC_LABELS[lang][topic] ?? topic;
const localeFor = (lang: Lang) => lang === "es" ? "es-ES" : lang === "de" ? "de-DE" : "en-US";

export function App() {
  const queryClient = useQueryClient();
  const stateQ = useQuery({ queryKey: ["state"], queryFn: () => api.getState({}) });
  const [view, setView] = useState<View>(() => { const v = new URLSearchParams(window.location.search).get("view"); return (["home","learn","chart","fly","practice","mock","progress"] as View[]).includes(v as View) ? (v as View) : "home"; });
  const [session, setSession] = useState<Session | null>(null);
  const [notice, setNotice] = useState("");
  const state = stateQ.data;
  const lang = ((state?.settings.language ?? "en") as Lang);
  const t = UI[lang] ?? UI.en;
  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["state"] });

  const submit = useMutation({
    mutationFn: (args: { mode: string; topic: string; durationSec: number; answers: { questionId: string; topic: string; correct: boolean }[] }) => api.submitSession(args),
    onSuccess: invalidate, onError: (e) => setNotice(fmt(t.errSaveSession, { msg: e.message })),
  });
  const bookmark = useMutation({
    mutationFn: (q: Question) => api.toggleBookmark({ questionId: q.id, topic: q.topic }),
    onSuccess: invalidate, onError: (e) => setNotice(fmt(t.errBookmark, { msg: e.message })),
  });
  const saveSettings = useMutation({
    mutationFn: (args: { language: Lang; testDate: string; experience: string; dailyGoal: number }) => api.updateSettings(args),
    onSuccess: invalidate, onError: (e) => setNotice(fmt(t.errSettings, { msg: e.message })),
  });
  const setPro = useMutation({
    mutationFn: (pro: boolean) => api.setPro({ pro }),
    onSuccess: invalidate, onError: (e) => setNotice(fmt(t.errPro, { msg: e.message })),
  });
  const pro = state?.settings.pro ?? false;

  // Mollie return: ?paid=1&payment=tr_… — confirm with the worker (which
  // asks Mollie), never trust the redirect alone.
  const payReturnHandled = useRef(false);
  useEffect(() => {
    if (payReturnHandled.current || !state) return;
    const params = new URLSearchParams(window.location.search);
    if (params.get("paid") !== "1") return;
    const paymentId = params.get("payment") ?? "";
    if (!paymentId) return;
    payReturnHandled.current = true;
    const deviceId = pay.getDeviceId();
    void pay.verifyReturn(paymentId, deviceId).then(async (r) => {
      window.history.replaceState({}, "", window.location.pathname);
      if (r.paid && r.email) {
        pay.setPaidEmail(r.email);
        await api.setPaidEmail({ email: r.email, deviceId });
        setPro.mutate(true);
        setNotice(r.deviceLimit ? t.deviceLimit : t.paySuccess);
      } else {
        setNotice(t.payFailed);
      }
    }).catch(() => {
      window.history.replaceState({}, "", window.location.pathname);
      setNotice(t.payFailed);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  // Pro re-validation on load: the Pro flag lives in localStorage and was
  // never re-checked — flipping it granted Pro without paying. On load, a
  // stored Pro is only kept when the worker confirms the stored paid email
  // is still paid (checkPaid = GET /api/pay/status). A definitive "not
  // paid" clears Pro and the stored email; a failed check (worker down,
  // secrets not set yet) fails open and keeps Pro, so a paying user is
  // never locked out by a transient. Pro with no paid email on file cannot
  // be validated and is cleared — the only legitimate Pro paths (Mollie
  // return, restore) always store the paid email.
  const proRevalidated = useRef(false);
  useEffect(() => {
    if (proRevalidated.current || !state) return;
    if (!state.settings.pro) return;
    proRevalidated.current = true;
    const email = state.paidEmail;
    if (!email) {
      // No purchase on file: the flag could only have been flipped by hand.
      setPro.mutate(false);
      return;
    }
    const deviceId = pay.getDeviceId();
    void pay.checkPaid(email, deviceId).then((r) => {
      if (!r.paid) {
        pay.setPaidEmail(null);
        void api.setPaidEmail({ email: null }).then(() => setPro.mutate(false));
      }
    }).catch(() => {
      // Worker unreachable (e.g. secrets not set yet): fail open, keep Pro.
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);

  const stats = useMemo(() => {
    const prog = state?.progress ?? [];
    const seen = prog.reduce((a, p) => a + p.seen, 0);
    const correct = prog.reduce((a, p) => a + p.correct, 0);
    const byTopic = TOPICS.map((topic) => {
      const rows = prog.filter((p) => p.topic === topic);
      const s = rows.reduce((a, p) => a + p.seen, 0);
      const c = rows.reduce((a, p) => a + p.correct, 0);
      return { topic, seen: s, correct: c, acc: pct(c, s), bank: TOPIC_COUNTS[topic], touched: rows.length };
    });
    const mocks = (state?.attempts ?? []).filter((a) => a.mode === "mock");
    const lastMock = mocks[0];
    const readiness = lastMock ? pct(lastMock.correct, lastMock.total) : pct(correct, seen);
    const localDay = (iso: string) => { const x = new Date(iso); return `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`; };
    const days = new Set((state?.attempts ?? []).map((a) => localDay(a.createdAt)));
    let streak = 0; const d = new Date();
    if (!days.has(localDay(d.toISOString()))) d.setDate(d.getDate() - 1);
    while (days.has(localDay(d.toISOString()))) { streak++; d.setDate(d.getDate() - 1); }
    const todayCount = (state?.attempts ?? []).filter((a) => localDay(a.createdAt) === localDay(new Date().toISOString()))
      .reduce((sum, a) => sum + a.total, 0);
    const due = prog.filter((p) => p.dueAt > 0 && p.dueAt <= Date.now()).length;
    const weakest = [...byTopic].filter((x) => x.seen >= 3).sort((a, b) => a.acc - b.acc)[0];
    return { seen, correct, acc: pct(correct, seen), byTopic, mocks, lastMock, readiness, streak, due, weakest, todayCount };
  }, [state]);

  const poolFor = async () => { const b = await loadBank(); return pro ? b.QUESTIONS : b.FREE_QUESTIONS; };
  const startTopic = async (topic: Topic, n = 10) => {
    const pool = await poolFor();
    setSession({ title: fmt(t.topicPractice, { topic: topicLabel(lang, topic) }), mode: "practice", topic, questions: shuffle(pool.filter((q) => q.topic === topic)).slice(0, n), timed: false });
  };
  const startDiagnostic = async () => {
    const pool = await poolFor();
    setSession({ title: t.diagnosticTitle ?? "", mode: "diagnostic", topic: "", questions: shuffle(pool).slice(0, 10), timed: false });
  };
  const startFlashcards = async () => {
    const pool = await poolFor();
    setSession({ title: t.flashcardsTitle ?? "", mode: "flashcards", topic: "", questions: shuffle(pool).slice(0, 12), timed: false });
  };
  const startChartGauntlet = async () => {
    const pool = await poolFor();
    setSession({ title: t.gauntletTitle ?? "", mode: "chart", topic: "Airspace", questions: shuffle(pool.filter((q) => q.chart)).slice(0, 15), timed: false });
  };
  // Free tier: the first full 60-question mock is free; unlimited mocks are Pro.
  const startMock = async () => {
    if (!pro && stats.mocks.length >= 1) { setSession(null); setView("mock"); return; }
    const b = await loadBank();
    setSession({ title: t.mockSessionTitle ?? "", mode: "mock", topic: "", questions: buildMockFrom(b.QUESTIONS), timed: true });
  };
  const startDue = async () => {
    const dueIds = new Set((state?.progress ?? []).filter((p) => p.dueAt > 0 && p.dueAt <= Date.now()).map((p) => p.questionId));
    const b = await loadBank();
    const qs = b.QUESTIONS.filter((q) => dueIds.has(q.id));
    if (!qs.length) { setNotice(t.nothingDue ?? ""); return; }
    setSession({ title: t.dueSessionTitle ?? "", mode: "review", topic: "", questions: shuffle(qs).slice(0, 15), timed: false });
  };
  const startBookmarks = async () => {
    const ids = new Set((state?.progress ?? []).filter((p) => p.bookmarked).map((p) => p.questionId));
    const b = await loadBank();
    const qs = b.QUESTIONS.filter((q) => ids.has(q.id));
    if (qs.length) setSession({ title: t.bookmarksTitle ?? "", mode: "bookmarks", topic: "", questions: shuffle(qs), timed: false });
  };

  // Short labels: mobile bottom nav must never truncate.
  const shortLabel = (id: View): string =>
    id === "chart" ? (lang === "es" ? "Carta" : lang === "de" ? "Karte" : "Chart")
    : id === "fly" ? (lang === "es" ? "Volar" : lang === "de" ? "Fliegen" : "Fly")
    : id === "mock" ? (lang === "es" ? "Examen" : lang === "de" ? "Test" : "Mock")
    : id === "home" ? (lang === "es" ? "Inicio" : lang === "de" ? "Start" : "Home")
    : id === "learn" ? (lang === "es" ? "Aprende" : lang === "de" ? "Lernen" : "Learn")
    : id === "practice" ? (lang === "es" ? "Practica" : lang === "de" ? "Üben" : "Practice")
    : (lang === "es" ? "Avance" : lang === "de" ? "Fortschr." : "Progress");
  const nav: { id: View; label: string; short: string; icon: string }[] = [
    { id: "home", label: t.home ?? "", short: shortLabel("home"), icon: "◎" },
    { id: "learn", label: t.learn ?? "", short: shortLabel("learn"), icon: "▤" },
    { id: "chart", label: t.chart ?? "", short: shortLabel("chart"), icon: "✈" },
    { id: "fly", label: t.fly ?? "", short: shortLabel("fly"), icon: "📍" },
    { id: "practice", label: t.practice ?? "", short: shortLabel("practice"), icon: "✎" },
    { id: "mock", label: t.mock ?? "", short: shortLabel("mock"), icon: "◷" },
    { id: "progress", label: t.progress ?? "", short: shortLabel("progress"), icon: "↗" },
  ];

  return (
    <div className="min-h-screen bg-[var(--bg)] text-[var(--text)]">
      <SafeAreaTopScrim backgroundColor="var(--bg)" />
      <header className="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <button type="button" onClick={() => { setView("home"); setSession(null); }} className="flex min-w-0 items-center gap-2.5 text-left">
          <img src={logo} alt="Part 107 Drone Test Prep logo" className="h-10 w-10 shrink-0 rounded-xl object-cover shadow-sm" />
          <span className="min-w-0">
            <span className="block text-base font-extrabold leading-tight sm:hidden">Part 107</span>
            <span className="hidden truncate text-base font-extrabold leading-tight sm:block sm:text-lg">Part 107 Drone Test Prep</span>
            <span className="mono hidden text-[11px] font-semibold tracking-widest text-[var(--accent)] sm:block">FAA UAG · 60Q · 2H · 70%</span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-2">
          <button type="button" onClick={startDiagnostic} className="rounded-full bg-[var(--accent)] px-4 py-2.5 text-sm font-bold text-[var(--on-accent)] shadow-sm">
            {lang === "es" ? "Prueba gratis" : lang === "de" ? "Kostenlos testen" : "Try free test"}
          </button>
        <label className="text-sm">
          <span className="sr-only">{t.ifaceLang}</span>
          <select aria-label={t.ifaceLang} value={lang}
            onChange={(e) => saveSettings.mutate({ language: e.target.value as Lang, testDate: state?.settings.testDate ?? "", experience: state?.settings.experience ?? "", dailyGoal: state?.settings.dailyGoal ?? 20 })}
            className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-2">
            {LANGS.map((l) => <option key={l.code} value={l.code}>{l.label}</option>)}
          </select>
        </label>
        </div>
        </div>
      </header>

      <nav aria-label={t.mainNav} className="sticky top-[64px] z-20 hidden border-b border-[var(--border)] bg-[var(--bg)]/95 backdrop-blur sm:block">
        <div className="mx-auto flex max-w-5xl gap-1 px-4">
          {nav.map((n) => (
            <button key={n.id} type="button" onClick={() => { setView(n.id); setSession(null); }}
              aria-current={view === n.id ? "page" : undefined}
              className={`px-3 py-3 text-sm font-semibold ${view === n.id ? "text-[var(--accent)] underline underline-offset-8" : "text-[var(--dim)]"}`}>
              {n.label}
            </button>
          ))}
        </div>
      </nav>

      <main className="mx-auto max-w-5xl px-4 pb-32 pt-5 sm:pb-16">
        {notice && (
          <p role="alert" className="mb-4 flex items-start justify-between gap-3 rounded-xl border border-[var(--amber)] bg-[var(--surface)] p-4 text-sm font-semibold">
            <span>{notice}</span>
            <button type="button" aria-label={t.dismiss} onClick={() => setNotice("")} className="font-bold">✕</button>
          </p>
        )}
        {stateQ.isPending && <p className="py-16 text-center text-[var(--dim)]">{t.loading}</p>}
        {stateQ.error && <p role="alert" className="rounded-xl bg-[var(--surface)] p-4">{t.loadError} <button type="button" className="font-bold underline" onClick={() => stateQ.refetch()}>{t.retry}</button></p>}
        {state && session && (
          <Quiz session={session} state={state} t={t} lang={lang}
            onBookmark={(q) => bookmark.mutate(q)}
            onExit={() => setSession(null)}
            onDrillTopic={(topic) => startTopic(topic)}
            onFinish={(answers, durationSec) => submit.mutate({ mode: session.mode, topic: session.topic, durationSec, answers })} />
        )}
        {state && !session && view === "home" && (
          <Home t={t} lang={lang} state={state} stats={stats} go={setView} pro={pro}
            startMock={startMock} startDiagnostic={startDiagnostic} startChartGauntlet={startChartGauntlet} startDue={startDue}
            drillWeak={() => stats.weakest ? startTopic(stats.weakest.topic) : startDiagnostic()} />
        )}
        {state && !session && view === "learn" && <Learn t={t} lang={lang} />}
        {state && !session && view === "chart" && <ChartTrainer t={t} lang={lang} startChartGauntlet={startChartGauntlet} />}
        {state && !session && view === "fly" && <Suspense fallback={<p className="py-16 text-center text-[var(--dim)]">{t.loading}</p>}><FlyHere lang={lang} onLearn={(topic) => startTopic(topic)} onChart={() => setView("chart")} /></Suspense>}
        {state && !session && view === "practice" && (
          <Practice t={t} lang={lang} stats={stats} pro={pro} goMock={() => setView("mock")} startDiagnostic={startDiagnostic} startFlashcards={startFlashcards}
            startTopic={startTopic} startChartGauntlet={startChartGauntlet}
            startDue={startDue} startBookmarks={startBookmarks}
            bookmarkedCount={(state.progress ?? []).filter((p) => p.bookmarked).length}
            />
        )}
        {state && !session && view === "mock" && <MockIntro t={t} lang={lang} stats={stats} pro={pro} startMock={startMock} />}
        {state && !session && view === "progress" && <ProgressView t={t} lang={lang} state={state} stats={stats} pro={pro} setPro={(v) => setPro.mutate(v)} startBookmarks={startBookmarks} onSavePlan={(testDate, dailyGoal) => saveSettings.mutate({ language: lang, testDate, experience: state.settings.experience ?? "", dailyGoal })} />}
        <footer className="mt-16 border-t border-[var(--border)] pt-8 text-sm leading-relaxed text-[var(--dim)]">
          <div className="flex flex-wrap items-start justify-between gap-6">
            <div className="flex items-start gap-3">
              <img src={logo} alt="" className="h-10 w-10 rounded-xl object-cover shadow-sm" />
              <div>
                <p className="font-extrabold text-[var(--text)]">Part 107 Drone Test Prep</p>
                <p className="mt-1 max-w-md text-xs">{t.disclaimer}</p>
              </div>
            </div>
            <div className="text-xs">
              <p className="font-bold text-[var(--text)]">{lang === "es" ? "App próximamente" : lang === "de" ? "App bald verfügbar" : "App coming soon"}</p>
              <p className="mt-1">iOS &amp; Android — {lang === "es" ? "la versión web ya funciona" : lang === "de" ? "die Webversion funktioniert bereits" : "the web version already works"}.</p>
              <p className="mt-2">{t.examNote}</p>
            </div>
          </div>
          <nav aria-label={lang === "es" ? "Guías gratuitas" : lang === "de" ? "Kostenlose Anleitungen" : "Free guides"} className="mt-6 flex flex-wrap gap-x-5 gap-y-2 border-t border-[var(--border)] pt-4 text-sm font-bold">
            <a className="underline underline-offset-2" href="/free-mock-exam/">{lang === "es" ? "Examen simulado gratis" : lang === "de" ? "Kostenlose Probeprüfung" : "Free mock exam"}</a>
            <a className="underline underline-offset-2" href="/sectional-chart-practice/">{lang === "es" ? "Practicar cartas seccionales" : lang === "de" ? "Sectional-Karten üben" : "Sectional chart practice"}</a>
            <a className="underline underline-offset-2" href="/can-i-fly-here/">{lang === "es" ? "¿Puedo volar aquí?" : lang === "de" ? "Darf ich hier fliegen?" : "Can I fly here?"}</a>
            <a className="underline underline-offset-2" href="/pass-guide/">{lang === "es" ? "Guía para aprobar" : lang === "de" ? "Bestehens-Anleitung" : "Pass guide"}</a>
            <a className="underline underline-offset-2" href="/numbers-cheat-sheet/">{lang === "es" ? "Hoja de números" : lang === "de" ? "Zahlen-Spickzettel" : "Numbers cheat sheet"}</a>
          </nav>
          <p className="mt-6 border-t border-[var(--border)] pt-4 text-xs">QrSortable · Einzelunternehmen · Nisha Das, Fahlenbacher Str. 33, 85296 Rohrbach, Germany · <a className="underline" href="mailto:app.desk@ik.me">app.desk@ik.me</a></p>
          <nav aria-label="Legal" className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm font-bold">
            <a className="underline underline-offset-2" href="/impressum/">Impressum / Legal notice</a>
            <a className="underline underline-offset-2" href="/terms/">Terms / AGB</a>
            <a className="underline underline-offset-2" href="/privacy/">Privacy</a>
            <a className="underline underline-offset-2" href="/support/">Support</a>
          </nav>
          <p className="mt-6 border-t border-[var(--border)] pt-4 text-xs">
            {lang === "es" ? "Tus datos se guardan solo en tu dispositivo. Sin seguimiento, sin anuncios." : lang === "de" ? "Deine Daten bleiben nur auf deinem Gerät. Kein Tracking, keine Werbung." : "Your progress is stored only on your device. No tracking, no ads."}
          </p>
        </footer>
      </main>

      <nav aria-label={t.mainNavMobile} className="fixed inset-x-0 bottom-0 z-20 border-t border-[var(--border)] bg-[var(--surface)] pb-safe sm:hidden">
        <div className="grid grid-cols-7">
          {nav.map((n) => (
            <button key={n.id} type="button" onClick={() => { setView(n.id); setSession(null); }}
              aria-current={view === n.id ? "page" : undefined} aria-label={n.label}
              className={`flex min-w-0 flex-col items-center gap-0.5 px-0.5 py-2 text-[10px] font-semibold leading-tight ${view === n.id ? "text-[var(--accent)]" : "text-[var(--dim)]"}`}>
              <span aria-hidden className="text-base leading-none">{n.icon}</span><span className="w-full truncate text-center">{n.short}</span>
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

type Stats = {
  seen: number; correct: number; acc: number; readiness: number; streak: number; due: number;
  todayCount: number;
  byTopic: { topic: Topic; seen: number; correct: number; acc: number; bank: number; touched: number }[];
  mocks: State["attempts"]; lastMock: State["attempts"][number] | undefined;
  weakest: { topic: Topic; acc: number } | undefined;
};

function Bar({ value, label }: { value: number; label: string }) {
  return (
    <div className="h-2.5 overflow-hidden rounded-full bg-[var(--surface2)]" role="img" aria-label={label}>
      <div className="h-full rounded-full" style={{ width: `${Math.min(100, value)}%`, background: value >= 85 ? "var(--green)" : value >= 70 ? "var(--amber)" : "var(--accent)" }} />
    </div>
  );
}

function Home({ t, lang, state, stats, go, pro, startMock, startDiagnostic, startChartGauntlet, startDue, drillWeak }: {
  t: Record<string, string>; lang: Lang; state: State; stats: Stats; go: (v: View) => void; pro: boolean;
  startMock: () => void; startDiagnostic: () => void; startChartGauntlet: () => void; startDue: () => void; drillWeak: () => void;
}) {
  const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
  // Voucher (launch code FLY5, $5 off the $19.99 full price). Saved locally
  // like BuergerPass; it only changes the price shown, never unlocks Pro.
  const [voucherCode, setVoucherCode] = useState(() => { try { return localStorage.getItem("part107-voucher-code") ?? ""; } catch { return ""; } });
  const [voucherMsg, setVoucherMsg] = useState("");
  const [voucherOk, setVoucherOk] = useState(() => { try { return localStorage.getItem("part107-voucher-code") === "FLY5"; } catch { return false; } });
  const steps = [
    { n: "1", title: L("Take the free test", "Haz la prueba gratis", "Kostenlosen Test machen"), body: L("10 questions, graded on the spot. No account, no email.", "10 preguntas, corregidas al momento. Sin cuenta ni correo.", "10 Fragen, sofort korrigiert. Kein Konto, keine E-Mail.") },
    { n: "2", title: L("Learn to read any chart", "Aprende a leer cualquier carta", "Lerne, jede Karte zu lesen"), body: L("Tap the sectional, learn floors, ceilings, CTAF and LAANC — on current FAA charts, not memorised figures.", "Toca la carta seccional y aprende suelos, techos, CTAF y LAANC — con cartas FAA actuales.", "Tippe auf die Sectional und lerne Böden, Decken, CTAF und LAANC — mit aktuellen FAA-Karten.") },
    { n: "3", title: L("Pass the timed mock", "Aprueba el examen simulado", "Bestehe die Probeprüfung"), body: L("60 questions, 2 hours, 70% to pass — exactly like the real test. Then walk in confident.", "60 preguntas, 2 horas, 70 % zum Bestehen — genau wie der echte Test.", "60 Fragen, 2 Stunden, 70 % zum Bestehen — genau wie der echte Test.") },
  ];
  const features = [
    { icon: "✈", title: L("Chart trainer", "Entrenador de cartas", "Karten-Trainer"), body: L("Tap any airspace, airport or obstacle and see its floor, ceiling and CTAF. Real FAA Chicago sectional included.", "Toca cualquier espacio aéreo o aeropuerto y ve su suelo, techo y CTAF. Con carta real de Chicago.", "Tippe auf Luftraum oder Flugplatz und sieh Boden, Decke und CTAF. Mit echter Chicago-Sectional.") },
    { icon: "◷", title: L("Timed mock exams", "Exámenes cronometrados", "Probeprüfungen mit Zeit"), body: L("60 questions in 2 hours, 70% to pass — weighted to the current PSI blueprint.", "60 preguntas en 2 horas, 70 % para aprobar — según el temario PSI actual.", "60 Fragen in 2 Stunden, 70 % zum Bestehen — nach dem aktuellen PSI-Blueprint.") },
    { icon: "✦", title: L("600 original questions", "600 preguntas originales", "600 eigene Fragen"), body: L("Every question written for this app, with a plain-language explanation and a cited rule. Nothing copied.", "Cada pregunta escrita para esta app, con explicación clara y regla citada. Nada copiado.", "Jede Frage eigens geschrieben, mit klarer Erklärung und zitierter Regel. Nichts kopiert.") },
    { icon: "▤", title: L("Lessons that teach", "Lecciones que enseñan", "Lektionen, die lehren"), body: L("Short lessons on the traps that fail most people: AGL vs MSL, Class E floors, weather ceilings.", "Lecciones cortas sobre las trampas más comunes: AGL vs MSL, suelos de Clase E, techos.", "Kurze Lektionen zu den häufigsten Fehlern: AGL vs. MSL, Class-E-Böden, Wetter-Decken.") },
    { icon: "↻", title: L("Flashcards & review", "Tarjetas y repaso", "Karteikarten & Wiederholung"), body: L("Missed questions come back automatically until you know them. Your progress stays on your device.", "Las preguntas falladas vuelven automáticamente hasta dominarlas. Tu progreso queda en tu dispositivo.", "Verpasste Fragen kommen automatisch zurück, bis du sie kannst. Dein Fortschritt bleibt auf deinem Gerät.") },
    { icon: "☁", title: L("METAR decoder", "Decodificador METAR", "METAR-Decoder"), body: L("Tap any METAR code and get it in plain language — so weather questions stop being guesswork.", "Toca cualquier código METAR y recíbelo en lenguaje claro.", "Tippe auf einen METAR-Code und erhalte ihn in Klartext.") },
    { icon: "📍", title: L("Can I fly here?", "¿Puedo volar aquí?", "Darf ich hier fliegen?"), body: L("Pick a place and get one plain answer — GO, NEED PERMISSION or NO-GO — with airspace, max altitude and a button to get permission. Free, no account.", "Elige un lugar y obtén una respuesta clara: SÍ, PERMISO o NO, con espacio aéreo, altura máxima y un botón para conseguir el permiso. Gratis, sin cuenta.", "Wähle einen Ort und erhalte eine klare Antwort – JA, GENEHMIGUNG oder NEIN – mit Luftraum, Max-Höhe und einem Knopf für die Genehmigung. Kostenlos, ohne Konto.") },
  ];
  const faqs: [string, string][] = [
    [L("What is the real test like?", "¿Cómo es el examen real?", "Wie läuft die echte Prüfung?"), L("60 scored questions (plus 5 unscored), 3 choices each, 120 minutes, 70% to pass — 42 of 60. It costs about $175 at a PSI test centre, in person. If you fail, you can retake after 14 days. Note: PSI is moving to a new Test Taker Portal on 26 Jan 2027 — no booking or testing 23–25 Jan 2027, so book by 22 Jan or from 26 Jan.", "60 preguntas puntuadas (más 5 sin puntuar), 3 opciones, 120 minutos, 70 % para aprobar: 42 de 60. Cuesta unos $175 en un centro PSI. Si suspendes, puedes repetir a los 14 días. Nota: PSI cambia a un nuevo Portal del Candidato el 26 ene 2027: sin reservas ni exámenes del 23 al 25 ene 2027, reserva antes del 22 ene o a partir del 26 ene.", "60 gewertete Fragen (plus 5 ungewertete), 3 Antworten, 120 Minuten, 70 % zum Bestehen — 42 von 60. Kosten ca. 175 $ bei einem PSI-Testcenter. Bei Nichtbestehen: Wiederholung nach 14 Tagen. Hinweis: PSI wechselt am 26. Jan. 2027 auf ein neues Test-Taker-Portal – keine Buchung oder Prüfung vom 23. bis 25. Jan. 2027, also bis 22. Jan. oder ab 26. Jan. buchen.")],
    [L("What is the pass guarantee?", "¿Qué es la garantía de aprobado?", "Was ist die Bestehensgarantie?"), L("Finish all 600 questions, score 85% or more on two timed mocks, and if you still don't pass the real test within 60 days, Pro is refunded. Full terms will be published with the store launch. The guarantee applies to Pro purchases here and in the store.", "Completa las 600 preguntas, saca 85 % o más en dos exámenes cronometrados y, si aun así no apruebas el examen real en 60 días, se reembolsa Pro. Los términos completos se publicarán con el lanzamiento en tienda. La garantía aplica a las compras de Pro aquí y en la tienda.", "Alle 600 Fragen bearbeiten, in zwei Probeprüfungen mit Zeitlimit 85 % oder mehr erreichen und, wenn du die echte Prüfung trotzdem nicht innerhalb von 60 Tagen bestehst, wird Pro erstattet. Die vollständigen Bedingungen erscheinen mit dem Store-Launch. Die Garantie gilt für Pro-Käufe hier und im Store.")],
    [L("Why charts first?", "¿Por qué cartas primero?", "Warum Karten zuerst?"), L("Since 26 October 2026 the FAA asks chart questions from current sectional charts that are not in the study supplement. Memorising old figures is no longer enough — you have to read any chart, cold.", "Desde el 26 de octubre de 2026 la FAA usa cartas seccionales actuales que no están en el suplemento. Memorizar figuras antiguas ya no basta.", "Seit dem 26. Oktober 2026 stellt die FAA Chart-Fragen aus aktuellen Sectional-Karten, die nicht im Supplement stehen. Alte Figuren auswendig zu lernen reicht nicht mehr.")],
    [L("Are these the actual test questions?", "¿Son las preguntas reales del examen?", "Sind das die echten Prüfungsfragen?"), L("No — and anyone selling “actual questions” is selling you a problem. Every question here is original, written for this app, with a cited rule so you learn the reasoning, not the answer letter.", "No, y quien venda “preguntas reales” te está vendiendo un problema. Todas las preguntas aquí son originales, con su regla citada.", "Nein — und wer „echte Fragen“ verkauft, verkauft dir ein Problem. Alle Fragen hier sind eigens geschrieben, mit zitierter Regel.")],
    [L("Do I need an account?", "¿Necesito una cuenta?", "Brauche ich ein Konto?"), L("No. The free test needs no account and no email. Your progress is stored only on your device.", "No. La prueba gratis no necesita cuenta ni correo. Tu progreso se guarda solo en tu dispositivo.", "Nein. Der kostenlose Test braucht kein Konto und keine E-Mail. Dein Fortschritt bleibt nur auf deinem Gerät.")],
  ];
  return (
    <div className="space-y-14 sm:space-y-20">
      {/* Hero */}
      <section className="grid items-center gap-8 pt-4 md:grid-cols-[1.15fr_1fr] md:pt-8">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full bg-[var(--surface)] px-3 py-1.5 text-xs font-bold text-[var(--accent)] ring-1 ring-[var(--border)]">
            <span aria-hidden>✓</span>{L("Updated for the current FAA exam", "Actualizado para el examen FAA actual", "Aktualisiert für die aktuelle FAA-Prüfung")}
          </p>
          <h2 className="mt-4 text-4xl font-extrabold leading-[1.05] tracking-tight sm:text-5xl">{t.heroTitle}</h2>
          <p className="mt-4 max-w-xl text-lg leading-relaxed text-[var(--dim)]">{t.heroBody}</p>
          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button type="button" onClick={startDiagnostic} className="rounded-full bg-[var(--accent)] px-6 py-3.5 text-base font-bold text-[var(--on-accent)] shadow-lg shadow-sky-900/10 transition hover:brightness-110">
              {L("Try free test →", "Probar gratis →", "Kostenlos testen →")}
            </button>
            <button type="button" onClick={() => go("chart")} className="rounded-full border-2 border-[var(--text)] px-6 py-3 text-base font-bold transition hover:bg-[var(--surface)]">
              {L("See the chart trainer", "Ver el entrenador de cartas", "Karten-Trainer ansehen")}
            </button>
          </div>
          <p className="mt-3 text-sm text-[var(--dim)]">{L("Free · No account · No email — 10 questions, graded on the spot.", "Gratis · Sin cuenta · Sin correo — 10 preguntas, corregidas al momento.", "Kostenlos · Kein Konto · Keine E-Mail — 10 Fragen, sofort korrigiert.")}</p>
          <dl className="mt-8 grid grid-cols-3 gap-3 border-t border-[var(--border)] pt-5">
            {[["73,914", L("tests in 2025", "exámenes en 2025", "Tests 2025")], ["82.96%", L("passed in 2025", "aprobados en 2025", "bestanden 2025")], ["600", L("questions", "preguntas", "Fragen")]].map(([v, l]) => (
              <div key={l}>
                <dt className="sr-only">{l}</dt>
                <dd className="text-2xl font-extrabold tracking-tight sm:text-3xl">{v}</dd>
                <dd className="mt-0.5 text-xs font-semibold text-[var(--dim)]">{l}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="overflow-hidden rounded-3xl border border-[var(--border)] bg-[var(--surface)] shadow-xl shadow-sky-900/5">
          <img src={chicagoExcerpt} alt={L("Real FAA sectional chart excerpt", "Fragmento real de carta seccional FAA", "Echter FAA-Sectional-Ausschnitt")} className="aspect-[4/3] w-full object-cover" />
          <div className="flex items-center gap-3 p-4">
            <img src={logo} alt="" className="h-10 w-10 rounded-xl object-cover" />
            <div>
              <p className="text-sm font-extrabold">{L("Real charts, not memorised figures", "Cartas reales, no figuras memorizadas", "Echte Karten, keine auswendig gelernten Figuren")}</p>
              <p className="text-xs text-[var(--dim)]">{L("Chicago sectional · edition effective 24 Dec 2026", "Carta de Chicago · edición vigente desde 24 dic 2026", "Chicago-Sectional · Ausgabe gültig ab 24. Dez. 2026")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* PSI booking pause — where a learner planning a test sees it */}
      <section className="rounded-3xl border-2 border-amber-500 bg-amber-50 p-6 text-amber-950">
        <p className="text-lg font-extrabold">{L("Planning your test? Read this first", "¿Planeas tu examen? Lee esto primero", "Prüfung geplant? Erst das lesen")}</p>
        <p className="mt-1.5 leading-relaxed text-[15px]">{L("No FAA knowledge tests 23–25 Jan 2027. Book by 22 Jan or from 26 Jan — PSI's new Test Taker Portal launches 26 Jan 2027.", "No hay exámenes de conocimientos FAA del 23 al 25 ene 2027. Reserva antes del 22 ene o a partir del 26 ene: el nuevo Portal del Candidato de PSI se lanza el 26 ene 2027.", "Vom 23. bis 25. Jan. 2027 gibt es keine FAA-Wissensprüfungen. Buche bis 22. Jan. oder ab 26. Jan. — das neue PSI-Test-Taker-Portal startet am 26. Jan. 2027.")}</p>
      </section>

      {/* Free full mock — the funnel, no signup (W3) */}
      <section className="rounded-3xl border-2 border-[var(--accent)] bg-[var(--surface)] p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-2xl font-extrabold">{L("Free 60-question timed mock", "Examen cronometrado gratis de 60 preguntas", "Kostenlose 60-Fragen-Probeprüfung mit Zeitlimit")}</p>
            <p className="mt-1 max-w-2xl text-sm leading-relaxed text-[var(--dim)]">{L("Exactly like the real test: 60 questions, 120 minutes, 70% to pass, weighted to the current blueprint — then a topic-by-topic diagnostic report showing your weakest area and your margin. No account, no email. Your first full mock is free; unlimited mocks are in Lifetime.", "Exactamente como el examen real: 60 preguntas, 120 minutos, 70 % para aprobar, según el temario actual, y luego un informe diagnóstico por temas con tu área débil y tu margen. Sin cuenta ni correo. Tu primer examen completo es gratis; los ilimitados están en Lifetime.", "Genau wie die echte Prüfung: 60 Fragen, 120 Minuten, 70 % zum Bestehen, nach aktuellem Blueprint – danach ein Diagnose-Bericht pro Thema mit deiner Schwachstelle und deinem Abstand. Kein Konto, keine E-Mail. Deine erste volle Probeprüfung ist kostenlos; unbegrenzte sind in Lifetime.")}</p>
          </div>
          <button type="button" onClick={startMock} className="shrink-0 rounded-full bg-[var(--accent)] px-6 py-3.5 font-bold text-[var(--on-accent)]">{L("Start free mock →", "Empezar examen gratis →", "Kostenlose Probeprüfung starten →")}</button>
        </div>
      </section>

      {/* Can I Fly Here? — free killer feature */}
      <section className="rounded-3xl bg-[var(--text)] p-6 text-[var(--bg)]">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-2xl font-extrabold">{L("📍 Can I fly here?", "📍 ¿Puedo volar aquí?", "📍 Darf ich hier fliegen?")}</p>
            <p className="mt-1 text-sm opacity-90">{L("One plain answer — GO, NEED PERMISSION or NO-GO — for any place. Free, no account.", "Una respuesta clara — SÍ, PERMISO o NO — para cualquier lugar. Gratis, sin cuenta.", "Eine klare Antwort — JA, GENEHMIGUNG oder NEIN — für jeden Ort. Kostenlos, ohne Konto.")}</p>
          </div>
          <button type="button" onClick={() => go("fly")} className="shrink-0 rounded-full bg-[var(--accent)] px-6 py-3.5 font-bold text-[var(--on-accent)]">{L("Check a place →", "Comprobar un lugar →", "Ort prüfen →")}</button>
        </div>
      </section>

      {/* Pass guarantee */}
      <section className="rounded-3xl border-2 border-[var(--accent)] bg-[var(--surface)] p-6">
        <p className="text-2xl font-extrabold">{L("✓ Pass guarantee", "✓ Garantía de aprobado", "✓ Bestehensgarantie")}</p>
        <p className="mt-2 leading-relaxed text-[var(--dim)]">{L("Finish all 600 questions and score 85%+ on two timed mocks. If you still don't pass the real test within 60 days, Pro is refunded. Conditions: complete the bank and both mocks before your test date, and send us your PSI score report. Full terms come with the store launch.", "Completa las 600 preguntas y saca 85 % o más en dos exámenes cronometrados. Si aun así no apruebas el examen real en 60 días, se reembolsa Pro. Condiciones: completa el banco y ambos exámenes antes de tu fecha de examen y envíanos tu informe de PSI. Los términos completos llegan con el lanzamiento en tienda.", "Alle 600 Fragen bearbeiten und in zwei Probeprüfungen mit Zeitlimit 85 % oder mehr erreichen. Wenn du die echte Prüfung trotzdem nicht innerhalb von 60 Tagen bestehst, wird Pro erstattet. Bedingungen: Bank und beide Probeprüfungen vor dem Prüfungstermin abschließen und uns deinen PSI-Score-Report schicken. Vollständige Bedingungen kommen mit dem Store-Launch.")}</p>
      </section>

      {/* Your progress, only once you have started */}
      {stats.seen > 0 && (
        <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-bold text-[var(--dim)]">{t.ready}</p>
              <p className="mono mt-1 text-4xl font-semibold">{stats.readiness}%</p>
              <p className="mt-1 text-sm text-[var(--dim)]">
                {stats.lastMock ? fmt(t.lastMock, { c: stats.lastMock.correct, t: stats.lastMock.total }) : t.basedPractice}
              </p>
            </div>
            <div className="flex gap-2 text-center">
              <div className="rounded-2xl bg-[var(--surface2)] px-4 py-3"><p className="mono text-xl font-semibold">{stats.streak}</p><p className="text-[11px] text-[var(--dim)]">{t.streak}</p></div>
              <div className="rounded-2xl bg-[var(--surface2)] px-4 py-3"><p className="mono text-xl font-semibold">{stats.seen}</p><p className="text-[11px] text-[var(--dim)]">{t.answered}</p></div>
              <div className="rounded-2xl bg-[var(--surface2)] px-4 py-3"><p className="mono text-xl font-semibold">{stats.acc}%</p><p className="text-[11px] text-[var(--dim)]">{t.accuracy}</p></div>
            </div>
            <button type="button" onClick={() => go("practice")} className="rounded-full bg-[var(--text)] px-5 py-3 font-bold text-[var(--bg)]">{L("Continue practising →", "Seguir practicando →", "Weiter üben →")}</button>
          </div>
        </section>
      )}

      {/* How it works */}
      <section>
        <p className="mono text-xs font-bold tracking-widest text-[var(--accent)]">{L("HOW IT WORKS", "CÓMO FUNCIONA", "SO FUNKTIONIERT'S")}</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">{L("Pass in three steps", "Aprueba en tres pasos", "In drei Schritten bestehen")}</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {steps.map((s) => (
            <article key={s.n} className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm">
              <p className="flex h-10 w-10 items-center justify-center rounded-full bg-[var(--accent)] text-lg font-extrabold text-[var(--on-accent)]">{s.n}</p>
              <h3 className="mt-4 text-lg font-extrabold">{s.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--dim)]">{s.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Features */}
      <section>
        <p className="mono text-xs font-bold tracking-widest text-[var(--accent)]">{L("EVERYTHING INCLUDED", "TODO INCLUIDO", "ALLES INKLUSIVE")}</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">{L("Built to teach, not just to quiz", "Hecho para enseñar, no solo para examinar", "Gemacht zum Lernen, nicht nur zum Abfragen")}</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((f) => (
            <article key={f.title} className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm transition hover:shadow-md">
              <p aria-hidden className="text-2xl">{f.icon}</p>
              <h3 className="mt-3 text-lg font-extrabold">{f.title}</h3>
              <p className="mt-1.5 text-[15px] leading-relaxed text-[var(--dim)]">{f.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Pricing — Free vs Pro, honest value framing */}
      <section className="rounded-[2rem] bg-[var(--navy)] p-6 text-white sm:p-10">
        <p className="mono text-xs font-bold tracking-widest text-sky-300">{L("ONE PRICE · NO SUBSCRIPTION", "UN SOLO PRECIO · SIN SUSCRIPCIÓN", "EIN PREIS · KEIN ABO")}</p>
        <h2 className="mt-2 text-3xl font-extrabold tracking-tight">{L("Pay once. Pass once.", "Paga una vez. Aprueba una vez.", "Einmal zahlen. Einmal bestehen.")}</h2>
        <p className="mt-2 max-w-2xl text-white/80">{L("A failed test costs about $175 — and 14 days. Pro costs less than one-fifth of a retake, and it is yours until you pass.", "Un examen suspendido cuesta unos $175, y 14 días. Pro cuesta menos de una quinta parte de repetirlo, y es tuyo hasta aprobar.", "Ein nicht bestandener Test kostet ca. 175 $ — und 14 Tage. Pro kostet weniger als ein Fünftel einer Wiederholung und gehört dir bis zum Bestehen.")}</p>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          <div className="rounded-3xl bg-white/10 p-6 ring-1 ring-white/15">
            <p className="font-extrabold">{t.free}</p>
            <p className="mono mt-1 text-3xl font-semibold">$0</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm text-white/85">
              <li>{fmt(t.freeQ, { n: FREE_COUNT })}</li>
              <li>{t.freeDiag}</li>
              <li>{t.freeChart}</li>
              <li>{t.freeSrs}</li>
            </ul>
            <button type="button" onClick={startDiagnostic} className="mt-5 w-full rounded-full bg-white px-5 py-3 font-bold text-[var(--navy)]">{L("Start free test", "Empezar la prueba gratis", "Kostenlosen Test starten")}</button>
          </div>
          <div className="rounded-3xl bg-white p-6 text-[#0a2540] shadow-xl">
            <p className="font-extrabold">{t.proLine}</p>
            <p className="mono mt-1 text-3xl font-semibold">$14.99 <span className="text-base text-slate-600 line-through">$19.99</span> <span className="text-sm font-bold text-[#0369a1]">{L("launch price · until 23 Mar 2027", "precio de lanzamiento · hasta el 23 mar 2027", "Einführungspreis · bis 23. März 2027")}</span></p>
            <p className="mt-1 text-sm text-slate-600">{L("One-time payment · No subscription · Yours until you pass", "Pago único · Sin suscripción · Tuyo hasta aprobar", "Einmalzahlung · Kein Abo · Deins bis zum Bestehen")}</p>
            <ul className="mt-3 list-disc space-y-1.5 pl-5 text-sm">
              <li>{fmt(t.proAll, { n: BANK_TARGET })}</li>
              <li>{t.proMocks}</li>
              <li>{t.proSets}</li>
              <li>{t.proRetake}</li>
            </ul>
            {pro ? (
              <p className="mt-5 w-full rounded-full bg-[var(--accent)] px-5 py-3 text-center font-bold text-[var(--on-accent)]">{t.proActive}</p>
            ) : (
              <PayForm t={t} />
            )}
            {/* Voucher — launch code FLY5: $5 off the $19.99 full price (= $14.99). Checks the code only; never unlocks Pro. Payment goes through the Mollie checkout below. */}
            <div className="mt-4 border-t border-slate-200 pt-4">
              <p className="text-sm font-extrabold">{L("Have a voucher code?", "¿Tienes un código de vale?", "Hast du einen Gutscheincode?")}</p>
              <div className="mt-2 flex gap-2">
                <input
                  type="text"
                  value={voucherCode}
                  onChange={(e) => setVoucherCode(e.target.value)}
                  placeholder={L("Enter code", "Escribe el código", "Code eingeben")}
                  aria-label={L("Voucher code", "Código de vale", "Gutscheincode")}
                  className="min-w-0 flex-1 rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold uppercase text-[#0a2540]"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = voucherCode.trim().toUpperCase();
                    if (clean === "FLY5") {
                      setVoucherOk(true);
                      try { localStorage.setItem("part107-voucher-code", clean); } catch { /* storage unavailable: code still applies for this visit */ }
                      setVoucherMsg(L("Code accepted — $5 off the $19.99 full price, so you pay $14.99.", "Código aceptado: $5 menos sobre el precio completo de $19,99, así que pagas $14,99.", "Code akzeptiert — $5 Rabatt auf den vollen Preis von $19,99, du zahlst also $14,99."));
                    } else {
                      setVoucherOk(false);
                      setVoucherMsg(L("That code doesn't work. Check the spelling and try again — or continue at the launch price of $14.99.", "Ese código no funciona. Revisa la ortografía e inténtalo de nuevo, o sigue con el precio de lanzamiento de $14,99.", "Dieser Code funktioniert nicht. Prüfe die Schreibweise und versuche es erneut — oder fahre mit dem Einführungspreis von $14,99 fort."));
                    }
                  }}
                  className="shrink-0 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-bold text-[#0a2540]"
                >
                  {L("Apply code", "Aplicar código", "Code einlösen")}
                </button>
              </div>
              {voucherMsg ? <p className={`mt-2 text-sm ${voucherOk ? "font-bold text-[#0369a1]" : "text-[#7f1d1d]"}`}>{voucherMsg}</p> : null}
              <p className="mt-2 text-xs text-slate-600">{L("Store promo codes are redeemed in the App Store or Play Store, not here. This code only changes the price shown — it never unlocks Pro by itself, and payment here goes through secure Mollie checkout.", "Los códigos promocionales de la tienda se canjean en el App Store o Play Store, no aquí. Este código solo cambia el precio mostrado: nunca desbloquea Pro por sí solo, y el pago aquí se hace por Mollie de forma segura.", "Store-Gutscheincodes werden im App Store oder Play Store eingelöst, nicht hier. Dieser Code ändert nur den angezeigten Preis — er schaltet Pro nie allein frei, und die Zahlung hier läuft über den sicheren Mollie-Checkout.")}</p>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section>
        <h2 className="text-3xl font-extrabold tracking-tight">{L("Questions, answered", "Preguntas frecuentes", "Fragen, beantwortet")}</h2>
        <div className="mt-6 space-y-3">
          {faqs.map(([q, a]) => (
            <details key={q} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <summary className="cursor-pointer text-base font-extrabold">{q}</summary>
              <p className="mt-2 leading-relaxed text-[var(--dim)]">{a}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="flex flex-col items-start gap-4 rounded-[2rem] border border-[var(--border)] bg-[var(--surface)] p-6 shadow-sm sm:flex-row sm:items-center sm:justify-between sm:p-8">
        <div className="flex items-center gap-4">
          <img src={logo} alt="" className="h-14 w-14 rounded-2xl object-cover shadow-sm" />
          <div>
            <h2 className="text-2xl font-extrabold tracking-tight">{L("Ready to see where you stand?", "¿Listo para ver dónde estás?", "Bereit zu sehen, wo du stehst?")}</h2>
            <p className="mt-1 text-[var(--dim)]">{L("Ten questions. Two minutes. Free.", "Diez preguntas. Dos minutos. Gratis.", "Zehn Fragen. Zwei Minuten. Kostenlos.")}</p>
          </div>
        </div>
        <button type="button" onClick={startDiagnostic} className="shrink-0 rounded-full bg-[var(--accent)] px-6 py-3.5 font-bold text-[var(--on-accent)] shadow-lg shadow-sky-900/10">
          {L("Try free test →", "Probar gratis →", "Kostenlos testen →")}
        </button>
      </section>
    </div>
  );
}

function Learn({ t, lang }: { t: Record<string, string>; lang: Lang }) {
  const LESSONS = lessonsFor(lang);
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<string | null>(LESSONS[0]?.id ?? null);
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [tutorQ, setTutorQ] = useState("");
  const [tutorAnswer, setTutorAnswer] = useState<{ title: string; body: string; cite: string } | null>(null);
  const [tutorNone, setTutorNone] = useState(false);
  const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
  const list = LESSONS.filter((l) => (l.title + l.topic + l.body.join(" ")).toLowerCase().includes(q.toLowerCase()));
  const speak = (lesson: { id: string; title: string; body: string[] }) => {
    if (!("speechSynthesis" in window)) { setSpeaking(null); return; }
    window.speechSynthesis.cancel();
    if (speaking === lesson.id) { setSpeaking(null); return; }
    const u = new SpeechSynthesisUtterance(`${lesson.title}. ${lesson.body.join(" ")}`);
    u.lang = localeFor(lang);
    u.onend = () => setSpeaking(null);
    setSpeaking(lesson.id);
    window.speechSynthesis.speak(u);
  };
  useEffect(() => () => { if ("speechSynthesis" in window) window.speechSynthesis.cancel(); }, []);
  const askTutor = async () => {
    const words = tutorQ.toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 3);
    if (words.length === 0) { setTutorAnswer(null); setTutorNone(true); return; }
    const score = (text: string) => words.reduce((a, w) => a + (text.toLowerCase().includes(w) ? 1 : 0), 0);
    const bestLesson = [...LESSONS].map((l) => ({ l, s: score(l.title + " " + l.body.join(" ")) })).sort((a, b) => b.s - a.s)[0];
    const bestQ = [...(await loadBank()).QUESTIONS].map((qq) => ({ qq, s: score(qq.text + " " + qq.explanation) })).sort((a, b) => b.s - a.s)[0];
    if (bestLesson && bestLesson.s >= 2 && (!bestQ || bestLesson.s >= bestQ.s)) {
      setTutorAnswer({ title: bestLesson.l.title, body: bestLesson.l.body[0] ?? "", cite: `${bestLesson.l.topic} · ${L("lesson", "lección", "Lektion")}` });
      setTutorNone(false);
    } else if (bestQ && bestQ.s >= 2) {
      setTutorAnswer({ title: bestQ.qq.text, body: bestQ.qq.explanation, cite: bestQ.qq.citation });
      setTutorNone(false);
    } else { setTutorAnswer(null); setTutorNone(true); }
  };
  return (
    <div>
      <h2 className="text-2xl font-extrabold">{t.learnTitle}</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">{t.learnDesc}</p>
      <section className="mt-5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 className="text-lg font-extrabold">{L("Ask the study helper", "Pregunta al ayudante de estudio", "Frag den Lern-Helfer")}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{L("Answers only from this app's lessons and questions, always with a citation. It never invents an answer — if it does not know, it says so.", "Responde solo con las lecciones y preguntas de esta app, siempre con cita. Nunca inventa: si no sabe, lo dice.", "Antwortet nur aus den Lektionen und Fragen dieser App, immer mit Quellenangabe. Er erfindet nichts – wenn er es nicht weiß, sagt er es.")}</p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input value={tutorQ} onChange={(e) => setTutorQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") askTutor(); }}
            placeholder={L("e.g. What is the Mode C veil?", "p. ej. ¿Qué es el velo Mode C?", "z. B. Was ist der Mode-C-Schleier?")}
            aria-label={L("Ask the study helper", "Pregunta al ayudante de estudio", "Frag den Lern-Helfer")}
            className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-4 py-3" />
          <button type="button" onClick={askTutor} className="rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)]">{L("Ask", "Preguntar", "Fragen")}</button>
        </div>
        {tutorAnswer && (
          <div className="mt-3 rounded-2xl bg-[var(--surface2)] p-4" aria-live="polite">
            <p className="font-bold">{tutorAnswer.title}</p>
            <p className="mt-1 text-[15px] leading-relaxed">{tutorAnswer.body}</p>
            <p className="mono mt-2 text-xs font-semibold text-[var(--accent)]">{L("Source", "Fuente", "Quelle")}: {tutorAnswer.cite}</p>
          </div>
        )}
        {tutorNone && (
          <p className="mt-3 rounded-2xl bg-[var(--surface2)] p-4 text-sm font-semibold" aria-live="polite">
            {L("I don't know that from the lessons or questions in this app — try the search above, or ask about airspace, charts, weather or Part 107 rules.", "No lo sé a partir de las lecciones o preguntas de esta app: prueba la búsqueda de arriba, o pregunta sobre espacio aéreo, cartas, meteorología o reglas del Part 107.", "Das weiß ich aus den Lektionen und Fragen dieser App nicht – probiere die Suche oben, oder frage zu Luftraum, Karten, Wetter oder Part-107-Regeln.")}
          </p>
        )}
      </section>
      <CheatSheet lang={lang} />
      <input aria-label={t.searchLessons} placeholder={t.searchLessonsPh} value={q} onChange={(e) => setQ(e.target.value)}
        className="mt-4 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
      <div className="mt-4 space-y-3">
        {list.map((l) => (
          <article key={l.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)]">
            <button type="button" aria-expanded={open === l.id} onClick={() => setOpen(open === l.id ? null : l.id)}
              className="flex w-full items-center justify-between gap-3 p-5 text-left">
              <span><span className="mono text-xs font-semibold text-[var(--accent)]">{topicLabel(lang, l.topic).toUpperCase()} · {l.minutes} {t.min}</span>
                <span className="block text-lg font-bold">{l.title}</span></span>
              <span aria-hidden className="text-xl">{open === l.id ? "−" : "+"}</span>
            </button>
            {open === l.id && (
              <div className="space-y-3 px-5 pb-5 text-[15px] leading-relaxed">
                <button type="button" onClick={() => speak(l)} aria-pressed={speaking === l.id}
                  className="rounded-xl bg-[var(--surface2)] px-4 py-2.5 text-sm font-bold">
                  {speaking === l.id ? L("■ Stop listening", "■ Dejar de escuchar", "■ Anhören stoppen") : L("▶ Listen to this lesson", "▶ Escuchar esta lección", "▶ Diese Lektion anhören")}
                </button>
                <p className="text-xs text-[var(--dim)]">{L("Audio uses your device's own voice — no audio files are copied or stored.", "El audio usa la voz de tu propio dispositivo: no se copian ni guardan archivos de audio.", "Audio nutzt die Stimme deines Geräts – keine Audiodateien werden kopiert oder gespeichert.")}</p>
                {l.body.map((p, i) => <p key={i}>{p}</p>)}
                <div className="rounded-xl bg-[var(--surface2)] p-4">
                  <p className="font-bold">{t.traps}</p>
                  <ul className="mt-2 list-disc space-y-1 pl-5">{l.traps.map((x, i) => <li key={i}>{x}</li>)}</ul>
                </div>
              </div>
            )}
          </article>
        ))}
        {list.length === 0 && <p className="py-8 text-center text-[var(--dim)]">{fmt(t.noLessons, { q })}</p>}
      </div>
    </div>
  );
}

function ChartFigure({ className, t }: { className: string; t: Record<string, string> }) {
  return (
        <svg viewBox="0 0 100 100" className={className} role="img" aria-label={t.chartAria}>
          <rect width="100" height="100" fill="#f3ecd9" />
          {Array.from({ length: 9 }, (_, i) => <line key={`v${i}`} x1={i * 12.5} y1="0" x2={i * 12.5} y2="100" stroke="#d8cdb0" strokeWidth="0.25" />)}
          {Array.from({ length: 8 }, (_, i) => <line key={`h${i}`} x1="0" y1={i * 14.3} x2="100" y2={i * 14.3} stroke="#d8cdb0" strokeWidth="0.25" />)}
          <path d="M0,88 C25,80 40,92 62,84 C80,78 92,86 100,82 L100,100 L0,100 Z" fill="#cfe3f5" />
          <circle cx="30" cy="30" r="24" fill="none" stroke="#c2187a" strokeWidth="0.45" />
          <circle cx="30" cy="30" r="15" fill="rgba(29,78,216,0.07)" stroke="#1d4ed8" strokeWidth="0.8" />
          <circle cx="30" cy="30" r="8" fill="rgba(29,78,216,0.10)" stroke="#1d4ed8" strokeWidth="0.8" />
          <text x="30" y="13" textAnchor="middle" fontSize="3.2" fill="#1d4ed8" fontWeight="700">100/45</text>
          <text x="30" y="24" textAnchor="middle" fontSize="3.2" fill="#1d4ed8" fontWeight="700">100/SFC</text>
          <circle cx="62" cy="38" r="9" fill="rgba(29,78,216,0.05)" stroke="#1d4ed8" strokeWidth="0.7" strokeDasharray="2 1.2" />
          <text x="62" y="31" textAnchor="middle" fontSize="3.4" fill="#1d4ed8" fontWeight="700">[28]</text>
          <circle cx="82" cy="68" r="8" fill="rgba(194,24,122,0.06)" stroke="#c2187a" strokeWidth="0.7" strokeDasharray="2 1.2" />
          <path d="M32,86 Q45,62 58,86 Q45,74 32,86" fill="rgba(194,24,122,0.20)" stroke="#c2187a" strokeWidth="0.4" />
          <path d="M2,92 Q15,66 28,92 Q15,80 2,92" fill="rgba(29,78,216,0.16)" stroke="#1d4ed8" strokeWidth="0.4" />
          <line x1="5" y1="8" x2="78" y2="22" stroke="#7aa7d9" strokeWidth="0.7" />
          <text x="42" y="12.5" fontSize="3" fill="#35618f" fontWeight="700">V-16</text>
          <path d="M10,44 L30,44 L30,60 L10,60 Z" fill="rgba(194,24,122,0.08)" stroke="#c2187a" strokeWidth="0.5" />
          <text x="20" y="50" textAnchor="middle" fontSize="2.8" fill="#8a0f57" fontWeight="700">MOA</text>
          <text x="88" y="18" textAnchor="middle" fontSize="6" fill="#14213d" fontWeight="800">1<tspan fontSize="3.6">2</tspan></text>
          <g fontSize="2.7" fill="#14213d">
            <circle cx="30" cy="30" r="1.7" fill="#fff" stroke="#1d4ed8" strokeWidth="0.6" />
            <text x="33" y="29">METRO INTL</text><text x="33" y="32.4">CT 118.7 ATIS 124.1</text><text x="33" y="35.8">512 L 100 122.95Ⓒ</text>
            <circle cx="62" cy="38" r="1.5" fill="#fff" stroke="#1d4ed8" strokeWidth="0.6" />
            <text x="65" y="37">RIVERTOWN</text><text x="65" y="40.4">CT 118.3★ ASOS 135.9</text><text x="65" y="43.8">350 L 52 122.8Ⓒ RP27</text>
            <circle cx="82" cy="68" r="1.5" fill="#fff" stroke="#c2187a" strokeWidth="0.6" />
            <text x="85" y="67">MILLVILLE MUNI</text><text x="85" y="70.4">AWOS 119.02 · 412</text><text x="85" y="73.8">45 · 122.7Ⓒ</text>
            <circle cx="70" cy="85" r="1.4" fill="#fff" stroke="#c2187a" strokeWidth="0.6" />
            <text x="73" y="84">PINE FIELD</text><text x="73" y="87.4">610 · 32 · 122.9Ⓒ</text>
            <path d="M52,52 l1.2,3 h-2.4 Z" fill="#14213d" />
            <text x="54" y="54">758</text><text x="54" y="57.4">(408)</text>
          </g>
          <text x="2" y="97" fontSize="2.6" fill="#5b6478">{t.notForNav}</text>
        </svg>
  );
}

function DesertFigure({ className }: { className: string }) {
  // Second original training schematic: "Desert West" — Class C + MOA +
  // restricted area + Victor airway + private strip. Same symbols, different
  // region, so learners practise reading a chart they have never seen.
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Desert West training sectional schematic">
      <rect width="100" height="100" fill="#f3ecd9" />
      {Array.from({ length: 9 }, (_, i) => <line key={`v${i}`} x1={i * 12.5} y1="0" x2={i * 12.5} y2="100" stroke="#d8cdb0" strokeWidth="0.25" />)}
      {Array.from({ length: 8 }, (_, i) => <line key={`h${i}`} x1="0" y1={i * 14.3} x2="100" y2={i * 14.3} stroke="#d8cdb0" strokeWidth="0.25" />)}
      <ellipse cx="82" cy="85" rx="16" ry="7" fill="#cfe3f5" />
      <text x="82" y="86" textAnchor="middle" fontSize="2.6" fill="#5b6478">DRY LAKE</text>
      <line x1="8" y1="92" x2="92" y2="8" stroke="#1d4ed8" strokeWidth="0.7" />
      <text x="50" y="52" fontSize="2.8" fill="#1d4ed8" fontWeight="700" transform="rotate(-45 50 52)">V12</text>
      <path d="M62,8 L96,8 L96,30 L78,34 L62,26 Z" fill="rgba(194,24,122,0.08)" stroke="#c2187a" strokeWidth="0.6" strokeDasharray="3 1.5" />
      <text x="80" y="18" textAnchor="middle" fontSize="3" fill="#c2187a" fontWeight="700">MOA</text>
      <path d="M6,62 L30,62 L34,88 L8,90 Z" fill="rgba(29,78,216,0.08)" stroke="#1d4ed8" strokeWidth="0.6" strokeDasharray="3 1.5" />
      <text x="20" y="76" textAnchor="middle" fontSize="2.8" fill="#1d4ed8" fontWeight="700">R-2301</text>
      <circle cx="32" cy="32" r="14" fill="none" stroke="#c2187a" strokeWidth="0.45" />
      <circle cx="32" cy="32" r="7" fill="rgba(29,78,216,0.10)" stroke="#1d4ed8" strokeWidth="0.8" />
      <text x="32" y="20" textAnchor="middle" fontSize="3.2" fill="#1d4ed8" fontWeight="700">47/SFC</text>
      <text x="32" y="42" textAnchor="middle" fontSize="2.6" fill="#14213d">DESERT CITY</text>
      <text x="32" y="45.5" textAnchor="middle" fontSize="2.4" fill="#5b6478">CT 119.1★ ASOS 135.9</text>
      <circle cx="72" cy="68" r="1.5" fill="#fff" stroke="#c2187a" strokeWidth="0.6" />
      <text x="75" y="67" fontSize="2.6" fill="#14213d">SAND STRIP (R)</text>
      <text x="75" y="70.5" fontSize="2.4" fill="#5b6478">2,900 · 122.9Ⓒ</text>
      <path d="M50,58 l1.2,3 h-2.4 Z" fill="#14213d" />
      <text x="52" y="59" fontSize="2.6" fill="#14213d">1245</text>
      <text x="52" y="62.4" fontSize="2.4" fill="#5b6478">(843)</text>
      <text x="2" y="97" fontSize="2.6" fill="#5b6478">Training schematic — NOT FOR NAVIGATION</text>
    </svg>
  );
}

function ChartTrainer({ t, lang, startChartGauntlet }: { t: Record<string, string>; lang: Lang; startChartGauntlet: () => void }) {
  const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
  const CHART_SPOTS = chartSpotsFor(lang);
  // Second region: Desert West — same symbols, different chart, so learners
  // practise on a sectional they have never seen (hometown practice).
  const DESERT_SPOTS = [
    { id: "d-c", label: "C", x: 32, y: 32, title: L("Desert City — Class C", "Desert City — Clase C", "Desert City — Klasse C"),
      detail: L("Solid magenta circle: Class C airspace, surface to 4,700 ft MSL. The tower frequency is 119.1 (★ = part-time tower, check the Chart Supplement).", "Círculo magenta sólido: espacio aéreo Clase C, superficie a 4.700 ft MSL. La frecuencia de torre es 119.1 (★ = torre de horario parcial).", "Magenta-Kreis: Luftraum Klasse C, Boden bis 4.700 ft MSL. Turmfrequenz 119.1 (★ = Teilzeit-Turm, Supplement prüfen)."),
      rule: L("LAANC authorisation required — check the grid height before you fly.", "Se requiere autorización LAANC: comprueba la altura de la cuadrícula antes de volar.", "LAANC-Genehmigung erforderlich – Rasterhöhe vor dem Flug prüfen.") },
    { id: "d-moa", label: "M", x: 80, y: 18, title: L("MOA — Military Operations Area", "MOA — zona de operaciones militares", "MOA — militärisches Übungsgebiet"),
      detail: L("Magenta hatched area: military training happens here. It is not prohibited, but you must check whether it is active (NOTAMs / flight service) — military aircraft may be fast and low.", "Zona rayada en magenta: hay entrenamiento militar. No está prohibida, pero debes comprobar si está activa (NOTAM): los aviones militares pueden ser rápidos y bajos.", "Magenta schraffiert: Hier findet militärisches Training statt. Nicht verboten, aber prüfe, ob es aktiv ist (NOTAM) – Militärflugzeuge können schnell und tief sein."),
      rule: L("Check NOTAMs before flying near a MOA.", "Consulta los NOTAM antes de volar cerca de un MOA.", "Vor dem Flug in MOA-Nähe NOTAMs prüfen.") },
    { id: "d-r", label: "R", x: 20, y: 76, title: L("R-2301 — Restricted area", "R-2301 — zona restringida", "R-2301 — Sperrgebiet"),
      detail: L("Blue hatched area labelled R-2301: restricted airspace. When it is active, no entry without permission from the controlling agency.", "Zona rayada en azul R-2301: espacio aéreo restringido. Cuando está activa, no se entra sin permiso de la agencia responsable.", "Blau schraffiert, R-2301: Sperrgebiet. Wenn aktiv, kein Einflug ohne Erlaubnis der zuständigen Stelle."),
      rule: L("Restricted when active — check NOTAMs; never assume it is cold.", "Restringida cuando está activa: consulta NOTAM; nunca supongas que está inactiva.", "Wenn aktiv gesperrt – NOTAMs prüfen; nie annehmen, dass es kalt ist.") },
    { id: "d-v", label: "V", x: 55, y: 45, title: L("V12 — Victor airway", "V12 — aerovía Victor", "V12 — Victor-Luftstraße"),
      detail: L("The blue line is Victor airway V12. Victor airways are Class E airspace with a floor of 1,200 ft AGL — below that floor it is Class G.", "La línea azul es la aerovía Victor V12. Las aerovías Victor son espacio aéreo Clase E con suelo a 1.200 ft AGL; por debajo es Clase G.", "Die blaue Linie ist die Victor-Luftstraße V12. Victor-Luftstraßen sind Luftraum Klasse E mit Boden bei 1.200 ft AGL – darunter Klasse G."),
      rule: L("Flying below 1,200 ft AGL here is Class G — no authorisation needed.", "Volar por debajo de 1.200 ft AGL aquí es Clase G: sin autorización.", "Unter 1.200 ft AGL ist hier Klasse G – keine Genehmigung nötig.") },
    { id: "d-s", label: "S", x: 72, y: 68, title: L("Sand Strip (R) — private airport", "Sand Strip (R) — aeropuerto privado", "Sand Strip (R) — Privatflugplatz"),
      detail: L("The (R) means a private airport with no tower. No authorisation is needed in Class G, but monitor the CTAF (122.9) and stay clear of the pattern.", "La (R) indica un aeropuerto privado sin torre. No se necesita autorización en Clase G, pero escucha la CTAF (122.9) y mantente alejado del circuito.", "Das (R) bedeutet Privatflugplatz ohne Turm. In Klasse G keine Genehmigung nötig, aber CTAF (122.9) abhören und Platzrunde meiden."),
      rule: L("Class G — listen on CTAF, give way to manned traffic.", "Clase G: escucha la CTAF y cede el paso al tráfico tripulado.", "Klasse G – CTAF abhören, bemanntem Verkehr Vorfahrt geben.") },
    { id: "d-o", label: "O", x: 50, y: 60, title: L("Obstruction 1,245 ft", "Obstáculo 1.245 ft", "Hindernis 1.245 ft"),
      detail: L("The triangle marks an obstruction: 1,245 ft above sea level (MSL), 843 ft above the ground (AGL). The number in brackets is the one that matters for your 400 ft limit.", "El triángulo marca un obstáculo: 1.245 ft sobre el nivel del mar (MSL), 843 ft sobre el suelo (AGL). El número entre paréntesis es el que importa para tu límite de 400 ft.", "Das Dreieck markiert ein Hindernis: 1.245 ft über Meer (MSL), 843 ft über Grund (AGL). Die Zahl in Klammern zählt für dein 400-ft-Limit."),
      rule: L("MSL is the top number, AGL is in brackets — do not mix them up.", "MSL es el número de arriba, AGL va entre paréntesis: no los confundas.", "MSL steht oben, AGL in Klammern – nicht verwechseln.") },
  ];
  // Second real region: Denver — real FAA Denver sectional, edition effective
  // 24 Dec 2026 (next 18 Feb 2027). Class B + Centennial Class D + Colorado
  // Springs Class C on one real chart, so learners practise on a second
  // current sectional they have never seen.
  const DENVER_SPOTS = [
    { id: "den-b", label: "B", x: 30, y: 22, title: L("Denver — Class B", "Denver — Clase B", "Denver — Klasse B"),
      detail: L("The solid blue rings and yellow fill are Denver Class B, surface to 12,000 ft MSL in the core (120/SFC). The 30 NM Mode C veil ring runs around the whole area.", "Los anillos azules sólidos y el relleno amarillo son la Clase B de Denver, superficie a 12.000 ft MSL en el núcleo (120/SFC). El anillo Mode C de 30 NM rodea toda la zona.", "Die blauen Ringe und gelbe Fläche sind Denver Klasse B, Boden bis 12.000 ft MSL im Kern (120/SFC). Der 30-NM-Mode-C-Ring umgibt das ganze Gebiet."),
      rule: L("LAANC authorisation required — check the grid height; the core grid is often 0 ft.", "Se requiere autorización LAANC: comprueba la altura de la cuadrícula; el núcleo suele ser 0 ft.", "LAANC-Genehmigung erforderlich – Rasterhöhe prüfen; im Kern oft 0 ft.") },
    { id: "den-d", label: "D", x: 34, y: 40, title: L("Centennial (APA) — Class D", "Centennial (APA) — Clase D", "Centennial (APA) — Klasse D"),
      detail: L("Centennial is a towered airport (blue symbol, CT 118.9) inside a dashed blue Class D circle, ceiling [65] = 6,500 ft MSL. It sits under Denver's Class B shelves — read both layers.", "Centennial es un aeropuerto con torre (símbolo azul, CT 118.9) dentro de un círculo Clase D azul discontinuo, techo [65] = 6.500 ft MSL. Está bajo las capas de la Clase B de Denver: lee ambas.", "Centennial ist ein Flughafen mit Turm (blaues Symbol, CT 118.9) im gestrichelten blauen Klasse-D-Kreis, Decke [65] = 6.500 ft MSL. Er liegt unter den Klasse-B-Schichten von Denver – beide Ebenen lesen."),
      rule: L("Class D needs authorisation; the Class B shelf above it is a separate layer.", "La Clase D necesita autorización; la capa Clase B encima es aparte.", "Klasse D braucht Genehmigung; die Klasse-B-Schicht darüber ist eine eigene Ebene.") },
    { id: "den-c", label: "C", x: 38, y: 92, title: L("Colorado Springs — Class C", "Colorado Springs — Clase C", "Colorado Springs — Klasse C"),
      detail: L("Solid magenta rings: Colorado Springs Class C, surface to about 8,500 ft MSL in the core. Peterson Space Force Base shares the field — expect military traffic and check NOTAMs.", "Anillos magenta sólidos: Clase C de Colorado Springs, superficie a unos 8.500 ft MSL en el núcleo. La base Peterson comparte el campo: espera tráfico militar y consulta NOTAM.", "Magenta-Ringe: Colorado Springs Klasse C, Boden bis ca. 8.500 ft MSL im Kern. Die Peterson Space Force Base teilt sich das Feld – mit Militärverkehr rechnen und NOTAMs prüfen."),
      rule: L("LAANC authorisation required in Class C, at any altitude.", "Autorización LAANC obligatoria en Clase C, a cualquier altura.", "LAANC-Genehmigung in Klasse C bei jeder Höhe erforderlich.") },
    { id: "den-m", label: "M", x: 62, y: 42, title: L("MEF 98 — terrain is high here", "MEF 98 — el terreno es alto aquí", "MEF 98 – das Gelände ist hier hoch"),
      detail: L("The big '98' is the Maximum Elevation Figure: the highest terrain or obstruction in this quadrant is at or below 9,800 ft MSL. Denver's field elevation is already 5,434 ft MSL — your 400 ft AGL can be 5,800 ft MSL.", "El '98' grande es la MEF: el punto más alto del cuadrante está a 9.800 ft MSL o menos. La elevación de Denver ya es 5.434 ft MSL: tus 400 ft AGL pueden ser 5.800 ft MSL.", "Die große '98' ist die MEF: Der höchste Punkt im Quadranten liegt bei höchstens 9.800 ft MSL. Denvers Platzhöhe ist schon 5.434 ft MSL – deine 400 ft AGL können 5.800 ft MSL sein."),
      rule: L("Always add ground elevation: AGL ≠ MSL. High ground eats your airspace.", "Suma siempre la elevación del suelo: AGL ≠ MSL. El terreno alto te quita espacio aéreo.", "Immer Bodenhöhe addieren: AGL ≠ MSL. Hohes Gelände frisst Luftraum.") },
    { id: "den-v", label: "V", x: 78, y: 30, title: L("Mode C veil — 30 NM ring", "Velo Mode C — anillo de 30 NM", "Mode-C-Schleier – 30-NM-Ring"),
      detail: L("The thin magenta circle is the 30 NM Mode C veil around Denver Class B. It is a manned-aircraft transponder rule, not a drone authorisation — but it marks the busy terminal area. Stay alert for traffic.", "El círculo magenta fino es el velo Mode C de 30 NM alrededor de la Clase B de Denver. Es una regla de transpondedor para aviones tripulados, no una autorización de dron — pero marca la zona terminal congestionada. Mantente alerta.", "Der dünne magenta Kreis ist der 30-NM-Mode-C-Schleier um Denver Klasse B. Das ist eine Transponder-Regel für bemannte Flugzeuge, keine Drohnen-Genehmigung – markiert aber das belebte Terminalgebiet. Wachsam bleiben."),
      rule: L("The veil is not a drone rule — the airspace underneath it is what matters.", "El velo no es una regla de dron: importa el espacio aéreo debajo.", "Der Schleier ist keine Drohnenregel – der Luftraum darunter zählt.") },
  ];
  const [region, setRegion] = useState<"metro" | "desert" | "denver" | "newyork" | "losangeles" | "dallas">("metro");
  // Three more real regions, all cropped Dec 28, 2026 from the official FAA
  // sectionals, edition effective 24 Dec 2026 (next 18 Feb 2027). New York:
  // Newark Class B + Allentown Class C. Los Angeles: LAX Class B + Burbank
  // Class C + Special Flight Rules Area. Dallas–Fort Worth: DFW Class B.
  const NEWYORK_SPOTS = [
    { id: "ny-b", label: "B", x: 75, y: 58, title: L("Newark (EWR) — Class B", "Newark (EWR) — Clase B", "Newark (EWR) — Klasse B"),
      detail: L("The solid blue rings and yellow fill around Newark are Class B, 70/30 in the inner ring: surface to 7,000 ft MSL, shelf floor 3,000 ft MSL. New York's Class B is one of the busiest in the country — the grid here is mostly 0 ft.", "Los anillos azules sólidos y el relleno amarillo de Newark son Clase B, 70/30 en el anillo interior: superficie a 7.000 ft MSL, suelo de la capa a 3.000 ft MSL. La Clase B de Nueva York es de las más concurridas: la cuadrícula aquí suele ser 0 ft.", "Die blauen Ringe und gelbe Fläche um Newark sind Klasse B, 70/30 im Innenring: Boden bis 7.000 ft MSL, Schichtboden 3.000 ft MSL. New Yorks Klasse B gehört zu den belebtesten – das Raster ist hier meist 0 ft."),
      rule: L("LAANC authorisation required — check the grid height; the core grid is often 0 ft.", "Se requiere autorización LAANC: comprueba la altura de la cuadrícula; el núcleo suele ser 0 ft.", "LAANC-Genehmigung erforderlich – Rasterhöhe prüfen; im Kern oft 0 ft.") },
    { id: "ny-c", label: "C", x: 6, y: 60, title: L("Allentown (ABE) — Class C", "Allentown (ABE) — Clase C", "Allentown (ABE) — Klasse C"),
      detail: L("Solid magenta rings: Allentown Class C, surface to about 4,500 ft MSL in the core. Class C always needs authorisation, at any altitude — even 10 ft above the ground.", "Anillos magenta sólidos: Clase C de Allentown, superficie a unos 4.500 ft MSL en el núcleo. La Clase C siempre necesita autorización, a cualquier altura, incluso a 10 ft del suelo.", "Magenta-Ringe: Allentown Klasse C, Boden bis ca. 4.500 ft MSL im Kern. Klasse C braucht immer eine Genehmigung, in jeder Höhe – selbst 10 ft über dem Boden."),
      rule: L("LAANC authorisation required in Class C, at any altitude.", "Autorización LAANC obligatoria en Clase C, a cualquier altura.", "LAANC-Genehmigung in Klasse C bei jeder Höhe erforderlich.") },
    { id: "ny-t", label: "T", x: 82, y: 42, title: L("Teterboro (TEB) — towered, under Class B", "Teterboro (TEB) — con torre, bajo Clase B", "Teterboro (TEB) – mit Turm, unter Klasse B"),
      detail: L("Teterboro is a busy towered reliever airport for New York, sitting under the Class B shelves. A tower does not mean Class D here — the airspace above you is Class B, so the Class B rule wins.", "Teterboro es un aeropuerto con torre muy concurrido junto a Nueva York, bajo las capas de la Clase B. Que tenga torre no significa Clase D: el espacio aéreo encima es Clase B, y manda la regla de Clase B.", "Teterboro ist ein belebter Tower-Flughafen bei New York, unter den Klasse-B-Schichten. Ein Turm bedeutet hier nicht Klasse D – der Luftraum darüber ist Klasse B, also gilt die Klasse-B-Regel."),
      rule: L("Read the top layer: when airspaces overlap, the most restrictive one controls your flight.", "Lee la capa superior: cuando se solapan, manda el espacio más restrictivo.", "Die oberste Ebene lesen: Bei Überlappung gilt der restriktivste Luftraum.") },
    { id: "ny-m", label: "M", x: 50, y: 26, title: L("MEF 22 — terrain is low here", "MEF 22 — el terreno es bajo aquí", "MEF 22 – das Gelände ist hier niedrig"),
      detail: L("The big '22' is the Maximum Elevation Figure: the highest terrain or obstruction in this quadrant is at or below 2,200 ft MSL. Compare it with Denver's MEF 98 — same rule, very different ground.", "El '22' grande es la MEF: el punto más alto del cuadrante está a 2.200 ft MSL o menos. Compárala con la MEF 98 de Denver: la misma regla, un suelo muy distinto.", "Die große '22' ist die MEF: Der höchste Punkt im Quadranten liegt bei höchstens 2.200 ft MSL. Vergleiche sie mit Denvers MEF 98 – gleiche Regel, ganz anderes Gelände."),
      rule: L("Always add ground elevation: AGL ≠ MSL.", "Suma siempre la elevación del suelo: AGL ≠ MSL.", "Immer Bodenhöhe addieren: AGL ≠ MSL.") },
    { id: "ny-h", label: "H", x: 96, y: 40, title: L("Hudson River — the corridor", "Río Hudson — el corredor", "Hudson River – der Korridor"),
      detail: L("The Hudson River runs down the right edge of this crop. Manned traffic uses the Hudson River corridor at low altitude — a drone pilot near the river must expect helicopters and seaplanes, low and fast.", "El río Hudson baja por el borde derecho de este fragmento. El tráfico tripulado usa el corredor del Hudson a baja altura: cerca del río espera helicópteros e hidroaviones, bajos y rápidos.", "Der Hudson River läuft am rechten Rand dieses Ausschnitts. Bemannte Flugzeuge nutzen den Hudson-Korridor in niedriger Höhe – nahe am Fluss mit Hubschraubern und Wasserflugzeugen rechnen, tief und schnell."),
      rule: L("See and avoid: near a river corridor, keep your scan moving and your drone low.", "Ver y evitar: cerca de un corredor fluvial, escanea sin parar y vuela bajo.", "Sehen und ausweichen: In Korridornähe den Blick wandern lassen und tief fliegen.") },
  ];
  const LA_SPOTS = [
    { id: "la-b", label: "B", x: 54, y: 54, title: L("Los Angeles (LAX) — Class B", "Los Ángeles (LAX) — Clase B", "Los Angeles (LAX) — Klasse B"),
      detail: L("The solid blue rings and yellow fill around LAX are Class B, surface to 10,000 ft MSL in the core (100/SFC). The 'Examples of Class B altitudes' box at the bottom left of this crop explains how to read the two numbers.", "Los anillos azules sólidos y el relleno amarillo de LAX son Clase B, superficie a 10.000 ft MSL en el núcleo (100/SFC). El cuadro 'Ejemplos de altitudes de Clase B' abajo a la izquierda explica cómo leer los dos números.", "Die blauen Ringe und gelbe Fläche um LAX sind Klasse B, Boden bis 10.000 ft MSL im Kern (100/SFC). Der Kasten 'Beispiele für Klasse-B-Höhen' unten links erklärt, wie man die zwei Zahlen liest."),
      rule: L("LAANC authorisation required — check the grid height; the core grid is often 0 ft.", "Se requiere autorización LAANC: comprueba la altura de la cuadrícula; el núcleo suele ser 0 ft.", "LAANC-Genehmigung erforderlich – Rasterhöhe prüfen; im Kern oft 0 ft.") },
    { id: "la-c", label: "C", x: 59, y: 35, title: L("Burbank (BUR) — Class C", "Burbank (BUR) — Clase C", "Burbank (BUR) — Klasse C"),
      detail: L("Solid magenta rings: Burbank Class C, surface to about 4,800 ft MSL in the core. Van Nuys, just west of it, is a separate towered airport under the same busy terminal area — read each airport's rings on their own.", "Anillos magenta sólidos: Clase C de Burbank, superficie a unos 4.800 ft MSL en el núcleo. Van Nuys, justo al oeste, es otro aeropuerto con torre en la misma zona terminal: lee los anillos de cada aeropuerto por separado.", "Magenta-Ringe: Burbank Klasse C, Boden bis ca. 4.800 ft MSL im Kern. Van Nuys, direkt westlich, ist ein eigener Tower-Flughafen im selben Terminalgebiet – die Ringe jedes Flughafens einzeln lesen."),
      rule: L("LAANC authorisation required in Class C, at any altitude.", "Autorización LAANC obligatoria en Clase C, a cualquier altura.", "LAANC-Genehmigung in Klasse C bei jeder Höhe erforderlich.") },
    { id: "la-s", label: "S", x: 31, y: 58, title: L("Special Flight Rules Area", "Zona de reglas especiales de vuelo", "Special-Flight-Rules-Gebiet"),
      detail: L("The boxed note marks the Los Angeles Special Flight Rules Area (SFRA), 3,500–4,500 ft MSL, for VFR traffic crossing the basin. It is a manned-aircraft routing rule — it does not authorise drones, and it does not change the Class B underneath it.", "El cuadro marca la Zona de Reglas Especiales de Vuelo (SFRA) de Los Ángeles, 3.500–4.500 ft MSL, para el tráfico VFR que cruza la cuenca. Es una regla de ruta para aviones tripulados: no autoriza drones ni cambia la Clase B de debajo.", "Der Kasten markiert das Los-Angeles-SFRA, 3.500–4.500 ft MSL, für VFR-Verkehr über das Becken. Das ist eine Routenregel für bemannte Flugzeuge – sie genehmigt keine Drohnen und ändert die Klasse B darunter nicht."),
      rule: L("A special rule for manned aircraft is not a drone permission — the airspace rule still applies.", "Una regla especial para aviones tripulados no es un permiso de dron: la regla del espacio aéreo sigue valiendo.", "Eine Sonderregel für bemannte Flugzeuge ist keine Drohnengenehmigung – die Luftraumregel gilt weiter.") },
    { id: "la-l", label: "L", x: 80, y: 76, title: L("Long Beach (LGB) — Class D under Class B", "Long Beach (LGB) — Clase D bajo Clase B", "Long Beach (LGB) – Klasse D unter Klasse B"),
      detail: L("Long Beach is a towered airport (dashed blue Class D circle) sitting under the LAX Class B shelves. Two layers again: the Class D needs authorisation, and the Class B shelf above it is a separate, stricter layer.", "Long Beach es un aeropuerto con torre (círculo Clase D azul discontinuo) bajo las capas de la Clase B de LAX. Dos capas otra vez: la Clase D necesita autorización, y la capa Clase B encima es aparte y más estricta.", "Long Beach ist ein Tower-Flughafen (gestrichelter blauer Klasse-D-Kreis) unter den LAX-Klasse-B-Schichten. Wieder zwei Ebenen: Klasse D braucht Genehmigung, die Klasse-B-Schicht darüber ist eine eigene, strengere Ebene."),
      rule: L("Read both layers: Class D below, Class B shelf above.", "Lee ambas capas: Clase D abajo, capa Clase B arriba.", "Beide Ebenen lesen: Klasse D unten, Klasse-B-Schicht oben.") },
    { id: "la-e", label: "E", x: 21, y: 86, title: L("Class B altitude examples", "Ejemplos de altitudes de Clase B", "Beispiele für Klasse-B-Höhen"),
      detail: L("This box teaches the chart's own shorthand: '70' over a line means the Class B ceiling is 7,000 ft MSL; '30' under a line means the floor is 3,000 ft MSL. Once you can read this box, you can read every Class B on every sectional.", "Este cuadro enseña la abreviatura de la propia carta: '70' sobre una línea significa techo de Clase B a 7.000 ft MSL; '30' bajo una línea significa suelo a 3.000 ft MSL. Si lees este cuadro, lees cualquier Clase B de cualquier seccional.", "Dieser Kasten erklärt die Kurzschrift der Karte: '70' über einer Linie heißt Klasse-B-Decke 7.000 ft MSL; '30' unter einer Linie heißt Boden 3.000 ft MSL. Wer diesen Kasten liest, liest jede Klasse B auf jeder Sectional."),
      rule: L("Top number = ceiling, bottom number = floor — in hundreds of feet MSL.", "Número de arriba = techo, de abajo = suelo, en cientos de pies MSL.", "Obere Zahl = Decke, untere Zahl = Boden – in Hunderten Fuß MSL.") },
  ];
  const DALLAS_SPOTS = [
    { id: "dfw-b", label: "B", x: 70, y: 40, title: L("Dallas–Fort Worth (DFW) — Class B", "Dallas–Fort Worth (DFW) — Clase B", "Dallas–Fort Worth (DFW) — Klasse B"),
      detail: L("The solid blue rings and yellow fill are DFW Class B, 110/SFC in the core: surface to 11,000 ft MSL. One of the biggest Class B areas in the US — the yellow covers two cities, and the 30 NM Mode C veil ring runs around the whole metroplex.", "Los anillos azules sólidos y el relleno amarillo son la Clase B de DFW, 110/SFC en el núcleo: superficie a 11.000 ft MSL. Una de las Clase B más grandes de EE. UU.: el amarillo cubre dos ciudades y el anillo Mode C de 30 NM rodea todo el metroplex.", "Die blauen Ringe und gelbe Fläche sind DFW Klasse B, 110/SFC im Kern: Boden bis 11.000 ft MSL. Eine der größten Klasse-B-Flächen der USA – das Gelb deckt zwei Städte ab, der 30-NM-Mode-C-Ring umgibt die ganze Metropolregion."),
      rule: L("LAANC authorisation required — check the grid height; the core grid is often 0 ft.", "Se requiere autorización LAANC: comprueba la altura de la cuadrícula; el núcleo suele ser 0 ft.", "LAANC-Genehmigung erforderlich – Rasterhöhe prüfen; im Kern oft 0 ft.") },
    { id: "dfw-a", label: "A", x: 65, y: 30, title: L("Fort Worth Alliance (AFW) — Class D", "Fort Worth Alliance (AFW) — Clase D", "Fort Worth Alliance (AFW) – Klasse D"),
      detail: L("Alliance is a towered airport (blue symbol, dashed blue Class D circle) inside the DFW Class B area — it sits under the Class B shelves, so the Class B rule applies above the Class D. Alliance handles heavy cargo jets: expect large, fast traffic.", "Alliance es un aeropuerto con torre (símbolo azul, círculo Clase D discontinuo) dentro de la zona Clase B de DFW, bajo sus capas: arriba manda la Clase B. Alliance mueve jets de carga pesados: espera tráfico grande y rápido.", "Alliance ist ein Tower-Flughafen (blaues Symbol, gestrichelter blauer Klasse-D-Kreis) im DFW-Klasse-B-Gebiet, unter dessen Schichten: Oben gilt Klasse B. Alliance fertigt schwere Frachtjets ab – mit großem, schnellem Verkehr rechnen."),
      rule: L("Read both layers: Class D below, Class B shelf above.", "Lee ambas capas: Clase D abajo, capa Clase B arriba.", "Beide Ebenen lesen: Klasse D unten, Klasse-B-Schicht oben.") },
    { id: "dfw-l", label: "L", x: 75, y: 48, title: L("Dallas Love (DAL) — Class C under Class B", "Dallas Love (DAL) — Clase C bajo Clase B", "Dallas Love (DAL) – Klasse C unter Klasse B"),
      detail: L("Dallas Love Field shows solid magenta Class C rings — but it sits inside the DFW Class B, so the Class B shelf above it is the controlling layer. When two controlled airspaces overlap, the most restrictive one wins.", "Dallas Love muestra anillos magenta sólidos de Clase C, pero está dentro de la Clase B de DFW: la capa Clase B de encima es la que manda. Cuando dos espacios controlados se solapan, gana el más restrictivo.", "Dallas Love zeigt Magenta-Ringe der Klasse C, liegt aber innerhalb der DFW-Klasse B: Die Klasse-B-Schicht darüber ist maßgeblich. Bei Überlappung zweier kontrollierter Lufträume gewinnt der restriktivste."),
      rule: L("When airspaces overlap, the most restrictive one controls your flight.", "Cuando se solapan, manda el espacio más restrictivo.", "Bei Überlappung gilt der restriktivste Luftraum.") },
    { id: "dfw-m", label: "M", x: 35, y: 59, title: L("Military jet activity box", "Cuadro de actividad de jets militares", "Kasten Militärjet-Aktivität"),
      detail: L("The boxed note warns of high-performance military jet activity below 1,500 ft AGL within 12 NM of the marked point. Military jets are fast and low and do not always show on the apps drone pilots use — treat the whole box as a place to stay extra alert.", "El cuadro avisa de actividad de jets militares de alto rendimiento por debajo de 1.500 ft AGL en 12 NM alrededor del punto marcado. Son rápidos y bajos y no siempre aparecen en las apps de dron: trata todo el cuadro como zona de máxima alerta.", "Der Kasten warnt vor Hochleistungs-Militärjets unter 1.500 ft AGL innerhalb von 12 NM um den markierten Punkt. Militärjets sind schnell und tief und tauchen nicht immer in Drohnen-Apps auf – den ganzen Kasten als Zone höchster Wachsamkeit behandeln."),
      rule: L("Check NOTAMs and keep your scan moving near any military activity note.", "Consulta los NOTAM y escanea sin parar cerca de cualquier nota de actividad militar.", "NOTAMs prüfen und in der Nähe jeder Militärnotiz den Blick wandern lassen.") },
    { id: "dfw-v", label: "V", x: 41, y: 90, title: L("MEF 15 — low ground, big sky", "MEF 15 — suelo bajo, cielo grande", "MEF 15 – flaches Land, großer Himmel"),
      detail: L("The big '15' is the Maximum Elevation Figure: the highest terrain or obstruction in this quadrant is at or below 1,500 ft MSL. Flat Texas ground means your 400 ft AGL is close to 400 ft MSL here — the opposite of Denver.", "El '15' grande es la MEF: el punto más alto del cuadrante está a 1.500 ft MSL o menos. El suelo llano de Texas hace que tus 400 ft AGL sean casi 400 ft MSL aquí, lo contrario de Denver.", "Die große '15' ist die MEF: Der höchste Punkt im Quadranten liegt bei höchstens 1.500 ft MSL. Flaches Texas heißt: Deine 400 ft AGL sind hier fast 400 ft MSL – das Gegenteil von Denver."),
      rule: L("Always add ground elevation: AGL ≠ MSL — but here they are almost the same.", "Suma siempre la elevación del suelo: AGL ≠ MSL, aunque aquí casi coinciden.", "Immer Bodenhöhe addieren: AGL ≠ MSL – hier sind sie aber fast gleich.") },
  ];
  const SPOTS = region === "desert" ? DESERT_SPOTS : region === "denver" ? DENVER_SPOTS : region === "newyork" ? NEWYORK_SPOTS : region === "losangeles" ? LA_SPOTS : region === "dallas" ? DALLAS_SPOTS : CHART_SPOTS;
  const [selected, setSelected] = useState(CHART_SPOTS[0]);
  const [legendQ, setLegendQ] = useState("");
  const [zoomReal, setZoomReal] = useState(false);
  const spot = SPOTS.find((x) => x.id === selected?.id) ?? SPOTS[0];
  const legend = legendFor(lang).filter((l) => (l.name + l.symbol + l.meaning).toLowerCase().includes(legendQ.toLowerCase()));
  return (
    <div>
      <h2 className="text-2xl font-extrabold">{t.chartTitle}</h2>
      <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">{t.chartDesc}</p>
      <p className="mt-2 text-sm"><a href="https://aeronav.faa.gov/visual/12-24-2026/sectional-files/" target="_blank" rel="noreferrer" className="font-bold underline underline-offset-2">{t.faaLink}</a></p>
      <div className="mt-4 flex gap-2" role="group" aria-label={L("Chart region", "Región de carta", "Kartenregion")}>
        <button type="button" aria-pressed={region === "metro"} onClick={() => { setRegion("metro"); setSelected(CHART_SPOTS[0]); }}
          className={`rounded-xl px-4 py-2.5 font-bold ${region === "metro" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{L("Chicago (Metro)", "Chicago (Metro)", "Chicago (Metro)")}</button>
        <button type="button" aria-pressed={region === "desert"} onClick={() => { setRegion("desert"); setSelected(DESERT_SPOTS[0]); }}
          className={`rounded-xl px-4 py-2.5 font-bold ${region === "desert" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{L("Desert West — new chart", "Desert West — carta nueva", "Desert West — neue Karte")}</button>
        <button type="button" aria-pressed={region === "denver"} onClick={() => { setRegion("denver"); setSelected(DENVER_SPOTS[0]); }}
          className={`rounded-xl px-4 py-2.5 font-bold ${region === "denver" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{L("Denver — real chart", "Denver — carta real", "Denver — echte Karte")}</button>
        <button type="button" aria-pressed={region === "newyork"} onClick={() => { setRegion("newyork"); setSelected(NEWYORK_SPOTS[0]); }}
          className={`rounded-xl px-4 py-2.5 font-bold ${region === "newyork" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{L("New York — real chart", "Nueva York — carta real", "New York — echte Karte")}</button>
        <button type="button" aria-pressed={region === "losangeles"} onClick={() => { setRegion("losangeles"); setSelected(LA_SPOTS[0]); }}
          className={`rounded-xl px-4 py-2.5 font-bold ${region === "losangeles" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{L("Los Angeles — real chart", "Los Ángeles — carta real", "Los Angeles — echte Karte")}</button>
        <button type="button" aria-pressed={region === "dallas"} onClick={() => { setRegion("dallas"); setSelected(DALLAS_SPOTS[0]); }}
          className={`rounded-xl px-4 py-2.5 font-bold ${region === "dallas" ? "bg-[var(--text)] text-[var(--bg)]" : "bg-[var(--surface2)]"}`}>{L("Dallas–Fort Worth — real chart", "Dallas–Fort Worth — carta real", "Dallas–Fort Worth — echte Karte")}</button>
      </div>
      <div className="relative mt-5 overflow-hidden rounded-3xl border border-[var(--border)]" style={{ background: "#f3ecd9" }}>
        {region === "desert" ? <DesertFigure className="block aspect-[4/3] w-full sm:aspect-[16/9]" /> : region === "denver"
          ? <img src={denverExcerpt} alt={L("Excerpt of the FAA Denver sectional chart, edition effective 24 December 2026, showing Denver Class B, Centennial Class D and Colorado Springs Class C", "Fragmento de la carta seccional FAA de Denver, edición vigente desde 24 de diciembre de 2026, con Clase B de Denver, Clase D de Centennial y Clase C de Colorado Springs", "Ausschnitt der FAA-Denver-Sectional, Ausgabe gültig ab 24. Dezember 2026, mit Denver Klasse B, Centennial Klasse D und Colorado Springs Klasse C")} className="block aspect-square w-full object-cover" loading="lazy" />
          : region === "newyork"
          ? <img src={newyorkExcerpt} alt={L("Excerpt of the FAA New York sectional chart, edition effective 24 December 2026, showing Newark Class B, Allentown Class C and Teterboro", "Fragmento de la carta seccional FAA de Nueva York, edición vigente desde 24 de diciembre de 2026, con Clase B de Newark, Clase C de Allentown y Teterboro", "Ausschnitt der FAA-New-York-Sectional, Ausgabe gültig ab 24. Dezember 2026, mit Newark Klasse B, Allentown Klasse C und Teterboro")} className="block aspect-square w-full object-cover" loading="lazy" />
          : region === "losangeles"
          ? <img src={losangelesExcerpt} alt={L("Excerpt of the FAA Los Angeles sectional chart, edition effective 24 December 2026, showing LAX Class B, Burbank Class C, Van Nuys and Long Beach", "Fragmento de la carta seccional FAA de Los Ángeles, edición vigente desde 24 de diciembre de 2026, con Clase B de LAX, Clase C de Burbank, Van Nuys y Long Beach", "Ausschnitt der FAA-Los-Angeles-Sectional, Ausgabe gültig ab 24. Dezember 2026, mit LAX Klasse B, Burbank Klasse C, Van Nuys und Long Beach")} className="block aspect-square w-full object-cover" loading="lazy" />
          : region === "dallas"
          ? <img src={dallasExcerpt} alt={L("Excerpt of the FAA Dallas–Fort Worth sectional chart, edition effective 24 December 2026, showing DFW Class B, Dallas Love and Fort Worth Alliance", "Fragmento de la carta seccional FAA de Dallas–Fort Worth, edición vigente desde 24 de diciembre de 2026, con Clase B de DFW, Dallas Love y Fort Worth Alliance", "Ausschnitt der FAA-Dallas–Fort-Worth-Sectional, Ausgabe gültig ab 24. Dezember 2026, mit DFW Klasse B, Dallas Love und Fort Worth Alliance")} className="block aspect-square w-full object-cover" loading="lazy" />
          : <ChartFigure t={t} className="block aspect-[4/3] w-full sm:aspect-[16/9]" />}
        {SPOTS.map((s) => (
          <button key={s.id} type="button" aria-label={fmt(t.identify, { title: s.title })} aria-pressed={selected?.id === s.id}
            onClick={() => setSelected(s)}
            className="mono absolute flex -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border-2 px-1.5 py-1 text-[10px] font-bold shadow"
            style={{ left: `${s.x}%`, top: `${s.y}%`, minWidth: 34, minHeight: 34,
              background: selected?.id === s.id ? "#c2187a" : "rgba(255,253,246,0.92)",
              color: selected?.id === s.id ? "#fff" : "#14213d", borderColor: "#c2187a" }}>
            {s.label}
          </button>
        ))}
      </div>

      {spot && (
        <article className="mt-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5" aria-live="polite">
          <h3 className="text-lg font-extrabold">{spot.title}</h3>
          <p className="mt-1 leading-relaxed">{spot.detail}</p>
          <p className="mt-2 rounded-xl bg-[var(--surface2)] p-3 text-sm font-semibold">{spot.rule}</p>
        </article>
      )}

      <figure className="mt-8">
        <h3 className="text-xl font-extrabold">{t.realChartTitle}</h3>
        <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">{t.realChartDesc}</p>
        <button type="button" aria-label={zoomReal ? t.shrink : t.zoom}
          aria-pressed={zoomReal} onClick={() => setZoomReal(!zoomReal)}
          className="mt-3 block w-full overflow-auto rounded-3xl border border-[var(--border)]">
          <img src={chicagoExcerpt} alt={t.excerptAlt} loading="lazy" decoding="async"
            className={zoomReal ? "w-[220%] max-w-none" : "w-full"} />
        </button>
        <figcaption className="mt-2 text-xs text-[var(--dim)]">{t.sourceCaption}</figcaption>
      </figure>

      <figure className="mt-8">
        <h3 className="text-xl font-extrabold">{L("Second real chart — Denver", "Segunda carta real — Denver", "Zweite echte Karte — Denver")}</h3>
        <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">{L("A second current FAA sectional, so you practise reading a chart you have never seen — not just the Chicago one. Denver Class B, Centennial Class D and Colorado Springs Class C are all on this crop.", "Una segunda carta FAA actual, para practicar con una carta que nunca has visto, no solo la de Chicago. La Clase B de Denver, la Clase D de Centennial y la Clase C de Colorado Springs están en este fragmento.", "Eine zweite aktuelle FAA-Sectional, damit du eine Karte übst, die du noch nie gesehen hast – nicht nur Chicago. Denver Klasse B, Centennial Klasse D und Colorado Springs Klasse C sind alle auf diesem Ausschnitt.")}</p>
        <button type="button" aria-label={zoomReal ? t.shrink : t.zoom}
          aria-pressed={zoomReal} onClick={() => setZoomReal(!zoomReal)}
          className="mt-3 block w-full overflow-auto rounded-3xl border border-[var(--border)]">
          <img src={denverExcerpt} alt={L("Excerpt of the FAA Denver sectional chart, edition effective 24 December 2026", "Fragmento de la carta seccional FAA de Denver, edición vigente desde 24 de diciembre de 2026", "Ausschnitt der FAA-Denver-Sectional, Ausgabe gültig ab 24. Dezember 2026")}
            className={zoomReal ? "w-[220%] max-w-none" : "w-full"} />
        </button>
        <figcaption className="mt-2 text-xs text-[var(--dim)]">{L("Cropped from the FAA Denver VFR Sectional, edition effective 24 Dec 2026 (next edition 18 Feb 2027). Public-domain FAA publication (17 U.S.C. § 105). Source: FAA AeroNav, Denver Sectional PDF.", "Fragmento de la Sectional VFR de Denver de la FAA, edición vigente desde 24 dic 2026 (próxima edición 18 feb 2027). Publicación de la FAA de dominio público (17 U.S.C. § 105). Fuente: FAA AeroNav, PDF de Denver.", "Ausschnitt aus der FAA-Denver-VFR-Sectional, Ausgabe gültig ab 24. Dez. 2026 (nächste Ausgabe 18. Feb. 2027). FAA-Publikation, gemeinfrei (17 U.S.C. § 105). Quelle: FAA AeroNav, Denver-Sectional-PDF.")}</figcaption>
      </figure>

      <figure className="mt-8">
        <h3 className="text-xl font-extrabold">{L("Three more real charts — New York, Los Angeles, Dallas–Fort Worth", "Tres cartas reales más — Nueva York, Los Ángeles, Dallas–Fort Worth", "Drei weitere echte Karten — New York, Los Angeles, Dallas–Fort Worth")}</h3>
        <p className="mt-1 max-w-3xl text-sm text-[var(--dim)]">{L("Three more current FAA sectionals, cropped Dec 28, 2026 from the edition effective 24 Dec 2026, so the exam's unseen-chart questions never catch you on a chart you have never read. Newark Class B and Allentown Class C (New York), LAX Class B and the Special Flight Rules Area (Los Angeles), DFW Class B and Dallas Love (Dallas–Fort Worth).", "Tres seccionales FAA actuales más, recortadas el 28 dic 2026 de la edición vigente desde 24 dic 2026, para que las preguntas de carta no vista del examen nunca te pillen con una carta que no has leído. Clase B de Newark y Clase C de Allentown (Nueva York), Clase B de LAX y la zona de reglas especiales (Los Ángeles), Clase B de DFW y Dallas Love (Dallas–Fort Worth).", "Drei weitere aktuelle FAA-Sectionals, zugeschnitten am 28. Dez. 2026 aus der Ausgabe gültig ab 24. Dez. 2026, damit dich die Prüfungsfragen zu ungesehenen Karten nie mit einer Karte erwischen, die du noch nie gelesen hast. Newark Klasse B und Allentown Klasse C (New York), LAX Klasse B und das Special-Flight-Rules-Gebiet (Los Angeles), DFW Klasse B und Dallas Love (Dallas–Fort Worth).")}</p>
        <button type="button" aria-label={zoomReal ? t.shrink : t.zoom}
          aria-pressed={zoomReal} onClick={() => setZoomReal(!zoomReal)}
          className="mt-3 block w-full overflow-auto rounded-3xl border border-[var(--border)]">
          <img src={newyorkExcerpt} alt={L("Excerpt of the FAA New York sectional chart, edition effective 24 December 2026", "Fragmento de la carta seccional FAA de Nueva York, edición vigente desde 24 de diciembre de 2026", "Ausschnitt der FAA-New-York-Sectional, Ausgabe gültig ab 24. Dezember 2026")}
            className={zoomReal ? "w-[220%] max-w-none" : "w-full"} />
        </button>
        <figcaption className="mt-2 text-xs text-[var(--dim)]">{L("Cropped from the FAA New York VFR Sectional, edition effective 24 Dec 2026 (next edition 18 Feb 2027). Public-domain FAA publication (17 U.S.C. § 105). Source: FAA AeroNav, New York Sectional PDF.", "Fragmento de la Sectional VFR de Nueva York de la FAA, edición vigente desde 24 dic 2026 (próxima edición 18 feb 2027). Publicación de la FAA de dominio público (17 U.S.C. § 105). Fuente: FAA AeroNav, PDF de Nueva York.", "Ausschnitt aus der FAA-New-York-VFR-Sectional, Ausgabe gültig ab 24. Dez. 2026 (nächste Ausgabe 18. Feb. 2027). FAA-Publikation, gemeinfrei (17 U.S.C. § 105). Quelle: FAA AeroNav, New-York-Sectional-PDF.")}</figcaption>
        <button type="button" aria-label={zoomReal ? t.shrink : t.zoom}
          aria-pressed={zoomReal} onClick={() => setZoomReal(!zoomReal)}
          className="mt-3 block w-full overflow-auto rounded-3xl border border-[var(--border)]">
          <img src={losangelesExcerpt} alt={L("Excerpt of the FAA Los Angeles sectional chart, edition effective 24 December 2026", "Fragmento de la carta seccional FAA de Los Ángeles, edición vigente desde 24 de diciembre de 2026", "Ausschnitt der FAA-Los-Angeles-Sectional, Ausgabe gültig ab 24. Dezember 2026")}
            className={zoomReal ? "w-[220%] max-w-none" : "w-full"} />
        </button>
        <figcaption className="mt-2 text-xs text-[var(--dim)]">{L("Cropped from the FAA Los Angeles VFR Sectional, edition effective 24 Dec 2026 (next edition 18 Feb 2027). Public-domain FAA publication (17 U.S.C. § 105). Source: FAA AeroNav, Los Angeles Sectional PDF.", "Fragmento de la Sectional VFR de Los Ángeles de la FAA, edición vigente desde 24 dic 2026 (próxima edición 18 feb 2027). Publicación de la FAA de dominio público (17 U.S.C. § 105). Fuente: FAA AeroNav, PDF de Los Ángeles.", "Ausschnitt aus der FAA-Los-Angeles-VFR-Sectional, Ausgabe gültig ab 24. Dez. 2026 (nächste Ausgabe 18. Feb. 2027). FAA-Publikation, gemeinfrei (17 U.S.C. § 105). Quelle: FAA AeroNav, Los-Angeles-Sectional-PDF.")}</figcaption>
        <button type="button" aria-label={zoomReal ? t.shrink : t.zoom}
          aria-pressed={zoomReal} onClick={() => setZoomReal(!zoomReal)}
          className="mt-3 block w-full overflow-auto rounded-3xl border border-[var(--border)]">
          <img src={dallasExcerpt} alt={L("Excerpt of the FAA Dallas–Fort Worth sectional chart, edition effective 24 December 2026", "Fragmento de la carta seccional FAA de Dallas–Fort Worth, edición vigente desde 24 de diciembre de 2026", "Ausschnitt der FAA-Dallas–Fort-Worth-Sectional, Ausgabe gültig ab 24. Dezember 2026")}
            className={zoomReal ? "w-[220%] max-w-none" : "w-full"} />
        </button>
        <figcaption className="mt-2 text-xs text-[var(--dim)]">{L("Cropped from the FAA Dallas–Fort Worth VFR Sectional, edition effective 24 Dec 2026 (next edition 18 Feb 2027). Public-domain FAA publication (17 U.S.C. § 105). Source: FAA AeroNav, Dallas–Fort Worth Sectional PDF.", "Fragmento de la Sectional VFR de Dallas–Fort Worth de la FAA, edición vigente desde 24 dic 2026 (próxima edición 18 feb 2027). Publicación de la FAA de dominio público (17 U.S.C. § 105). Fuente: FAA AeroNav, PDF de Dallas–Fort Worth.", "Ausschnitt aus der FAA-Dallas–Fort-Worth-VFR-Sectional, Ausgabe gültig ab 24. Dez. 2026 (nächste Ausgabe 18. Feb. 2027). FAA-Publikation, gemeinfrei (17 U.S.C. § 105). Quelle: FAA AeroNav, Dallas–Fort-Worth-Sectional-PDF.")}</figcaption>
      </figure>

      <div className="mt-5 flex flex-wrap gap-2">
        <button type="button" onClick={startChartGauntlet} className="rounded-xl bg-[var(--accent)] px-4 py-3 font-bold text-[var(--on-accent)]">{t.startGauntlet15}</button>
        <p className="self-center text-sm text-[var(--dim)]">{t.pipelineNote}</p>
      </div>

      <h3 className="mt-10 text-xl font-extrabold">{t.legendTitle}</h3>
      <input aria-label={t.searchLegend} placeholder={t.searchLegendPh} value={legendQ}
        onChange={(e) => setLegendQ(e.target.value)}
        className="mt-3 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3" />
      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {legend.map((l) => (
          <div key={l.name} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] p-4">
            <p className="mono text-sm font-semibold text-[var(--accent)]">{l.symbol}</p>
            <p className="font-bold">{l.name}</p><p className="text-sm text-[var(--dim)]">{l.meaning}</p>
          </div>
        ))}
      </div>
      {legend.length === 0 && <p className="py-6 text-center text-[var(--dim)]">{fmt(t.noSymbols, { q: legendQ })}</p>}
    </div>
  );
}

function Practice({ t, lang, stats, pro, goMock, startTopic, startChartGauntlet, startDue, startBookmarks, bookmarkedCount, startDiagnostic, startFlashcards }: {
  t: Record<string, string>; lang: Lang; stats: Stats; pro: boolean; goMock: () => void;
  startDiagnostic: () => void; startFlashcards: () => void;
  startTopic: (t: Topic, n?: number) => void; startChartGauntlet: () => void;
  startDue: () => void; startBookmarks: () => void; bookmarkedCount: number;
}) {
  const [metarIdx, setMetarIdx] = useState(0);
  const [openToken, setOpenToken] = useState<string | null>(null);
  const METARS = metarsFor(lang);
  const metar = METARS[metarIdx] ?? METARS[0];
  return (
    <div className="space-y-10">
      <section>
        <h2 className="text-2xl font-extrabold">{t.practiceTitle}</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.practiceDesc}{pro ? "" : fmt(t.freeTierNote, { pool: FREE_COUNT, total: BANK_TARGET })}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stats.byTopic.map((x) => (
            <div key={x.topic} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <p className="mono text-xs font-semibold text-[var(--accent)]">{TOPIC_WEIGHT[x.topic]}% {t.ofTestUpper} · {pro ? x.bank : FREE_TOPIC_COUNTS[x.topic]}{pro ? "" : `/${x.bank}`} {t.questionsUpper}</p>
              <h3 className="mt-1 text-lg font-bold">{topicLabel(lang, x.topic)}</h3>
              <p className="text-sm text-[var(--dim)]">{x.seen ? fmt(t.accuracySeen, { acc: x.acc, touched: x.touched, bank: x.bank }) : t.notStartedYet}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={() => startTopic(x.topic, 10)} className="rounded-lg bg-[var(--text)] px-3 py-2 text-sm font-bold text-[var(--bg)]">{fmt(t.nQuestions, { n: 10 })}</button>
                {pro
                  ? <button type="button" onClick={() => startTopic(x.topic, x.bank)} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-bold">{fmt(t.all, { n: x.bank })}</button>
                  : <button type="button" onClick={goMock} className="rounded-lg border border-[var(--border)] px-3 py-2 text-sm font-bold">{fmt(t.all, { n: x.bank })} · Pro</button>}
              </div>
            </div>
          ))}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="mono text-xs font-semibold text-[var(--accent)]">{t.diagnosticKicker}</p>
            <h3 className="mt-1 text-lg font-bold">{t.diagnostic}</h3>
            <p className="text-sm text-[var(--dim)]">{t.diagnosticDesc}</p>
            <button type="button" className="mt-3 rounded-lg bg-[var(--accent)] px-3 py-2 text-sm font-bold text-[var(--on-accent)]"
              onClick={startDiagnostic}>
              {t.startDiagnostic}
            </button>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={startChartGauntlet} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold">{t.chartDrill}</button>
          <button type="button" onClick={startDue} className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold">{t.reviewDue} ({stats.due})</button>
          <button type="button" onClick={startBookmarks} disabled={bookmarkedCount === 0}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold disabled:opacity-70">
            {t.bookmarked} ({bookmarkedCount})
          </button>
          <button type="button" className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold"
            onClick={startFlashcards}>
            {t.flashcards}
          </button>
        </div>
      </section>

      <section aria-label={t.metarAria}>
        <h2 className="text-2xl font-extrabold">{t.metarTitle}</h2>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.metarDesc}</p>
        <div className="mt-4 flex gap-2" role="tablist" aria-label={t.examplesAria}>
          {METARS.map((m, i) => (
            <button key={m.raw} type="button" role="tab" aria-selected={metarIdx === i}
              onClick={() => { setMetarIdx(i); setOpenToken(null); }}
              className={`rounded-lg px-3 py-2 text-sm font-bold ${metarIdx === i ? "bg-[var(--text)] text-[var(--bg)]" : "border border-[var(--border)] bg-[var(--surface)]"}`}>
              {fmt(t.example, { n: i + 1 })}
            </button>
          ))}
        </div>
        {metar && (
          <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <div className="flex flex-wrap gap-1.5">
              {metar.tokens.map(([tok, meaning]) => (
                <button key={tok} type="button" aria-label={fmt(t.decode, { tok })} aria-pressed={openToken === tok}
                  onClick={() => setOpenToken(openToken === tok ? null : tok)}
                  className={`mono rounded-lg px-2.5 py-2 text-sm font-semibold ${openToken === tok ? "bg-[var(--accent)] text-[var(--on-accent)]" : "bg-[var(--surface2)]"}`}>
                  {tok}
                </button>
              ))}
            </div>
            <p className="mt-3 min-h-6 text-[15px]" aria-live="polite">
              {openToken ? metar.tokens.find(([tok]) => tok === openToken)?.[1] : t.tapToken}
            </p>
            <p className="mt-2 rounded-xl bg-[var(--surface2)] p-3 text-sm font-semibold">{metar.verdict}</p>
          </div>
        )}
      </section>

      <LiveMetar lang={lang} />
    </div>
  );
}

function LiveMetar({ lang }: { lang: Lang }) {
  const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
  const [icao, setIcao] = useState("KORD");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<{ station: string; raw: string; time: string; windKt: number | null; visSm: number | null; ceilingFt: number | null; verdict: string } | null>(null);
  const [error, setError] = useState("");
  const fetchMetar = async () => {
    const code = icao.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) { setError(L("Enter a 4-letter ICAO code, e.g. KORD.", "Escribe un código OACI de 4 letras, p. ej. KORD.", "Vierstelligen ICAO-Code eingeben, z. B. KORD.")); return; }
    setLoading(true); setError(""); setResult(null);
    try {
      const res = await fetch(`https://aviationweather.gov/api/data/metar?ids=${code}&format=json`);
      if (!res.ok) throw new Error("http");
      const data = await res.json() as { icaoId?: string; rawOb?: string; obsTime?: string; wdir?: number; wspd?: number; visib?: number; clouds?: { cover?: string; base?: number }[] }[];
      const m = data?.[0];
      if (!m?.rawOb) throw new Error("empty");
      const ceiling = (m.clouds ?? []).filter((c) => c.cover === "BKN" || c.cover === "OVC").map((c) => c.base ?? 0).sort((a, b) => a - b)[0] ?? null;
      const vis = m.visib != null ? Math.round(m.visib * 10) / 10 : null;
      const wind = m.wspd ?? null;
      const ok = (vis === null || vis >= 3) && (wind === null || wind <= 22);
      setResult({
        station: m.icaoId ?? code, raw: m.rawOb, time: m.obsTime ?? "",
        windKt: wind, visSm: vis, ceilingFt: ceiling,
        verdict: ok
          ? L("Weather looks flyable for Part 107 — visibility and wind are within limits. Still check clouds, TFRs and your drone's own wind limit.", "El tiempo parece apto para Part 107: visibilidad y viento dentro de los límites. Revisa nubes, TFR y el límite de viento de tu dron.", "Wetter sieht flugtauglich für Part 107 aus – Sicht und Wind sind im Rahmen. Trotzdem Wolken, TFRs und das Windlimit deiner Drohne prüfen.")
          : L("Not flyable right now by the numbers — visibility under 3 SM or wind over 22 kt. Wait for better weather.", "Ahora mismo no es volable según los números: visibilidad bajo 3 SM o viento sobre 22 kt. Espera mejor tiempo.", "Nach den Zahlen gerade nicht flugtauglich – Sicht unter 3 SM oder Wind über 22 kt. Auf besseres Wetter warten."),
      });
    } catch {
      setError(L("Live weather could not be loaded (offline or the service is unreachable). Check the live source below instead.", "No se pudo cargar el tiempo en vivo (sin conexión o servicio no disponible). Consulta la fuente en vivo de abajo.", "Live-Wetter konnte nicht geladen werden (offline oder Dienst nicht erreichbar). Bitte die Live-Quelle unten prüfen."));
    } finally { setLoading(false); }
  };
  return (
    <section aria-label={L("Live METAR lookup", "Consulta METAR en vivo", "Live-METAR-Abfrage")}>
      <h2 className="text-2xl font-extrabold">{L("Live weather — real METAR, right now", "Tiempo en vivo — METAR real, ahora mismo", "Live-Wetter – echter METAR, jetzt")}</h2>
      <p className="mt-1 text-sm text-[var(--dim)]">{L("Type any airport code and get the latest official METAR from the US National Weather Service (aviationweather.gov), decoded for Part 107. KORD is Chicago O'Hare; try KDEN for Denver, KLAX for Los Angeles.", "Escribe cualquier código de aeropuerto y obtén el METAR oficial más reciente del Servicio Meteorológico de EE. UU. (aviationweather.gov), decodificado para Part 107. KORD es Chicago O'Hare; prueba KDEN para Denver, KLAX para Los Ángeles.", "Gib einen Flughafencode ein und erhalte den neuesten offiziellen METAR des US National Weather Service (aviationweather.gov), für Part 107 decodiert. KORD ist Chicago O'Hare; probiere KDEN für Denver, KLAX für Los Angeles.")}</p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row">
        <input value={icao} onChange={(e) => setIcao(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
          placeholder="KORD" aria-label={L("Airport ICAO code", "Código OACI del aeropuerto", "Flughafen-ICAO-Code")}
          className="mono w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold uppercase sm:w-40" />
        <button type="button" onClick={fetchMetar} disabled={loading}
          className="rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)] disabled:opacity-70">
          {loading ? L("Loading…", "Cargando…", "Lädt…") : L("Get live METAR", "Obtener METAR en vivo", "Live-METAR abrufen")}
        </button>
        <a href="https://aviationweather.gov/" target="_blank" rel="noreferrer" className="self-center text-sm font-bold underline underline-offset-2">
          {L("Open aviationweather.gov ↗", "Abrir aviationweather.gov ↗", "aviationweather.gov öffnen ↗")}
        </a>
      </div>
      {error && <p className="mt-3 rounded-xl bg-[var(--surface2)] p-4 text-sm font-semibold" role="alert">{error}</p>}
      {result && (
        <div className="mt-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5" aria-live="polite">
          <p className="mono text-sm font-bold">{result.station} · {result.time ? new Date(result.time).toLocaleString(localeFor(lang)) : ""}</p>
          <p className="mono mt-2 break-words text-sm">{result.raw}</p>
          <dl className="mt-3 space-y-1 text-sm">
            <div className="flex justify-between gap-4"><dt className="font-bold">{L("Wind", "Viento", "Wind")}</dt><dd>{result.windKt === null ? "—" : `${result.windKt} kt`}</dd></div>
            <div className="flex justify-between gap-4"><dt className="font-bold">{L("Visibility", "Visibilidad", "Sicht")}</dt><dd>{result.visSm === null ? "—" : `${result.visSm} SM`}</dd></div>
            <div className="flex justify-between gap-4"><dt className="font-bold">{L("Ceiling", "Techo", "Decke")}</dt><dd>{result.ceilingFt === null ? L("No ceiling reported", "Sin techo reportado", "Keine Decke gemeldet") : `${result.ceilingFt.toLocaleString()} ft AGL`}</dd></div>
          </dl>
          <p className="mt-3 rounded-xl bg-[var(--surface2)] p-3 text-sm font-semibold">{result.verdict}</p>
          <p className="mt-2 text-xs text-[var(--dim)]">{L("Part 107 minimums: 3 SM visibility, 500 ft below clouds, 2,000 ft horizontally from clouds. Wind limit shown is a common 22 kt drone limit — check your own drone's manual.", "Mínimos Part 107: 3 SM de visibilidad, 500 ft bajo nubes, 2.000 ft horizontal de nubes. El límite de viento mostrado es un límite común de 22 kt: consulta el manual de tu dron.", "Part-107-Minima: 3 SM Sicht, 500 ft unter Wolken, 2.000 ft horizontal zu Wolken. Das gezeigte Windlimit ist ein übliches 22-kt-Limit – prüfe das Handbuch deiner Drohne.")}</p>
        </div>
      )}
    </section>
  );
}

function MockIntro({ t, lang, stats, pro, startMock }: { t: Record<string, string>; lang: Lang; stats: Stats; pro: boolean; startMock: () => void }) {
  return (
    <div>
      <h2 className="text-2xl font-extrabold">{t.mockTitle}</h2>
      <div className="mt-4 grid gap-5 md:grid-cols-2">
        <div className="rounded-3xl bg-[var(--text)] p-6 text-[var(--bg)]">
          <p className="mono text-sm">{t.mockKicker}</p>
          <p className="mt-2 text-3xl font-extrabold">{t.mockAim}</p>
          <p className="mt-3 text-sm leading-relaxed opacity-90">{t.mockDesc}</p>
          {pro || stats.mocks.length === 0
            ? <div className="mt-5">
                <button type="button" onClick={startMock} className="rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)]">{t.startTimedMock}</button>
                {!pro && <p className="mt-2 text-xs opacity-80">{t.freeMockNote}</p>}
              </div>
            : <div className="mt-5">
                <p className="text-sm font-semibold">{t.proGate}</p>
                <PayForm t={t} />
              </div>}
        </div>
        <div className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <h3 className="font-extrabold">{t.mockHistory}</h3>
          {stats.mocks.length === 0
            ? <p className="mt-2 text-sm text-[var(--dim)]">{t.noMocks}</p>
            : <ul className="mt-3 space-y-2">{stats.mocks.slice(0, 8).map((m) => (
                <li key={m.id} className="flex justify-between rounded-xl bg-[var(--surface2)] px-4 py-3 text-sm">
                  <span>{new Date(m.createdAt).toLocaleDateString(localeFor(lang))} · {fmtTime(m.durationSec)}</span>
                  <span className="mono font-semibold" style={{ color: pct(m.correct, m.total) >= 70 ? "var(--green)" : "var(--red)" }}>
                    {m.correct}/{m.total} · {pct(m.correct, m.total)}% {pct(m.correct, m.total) >= 70 ? t.pass : t.fail}
                  </span>
                </li>))}</ul>}
          <p className="mt-4 text-sm text-[var(--dim)]">{t.ready80}</p>
        </div>
      </div>
    </div>
  );
}

function PayForm({ t }: { t: Record<string, string> }) {
  const [email, setEmail] = useState("");
  const [voucher, setVoucher] = useState("");
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  const start = async () => {
    setErr("");
    setBusy(true);
    try {
      pay.setPaidEmail(email.trim().toLowerCase());
      const url = await pay.createCheckout(email, voucher || undefined);
      window.location.href = url;
    } catch {
      setErr(t.payError);
      setBusy(false);
    }
  };
  return (
    <div className="mt-4 rounded-2xl border border-[var(--border)] p-4">
      <label className="block text-sm font-bold">{t.payEmailLabel}
        <input type="email" inputMode="email" autoComplete="email" value={email}
          onChange={(e) => setEmail(e.target.value)} placeholder={t.payEmailPlaceholder}
          className="mt-1 block w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 font-semibold text-[var(--text)]" />
      </label>
      <label className="mt-3 block text-sm font-bold">{t.payVoucherLabel}
        <input type="text" autoComplete="off" value={voucher}
          onChange={(e) => setVoucher(e.target.value)} placeholder={t.payVoucherPlaceholder}
          className="mt-1 block w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 font-semibold text-[var(--text)]" />
      </label>
      <button type="button" onClick={start} disabled={busy || email.trim().length === 0}
        className="mt-3 w-full rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)] disabled:opacity-60">
        {busy ? t.payingRedirect : t.payWithMollie}
      </button>
      {err && <p role="alert" className="mt-2 text-sm font-semibold">{err}</p>}
    </div>
  );
}

function Quiz({ session, state, t, lang, onBookmark, onExit, onFinish, onDrillTopic }: {
  session: Session; state: State; t: Record<string, string>; lang: Lang; onBookmark: (q: Question) => void; onExit: () => void;
  onFinish: (answers: { questionId: string; topic: string; correct: boolean }[], durationSec: number) => void;
  onDrillTopic: (topic: Topic) => void;
}) {
  const qs = session.questions;
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<Record<string, number>>({});
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [revealed, setRevealed] = useState(false);
  const [graded, setGraded] = useState<Record<string, boolean>>({});
  const [done, setDone] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const finishedRef = useRef(false);
  const q = qs[idx];
  const bookmarked = new Set(state.progress.filter((p) => p.bookmarked).map((p) => p.questionId));
  const isFlash = session.mode === "flashcards";

  useEffect(() => {
    if (done) return;
    const id = setInterval(() => setElapsed((e) => e + 1), 1000);
    return () => clearInterval(id);
  }, [done]);

  useEffect(() => {
    if (session.timed && !done && elapsed >= 7200) finish();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elapsed, done, session.timed]);

  const answeredCount = Object.keys(picked).length;
  const isFlashMode = session.mode === "flashcards";
  const correctCount = isFlashMode
    ? qs.filter((x) => graded[x.id]).length
    : qs.filter((x) => picked[x.id] === x.correct).length;
  const remaining = session.timed ? Math.max(0, 7200 - elapsed) : elapsed;

  const finish = () => {
    if (finishedRef.current) return;
    finishedRef.current = true;
    setDone(true);
    onFinish(qs.map((x) => ({ questionId: x.id, topic: x.topic, correct: isFlashMode ? !!graded[x.id] : picked[x.id] === x.correct })), elapsed);
  };

  if (!q) return <p>{t.noQuestions} <button type="button" className="font-bold underline" onClick={onExit}>{t.back}</button></p>;

  if (done) {
    const score = pct(correctCount, qs.length);
    const byTopic = TOPICS.map((topic) => {
      const rows = qs.filter((x) => x.topic === topic);
      return { topic, total: rows.length, correct: rows.filter((x) => isFlashMode ? graded[x.id] : picked[x.id] === x.correct).length };
    }).filter((x) => x.total > 0);
    const wrong = qs.filter((x) => isFlashMode ? !graded[x.id] : picked[x.id] !== x.correct);
    return (
      <div>
        <p className="mono text-xs font-semibold tracking-widest text-[var(--accent)]">{session.title.toUpperCase()} · {fmtTime(elapsed)}</p>
        <h2 className="mt-1 text-3xl font-extrabold">{correctCount}/{qs.length} · {score}% {session.timed ? (score >= 70 ? t.passSuffix : t.belowPass) : ""}</h2>
        <p className="mt-2 max-w-2xl text-[var(--dim)]">
          {score >= 85 ? t.score85 : score >= 70 ? t.score70 : t.scoreLow}
        </p>
        {(() => {
          const ranked = [...byTopic].sort((a, b) => pct(a.correct, a.total) - pct(b.correct, b.total));
          const weak = ranked[0]; const strong = ranked[ranked.length - 1];
          const passLine = Math.ceil(qs.length * 0.7);
          const margin = correctCount - passLine;
          const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
          return (
            <section className="mt-5 rounded-3xl border-2 border-[var(--accent)] bg-[var(--surface)] p-5" aria-label={L("Diagnostic report", "Informe diagnóstico", "Diagnose-Bericht")}>
              <h3 className="text-lg font-extrabold">{L("Your diagnostic report", "Tu informe diagnóstico", "Dein Diagnose-Bericht")}</h3>
              <p className="mt-1.5 leading-relaxed">
                {session.timed
                  ? margin >= 0
                    ? L(`You are ${margin} question(s) above the ${passLine}/${qs.length} pass line. ${score >= 85 ? "That is a real margin — repeat it on another day to trust it." : "That margin is thin: one hard chart set can erase it."}`, `Estás ${margin} pregunta(s) por encima de la línea de aprobado ${passLine}/${qs.length}. ${score >= 85 ? "Es un margen real: repítelo otro día para fiarte." : "Ese margen es fino: un bloque duro de cartas lo borra."}`, `Du liegst ${margin} Frage(n) über der Bestehenslinie ${passLine}/${qs.length}. ${score >= 85 ? "Das ist ein echter Abstand – wiederhole es an einem anderen Tag, um ihm zu trauen." : "Dieser Abstand ist dünn: Ein harter Chart-Block löscht ihn."}`)
                    : L(`You are ${Math.abs(margin)} question(s) below the ${passLine}/${qs.length} pass line. Do not pay the test fee yet — fix the weakest topic first, then mock again.`, `Estás ${Math.abs(margin)} pregunta(s) bajo la línea de aprobado ${passLine}/${qs.length}. No pagues aún la tasa: corrige tu tema débil y repite el examen.`, `Du liegst ${Math.abs(margin)} Frage(n) unter der Bestehenslinie ${passLine}/${qs.length}. Zahl die Prüfungsgebühr noch nicht – korrigiere erst dein schwächstes Thema, dann wiederhole.`)
                  : L("Short set, so treat this as a pointer, not a verdict. A full timed mock gives the real picture — your first one is free.", "Serie corta: tómalo como pista, no veredicto. Un examen cronometrado completo da la foto real; el primero es gratis.", "Kurze Serie – nimm das als Hinweis, nicht als Urteil. Eine volle Probeprüfung mit Zeitlimit gibt das echte Bild; die erste ist kostenlos.")}
              </p>
              {weak && strong && (
                <p className="mt-2 text-sm leading-relaxed text-[var(--dim)]">
                  {L(`Weakest here: ${topicLabel(lang, weak.topic)} (${weak.correct}/${weak.total}). Strongest: ${topicLabel(lang, strong.topic)} (${strong.correct}/${strong.total}). Missed questions return automatically in review until you know them.`, `Más débil aquí: ${topicLabel(lang, weak.topic)} (${weak.correct}/${weak.total}). Más fuerte: ${topicLabel(lang, strong.topic)} (${strong.correct}/${strong.total}). Las falladas vuelven automáticamente en repaso hasta dominarlas.`, `Am schwächsten hier: ${topicLabel(lang, weak.topic)} (${weak.correct}/${weak.total}). Am stärksten: ${topicLabel(lang, strong.topic)} (${strong.correct}/${strong.total}). Verpasste Fragen kommen automatisch in der Wiederholung zurück, bis du sie kannst.`)}
                </p>
              )}
              {weak && (
                <button type="button" onClick={() => onDrillTopic(weak.topic)} className="mt-4 rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)]">
                  {L(`Drill ${topicLabel(lang, weak.topic)} now →`, `Practicar ${topicLabel(lang, weak.topic)} ahora →`, `Jetzt ${topicLabel(lang, weak.topic)} üben →`)}
                </button>
              )}
            </section>
          );
        })()}
        <div className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {byTopic.map((x) => (
            <div key={x.topic} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4">
              <div className="flex justify-between text-sm"><span className="font-bold">{topicLabel(lang, x.topic)}</span><span className="mono">{x.correct}/{x.total} · {pct(x.correct, x.total)}%</span></div>
              <div className="mt-2"><Bar value={pct(x.correct, x.total)} label={fmt(t.accuracyAria, { topic: topicLabel(lang, x.topic), n: pct(x.correct, x.total) })} /></div>
            </div>
          ))}
        </div>
        {wrong.length > 0 && (
          <section className="mt-8">
            <h3 className="text-xl font-extrabold">{fmt(t.reviewMisses, { n: wrong.length })}</h3>
            <div className="mt-3 space-y-3">
              {wrong.map((x) => (
                <article key={x.id} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
                  <p className="mono text-xs text-[var(--accent)]">{topicLabel(lang, x.topic)} · {x.acs}</p>
                  <p className="mt-1 font-bold">{x.text}</p>
                  <p className="mt-2 text-sm">{t.yourAnswer} <span style={{ color: "var(--red)" }}>{isFlashMode ? t.markedLearning : picked[x.id] !== undefined ? x.choices[picked[x.id] as number] : t.skipped}</span></p>
                  <p className="text-sm">{t.correctLabel} <span className="font-semibold" style={{ color: "var(--green)" }}>{x.choices[x.correct]}</span></p>
                  <p className="mt-2 text-sm leading-relaxed">{x.explanation}</p>
                  <p className="mono mt-1 text-xs text-[var(--dim)]">{x.citation}</p>
                  <ReportWrong t={t} questionId={x.id} />
                </article>
              ))}
            </div>
          </section>
        )}
        <button type="button" onClick={onExit} className="mt-8 rounded-xl bg-[var(--text)] px-5 py-3 font-bold text-[var(--bg)]">{t.doneDashboard}</button>
      </div>
    );
  }

  const showFeedback = !session.timed && (isFlash ? revealed : picked[q.id] !== undefined);
  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="mono text-xs font-semibold tracking-widest text-[var(--accent)]">{session.title.toUpperCase()}</p>
          <h2 className="text-xl font-extrabold">{t.question} {idx + 1} {t.of} {qs.length}</h2>
        </div>
        <div className="flex items-center gap-2">
          <span className="mono rounded-lg bg-[var(--surface)] px-3 py-2 text-sm font-semibold" aria-label={session.timed ? t.timeRemaining : t.timeElapsed}>
            {session.timed ? `⏳ ${fmtTime(remaining)}` : fmtTime(elapsed)}
          </span>
          <button type="button" onClick={onExit} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm font-bold">{t.exit}</button>
        </div>
      </div>
      <div className="mt-3"><Bar value={pct(answeredCount, qs.length)} label={fmt(t.answeredAria, { c: answeredCount, t: qs.length })} /></div>

      {session.timed && (
        <div className="mt-4 flex flex-wrap gap-1.5" aria-label={t.paletteAria}>
          {qs.map((x, i) => (
            <button key={x.id} type="button" aria-label={`${fmt(t.goQuestion, { n: i + 1 })}${picked[x.id] !== undefined ? t.answeredWord : ""}${marked.has(x.id) ? t.markedWord : ""}`}
              onClick={() => setIdx(i)}
              className="mono rounded-md px-2 py-1.5 text-xs font-semibold"
              style={{ minWidth: 36, minHeight: 36,
                background: i === idx ? "var(--accent)" : picked[x.id] !== undefined ? "var(--surface2)" : "var(--surface)",
                color: i === idx ? "var(--on-accent)" : "var(--text)",
                border: marked.has(x.id) ? "2px solid var(--amber)" : "1px solid var(--border)" }}>
              {i + 1}
            </button>
          ))}
        </div>
      )}

      <article className="mt-5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7">
        <div className="flex items-start justify-between gap-3">
          <p className="mono text-xs font-semibold text-[var(--accent)]">{topicLabel(lang, q.topic).toUpperCase()} · {q.acs}{q.chart ? ` · ${t.chartWord}` : ""}</p>
          <button type="button" aria-label={bookmarked.has(q.id) ? t.removeBookmark : t.saveBookmark}
            onClick={() => onBookmark(q)} className="rounded-lg border border-[var(--border)] px-3 py-1.5 text-sm font-bold">
            {bookmarked.has(q.id) ? t.savedBookmark : t.saveWord}
          </button>
        </div>
        <p className="mt-2 text-lg font-bold leading-snug sm:text-xl">{q.text}</p>
        {q.chart && (
          <figure className="mt-4 overflow-hidden rounded-2xl border border-[var(--border)]" style={{ background: "#f3ecd9" }}>
            <ChartFigure t={t} className="block aspect-[16/9] w-full" />
            <figcaption className="px-3 py-2 text-xs text-[#5b6478]">{t.chartCaption}</figcaption>
          </figure>
        )}
        {isFlash && !revealed && (
          <div className="mt-5 rounded-2xl bg-[var(--surface2)] p-5 text-center">
            <p className="text-sm text-[var(--dim)]">{t.recallPrompt}</p>
            <button type="button" onClick={() => setRevealed(true)} className="mt-3 rounded-xl bg-[var(--text)] px-5 py-3 font-bold text-[var(--bg)]">{t.reveal}</button>
          </div>
        )}
        {(!isFlash || revealed) && (
        <div className="mt-5 space-y-2.5" role="radiogroup" aria-label={t.choicesAria}>
          {q.choices.map((choice, i) => {
            const isPicked = picked[q.id] === i;
            const isCorrect = q.correct === i;
            let bg = "var(--bg)"; let border = "var(--border)";
            if (showFeedback && isCorrect) { bg = "rgba(21,128,61,0.14)"; border = "var(--green)"; }
            else if (showFeedback && isPicked && !isCorrect) { bg = "rgba(185,28,28,0.12)"; border = "var(--red)"; }
            else if (isPicked) { bg = "var(--surface2)"; border = "var(--accent)"; }
            return (
              <button key={i} type="button" role="radio" aria-checked={isPicked}
                aria-label={fmt(t.choiceWord, { letter: "ABC"[i] ?? "", choice })}
                onClick={() => { setPicked((p) => ({ ...p, [q.id]: i })); if (isFlash) setRevealed(false); }}
                className="flex w-full items-center gap-3 rounded-2xl border-2 p-4 text-left font-semibold"
                style={{ background: bg, borderColor: border }}>
                <span className="mono flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[var(--surface)] font-bold">{"ABC"[i]}</span>
                <span>{choice}</span>
                {showFeedback && isCorrect && <span aria-hidden className="ml-auto">✓</span>}
                {showFeedback && isPicked && !isCorrect && <span aria-hidden className="ml-auto">✗</span>}
              </button>
            );
          })}
        </div>
        )}
        {isFlash && revealed && (
          <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label={t.gradeAria}>
            <button type="button" aria-pressed={graded[q.id] === true}
              onClick={() => { setGraded((g) => ({ ...g, [q.id]: true })); setPicked((p) => ({ ...p, [q.id]: q.correct })); }}
              className="rounded-xl px-4 py-2.5 font-bold" style={{ color: "var(--on-green)", background: "var(--green)", opacity: graded[q.id] === true ? 1 : 0.75 }}>
              {t.knewIt}
            </button>
            <button type="button" aria-pressed={graded[q.id] === false}
              onClick={() => { setGraded((g) => ({ ...g, [q.id]: false })); setPicked((p) => ({ ...p, [q.id]: (q.correct + 1) % 3 })); }}
              className="rounded-xl px-4 py-2.5 font-bold" style={{ color: "var(--on-red)", background: "var(--red)", opacity: graded[q.id] === false ? 1 : 0.75 }}>
              {t.stillLearning}
            </button>
          </div>
        )}
        {showFeedback && (
          <div className="mt-5 rounded-2xl bg-[var(--surface2)] p-4" aria-live="polite">
            <p className="font-bold" style={{ color: picked[q.id] === q.correct ? "var(--green)" : "var(--red)" }}>
              {isFlash ? fmt(t.correctAnswerIs, { letter: "ABC"[q.correct] ?? "" }) : picked[q.id] === q.correct ? t.correctWord : fmt(t.notQuite, { letter: "ABC"[q.correct] ?? "" })}
            </p>
            <p className="mt-1 leading-relaxed">{q.explanation}</p>
            <p className="mono mt-2 text-xs text-[var(--dim)]">{fmt(t.sourceWord, { citation: q.citation })}</p>
            <ReportWrong t={t} questionId={q.id} />
          </div>
        )}
      </article>

      <div className="mt-5 flex flex-wrap items-center gap-2">
        <button type="button" disabled={idx === 0} onClick={() => { setIdx(idx - 1); setRevealed(false); }}
          className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold disabled:opacity-40">{t.previous}</button>
        {session.timed && (
          <button type="button" aria-pressed={marked.has(q.id)}
            onClick={() => setMarked((m) => { const n = new Set(m); if (n.has(q.id)) n.delete(q.id); else n.add(q.id); return n; })}
            className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 font-bold">
            {marked.has(q.id) ? t.marked : t.markReview}
          </button>
        )}
        {idx < qs.length - 1
          ? <button type="button" onClick={() => { setIdx(idx + 1); setRevealed(false); }}
              className="ml-auto rounded-xl bg-[var(--text)] px-5 py-3 font-bold text-[var(--bg)]">{t.next}</button>
          : !confirming
            ? <button type="button" onClick={() => session.timed ? setConfirming(true) : finish()}
                className="ml-auto rounded-xl bg-[var(--accent)] px-5 py-3 font-bold text-[var(--on-accent)]">
                {session.timed ? t.submitExam : t.finish}
              </button>
            : null}
      </div>

      {confirming && (
        <div className="mt-5 rounded-2xl border-2 border-[var(--amber)] bg-[var(--surface)] p-5" role="alertdialog" aria-label={t.confirmSubmitAria}>
          <p className="font-extrabold">{t.submitQ}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            {fmt(t.submitSummary, { c: answeredCount, t: qs.length, u: qs.length - answeredCount, m: marked.size, time: fmtTime(elapsed) })}
          </p>
          <div className="mt-4 flex gap-2">
            <button type="button" onClick={finish} className="rounded-xl bg-[var(--accent)] px-4 py-2.5 font-bold text-[var(--on-accent)]">{t.yesSubmit}</button>
            <button type="button" onClick={() => setConfirming(false)} className="rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">{t.keepWorking}</button>
          </div>
        </div>
      )}
    </div>
  );
}

function ReportWrong({ t, questionId }: { t: Record<string, string>; questionId: string }) {
  const queryClient = useQueryClient();
  const [note, setNote] = useState("");
  const [open, setOpen] = useState(false);
  const [sent, setSent] = useState(false);
  const [reportError, setReportError] = useState("");
  const report = useMutation({
    mutationFn: () => api.reportQuestion({ questionId, note: note.trim() }),
    onSuccess: () => { setSent(true); queryClient.invalidateQueries({ queryKey: ["state"] }); },
    onError: (e) => setReportError(e.message),
  });
  if (sent) return <p className="mt-3 text-sm font-semibold">{t.reportThanks}</p>;
  if (!open) return <button type="button" onClick={() => setOpen(true)} className="mt-3 text-sm font-bold underline">{t.reportWrong}</button>;
  return (
    <form className="mt-3 flex flex-wrap gap-2" onSubmit={(e) => { e.preventDefault(); if (!note.trim()) { setReportError(t.reportEmpty ?? ""); return; } setReportError(""); report.mutate(); }}>
      <label className="sr-only" htmlFor={`report-${questionId}`}>{t.whatWrong}</label>
      <input id={`report-${questionId}`} name="note" maxLength={500} value={note} onChange={(e) => setNote(e.target.value)}
        placeholder={t.reportPh}
        className="min-w-56 flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-sm" />
      <button type="submit" disabled={report.isPending} className="rounded-lg bg-[var(--text)] px-3 py-2 text-sm font-bold text-[var(--bg)] disabled:opacity-70">{t.sendReport}</button>
      {reportError && <p role="alert" className="w-full text-sm font-semibold" style={{ color: "var(--red)" }}>{reportError}</p>}
    </form>
  );
}


// Numbers cheat sheet + operations-over-people matrix (W10). Original
// wording; rules cited to 14 CFR Part 107. Printable via window.print().
function CheatSheet({ lang }: { lang: Lang }) {
  const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
  const numbers: [string, string, string][] = [
    ["400 ft AGL", L("Max altitude (higher only within 400 ft of a structure)", "Altura máxima (más solo a menos de 400 ft de una estructura)", "Max. Höhe (höher nur innerhalb von 400 ft einer Struktur)"), "107.51(b)"],
    ["100 mph (87 kt)", L("Max groundspeed", "Velocidad máxima sobre el suelo", "Max. Geschwindigkeit über Grund"), "107.51(a)"],
    ["3 SM · 500 ft · 2,000 ft", L("Visibility; below clouds; horizontal from clouds", "Visibilidad; bajo nubes; horizontal a nubes", "Sicht; unter Wolken; horizontal zu Wolken"), "107.51(c)(d)"],
    ["55 lb", L("Max takeoff weight, everything included", "Peso máximo al despegue, todo incluido", "Max. Startgewicht, alles inklusive"), "107.3 / 107.51"],
    ["0.55 lb", L("Registration threshold — register above this", "Umbral de registro: registra por encima", "Registrierungsschwelle – darüber registrieren"), "48.15 / 107.13"],
    ["30 min", L("Twilight window before sunrise / after sunset (anti-collision light on)", "Ventana crepuscular antes del amanecer / tras el atardecer (luz anticolisión encendida)", "Dämmerungsfenster vor Sonnenaufgang / nach Sonnenuntergang (Antikollisionslicht an)"), "107.29"],
    ["3 statute miles", L("Anti-collision light must be visible this far at night/twilight", "La luz anticolisión debe verse a esta distancia de noche/crepúsculo", "Antikollisionslicht muss nachts/in Dämmerung so weit sichtbar sein"), "107.29(b)"],
    ["24 months", L("Recurrent training / knowledge test currency", "Vigencia de formación recurrente / examen", "Gültigkeit Auffrischung / Wissensprüfung"), "107.65"],
    ["10 days", L("Report an accident to the FAA within this time", "Notifica un accidente a la FAA en este plazo", "Unfall der FAA innerhalb dieser Frist melden"), "107.9"],
    ["$500 / serious injury", L("Accident report triggers: property damage over $500 or serious injury", "Motivos de informe: daños materiales sobre $500 o lesión grave", "Meldegründe: Sachschaden über 500 $ oder schwere Verletzung"), "107.9"],
    ["60 Q · 120 min · 70%", L("The real test: 42 of 60 to pass, about $175, retake after 14 days", "El examen real: 42 de 60 para aprobar, unos $175, repetir a los 14 días", "Die echte Prüfung: 42 von 60 zum Bestehen, ca. 175 $, Wiederholung nach 14 Tagen"), "107.61 / ACS"],
    ["0.04% · 8 hours", L("Alcohol limit; no flying within 8 hours of drinking", "Límite de alcohol; no volar en las 8 horas tras beber", "Alkoholgrenze; kein Flug innerhalb von 8 Stunden nach Alkohol"), "91.17 via 107.27"],
  ];
  const oop: [string, string, string][] = [
    [L("Category 1", "Categoría 1", "Kategorie 1"), L("0.55 lb or less throughout, everything attached; no exposed rotating parts that could lacerate skin. No declaration or label needed.", "0,55 lb o menos durante todo el vuelo, todo incluido; sin partes giratorias expuestas que puedan cortar la piel. Sin declaración ni etiqueta.", "0,55 lb oder weniger während des ganzen Flugs, alles inklusive; keine freiliegenden rotierenden Teile, die Haut schneiden könnten. Keine Erklärung oder Kennzeichnung nötig."), "107.110"],
    [L("Category 2", "Categoría 2", "Kategorie 2"), L("Injury on impact less severe than an 11 ft-lb rigid-object transfer; no lacerating parts; no safety defects. Needs FAA-accepted declaration of compliance + label.", "Lesión al impacto menos grave que una transferencia de 11 ft-lb de un objeto rígido; sin partes cortantes; sin defectos de seguridad. Necesita declaración de conformidad aceptada por la FAA + etiqueta.", "Verletzung beim Aufprall weniger schwer als eine 11-ft-lb-Übertragung eines starren Objekts; keine schneidenden Teile; keine Sicherheitsmängel. Braucht FAA-akzeptierte Konformitätserklärung + Kennzeichnung."), "107.115 / 107.120"],
    [L("Category 3", "Categoría 3", "Kategorie 3"), L("Same idea at 25 ft-lb, declaration + label — and never over an open-air assembly; over people only in a closed/restricted site where everyone is on notice, or no sustained flight over non-participants.", "Lo mismo con 25 ft-lb, declaración + etiqueta, y nunca sobre una reunión al aire libre; sobre personas solo en sitio cerrado/restringido con todos avisados, o sin vuelo sostenido sobre no participantes.", "Gleiches Prinzip bei 25 ft-lb, Erklärung + Kennzeichnung – und nie über einer Versammlung im Freien; über Menschen nur in geschlossenem/beschränktem Bereich mit allen informiert, oder kein anhaltender Flug über Nichtbeteiligte."), "107.125 / 107.130"],
    [L("Category 4", "Categoría 4", "Kategorie 4"), L("Part 21 airworthiness certificate, flown within its approved Flight Manual limits, which must not prohibit flight over people.", "Certificado de aeronavegabilidad Parte 21, volado dentro de los límites de su manual de vuelo aprobado, que no debe prohibir volar sobre personas.", "Lufttüchtigkeitszeugnis nach Part 21, geflogen innerhalb der genehmigten Flughandbuch-Grenzen, die Flug über Menschen nicht verbieten dürfen."), "107.140"],
  ];
  return (
    <section className="mt-5 rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5" aria-label={L("Numbers cheat sheet", "Hoja de números", "Zahlen-Spickzettel")}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-extrabold">{L("Numbers cheat sheet — the figures the test loves", "Hoja de números: las cifras que ama el examen", "Zahlen-Spickzettel – die Zahlen, die die Prüfung liebt")}</h3>
          <p className="mt-1 text-sm text-[var(--dim)]">{L("Original summary, every line cited. Check the current rule before you fly — this sheet teaches, it does not authorise.", "Resumen original, cada línea citada. Comprueba la regla actual antes de volar: esta hoja enseña, no autoriza.", "Eigene Zusammenfassung, jede Zeile zitiert. Prüfe vor dem Flug die aktuelle Regel – dieses Blatt lehrt, es genehmigt nichts.")}</p>
        </div>
        <button type="button" onClick={() => window.print()} className="rounded-xl bg-[var(--text)] px-4 py-2.5 text-sm font-bold text-[var(--bg)]">
          {L("🖨 Print cheat sheet", "🖨 Imprimir hoja", "🖨 Spickzettel drucken")}
        </button>
      </div>
      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-left text-sm">
          <tbody>
            {numbers.map(([n, what, cite]) => (
              <tr key={n} className="border-t border-[var(--border)]">
                <th scope="row" className="mono py-2.5 pr-3 font-bold">{n}</th>
                <td className="py-2.5 pr-4">{what}</td>
                <td className="mono whitespace-nowrap py-2.5 text-xs font-semibold text-[var(--accent)]">{cite}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h4 className="mt-6 font-extrabold">{L("Flying over people — the four categories (14 CFR 107.39 + Subpart D)", "Volar sobre personas: las cuatro categorías (14 CFR 107.39 + Subparte D)", "Flug über Menschen – die vier Kategorien (14 CFR 107.39 + Subpart D)")}</h4>
      <p className="mt-1 text-sm text-[var(--dim)]">{L("Default rule: no flight over a person unless they are participating, under cover / in a stationary vehicle, or your operation fits a category below. Sustained flight over an open-air assembly in Categories 1, 2 and 4 also needs Remote ID (Part 89).", "Regla por defecto: no volar sobre una persona salvo que participe, esté bajo techo / en vehículo detenido, o tu operación encaje en una categoría. El vuelo sostenido sobre reunión al aire libre en Categorías 1, 2 y 4 también necesita Remote ID (Parte 89).", "Grundregel: kein Flug über einer Person, außer sie nimmt teil, ist unter Deckung / in stehendem Fahrzeug, oder dein Betrieb passt in eine Kategorie. Anhaltender Flug über einer Versammlung im Freien braucht in Kategorie 1, 2 und 4 zusätzlich Remote ID (Part 89).")}</p>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {oop.map(([cat, body, cite]) => (
          <article key={cat} className="rounded-2xl bg-[var(--surface2)] p-4">
            <p className="flex items-baseline justify-between gap-2"><span className="font-extrabold">{cat}</span><span className="mono text-xs font-semibold text-[var(--accent)]">{cite}</span></p>
            <p className="mt-1.5 text-sm leading-relaxed">{body}</p>
          </article>
        ))}
      </div>
      <p className="mt-3 text-xs text-[var(--dim)]">{L("Sources: 14 CFR Part 107 (eCFR), FAA Advisory Circular 107-2A. Checked 29 Dec 2026. Independent study aid — not affiliated with the FAA.", "Fuentes: 14 CFR Parte 107 (eCFR), Circular de Asesoramiento FAA 107-2A. Revisado el 29 dic 2026. Ayuda independiente, sin afiliación con la FAA.", "Quellen: 14 CFR Part 107 (eCFR), FAA Advisory Circular 107-2A. Geprüft 29. Dez. 2026. Unabhängige Lernhilfe – nicht mit der FAA verbunden.")}</p>
    </section>
  );
}

// Honest readiness + study maths (U21/W12): readiness from several timed
// mocks, weakest topic and margin — never one practice percentage.
function ReadinessMaths({ lang, state, stats, onSavePlan }: {
  lang: Lang; state: State; stats: Stats;
  onSavePlan: (testDate: string, dailyGoal: number) => void;
}) {
  const L = (en: string, es: string, de: string) => (lang === "es" ? es : lang === "de" ? de : en);
  const [testDate, setTestDate] = useState(state.settings.testDate ?? "");
  const [dailyGoal, setDailyGoal] = useState(state.settings.dailyGoal ?? 20);
  const recent = stats.mocks.slice(0, 3);
  const mockAvg = recent.length ? Math.round(recent.reduce((a, m) => a + pct(m.correct, m.total), 0) / recent.length) : null;
  const touched = stats.byTopic.reduce((a, x) => a + x.touched, 0);
  const unseen = Math.max(0, BANK_TARGET - touched);
  const daysLeft = testDate ? Math.ceil((new Date(testDate + "T12:00:00").getTime() - Date.now()) / 86400000) : null;
  const perDay = daysLeft !== null && daysLeft > 0 ? Math.ceil(unseen / daysLeft) : null;
  const finishIn = dailyGoal > 0 && unseen > 0 ? Math.ceil(unseen / dailyGoal) : 0;
  const verdict = mockAvg === null
    ? L("No timed mock yet — one mock tells us more than any practice percentage. Your first full 60-question mock is free.", "Aún no hay examen cronometrado: uno dice más que cualquier porcentaje de práctica. Tu primer examen completo de 60 preguntas es gratis.", "Noch keine Probeprüfung mit Zeitlimit – eine sagt mehr als jede Übungsquote. Deine erste volle 60-Fragen-Probeprüfung ist kostenlos.")
    : recent.length < 2
      ? L(`One mock at ${mockAvg}% is a signal, not proof. Take a second timed mock on a different day before trusting it.`, `Un examen con ${mockAvg} % es una señal, no una prueba. Haz un segundo en otro día antes de fiarte.`, `Eine Probeprüfung mit ${mockAvg} % ist ein Signal, kein Beweis. Mach an einem anderen Tag eine zweite, bevor du dich darauf verlässt.`)
      : mockAvg >= 85
        ? L(`Strong: your last ${recent.length} timed mocks average ${mockAvg}% — a ${mockAvg - 70}-point margin over the 70% pass line. Keep the weakest topic warm and book the test.`, `Fuerte: tus últimos ${recent.length} exámenes promedian ${mockAvg} %, un margen de ${mockAvg - 70} puntos sobre el 70 %. Mantén caliente tu tema débil y reserva el examen.`, `Stark: Deine letzten ${recent.length} Probeprüfungen liegen im Schnitt bei ${mockAvg} % – ${mockAvg - 70} Punkte über der 70-%-Linie. Halte dein schwächstes Thema warm und buche die Prüfung.`)
        : mockAvg >= 75
          ? L(`Close: last ${recent.length} mocks average ${mockAvg}%, only ${mockAvg - 70} points over the pass line. One bad chart set can erase that — drill the weakest topic, then mock again.`, `Cerca: los últimos ${recent.length} exámenes promedian ${mockAvg} %, solo ${mockAvg - 70} puntos sobre la línea. Un mal bloque de cartas lo borra: practica tu tema débil y repite.`, `Knapp: Die letzten ${recent.length} Probeprüfungen liegen bei ${mockAvg} %, nur ${mockAvg - 70} Punkte über der Linie. Ein schlechter Chart-Block löscht das – übe dein schwächstes Thema und wiederhole.`)
          : L(`Not yet: last ${recent.length} mocks average ${mockAvg}%. Aim for 85%+ twice before paying the ~$175 test fee — a retake costs another fee and 14 days.`, `Aún no: los últimos ${recent.length} exámenes promedian ${mockAvg} %. Busca 85 % o más dos veces antes de pagar los ~$175: repetir cuesta otra tasa y 14 días.`, `Noch nicht: Die letzten ${recent.length} Probeprüfungen liegen bei ${mockAvg} %. Ziele zweimal 85 % oder mehr an, bevor du die ca. 175 $ zahlst – eine Wiederholung kostet erneut und 14 Tage.`);
  return (
    <section className="rounded-3xl border border-[var(--border)] bg-[var(--surface)] p-5" aria-label={L("Honest readiness and study maths", "Preparación honesta y cuentas de estudio", "Ehrliche Bereitschaft und Lern-Rechnung")}>
      <h3 className="text-xl font-extrabold">{L("Honest readiness — and the maths to test day", "Preparación honesta, y las cuentas hasta el examen", "Ehrliche Bereitschaft – und die Rechnung bis zum Prüfungstag")}</h3>
      <p className="mt-2 leading-relaxed">{verdict}</p>
      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <div className="rounded-2xl bg-[var(--surface2)] p-4">
          <p className="mono text-3xl font-semibold">{mockAvg === null ? "—" : `${mockAvg}%`}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">{L(`Average of last ${Math.max(recent.length, 0)} timed mock(s) · pass line 70%`, `Media de los últimos ${Math.max(recent.length, 0)} examen(es) cronometrado(s) · aprobado 70 %`, `Schnitt der letzten ${Math.max(recent.length, 0)} Probeprüfung(en) · Bestehenslinie 70 %`)}</p>
        </div>
        <div className="rounded-2xl bg-[var(--surface2)] p-4">
          <p className="mono text-3xl font-semibold">{stats.weakest ? `${stats.weakest.acc}%` : "—"}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">{stats.weakest ? L(`Weakest topic: ${topicLabel(lang, stats.weakest.topic)}`, `Tema más débil: ${topicLabel(lang, stats.weakest.topic)}`, `Schwächstes Thema: ${topicLabel(lang, stats.weakest.topic)}`) : L("Weakest topic appears after a few answers", "Tu tema débil aparece tras algunas respuestas", "Dein schwächstes Thema erscheint nach ein paar Antworten")}</p>
        </div>
        <div className="rounded-2xl bg-[var(--surface2)] p-4">
          <p className="mono text-3xl font-semibold">{unseen}</p>
          <p className="mt-1 text-sm text-[var(--dim)]">{L(`of ${BANK_TARGET} questions still unseen`, `de ${BANK_TARGET} preguntas aún sin ver`, `von ${BANK_TARGET} Fragen noch ungesehen`)}</p>
        </div>
      </div>
      <form className="mt-4 flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); onSavePlan(testDate, dailyGoal); }}>
        <label className="text-sm font-bold">
          {L("Your test date", "Fecha de tu examen", "Dein Prüfungstermin")}
          <input type="date" value={testDate} onChange={(e) => setTestDate(e.target.value)}
            className="mt-1 block rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 font-semibold" />
        </label>
        <label className="text-sm font-bold">
          {L("Questions per day you can do", "Preguntas al día que puedes hacer", "Fragen pro Tag, die du schaffst")}
          <input type="number" min={1} max={200} value={dailyGoal} onChange={(e) => setDailyGoal(Math.max(1, Number(e.target.value) || 1))}
            className="mt-1 block w-32 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 font-semibold" />
        </label>
        <button type="submit" className="rounded-xl bg-[var(--text)] px-4 py-2.5 font-bold text-[var(--bg)]">{L("Save plan", "Guardar plan", "Plan speichern")}</button>
      </form>
      <p className="mt-3 leading-relaxed" aria-live="polite">
        {unseen === 0
          ? L("You have seen the whole bank. Now it is about mocks and review, not new questions.", "Ya viste todo el banco. Ahora toca exámenes y repaso, no preguntas nuevas.", "Du hast die ganze Bank gesehen. Jetzt zählen Probeprüfungen und Wiederholung, keine neuen Fragen.")
          : daysLeft === null
            ? L(`At ${dailyGoal} questions a day you finish the unseen ${unseen} in about ${finishIn} day(s). Add your test date and we will do the exact maths.`, `A ${dailyGoal} preguntas al día terminas las ${unseen} sin ver en unos ${finishIn} día(s). Añade tu fecha y hacemos la cuenta exacta.`, `Bei ${dailyGoal} Fragen am Tag schaffst du die ${unseen} ungesehenen in etwa ${finishIn} Tag(en). Trag deinen Termin ein, dann rechnen wir exakt.`)
            : daysLeft <= 0
              ? L("That date has passed — pick your real test date. Remember: no FAA tests 23–25 Jan 2027.", "Esa fecha ya pasó: elige tu fecha real. Recuerda: sin exámenes FAA del 23 al 25 ene 2027.", "Dieses Datum ist vorbei – wähle deinen echten Termin. Denk daran: keine FAA-Prüfungen 23.–25. Jan. 2027.")
              : perDay !== null && perDay <= dailyGoal
                ? L(`${unseen} unseen ÷ ${daysLeft} day(s) = ${perDay} answers a day finishes the bank by test day — inside your ${dailyGoal}/day. Leave the last 2 days for timed mocks only.`, `${unseen} sin ver ÷ ${daysLeft} día(s) = ${perDay} respuestas al día termina el banco antes del examen, dentro de tus ${dailyGoal}/día. Deja los últimos 2 días solo para exámenes cronometrados.`, `${unseen} ungesehen ÷ ${daysLeft} Tag(e) = ${perDay} Antworten am Tag schafft die Bank bis zum Prüfungstag – innerhalb deiner ${dailyGoal}/Tag. Lass die letzten 2 Tage nur für Probeprüfungen.`)
                : L(`${unseen} unseen ÷ ${daysLeft} day(s) = ${perDay} answers a day — more than your ${dailyGoal}/day. Either raise the daily number or move the test date; cramming charts the night before does not work.`, `${unseen} sin ver ÷ ${daysLeft} día(s) = ${perDay} respuestas al día, más que tus ${dailyGoal}/día. Sube el número diario o mueve la fecha: empollar cartas la noche antes no funciona.`, `${unseen} ungesehen ÷ ${daysLeft} Tag(e) = ${perDay} Antworten am Tag – mehr als deine ${dailyGoal}/Tag. Erhöhe die Tageszahl oder verschiebe den Termin; Karten in der Nacht davor zu pauken funktioniert nicht.`)}
      </p>
      <p className="mt-2 text-xs text-[var(--dim)]">{L("Readiness here is an honest estimate from your own mocks, not a promise. The real test is 60 scored questions, 70% to pass.", "La preparación aquí es una estimación honesta de tus propios exámenes, no una promesa. El examen real son 60 preguntas puntuadas, 70 % para aprobar.", "Bereitschaft ist hier eine ehrliche Schätzung aus deinen eigenen Probeprüfungen, kein Versprechen. Die echte Prüfung: 60 gewertete Fragen, 70 % zum Bestehen.")}</p>
    </section>
  );
}

function ProgressView({ t, lang, state, stats, pro, setPro, startBookmarks, onSavePlan }: { t: Record<string, string>; lang: Lang; state: State; stats: Stats; pro: boolean; setPro: (v: boolean) => void; startBookmarks: () => void; onSavePlan: (testDate: string, dailyGoal: number) => void }) {
  const queryClient = useQueryClient();
  const [confirmReset, setConfirmReset] = useState(false);
  const [resetError, setResetError] = useState("");
  const [backupMsg, setBackupMsg] = useState("");
  const [restoreEmail, setRestoreEmail] = useState(state.paidEmail ?? "");
  const [restoreMsg, setRestoreMsg] = useState("");
  const [deviceCount, setDeviceCount] = useState<number | null>(null);
  const [restoring, setRestoring] = useState(false);
  const doRestore = async () => {
    setRestoring(true);
    setRestoreMsg("");
    try {
      const deviceId = pay.getDeviceId();
      const r = await pay.checkPaid(restoreEmail, deviceId);
      if (r.paid) {
        const email = restoreEmail.trim().toLowerCase();
        pay.setPaidEmail(email);
        await api.setPaidEmail({ email, deviceId });
        setPro(true);
        setDeviceCount(r.devices ?? null);
        setRestoreMsg(r.deviceLimit ? t.deviceLimit : t.paySuccess);
        queryClient.invalidateQueries({ queryKey: ["state"] });
      } else {
        setRestoreMsg(t.restoreNotFound);
      }
    } catch {
      setRestoreMsg(t.payError);
    }
    setRestoring(false);
  };
  const doRemoveDevice = async () => {
    const email = state.paidEmail ?? restoreEmail;
    if (!email) return;
    try {
      const remaining = await pay.removeDevice(email, pay.getDeviceId());
      setDeviceCount(remaining);
      setRestoreMsg("");
    } catch {
      setRestoreMsg(t.payError);
    }
  };
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const exportBackup = async () => {
    const { json } = await api.exportData({});
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "uagprep-backup.json"; a.click();
    URL.revokeObjectURL(url);
    setBackupMsg(t.backupSaved);
  };
  const importBackup = async (file: File) => {
    const r = await api.importData({ json: await file.text() });
    setBackupMsg(r.ok ? t.backupRestored : t.backupError);
    if (r.ok) queryClient.invalidateQueries({ queryKey: ["state"] });
  };
  const reset = useMutation({
    mutationFn: () => api.resetProgress({}),
    onSuccess: () => { setConfirmReset(false); queryClient.invalidateQueries({ queryKey: ["state"] }); },
    onError: (e) => setResetError(e.message),
  });
  const bookmarked = state.progress.filter((p) => p.bookmarked);
  return (
    <div className="space-y-8">
      <section>
        <h2 className="text-2xl font-extrabold">{t.progressTitle}</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {stats.byTopic.map((x) => (
            <div key={x.topic} className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
              <div className="flex justify-between"><span className="font-bold">{topicLabel(lang, x.topic)}</span><span className="mono text-sm">{TOPIC_WEIGHT[x.topic]}% {t.ofTest}</span></div>
              <p className="mono mt-2 text-3xl font-semibold">{x.seen ? `${x.acc}%` : "—"}</p>
              <div className="mt-2"><Bar value={x.acc} label={fmt(t.accuracyAria, { topic: topicLabel(lang, x.topic), n: x.acc })} /></div>
              <p className="mt-2 text-sm text-[var(--dim)]">{fmt(t.correctSeen, { c: x.correct, t: x.seen, touched: x.touched, bank: x.bank })}</p>
            </div>
          ))}
          <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
            <p className="font-bold">{t.srs}</p>
            <p className="mono mt-2 text-3xl font-semibold">{stats.due}</p>
            <p className="mt-2 text-sm text-[var(--dim)]">{t.dueTodayDesc}</p>
          </div>
        </div>
      </section>
      <ReadinessMaths lang={lang} state={state} stats={stats} onSavePlan={onSavePlan} />
      <section>
        <h3 className="text-xl font-extrabold">{t.sessionHistory}</h3>
        {state.attempts.length === 0
          ? <p className="mt-2 text-[var(--dim)]">{t.noSessions}</p>
          : <ul className="mt-3 space-y-2">{state.attempts.slice(0, 20).map((a) => (
              <li key={a.id} className="flex flex-wrap justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3 text-sm">
                <span className="font-semibold capitalize">{({ practice: t.modePractice, diagnostic: t.modeDiagnostic, chart: t.modeChart, mock: t.modeMock, review: t.modeReview, bookmarks: t.modeBookmarks, flashcards: t.modeFlashcards } as Record<string, string | undefined>)[a.mode] ?? a.mode}{a.topic ? ` · ${topicLabel(lang, a.topic)}` : ""}</span>
                <span className="text-[var(--dim)]">{new Date(a.createdAt).toLocaleString(localeFor(lang))} · {fmtTime(a.durationSec)}</span>
                <span className="mono font-semibold">{a.correct}/{a.total} · {pct(a.correct, a.total)}%</span>
              </li>))}</ul>}
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 className="font-extrabold">{t.bookmarksReports}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{bookmarked.length === 1 ? t.bookmarkedOne : fmt(t.bookmarkedMany, { n: bookmarked.length })} · {state.reportCount === 1 ? t.reportOne : fmt(t.reportMany, { n: state.reportCount })}</p>
        <button type="button" onClick={startBookmarks} disabled={bookmarked.length === 0}
          className="mt-3 rounded-xl bg-[var(--text)] px-4 py-2.5 font-bold text-[var(--bg)] disabled:opacity-70">{t.drillBookmarks}</button>
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 className="font-extrabold">{t.restoreTitle}</h3>
        {pro && state.paidEmail && (
          <p className="mt-1 text-sm text-[var(--dim)]">
            {t.payEmailLabel}: {state.paidEmail}
            {deviceCount !== null && <> · {deviceCount}/5</>}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-end gap-2">
          <label className="text-sm font-bold">{t.payEmailLabel}
            <input type="email" inputMode="email" autoComplete="email" value={restoreEmail}
              onChange={(e) => setRestoreEmail(e.target.value)} placeholder={t.payEmailPlaceholder}
              className="mt-1 block w-72 max-w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 font-semibold" />
          </label>
          <button type="button" onClick={doRestore} disabled={restoring || restoreEmail.trim().length === 0}
            className="rounded-xl bg-[var(--text)] px-4 py-2.5 font-bold text-[var(--bg)] disabled:opacity-60">
            {restoring ? t.payingRedirect : t.restoreButton}
          </button>
          {pro && state.paidEmail && (
            <button type="button" onClick={doRemoveDevice}
              className="rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">{t.removeDevice}</button>
          )}
        </div>
        {restoreMsg && <p className="mt-2 text-sm font-semibold" role="status">{restoreMsg}</p>}
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 className="font-extrabold">{t.exportBackup} / {t.restoreBackup}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.backupNote}</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={exportBackup} className="rounded-xl bg-[var(--surface2)] px-4 py-2.5 font-bold">⬇ {t.exportBackup}</button>
          <button type="button" onClick={() => backupInputRef.current?.click()} className="rounded-xl bg-[var(--surface2)] px-4 py-2.5 font-bold">⬆ {t.restoreBackup}</button>
          <input ref={backupInputRef} type="file" accept="application/json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) void importBackup(f); e.target.value = ""; }} />
        </div>
        {backupMsg && <p className="mt-2 text-sm font-semibold" role="status">{backupMsg}</p>}
      </section>
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5">
        <h3 className="font-extrabold">{t.startAgain}</h3>
        <p className="mt-1 text-sm text-[var(--dim)]">{t.resetDesc}</p>
        {resetError && <p role="alert" className="mt-2 text-sm font-semibold" style={{ color: "var(--red)" }}>{fmt(t.resetFailed, { msg: resetError })}</p>}
        {!confirmReset
          ? <button type="button" onClick={() => setConfirmReset(true)} className="mt-3 rounded-xl border border-[var(--red)] px-4 py-2.5 font-bold" style={{ color: "var(--red)" }}>{t.resetBtn}</button>
          : <div className="mt-3 flex gap-2">
              <button type="button" onClick={() => reset.mutate()} disabled={reset.isPending} className="rounded-xl px-4 py-2.5 font-bold" style={{ color: "var(--on-red)", background: "var(--red)" }}>{t.yesDelete}</button>
              <button type="button" onClick={() => setConfirmReset(false)} className="rounded-xl border border-[var(--border)] px-4 py-2.5 font-bold">{t.cancel}</button>
            </div>}
      </section>
    </div>
  );
}
