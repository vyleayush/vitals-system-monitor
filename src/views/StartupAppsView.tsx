import { useEffect, useState } from "react";
import { Shield } from "lucide-react";
import { backend, isTauriRuntime } from "@/lib/backend";
import type { StartupEntry } from "@/lib/types";
import { LiquidSurface, Switch } from "@/components/LiquidGlass";

export function StartupAppsView() {
  const [entries, setEntries] = useState<StartupEntry[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = async () => {
    if (!isTauriRuntime()) return;
    try {
      setEntries(await backend.listStartupApps());
    } catch (e) {
      setError(String(e));
    }
  };

  useEffect(() => {
    load();
  }, []);

  const handleToggle = async (entry: StartupEntry, next: boolean) => {
    if (!entry.registry_hive || !entry.registry_key || !entry.value_name) return;
    setError(null);
    try {
      await backend.toggleStartupApp(entry.registry_hive, entry.registry_key, entry.value_name, next);
      setEntries((prev) => prev.map((e) => (e.id === entry.id ? { ...e, enabled: next } : e)));
    } catch (e) {
      setError(String(e));
    }
  };

  const filtered = entries.filter(
    (e) =>
      e.name.toLowerCase().includes(search.toLowerCase()) ||
      e.location.toLowerCase().includes(search.toLowerCase()),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[20px] font-semibold tracking-tight text-[var(--text-primary)]">
            Startup Applications
          </h1>
          <p className="text-[12px] text-[var(--text-secondary)]">
            Reversible Windows StartupApproved configuration preserving original Run entries
          </p>
        </div>

        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search startup entries..."
          className="h-8 w-56 rounded-lg border border-[var(--border-subtle)] bg-[var(--surface)] px-2.5 text-[12px]"
        />
      </div>

      {error && (
        <div className="rounded-lg border border-[#FF453A]/30 bg-[#FF453A]/10 px-3 py-2 text-[12px] text-[#FF453A]">
          {error}
        </div>
      )}

      <LiquidSurface className="overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-6 text-center text-[12px] text-[var(--text-secondary)]">
            {isTauriRuntime()
              ? "No startup applications matched your filter."
              : "Windows Registry Startup inspection requires the native desktop app."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-[12px]">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[11px] text-[var(--text-secondary)]">
                  <th className="px-4 py-2 font-normal">Application</th>
                  <th className="px-4 py-2 font-normal">Location</th>
                  <th className="px-4 py-2 font-normal">Signature</th>
                  <th className="px-4 py-2 font-normal">Executable</th>
                  <th className="px-4 py-2 text-right font-normal">Enabled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {filtered.map((e) => (
                  <tr key={e.id} className="hover:bg-white/[0.02]">
                    <td className="px-4 py-2.5 font-medium text-[var(--text-primary)]">
                      <span className="inline-flex items-center gap-1.5">
                        {e.name}
                        {e.is_critical_os && (
                          <span title="Protected Windows Component">
                            <Shield className="h-3.5 w-3.5 text-[#FF9F0A]" />
                          </span>
                        )}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-[var(--text-secondary)]">{e.location}</td>
                    <td className="px-4 py-2.5">
                      <span
                        className={
                          e.signature_status.startsWith("Signed")
                            ? "text-[#30D158]"
                            : "text-[var(--text-secondary)]"
                        }
                      >
                        {e.signature_status}
                      </span>
                    </td>
                    <td className="max-w-xs truncate px-4 py-2.5 font-mono text-[11px] text-[var(--text-secondary)]">
                      {e.exe_path}
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <Switch
                        aria-label={`Toggle ${e.name}`}
                        checked={e.enabled}
                        disabled={e.is_critical_os || !e.registry_hive}
                        onCheckedChange={(v) => handleToggle(e, v)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LiquidSurface>
    </div>
  );
}
