import { useEffect, useState } from "react";
import { motion } from "motion/react";
import { ArrowLeft, Activity, Wifi } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import { formatBytes, formatNetRate } from "@/lib/format";
import { SPRING_PANEL } from "@/lib/motion";
import type { NetAdapterDetail, PingDiagnosticResult, TcpConnectionRow, TracerouteHop, UdpEndpointRow } from "@/lib/types";
import { useMonitorStore } from "@/store/useMonitorStore";
import { Button, LiquidSurface, SegmentedControl } from "@/components/LiquidGlass";
import { LiveChart } from "@/components/LiveChart";

export function NetworkView() {
  const tick = useMonitorStore((s) => s.latestTick);
  const series = useMonitorStore((s) => s.series);
  const settings = useMonitorStore((s) => s.settings);
  const setRoute = useMonitorStore((s) => s.setRoute);
  const upsertActivity = useMonitorStore((s) => s.upsertActivity);
  const removeActivity = useMonitorStore((s) => s.removeActivity);

  const [adapters, setAdapters] = useState<NetAdapterDetail[]>([]);
  const [tcpRows, setTcpRows] = useState<TcpConnectionRow[]>([]);
  const [udpRows, setUdpRows] = useState<UdpEndpointRow[]>([]);
  const [tab, setTab] = useState("adapters");
  const [diagTarget, setDiagTarget] = useState("1.1.1.1");
  const [pingResult, setPingResult] = useState<PingDiagnosticResult | null>(null);
  const [traceHops, setTraceHops] = useState<TracerouteHop[]>([]);
  const [runningDiag, setRunningDiag] = useState(false);

  useEffect(() => {
    if (!isTauriRuntime()) return;
    backend.listNetworkAdapters().then(setAdapters).catch(() => {});
    backend
      .listNetworkConnections()
      .then(([t, u]) => {
        setTcpRows(t);
        setUdpRows(u);
      })
      .catch(() => {});
  }, []);

  const handlePing = async () => {
    if (!isTauriRuntime()) return;
    setRunningDiag(true);
    upsertActivity({
      id: "net-diag",
      kind: "network",
      title: `Pinging ${diagTarget}`,
      detail: "Measuring ICMP latency, packet loss, and jitter",
      status: "processing",
      progress: null,
    });
    try {
      const res = await backend.runPing(diagTarget, 5);
      setPingResult(res);
    } finally {
      setRunningDiag(false);
      removeActivity("net-diag");
    }
  };

  const handleTraceroute = async () => {
    if (!isTauriRuntime()) return;
    setRunningDiag(true);
    upsertActivity({
      id: "net-diag",
      kind: "network",
      title: `Traceroute ${diagTarget}`,
      detail: "Probing IPv4 hops with incrementing TTL",
      status: "processing",
      progress: null,
    });
    try {
      const hops = await backend.runTraceroute(diagTarget, 18);
      setTraceHops(hops);
    } catch {
      setTraceHops([]);
    } finally {
      setRunningDiag(false);
      removeActivity("net-diag");
    }
  };

  return (
    <div className="space-y-4">
      <motion.div layoutId="panel-network" transition={SPRING_PANEL}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => setRoute("overview")}
              className="vitals-press flex h-7 w-7 items-center justify-center rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
                Network & Diagnostics
              </h1>
              <p className="text-[12px] text-[var(--text-secondary)]">
                Adapters, Wi-Fi signal, active TCP/UDP sockets, and on-demand ICMP/DNS probes
              </p>
            </div>
          </div>

          <SegmentedControl
            size="sm"
            value={tab}
            onValueChange={setTab}
            items={[
              { value: "adapters", label: "Adapters" },
              { value: "tcp", label: `TCP (${tcpRows.length})` },
              { value: "udp", label: `UDP (${udpRows.length})` },
              { value: "diagnostics", label: "Diagnostics" },
            ]}
          />
        </div>
      </motion.div>

      <LiquidSurface refract className="p-4">
        <LiveChart
          chartKey="net-io"
          title="Aggregate Network Throughput"
          unit="Mbps"
          timestamps={series.timestamps}
          series={[
            { label: "Download", color: "#64D2FF", data: series.netRx, fillAlpha: 0.14 },
            { label: "Upload", color: "#30D158", data: series.netTx, fillAlpha: 0.1 },
          ]}
          height={180}
        />
      </LiquidSurface>

      {tab === "adapters" && (
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {adapters.length > 0 ? (
            adapters.map((a) => {
              const live = tick?.networks_io.find((n) => n.name === a.name);
              return (
                <LiquidSurface key={a.name + a.mac_address} tint="network" className="p-4 text-[12px]">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-semibold text-[var(--text-primary)]">
                      <Wifi className="h-4 w-4 text-[#64D2FF]" />
                      {a.name}
                    </span>
                    <span className={a.status === "Up" ? "text-[#30D158]" : "text-[var(--text-secondary)]"}>
                      {a.status} · {a.adapter_type}
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-[var(--text-secondary)]">{a.description}</div>
                  <div className="tabular-nums mt-2.5 grid grid-cols-2 gap-1.5 border-t border-[var(--border-subtle)] pt-2 text-[11px]">
                    <div>Link: {a.link_speed_mbps ? `${a.link_speed_mbps} Mbps` : "—"}</div>
                    <div>MAC: {a.mac_address}</div>
                    <div>IPv4: {a.ipv4_addresses.join(", ") || "—"}</div>
                    <div>Gateway: {a.gateways.join(", ") || "—"}</div>
                    <div>DNS: {a.dns_servers.join(", ") || "—"}</div>
                    {a.wifi_ssid && (
                      <div>
                        SSID: {a.wifi_ssid} ({a.wifi_signal_pct ?? "—"}%)
                      </div>
                    )}
                    {live && (
                      <>
                        <div>Download: {formatNetRate(live.rx_bps)} ({formatBytes(live.rx_total_bytes, settings.storage_unit)})</div>
                        <div>Upload: {formatNetRate(live.tx_bps)} ({formatBytes(live.tx_total_bytes, settings.storage_unit)})</div>
                      </>
                    )}
                  </div>
                </LiquidSurface>
              );
            })
          ) : (
            <LiquidSurface className="p-4 text-[12px] text-[var(--text-secondary)]">
              Detailed adapter MAC/Gateway/DNS enumeration requires the native Windows Tauri app.
            </LiquidSurface>
          )}
        </div>
      )}

      {tab === "tcp" && (
        <LiquidSurface className="p-4">
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                  <th className="py-1.5 font-normal">Process</th>
                  <th className="py-1.5 font-normal">PID</th>
                  <th className="py-1.5 font-normal">Local Endpoint</th>
                  <th className="py-1.5 font-normal">Remote Endpoint</th>
                  <th className="py-1.5 font-normal">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {tcpRows.slice(0, 200).map((r, i) => (
                  <tr key={i}>
                    <td className="py-1.5 font-medium text-[var(--text-primary)]">{r.process_name}</td>
                    <td className="py-1.5 text-[var(--text-secondary)]">{r.pid}</td>
                    <td className="py-1.5">{r.local_addr}:{r.local_port}</td>
                    <td className="py-1.5">{r.remote_addr}:{r.remote_port}</td>
                    <td className="py-1.5 text-[#64D2FF]">{r.state}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LiquidSurface>
      )}

      {tab === "udp" && (
        <LiquidSurface className="p-4">
          <div className="max-h-96 overflow-y-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                  <th className="py-1.5 font-normal">Process</th>
                  <th className="py-1.5 font-normal">PID</th>
                  <th className="py-1.5 font-normal">Local Address</th>
                  <th className="py-1.5 font-normal">Port</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)] tabular-nums">
                {udpRows.slice(0, 200).map((r, i) => (
                  <tr key={i}>
                    <td className="py-1.5 font-medium text-[var(--text-primary)]">{r.process_name}</td>
                    <td className="py-1.5 text-[var(--text-secondary)]">{r.pid}</td>
                    <td className="py-1.5">{r.local_addr}</td>
                    <td className="py-1.5">{r.local_port}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LiquidSurface>
      )}

      {tab === "diagnostics" && (
        <LiquidSurface className="space-y-3 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Activity className="h-4 w-4 text-[#64D2FF]" />
            <input
              value={diagTarget}
              onChange={(e) => setDiagTarget(e.target.value)}
              placeholder="1.1.1.1 or dns.google"
              className="h-8 w-64 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px]"
            />
            <Button size="sm" variant="filled" onClick={handlePing} disabled={runningDiag || !isTauriRuntime()}>
              Ping & Jitter (5×)
            </Button>
            <Button size="sm" onClick={handleTraceroute} disabled={runningDiag || !isTauriRuntime()}>
              Traceroute
            </Button>
          </div>
          <p className="text-[11px] text-[var(--text-secondary)]">
            External network probes run strictly on demand when requested. Measured ICMP round-trip times are never estimated.
          </p>

          {pingResult && (
            <div className="rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] p-3 text-[12px]">
              {pingResult.error ? (
                <div className="text-[#FF453A]">{pingResult.error}</div>
              ) : (
                <div className="tabular-nums grid grid-cols-2 gap-2 sm:grid-cols-6">
                  <div>Resolved: {pingResult.resolved_ip}</div>
                  <div>DNS: {pingResult.dns_lookup_ms?.toFixed(1) ?? "—"} ms</div>
                  <div>Loss: {pingResult.packet_loss_pct.toFixed(0)}%</div>
                  <div>Min / Avg: {pingResult.min_ms?.toFixed(1) ?? "—"} / {pingResult.avg_ms?.toFixed(1) ?? "—"} ms</div>
                  <div>Max: {pingResult.max_ms?.toFixed(1) ?? "—"} ms</div>
                  <div>Jitter: {pingResult.jitter_ms?.toFixed(2) ?? "—"} ms</div>
                </div>
              )}
            </div>
          )}

          {traceHops.length > 0 && (
            <div className="divide-y divide-[var(--border-subtle)] text-[12px] tabular-nums">
              {traceHops.map((h) => (
                <div key={h.hop} className="flex items-center justify-between py-1">
                  <span>Hop {h.hop} · {h.ip ?? "* * *"}</span>
                  <span className="text-[var(--text-secondary)]">
                    {h.rtt_ms !== null ? `${h.rtt_ms.toFixed(1)} ms` : "Timeout"} · {h.status}
                  </span>
                </div>
              ))}
            </div>
          )}
        </LiquidSurface>
      )}
    </div>
  );
}
