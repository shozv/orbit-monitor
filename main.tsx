import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Orbit,
  Server,
  Download,
  RefreshCw,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Clock3,
  Activity,
  Bell,
  Layers,
  ChevronRight,
  X,
  ShieldCheck,
  Sun,
  Moon,
} from "lucide-react";
import * as ec from "echarts/core";
import { LineChart } from "echarts/charts";
import { TooltipComponent, GridComponent } from "echarts/components";
import { CanvasRenderer } from "echarts/renderers";
import "./style.css";
ec.use([LineChart, TooltipComponent, GridComponent, CanvasRenderer]);
const colors = [
    "#56e1b2",
    "#a7a2ff",
    "#ffb467",
    "#66cfff",
    "#f390c8",
    "#dbdb79",
    "#ec8585",
    "#85cf95",
    "#d2b8fa",
    "#80c0dd",
    "#f0cc95",
    "#b3dd92",
    "#ff88a1",
    "#c9ccd2",
    "#bbddfa",
    "#d89673",
    "#80d1c6",
  ],
  hours = [1, 24, 168, 720, 2160];
// The public demo is a static build. It reads API responses saved by demo.py.
const demo = import.meta.env.MODE === "demo";
const source = (h: number) =>
  demo
    ? { api: `./data/${h}.json`, csv: `./data/${h}.csv` }
    : { api: `/api?h=${h}`, csv: `/export.csv?h=${h}` };
// Saved responses keep their build time, so move every timestamp up to now.
const shift = (a: any) => {
  const now = Math.floor(Date.now() / 1000),
    by = now - a.ts;
  a.ts = a.now = now;
  for (const n of Object.values<any>(a.nodes)) n.ts += by;
  for (const row of [...a.history, ...a.events]) row[0] += by;
  for (const flag of a.flags) flag[2] += by;
  return a;
};
const text = {
  id: {
    locale: "id-ID",
    ranges: ["1 jam", "24 jam", "7 hari", "30 hari", "90 hari"],
    metrics: ["CPU", "RAM", "Disk", "Unduh", "Unggah", "Latensi"],
    age: (d: number, h: number, m: number) => `${d} hari ${h}j ${m}m`,
    pages: ["Ringkasan", "Layanan", "Insiden"],
    titles: ["Ringkasan server", "Status layanan", "Riwayat insiden"],
    eyebrow: "INFRASTRUKTUR / VPS",
    chart: "Grafik ",
    showChart: "Lihat grafik ",
    checks: "pemeriksaan",
    noStatus: "Status tidak tersedia",
    active: "Aktif",
    states: { recovered: "Pulih", warning: "Peringatan", critical: "Kritis" },
    issues: {} as Record<string, string>,
    demo: "Demo · data simulasi. Tidak ada server sungguhan yang dipantau.",
    connecting: "Menghubungkan…",
    refresh: "Segarkan",
    offline: "Dashboard tidak terhubung. Periksa Tailscale lalu segarkan.",
    late: "Sampel terlambat. Menampilkan data terakhir.",
    loading: "Mengambil metrik…",
    noData: "Belum ada data",
    online: "Online",
    stale: "Data lama",
    unreachable: "Tidak terjangkau",
    detail: "Detail",
    performance: "Performa",
    metric: "Metrik",
    latency: "HTTP antar-VPS",
    since: "Sejak ",
    waiting: "Menunggu sampel",
    perServer: "Pemeriksaan per server",
    services: "Layanan",
    connected: (n: number, all: number) => `${n} dari ${all} server terhubung`,
    noIncidents: "Belum ada insiden.",
    serverDetail: "Detail server",
    close: "Tutup",
    facts: ["RAM tersedia", "Disk tersedia", "Swap terpakai", "Sampel"],
    footer: "Orbit Monitor · Interval 30 detik · Retensi 90 hari",
    switchLang: "Switch to English",
    otherLang: "EN",
    light: "Mode terang",
    dark: "Mode gelap",
  },
  en: {
    locale: "en-GB",
    ranges: ["1 hour", "24 hours", "7 days", "30 days", "90 days"],
    metrics: ["CPU", "RAM", "Disk", "Download", "Upload", "Latency"],
    age: (d: number, h: number, m: number) => `${d}d ${h}h ${m}m`,
    pages: ["Overview", "Services", "Incidents"],
    titles: ["Server overview", "Service status", "Incident history"],
    eyebrow: "INFRASTRUCTURE / VPS",
    chart: "Chart: ",
    showChart: "Show chart: ",
    checks: "checks",
    noStatus: "Status unavailable",
    active: "Active",
    states: {
      recovered: "Recovered",
      warning: "Warning",
      critical: "Critical",
    },
    // Keys are the labels storage.py saves in the database.
    issues: {
      "Tidak terjangkau": "Unreachable",
      "RAM tersedia < 15%": "Available RAM < 15%",
      "Disk penuh": "Disk nearly full",
      "CPU > 85% selama 5 menit": "CPU > 85% for 5 minutes",
    } as Record<string, string>,
    demo: "Demo · simulated data. No real servers are being monitored.",
    connecting: "Connecting…",
    refresh: "Refresh",
    offline: "Dashboard is offline. Check Tailscale, then refresh.",
    late: "Samples are late. Showing the latest data.",
    loading: "Loading metrics…",
    noData: "No data yet",
    online: "Online",
    stale: "Stale data",
    unreachable: "Unreachable",
    detail: "Details",
    performance: "Performance",
    metric: "Metric",
    latency: "HTTP between servers",
    since: "Since ",
    waiting: "Waiting for samples",
    perServer: "Checks per server",
    services: "Services",
    connected: (n: number, all: number) => `${n} of ${all} servers connected`,
    noIncidents: "No incidents yet.",
    serverDetail: "Server details",
    close: "Close",
    facts: ["Available RAM", "Free disk", "Swap used", "Sample"],
    footer: "Orbit Monitor · 30-second interval · 90-day retention",
    switchLang: "Ganti ke Bahasa Indonesia",
    otherLang: "ID",
    light: "Light mode",
    dark: "Dark mode",
  },
};
type Lang = keyof typeof text;
// Canvas charts cannot read CSS variables, so they get their own copy of the theme.
const ink = {
  dark: {
    tip: "#20262c",
    edge: "#39444b",
    fg: "#fff",
    axis: "#9daab1",
    grid: "#2b3239",
  },
  light: {
    tip: "#fff",
    edge: "#c3cdd5",
    fg: "#141a1f",
    axis: "#55626d",
    grid: "#dbe2e8",
  },
};
const saved = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {}
};
const firstLang = (): Lang => {
  const v = saved("orbit-lang");
  return v === "id" || v === "en"
    ? v
    : navigator.language.startsWith("id")
      ? "id"
      : "en";
};
const firstTheme = () => {
  const v = saved("orbit-theme");
  return v === "light" || v === "dark"
    ? v
    : matchMedia("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
};
const time = (t: number, date = false, locale = "id-ID") =>
  new Date(t * 1000).toLocaleString(locale, {
    timeZone: "Asia/Jakarta",
    ...(date ? { day: "numeric", month: "short" } : {}),
    hour: "2-digit",
    minute: "2-digit",
    ...(!date ? { second: "2-digit" } : {}),
  });
const gb = (n: number) => (n / 1073741824).toFixed(1) + " GiB";
const speed = (v: number) =>
  v >= 1048576
    ? (v / 1048576).toFixed(1) + " MB/s"
    : (v / 1024).toFixed(1) + " KB/s";
const age = (t: number, l: Lang) =>
  text[l].age(
    Math.floor(t / 86400),
    Math.floor((t / 3600) % 24),
    Math.floor((t / 60) % 60),
  );
const names: any = {
  nginx: "Nginx",
  mariadb: "MariaDB",
  ssh: "SSH",
  tailscaled: "Tailscale",
  "php8.3-fpm": "PHP-FPM",
};
function Plot({ rows, m, h, servers, lang, theme }: any) {
  const t = text[lang as Lang],
    c = ink[theme as "dark" | "light"];
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const chart = ec.init(ref.current!, undefined, { renderer: "canvas" });
    const units = (v: number) =>
      m < 3 ? v + "%" : m === 5 ? v + " ms" : speed(v);
    const x = rows.map((r: any) => r[0]),
      end = Math.max(...x),
      start = Math.max(end - h * 3600, Math.min(...x) - 5);
    chart.setOption({
      animation: false,
      grid: { left: 6, right: 20, bottom: 8, top: 16, containLabel: true },
      tooltip: {
        trigger: "axis",
        confine: true,
        backgroundColor: c.tip,
        borderColor: c.edge,
        textStyle: { color: c.fg },
        valueFormatter: (v: any) => (v == null ? "—" : units(v)),
      },
      xAxis: {
        type: "time",
        min: start * 1000,
        max: (end + 5) * 1000,
        splitNumber: 5,
        axisLine: { show: false },
        axisLabel: {
          color: c.axis,
          hideOverlap: true,
          formatter: (v: number) =>
            time(v / 1000, end - start >= 86400, t.locale),
        },
      },
      yAxis: {
        type: "value",
        min: 0,
        max:
          m < 3
            ? (v: any) =>
                v.max <= 10 ? 10 : Math.min(100, Math.ceil(v.max / 20) * 20)
            : undefined,
        splitNumber: 5,
        axisLabel: { color: c.axis, formatter: units },
        splitLine: { lineStyle: { color: c.grid, type: "dashed" } },
      },
      series: servers.map((name: string, i: number) => ({
        name,
        type: "line",
        showSymbol: rows.length < 36,
        symbol: "circle",
        symbolSize: 5,
        lineStyle: { width: 2 },
        itemStyle: { color: colors[i] },
        areaStyle: {
          color: new ec.graphic.LinearGradient(0, 0, 0, 1, [
            { offset: 0, color: colors[i] + "35" },
            { offset: 1, color: colors[i] + "00" },
          ]),
        },
        data: rows
          .filter((r: any) => r[1] === name)
          .map((r: any) => [r[0] * 1000, r[m + 2]]),
      })),
    });
    const obs = new ResizeObserver(() => chart.resize());
    obs.observe(ref.current!);
    return () => {
      obs.disconnect();
      chart.dispose();
    };
  }, [rows, m, h, servers.join(","), lang, theme]);
  return (
    <div
      ref={ref}
      style={{ height: 225 }}
      role="img"
      aria-label={t.chart + t.metrics[m]}
    />
  );
}
function App() {
  const [d, set] = useState<any>(),
    [error, fail] = useState(false),
    [page, go] = useState(0),
    [range, period] = useState(0),
    [metric, choose] = useState(0),
    [tick, refresh] = useState(0),
    [focus, detail] = useState(-1),
    [busy, loading] = useState(true),
    [lang, speak] = useState(firstLang),
    [theme, paint] = useState(firstTheme);
  const h = hours[range],
    t = text[lang],
    metrics = t.metrics,
    when = (s: number, date = false) => time(s, date, t.locale);
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dataset.theme = theme;
  }, [lang, theme]);
  useEffect(() => {
    let stop = false;
    async function get() {
      loading(true);
      try {
        const r = await fetch(source(h).api, {
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw Error();
        const a = await r.json();
        if (!a.nodes) throw Error();
        if (!stop) {
          set(demo ? shift(a) : a);
          fail(false);
        }
      } catch {
        if (!stop) fail(true);
      } finally {
        if (!stop) loading(false);
      }
    }
    get();
    const id = setInterval(get, 30000);
    return () => {
      stop = true;
      clearInterval(id);
    };
  }, [h, tick]);
  useEffect(() => {
    const f = (e: KeyboardEvent) => {
      if (e.key == "Escape") detail(-1);
    };
    window.addEventListener("keydown", f);
    return () => window.removeEventListener("keydown", f);
  }, []);
  const stale = error || !d || d.now - d.ts > 80;
  const ok = (s: string) => !stale && !!d.nodes[s]?.host;
  const servers = Object.keys(d?.nodes ?? {});
  const count = servers.filter(ok).length;
  const serviceList = (i: number) => {
    const n = servers[i],
      v = d.nodes[n];
    return (
      <section key={n}>
        <h3>
          <span className="dot" style={{ background: colors[i] }} />
          {n}
          <small>
            {Object.keys(v.services || {}).length} {t.checks}
          </small>
        </h3>
        {!ok(n) ? (
          <p>{t.noStatus}</p>
        ) : (
          Object.entries(v.services).map(([k, a]) => (
            <div className="row" key={k}>
              {names[k] || k}
              <span className={a == "active" ? "green" : "orange"}>
                {a == "active" ? t.active : String(a)}
              </span>
            </div>
          ))
        )}
      </section>
    );
  };
  const events = (rows: any[]) =>
    rows.map(([ts, n, k, state], i) => (
      <div key={i} className="event">
        <b className={state == "recovered" ? "green" : "orange"}>
          {state == "recovered"
            ? t.states.recovered
            : state == "warning"
              ? t.states.warning
              : t.states.critical}
        </b>
        <span>
          {n} · {t.issues[k] || names[k] || k}
        </span>
        <small>{when(ts, true)} WIB</small>
      </div>
    ));
  return (
    <>
      <header>
        <div className="wrap top">
          <strong>
            <Orbit size={27} />
            Orbit
          </strong>
          <nav>
            {t.pages.map((label, i) => (
              <button
                key={i}
                onClick={() => go(i)}
                aria-current={page === i ? "page" : undefined}
                className={page === i ? "on" : ""}
              >
                {[<Activity />, <Layers />, <Bell />][i]}
                {label}
                {i === 2 && d?.flags.length > 0
                  ? " (" + d.flags.length + ")"
                  : ""}
              </button>
            ))}
          </nav>
          <div className="prefs">
            {demo ? (
              <a href="https://github.com/shozv/orbit-monitor">GitHub</a>
            ) : (
              <span className="private">
                <ShieldCheck /> Tailscale
              </span>
            )}
            <button
              aria-label={t.switchLang}
              title={t.switchLang}
              onClick={() => {
                const next = lang === "id" ? "en" : "id";
                speak(next);
                keep("orbit-lang", next);
              }}
            >
              {t.otherLang}
            </button>
            <button
              aria-label={theme === "dark" ? t.light : t.dark}
              title={theme === "dark" ? t.light : t.dark}
              onClick={() => {
                const next = theme === "dark" ? "light" : "dark";
                paint(next);
                keep("orbit-theme", next);
              }}
            >
              {theme === "dark" ? <Sun /> : <Moon />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {demo && <p className="demo">{t.demo}</p>}
        <div className="heading">
          <div>
            <div className="eyebrow">{t.eyebrow}</div>
            <h1>{t.titles[page]}</h1>
          </div>
          <div className="actions">
            <small>{d ? when(d.ts) + " WIB" : t.connecting}</small>
            <button
              disabled={busy}
              title={t.refresh}
              aria-label={t.refresh}
              onClick={() => refresh(tick + 1)}
            >
              <RefreshCw className={busy ? "spin" : ""} />
            </button>
            <a href={source(h).csv} download="orbit.csv">
              <Download />
              CSV
            </a>
          </div>
        </div>
        {stale && (
          <p className="orange">{error ? t.offline : d ? t.late : t.loading}</p>
        )}
        {d && (
          <>
            {!!d.flags.length && (
              <section>
                {events(d.flags.map(([n, k, t, l]: any) => [t, n, k, l]))}
              </section>
            )}
            {page === 0 && (
              <>
                <div className="pair">
                  {servers.map((n, i) => {
                    const v = d.nodes[n];
                    return (
                      <section key={n} style={{ "--accent": colors[i] } as any}>
                        <div className="identity">
                          <div className="icon">
                            <Server size={23} />
                          </div>
                          <div>
                            <h2>{n}</h2>
                            <code>{v.host || t.noData}</code>
                          </div>
                          <span className={ok(n) ? "green" : "orange"}>
                            <i className="dot" />
                            {ok(n) ? t.online : stale ? t.stale : t.unreachable}
                          </span>
                        </div>
                        {v.host && (
                          <>
                            <div className="gauges">
                              {["cpu", "ram", "disk"].map((k, j) => (
                                <button
                                  key={k}
                                  onClick={() => choose(j)}
                                  title={t.showChart + metrics[j]}
                                >
                                  <small>{metrics[j]}</small>
                                  <div className="num">
                                    {v[k]}
                                    <em>%</em>
                                  </div>
                                  <div className="track">
                                    <div
                                      style={{
                                        width: v[k] + "%",
                                        background:
                                          v[k] > 85 ? "#f6b967" : colors[i],
                                      }}
                                    />
                                  </div>
                                </button>
                              ))}
                            </div>
                            <div className="foot">
                              <span>
                                <Clock3 />
                                {age(v.uptime, lang)}
                              </span>
                              <span>
                                <ArrowDown />
                                {speed(v.rx)}
                              </span>
                              <span>
                                <ArrowUp />
                                {speed(v.tx)}
                              </span>
                              <button onClick={() => detail(i)}>
                                {t.detail}
                                <ChevronRight />
                              </button>
                            </div>
                          </>
                        )}
                      </section>
                    );
                  })}
                </div>
                <section className="chart">
                  <div className="bar">
                    <h2>{t.performance}</h2>
                    <select
                      aria-label={t.metric}
                      value={metric}
                      onChange={(e) => choose(+e.target.value)}
                    >
                      {metrics.map((v, i) => (
                        <option value={i} key={i}>
                          {v}
                        </option>
                      ))}
                    </select>
                    <div className="tabs">
                      {t.ranges.map((v, i) => (
                        <button
                          key={i}
                          aria-pressed={range === i}
                          className={range === i ? "chosen" : ""}
                          onClick={() => period(i)}
                        >
                          {v}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="legend">
                    {servers.map((n, i) =>
                      metric === 5 && !i ? null : (
                        <span key={n}>
                          <i
                            className="dot"
                            style={{ background: colors[i] }}
                          />
                          {n}
                        </span>
                      ),
                    )}
                    <small>
                      {metric === 5
                        ? t.latency
                        : d.history.length
                          ? t.since + when(d.history[0][0], true) + " WIB"
                          : t.waiting}
                    </small>
                  </div>
                  {d.history.length > 0 && (
                    <Plot
                      servers={servers}
                      rows={d.history}
                      m={metric}
                      h={h}
                      lang={lang}
                      theme={theme}
                    />
                  )}
                </section>
              </>
            )}
            {page !== 2 ? (
              <>
                <div className="bar">
                  <h2>{page ? t.perServer : t.services}</h2>
                  <small>{t.connected(count, servers.length)}</small>
                </div>
                <div className="pair">
                  {servers.map((_, i) => serviceList(i))}
                </div>
              </>
            ) : (
              <section>
                {d.events.length ? (
                  events(d.events)
                ) : (
                  <p>
                    <CheckCircle2 /> {t.noIncidents}
                  </p>
                )}
              </section>
            )}
            {focus >= 0 && d.nodes[servers[focus]]?.host && (
              <div className="veil" onClick={() => detail(-1)}>
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-label={t.serverDetail}
                  onClick={(e) => e.stopPropagation()}
                >
                  <h3>
                    {servers[focus]}
                    <button
                      autoFocus
                      aria-label={t.close}
                      onClick={() => detail(-1)}
                    >
                      <X />
                    </button>
                  </h3>
                  {[d.nodes[servers[focus]]].map((v) => (
                    <div key={v.host}>
                      {Object.entries({
                        Hostname: v.host,
                        CPU: v.cores + " vCPU",
                        [t.facts[0]]: gb(v.available) + " / " + gb(v.mem),
                        [t.facts[1]]: gb(v.free) + " / " + gb(v.total),
                        [t.facts[2]]: gb(v.swap) + " / " + gb(v.swapTotal),
                        Uptime: age(v.uptime, lang),
                        [t.facts[3]]: when(v.ts) + " WIB",
                      }).map(([k, x]) => (
                        <div className="row" key={k}>
                          {k}
                          <b>{x}</b>
                        </div>
                      ))}
                    </div>
                  ))}
                </section>
              </div>
            )}
          </>
        )}
        <footer>{t.footer}</footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
