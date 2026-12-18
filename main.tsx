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
  ranges = ["1 jam", "24 jam", "7 hari", "30 hari", "90 hari"],
  hours = [1, 24, 168, 720, 2160];
const metrics = ["CPU", "RAM", "Disk", "Unduh", "Unggah", "Latensi"];
const time = (t: number, date = false) =>
  new Date(t * 1000).toLocaleString("id-ID", {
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
const age = (t: number) =>
  Math.floor(t / 86400) +
  " hari " +
  Math.floor((t / 3600) % 24) +
  "j " +
  Math.floor((t / 60) % 60) +
  "m";
const names: any = {
  nginx: "Nginx",
  mariadb: "MariaDB",
  ssh: "SSH",
  tailscaled: "Tailscale",
  "php8.3-fpm": "PHP-FPM",
};
function Plot({ rows, m, h, servers }: any) {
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
        backgroundColor: "#20262c",
        borderColor: "#39444b",
        textStyle: { color: "#fff" },
        valueFormatter: (v: any) => (v == null ? "—" : units(v)),
      },
      xAxis: {
        type: "time",
        min: start * 1000,
        max: (end + 5) * 1000,
        splitNumber: 5,
        axisLine: { show: false },
        axisLabel: {
          color: "#9daab1",
          hideOverlap: true,
          formatter: (v: number) => time(v / 1000, end - start >= 86400),
        },
      },
      yAxis: {
        type: "value",
        min: 0,
        max:
          m < 3
            ? (v: any) =>
                Math.min(100, Math.max(10, Math.ceil(v.max / 10) * 10))
            : undefined,
        splitNumber: 4,
        axisLabel: { color: "#9daab1", formatter: units },
        splitLine: { lineStyle: { color: "#2b3239", type: "dashed" } },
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
  }, [rows, m, h, servers.join(",")]);
  return (
    <div
      ref={ref}
      style={{ height: 225 }}
      role="img"
      aria-label={"Grafik " + metrics[m]}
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
    [busy, loading] = useState(true);
  const h = hours[range];
  useEffect(() => {
    let stop = false;
    async function get() {
      loading(true);
      try {
        const r = await fetch("/api?h=" + h, {
          signal: AbortSignal.timeout(8000),
        });
        if (!r.ok) throw Error();
        const a = await r.json();
        if (!a.nodes) throw Error();
        if (!stop) {
          set(a);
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
          <small>{Object.keys(v.services || {}).length} pemeriksaan</small>
        </h3>
        {!ok(n) ? (
          <p>Status tidak tersedia</p>
        ) : (
          Object.entries(v.services).map(([k, a]) => (
            <div className="row" key={k}>
              {names[k] || k}
              <span className={a == "active" ? "green" : "orange"}>
                {a == "active" ? "Aktif" : String(a)}
              </span>
            </div>
          ))
        )}
      </section>
    );
  };
  const events = (rows: any[]) =>
    rows.map(([t, n, k, state], i) => (
      <div key={i} className="event">
        <b className={state == "recovered" ? "green" : "orange"}>
          {state == "recovered"
            ? "Pulih"
            : state == "warning"
              ? "Peringatan"
              : "Kritis"}
        </b>
        <span>
          {n} · {names[k] || k}
        </span>
        <small>{time(t, true)} WIB</small>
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
            {["Ringkasan", "Layanan", "Insiden"].map((label, i) => (
              <button
                key={i}
                onClick={() => go(i)}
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
          <span className="private">
            <ShieldCheck /> Tailscale
          </span>
        </div>
      </header>
      <main className="wrap">
        <div className="heading">
          <div>
            <div className="eyebrow">INFRASTRUKTUR / VPS</div>
            <h1>
              {["Ringkasan server", "Status layanan", "Riwayat insiden"][page]}
            </h1>
          </div>
          <div className="actions">
            <small>{d ? time(d.ts) + " WIB" : "Menghubungkan…"}</small>
            <button
              disabled={busy}
              title="Segarkan"
              onClick={() => refresh(tick + 1)}
            >
              <RefreshCw className={busy ? "spin" : ""} />
            </button>
            <a href={"/export.csv?h=" + h} download="orbit.csv">
              <Download />
              CSV
            </a>
          </div>
        </div>
        {stale && (
          <p className="orange">
            {error
              ? "Dashboard tidak terhubung. Periksa Tailscale lalu segarkan."
              : d
                ? "Sampel terlambat. Menampilkan data terakhir."
                : "Mengambil metrik…"}
          </p>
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
                            <code>{v.host || "Belum ada data"}</code>
                          </div>
                          <span className={ok(n) ? "green" : "orange"}>
                            <i className="dot" />
                            {ok(n)
                              ? "Online"
                              : stale
                                ? "Data lama"
                                : "Tidak terjangkau"}
                          </span>
                        </div>
                        {v.host && (
                          <>
                            <div className="gauges">
                              {["cpu", "ram", "disk"].map((k, j) => (
                                <button
                                  key={k}
                                  onClick={() => choose(j)}
                                  title={"Lihat grafik " + metrics[j]}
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
                                {age(v.uptime)}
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
                                Detail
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
                    <h2>Performa</h2>
                    <select
                      aria-label="Metrik"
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
                      {ranges.map((v, i) => (
                        <button
                          key={i}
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
                        ? "HTTP antar-VPS"
                        : d.history.length
                          ? "Sejak " + time(d.history[0][0], true) + " WIB"
                          : "Menunggu sampel"}
                    </small>
                  </div>
                  {d.history.length > 0 && (
                    <Plot servers={servers} rows={d.history} m={metric} h={h} />
                  )}
                </section>
              </>
            )}
            {page !== 2 ? (
              <>
                <div className="bar">
                  <h2>{page ? "Pemeriksaan per server" : "Layanan"}</h2>
                  <small>
                    {count} dari {servers.length} server terhubung
                  </small>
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
                    <CheckCircle2 /> Belum ada insiden.
                  </p>
                )}
              </section>
            )}
            {focus >= 0 && d.nodes[servers[focus]]?.host && (
              <div className="veil" onClick={() => detail(-1)}>
                <section
                  role="dialog"
                  aria-modal="true"
                  aria-label="Detail server"
                  onClick={(e) => e.stopPropagation()}
                >
                  <h3>
                    {servers[focus]}
                    <button
                      autoFocus
                      aria-label="Tutup"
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
                        "RAM tersedia": gb(v.available) + " / " + gb(v.mem),
                        "Disk tersedia": gb(v.free) + " / " + gb(v.total),
                        "Swap terpakai": gb(v.swap) + " / " + gb(v.swapTotal),
                        Uptime: age(v.uptime),
                        Sampel: time(v.ts) + " WIB",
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
        <footer>Orbit Monitor · Interval 30 detik · Retensi 90 hari</footer>
      </main>
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
