use crate::models::{
    AlertEvent, AlertRule, AppSettings, BenchmarkResult, HistoricalSample, RecordingSession,
};
use sqlx::{sqlite::SqliteConnectOptions, sqlite::SqlitePoolOptions, Row, SqlitePool};
use std::path::PathBuf;
use std::str::FromStr;

pub struct Database {
    pool: SqlitePool,
}

impl Database {
    pub async fn init() -> Result<Self, String> {
        let base_dir = dirs::data_local_dir()
            .unwrap_or_else(|| PathBuf::from("."))
            .join("Vitals");
        std::fs::create_dir_all(&base_dir)
            .map_err(|e| format!("Failed to create local data dir: {e}"))?;
        let db_path = base_dir.join("vitals.db");
        let url = format!("sqlite:{}?mode=rwc", db_path.to_string_lossy());
        let opts = SqliteConnectOptions::from_str(&url)
            .map_err(|e| format!("Invalid sqlite url: {e}"))?
            .create_if_missing(true)
            .journal_mode(sqlx::sqlite::SqliteJournalMode::Wal)
            .synchronous(sqlx::sqlite::SqliteSynchronous::Normal);

        let pool = SqlitePoolOptions::new()
            .max_connections(4)
            .connect_with(opts)
            .await
            .map_err(|e| format!("Failed to open sqlite db: {e}"))?;

        let db = Self { pool };
        db.migrate().await?;
        db.seed_default_alerts().await?;
        Ok(db)
    }

    async fn migrate(&self) -> Result<(), String> {
        sqlx::query(
            r#"
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS recording_sessions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                started_at_ms INTEGER NOT NULL,
                ended_at_ms INTEGER,
                interval_ms INTEGER NOT NULL,
                resources_json TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS telemetry_samples (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL,
                cpu_pct REAL NOT NULL,
                gpu_pct REAL,
                ram_pct REAL NOT NULL,
                disk_read_bps REAL NOT NULL,
                disk_write_bps REAL NOT NULL,
                net_rx_bps REAL NOT NULL,
                net_tx_bps REAL NOT NULL,
                cpu_temp_c REAL,
                gpu_temp_c REAL
            );
            CREATE INDEX IF NOT EXISTS idx_samples_session_ts ON telemetry_samples(session_id, timestamp_ms);
            CREATE TABLE IF NOT EXISTS benchmarks (
                id TEXT PRIMARY KEY,
                suite TEXT NOT NULL,
                created_at_ms INTEGER NOT NULL,
                duration_ms INTEGER NOT NULL,
                score_value REAL NOT NULL,
                score_unit TEXT NOT NULL,
                secondary_value REAL,
                secondary_unit TEXT,
                peak_temp_c REAL,
                avg_cpu_pct REAL NOT NULL,
                method_description TEXT NOT NULL,
                cancelled INTEGER NOT NULL,
                aborted_for_thermal INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS alert_rules (
                id TEXT PRIMARY KEY,
                metric TEXT NOT NULL,
                label TEXT NOT NULL,
                threshold REAL NOT NULL,
                unit TEXT NOT NULL,
                min_duration_secs INTEGER NOT NULL,
                cooldown_secs INTEGER NOT NULL,
                severity TEXT NOT NULL,
                enabled INTEGER NOT NULL,
                desktop_notify INTEGER NOT NULL
            );
            CREATE TABLE IF NOT EXISTS alert_events (
                id TEXT PRIMARY KEY,
                rule_id TEXT NOT NULL,
                metric TEXT NOT NULL,
                message TEXT NOT NULL,
                value REAL NOT NULL,
                threshold REAL NOT NULL,
                severity TEXT NOT NULL,
                timestamp_ms INTEGER NOT NULL
            );
            "#,
        )
        .execute(&self.pool)
        .await
        .map_err(|e| format!("DB migration failed: {e}"))?;
        Ok(())
    }

    async fn seed_default_alerts(&self) -> Result<(), String> {
        let count: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM alert_rules")
            .fetch_one(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        if count > 0 {
            return Ok(());
        }
        let defaults = vec![
            AlertRule {
                id: "cpu_high".into(),
                metric: "cpu_pct".into(),
                label: "High CPU Utilization".into(),
                threshold: 92.0,
                unit: "%".into(),
                min_duration_secs: 10,
                cooldown_secs: 60,
                severity: "warning".into(),
                enabled: true,
                desktop_notify: true,
            },
            AlertRule {
                id: "cpu_temp".into(),
                metric: "cpu_temp_c".into(),
                label: "CPU Package Temperature".into(),
                threshold: 90.0,
                unit: "°C".into(),
                min_duration_secs: 5,
                cooldown_secs: 60,
                severity: "critical".into(),
                enabled: true,
                desktop_notify: true,
            },
            AlertRule {
                id: "gpu_temp".into(),
                metric: "gpu_temp_c".into(),
                label: "GPU Core Temperature".into(),
                threshold: 83.0,
                unit: "°C".into(),
                min_duration_secs: 5,
                cooldown_secs: 60,
                severity: "critical".into(),
                enabled: true,
                desktop_notify: true,
            },
            AlertRule {
                id: "ram_high".into(),
                metric: "ram_pct".into(),
                label: "High Memory Pressure".into(),
                threshold: 90.0,
                unit: "%".into(),
                min_duration_secs: 10,
                cooldown_secs: 120,
                severity: "warning".into(),
                enabled: true,
                desktop_notify: true,
            },
            AlertRule {
                id: "disk_low".into(),
                metric: "disk_free_pct".into(),
                label: "Low System Volume Free Space".into(),
                threshold: 10.0,
                unit: "%".into(),
                min_duration_secs: 5,
                cooldown_secs: 600,
                severity: "warning".into(),
                enabled: true,
                desktop_notify: true,
            },
        ];
        for r in defaults {
            self.upsert_alert_rule(&r).await?;
        }
        Ok(())
    }

    pub async fn load_settings(&self) -> AppSettings {
        let row = sqlx::query("SELECT value FROM settings WHERE key = 'app_settings'")
            .fetch_optional(&self.pool)
            .await
            .ok()
            .flatten();
        if let Some(r) = row {
            if let Ok(val) = r.try_get::<String, _>("value") {
                if let Ok(parsed) = serde_json::from_str::<AppSettings>(&val) {
                    return parsed;
                }
            }
        }
        AppSettings::default()
    }

    pub async fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let json = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        sqlx::query("INSERT OR REPLACE INTO settings (key, value) VALUES ('app_settings', ?1)")
            .bind(json)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn load_window_geometry(&self) -> Option<(i32, i32, u32, u32, bool)> {
        let row = sqlx::query("SELECT value FROM settings WHERE key = 'window_geometry'")
            .fetch_optional(&self.pool)
            .await
            .ok()
            .flatten()?;
        let val: String = row.try_get("value").ok()?;
        serde_json::from_str(&val).ok()
    }

    pub async fn save_window_geometry(
        &self,
        x: i32,
        y: i32,
        w: u32,
        h: u32,
        maximized: bool,
    ) -> Result<(), String> {
        let json = serde_json::to_string(&(x, y, w, h, maximized)).map_err(|e| e.to_string())?;
        sqlx::query("INSERT OR REPLACE INTO settings (key, value) VALUES ('window_geometry', ?1)")
            .bind(json)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn create_session(&self, session: &RecordingSession) -> Result<(), String> {
        let res_json = serde_json::to_string(&session.resources).map_err(|e| e.to_string())?;
        sqlx::query(
            "INSERT INTO recording_sessions (id, name, started_at_ms, ended_at_ms, interval_ms, resources_json) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        )
        .bind(&session.id)
        .bind(&session.name)
        .bind(session.started_at_ms)
        .bind(session.ended_at_ms)
        .bind(session.interval_ms as i64)
        .bind(res_json)
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn finish_session(&self, session_id: &str, ended_at_ms: i64) -> Result<(), String> {
        sqlx::query("UPDATE recording_sessions SET ended_at_ms = ?1 WHERE id = ?2")
            .bind(ended_at_ms)
            .bind(session_id)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn insert_samples_batch(
        &self,
        items: &[(String, HistoricalSample)],
    ) -> Result<(), String> {
        if items.is_empty() {
            return Ok(());
        }
        let mut tx = self.pool.begin().await.map_err(|e| e.to_string())?;
        for (session_id, s) in items {
            sqlx::query(
                r#"INSERT INTO telemetry_samples
                   (session_id, timestamp_ms, cpu_pct, gpu_pct, ram_pct, disk_read_bps, disk_write_bps, net_rx_bps, net_tx_bps, cpu_temp_c, gpu_temp_c)
                   VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11)"#,
            )
            .bind(session_id)
            .bind(s.timestamp_ms)
            .bind(s.cpu_pct)
            .bind(s.gpu_pct)
            .bind(s.ram_pct)
            .bind(s.disk_read_bps)
            .bind(s.disk_write_bps)
            .bind(s.net_rx_bps)
            .bind(s.net_tx_bps)
            .bind(s.cpu_temp_c)
            .bind(s.gpu_temp_c)
            .execute(&mut *tx)
            .await
            .map_err(|e| e.to_string())?;
        }
        tx.commit().await.map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn list_sessions(&self) -> Result<Vec<RecordingSession>, String> {
        let rows = sqlx::query(
            r#"SELECT r.id, r.name, r.started_at_ms, r.ended_at_ms, r.interval_ms, r.resources_json,
                      (SELECT COUNT(*) FROM telemetry_samples s WHERE s.session_id = r.id) as cnt
               FROM recording_sessions r
               ORDER BY r.started_at_ms DESC LIMIT 100"#,
        )
        .fetch_all(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            let res_str: String = r.try_get("resources_json").unwrap_or_default();
            let resources: Vec<String> = serde_json::from_str(&res_str).unwrap_or_default();
            out.push(RecordingSession {
                id: r.try_get("id").unwrap_or_default(),
                name: r.try_get("name").unwrap_or_default(),
                started_at_ms: r.try_get("started_at_ms").unwrap_or(0),
                ended_at_ms: r.try_get("ended_at_ms").ok(),
                interval_ms: r.try_get::<i64, _>("interval_ms").unwrap_or(1000) as u64,
                sample_count: r.try_get("cnt").unwrap_or(0),
                resources,
            });
        }
        Ok(out)
    }

    pub async fn get_session_samples(
        &self,
        session_id: &str,
    ) -> Result<Vec<HistoricalSample>, String> {
        let rows = sqlx::query(
            r#"SELECT timestamp_ms, cpu_pct, gpu_pct, ram_pct, disk_read_bps, disk_write_bps,
                      net_rx_bps, net_tx_bps, cpu_temp_c, gpu_temp_c
               FROM telemetry_samples WHERE session_id = ?1 ORDER BY timestamp_ms ASC LIMIT 20000"#,
        )
        .bind(session_id)
        .fetch_all(&self.pool)
        .await
        .map_err(|e| e.to_string())?;

        Ok(rows
            .into_iter()
            .map(|r| HistoricalSample {
                timestamp_ms: r.try_get("timestamp_ms").unwrap_or(0),
                cpu_pct: r.try_get("cpu_pct").unwrap_or(0.0),
                gpu_pct: r.try_get("gpu_pct").ok(),
                ram_pct: r.try_get("ram_pct").unwrap_or(0.0),
                disk_read_bps: r.try_get("disk_read_bps").unwrap_or(0.0),
                disk_write_bps: r.try_get("disk_write_bps").unwrap_or(0.0),
                net_rx_bps: r.try_get("net_rx_bps").unwrap_or(0.0),
                net_tx_bps: r.try_get("net_tx_bps").unwrap_or(0.0),
                cpu_temp_c: r.try_get("cpu_temp_c").ok(),
                gpu_temp_c: r.try_get("gpu_temp_c").ok(),
            })
            .collect())
    }

    pub async fn delete_session(&self, session_id: &str) -> Result<(), String> {
        sqlx::query("DELETE FROM telemetry_samples WHERE session_id = ?1")
            .bind(session_id)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query("DELETE FROM recording_sessions WHERE id = ?1")
            .bind(session_id)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn prune_retention(&self, retention_days: u32) -> Result<u64, String> {
        let cutoff_ms = chrono::Utc::now().timestamp_millis()
            - (retention_days as i64) * 24 * 60 * 60 * 1000;
        let res = sqlx::query("DELETE FROM telemetry_samples WHERE timestamp_ms < ?1")
            .bind(cutoff_ms)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query("DELETE FROM recording_sessions WHERE ended_at_ms IS NOT NULL AND ended_at_ms < ?1")
            .bind(cutoff_ms)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        sqlx::query("DELETE FROM alert_events WHERE timestamp_ms < ?1")
            .bind(cutoff_ms)
            .execute(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(res.rows_affected())
    }

    pub async fn save_benchmark(&self, b: &BenchmarkResult) -> Result<(), String> {
        sqlx::query(
            r#"INSERT INTO benchmarks (id, suite, created_at_ms, duration_ms, score_value, score_unit, secondary_value, secondary_unit, peak_temp_c, avg_cpu_pct, method_description, cancelled, aborted_for_thermal)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)"#,
        )
        .bind(&b.id)
        .bind(&b.suite)
        .bind(b.created_at_ms)
        .bind(b.duration_ms as i64)
        .bind(b.score_value)
        .bind(&b.score_unit)
        .bind(b.secondary_value)
        .bind(&b.secondary_unit)
        .bind(b.peak_temp_c)
        .bind(b.avg_cpu_pct)
        .bind(&b.method_description)
        .bind(b.cancelled as i32)
        .bind(b.aborted_for_thermal as i32)
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn list_benchmarks(&self) -> Result<Vec<BenchmarkResult>, String> {
        let rows = sqlx::query("SELECT * FROM benchmarks ORDER BY created_at_ms DESC LIMIT 50")
            .fetch_all(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(rows
            .into_iter()
            .map(|r| BenchmarkResult {
                id: r.try_get("id").unwrap_or_default(),
                suite: r.try_get("suite").unwrap_or_default(),
                created_at_ms: r.try_get("created_at_ms").unwrap_or(0),
                duration_ms: r.try_get::<i64, _>("duration_ms").unwrap_or(0) as u64,
                score_value: r.try_get("score_value").unwrap_or(0.0),
                score_unit: r.try_get("score_unit").unwrap_or_default(),
                secondary_value: r.try_get("secondary_value").ok(),
                secondary_unit: r.try_get("secondary_unit").ok(),
                peak_temp_c: r.try_get("peak_temp_c").ok(),
                avg_cpu_pct: r.try_get("avg_cpu_pct").unwrap_or(0.0),
                method_description: r.try_get("method_description").unwrap_or_default(),
                cancelled: r.try_get::<i32, _>("cancelled").unwrap_or(0) != 0,
                aborted_for_thermal: r.try_get::<i32, _>("aborted_for_thermal").unwrap_or(0) != 0,
            })
            .collect())
    }

    pub async fn list_alert_rules(&self) -> Result<Vec<AlertRule>, String> {
        let rows = sqlx::query("SELECT * FROM alert_rules ORDER BY label ASC")
            .fetch_all(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(rows
            .into_iter()
            .map(|r| AlertRule {
                id: r.try_get("id").unwrap_or_default(),
                metric: r.try_get("metric").unwrap_or_default(),
                label: r.try_get("label").unwrap_or_default(),
                threshold: r.try_get("threshold").unwrap_or(0.0),
                unit: r.try_get("unit").unwrap_or_default(),
                min_duration_secs: r.try_get::<i64, _>("min_duration_secs").unwrap_or(5) as u64,
                cooldown_secs: r.try_get::<i64, _>("cooldown_secs").unwrap_or(60) as u64,
                severity: r.try_get("severity").unwrap_or_else(|_| "warning".into()),
                enabled: r.try_get::<i32, _>("enabled").unwrap_or(1) != 0,
                desktop_notify: r.try_get::<i32, _>("desktop_notify").unwrap_or(1) != 0,
            })
            .collect())
    }

    pub async fn upsert_alert_rule(&self, r: &AlertRule) -> Result<(), String> {
        sqlx::query(
            r#"INSERT OR REPLACE INTO alert_rules
               (id, metric, label, threshold, unit, min_duration_secs, cooldown_secs, severity, enabled, desktop_notify)
               VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)"#,
        )
        .bind(&r.id)
        .bind(&r.metric)
        .bind(&r.label)
        .bind(r.threshold)
        .bind(&r.unit)
        .bind(r.min_duration_secs as i64)
        .bind(r.cooldown_secs as i64)
        .bind(&r.severity)
        .bind(r.enabled as i32)
        .bind(r.desktop_notify as i32)
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn insert_alert_event(&self, ev: &AlertEvent) -> Result<(), String> {
        sqlx::query(
            "INSERT INTO alert_events (id, rule_id, metric, message, value, threshold, severity, timestamp_ms) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )
        .bind(&ev.id)
        .bind(&ev.rule_id)
        .bind(&ev.metric)
        .bind(&ev.message)
        .bind(ev.value)
        .bind(ev.threshold)
        .bind(&ev.severity)
        .bind(ev.timestamp_ms)
        .execute(&self.pool)
        .await
        .map_err(|e| e.to_string())?;
        Ok(())
    }

    pub async fn list_alert_events(&self) -> Result<Vec<AlertEvent>, String> {
        let rows = sqlx::query("SELECT * FROM alert_events ORDER BY timestamp_ms DESC LIMIT 200")
            .fetch_all(&self.pool)
            .await
            .map_err(|e| e.to_string())?;
        Ok(rows
            .into_iter()
            .map(|r| AlertEvent {
                id: r.try_get("id").unwrap_or_default(),
                rule_id: r.try_get("rule_id").unwrap_or_default(),
                metric: r.try_get("metric").unwrap_or_default(),
                message: r.try_get("message").unwrap_or_default(),
                value: r.try_get("value").unwrap_or(0.0),
                threshold: r.try_get("threshold").unwrap_or(0.0),
                severity: r.try_get("severity").unwrap_or_default(),
                timestamp_ms: r.try_get("timestamp_ms").unwrap_or(0),
            })
            .collect())
    }
}
