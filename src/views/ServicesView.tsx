import { useEffect, useState } from "react";
import { Play, RotateCw, ShieldAlert, Square } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import type { ServiceEntry } from "@/lib/types";
import { Button, Dialog, LiquidSurface, SegmentedControl, Select } from "@/components/LiquidGlass";

export function ServicesView() {
  const [services, setServices] = useState<ServiceEntry[]>([]);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState("all");
  const [pendingAction, setPendingAction] = useState<{ svc: ServiceEntry; action: "start" | "stop" | "restart" } | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = async () => {
    if (!isTauriRuntime()) return;
    try {
      setServices(await backend.listServices());
    } catch (e) {
      setMsg(String(e));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const filtered = services.filter((s) => {
    if (filter === "running" && s.status !== "Running") return false;
    if (filter === "stopped" && s.status !== "Stopped") return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return s.name.toLowerCase().includes(q) || s.display_name.toLowerCase().includes(q);
  });

  const executeAction = async () => {
    if (!pendingAction) return;
    try {
      const res = await backend.controlService(pendingAction.svc.name, pendingAction.action);
      setMsg(res);
      setPendingAction(null);
      load();
    } catch (e) {
      setMsg(String(e));
      setPendingAction(null);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            Windows Services
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Service Control Manager ({services.length} registered services)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search service name..."
            className="h-8 w-52 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px]"
          />
          <SegmentedControl
            size="sm"
            value={filter}
            onValueChange={setFilter}
            items={[
              { value: "all", label: "All" },
              { value: "running", label: "Running" },
              { value: "stopped", label: "Stopped" },
            ]}
          />
        </div>
      </div>

      {msg && (
        <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--elevated)] px-3 py-1.5 text-[12px]">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="text-[var(--text-secondary)]">
            Dismiss
          </button>
        </div>
      )}

      <LiquidSurface className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-[12px] text-[var(--text-secondary)]">
            {isTauriRuntime()
              ? "No services match your filter."
              : "Windows Service Control Manager requires the native desktop app."}
          </div>
        ) : (
          <div className="max-h-[calc(100vh-220px)] overflow-y-auto">
            <table className="w-full text-left text-[12px]">
              <thead className="sticky top-0 bg-[var(--elevated)]">
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                  <th className="px-3.5 py-2 font-normal">Service</th>
                  <th className="px-3.5 py-2 font-normal">Status</th>
                  <th className="px-3.5 py-2 font-normal">PID</th>
                  <th className="px-3.5 py-2 font-normal">Startup</th>
                  <th className="px-3.5 py-2 font-normal">Account</th>
                  <th className="px-3.5 py-2 text-right font-normal">Controls</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.slice(0, 250).map((s) => (
                  <tr key={s.name} className="hover:bg-white/[0.02]">
                    <td className="px-3.5 py-2">
                      <div className="flex items-center gap-1.5 font-medium text-[var(--text-primary)]">
                        {s.display_name}
                        {s.is_protected && (
                          <span title="Protected Core Service">
                            <ShieldAlert className="h-3.5 w-3.5 text-[#FF9F0A]" />
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[var(--text-secondary)]">
                        {s.name} {s.dependencies.length > 0 ? `· Deps: ${s.dependencies.slice(0, 3).join(", ")}` : ""}
                      </div>
                    </td>
                    <td className="px-3.5 py-2">
                      <span className={s.status === "Running" ? "text-[#30D158]" : "text-[var(--text-secondary)]"}>
                        {s.status}
                      </span>
                    </td>
                    <td className="tabular-nums px-3.5 py-2 text-[var(--text-secondary)]">
                      {s.pid ?? "—"}
                    </td>
                    <td className="px-3.5 py-2">
                      <Select
                        size="sm"
                        value={s.startup_type}
                        disabled={s.is_protected || !["Automatic", "Manual", "Disabled"].includes(s.startup_type)}
                        onValueChange={async (val) => {
                          try {
                            await backend.setServiceStartup(s.name, val);
                            load();
                          } catch (e) {
                            setMsg(String(e));
                          }
                        }}
                        items={[
                          { value: "Automatic", label: "Automatic" },
                          { value: "Manual", label: "Manual" },
                          { value: "Disabled", label: "Disabled" },
                        ]}
                      />
                    </td>
                    <td className="px-3.5 py-2 text-[11px] text-[var(--text-secondary)]">
                      {s.service_account ?? "—"}
                    </td>
                    <td className="px-3.5 py-2 text-right">
                      <div className="inline-flex items-center gap-1">
                        {s.status !== "Running" && (
                          <Button
                            size="sm"
                            aria-label={`Start ${s.name}`}
                            icon={<Play className="h-3 w-3" />}
                            onClick={() => setPendingAction({ svc: s, action: "start" })}
                          />
                        )}
                        {s.status === "Running" && !s.is_protected && (
                          <>
                            <Button
                              size="sm"
                              aria-label={`Restart ${s.name}`}
                              icon={<RotateCw className="h-3 w-3" />}
                              onClick={() => setPendingAction({ svc: s, action: "restart" })}
                            />
                            <Button
                              size="sm"
                              destructive
                              aria-label={`Stop ${s.name}`}
                              icon={<Square className="h-3 w-3" />}
                              onClick={() => setPendingAction({ svc: s, action: "stop" })}
                            />
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LiquidSurface>

      <Dialog
        open={pendingAction !== null}
        onOpenChange={(o) => {
          if (!o) setPendingAction(null);
        }}
        title={`${pendingAction?.action.toUpperCase()} Service?`}
        description={
          pendingAction
            ? `${pendingAction.svc.display_name} (${pendingAction.svc.name})`
            : ""
        }
        actions={
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setPendingAction(null)}>
              Cancel
            </Button>
            <Button
              size="sm"
              destructive={pendingAction?.action === "stop"}
              variant={pendingAction?.action === "stop" ? "glass" : "filled"}
              onClick={executeAction}
            >
              Confirm
            </Button>
          </div>
        }
      />
    </div>
  );
}
