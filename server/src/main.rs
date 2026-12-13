//! Mizu server — serves the React PWA and sends Web Push water reminders.
//!
//! Env vars (all optional):
//!   PORT              default 8080
//!   STATIC_DIR        default ../web/dist  (the built React app)
//!   DATA_DIR          default ./data       (subscriptions + VAPID keys)
//!   VAPID_SUBJECT     default mailto:admin@example.com  (set to your email or site URL)
//!   VAPID_PRIVATE_KEY / VAPID_PUBLIC_KEY  base64url keys; generated into DATA_DIR on first run if unset
//!   TICK_SECONDS      scheduler interval, default 60

use std::{
    collections::HashMap,
    path::{Path, PathBuf},
    sync::Arc,
    time::Duration,
};

use anyhow::Context;
use axum::{
    extract::State,
    http::{header, HeaderValue, StatusCode},
    response::IntoResponse,
    routing::{get, post},
    Json, Router,
};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use chrono::{TimeZone, Timelike, Utc};
use serde::{Deserialize, Serialize};
use tokio::sync::Mutex;
use tower_http::{
    compression::CompressionLayer,
    services::{ServeDir, ServeFile},
    set_header::SetResponseHeaderLayer,
};
use tracing::{info, warn};
use web_push::{
    ContentEncoding, HyperWebPushClient, SubscriptionInfo, Urgency, VapidSignatureBuilder, WebPushClient,
    WebPushError, WebPushMessageBuilder,
};

const MAX_SUBS: usize = 20_000;

// ---------- data model ----------

#[derive(Clone, Serialize, Deserialize)]
struct Keys {
    p256dh: String,
    auth: String,
}

#[derive(Clone, Serialize, Deserialize)]
struct PushSub {
    endpoint: String,
    keys: Keys,
}

#[derive(Clone, Serialize, Deserialize)]
struct ReminderSettings {
    tz: String,
    start: String,
    end: String,
    interval: u32,
    /// Which creature the user raises ("mizu", "axo", "puff", "whale"). Older clients omit it.
    #[serde(default)]
    pet: String,
    /// The pet's display name. Empty means the creature's default name.
    #[serde(default)]
    pet_name: String,
}

const PET_NAME_MAX: usize = 14;

/// Known creatures: (id, default name, kind, emoji). Unknown ids fall back to the first.
const PETS: &[(&str, &str, &str, &str)] = &[
    ("mizu", "Mizu", "sea-dragon", "🐉"),
    ("axo", "Momo", "axolotl", "🩷"),
    ("puff", "Fugu", "pufferfish", "🐡"),
    ("whale", "Kumo", "baby whale", "🐳"),
];

fn pet_info(id: &str) -> (&'static str, &'static str, &'static str, &'static str) {
    *PETS.iter().find(|p| p.0 == id).unwrap_or(&PETS[0])
}

/// Trim, drop control characters, collapse whitespace and cap the length (in characters).
fn clean_pet_name(raw: &str) -> String {
    let no_ctrl: String = raw.chars().filter(|c| !c.is_control()).collect();
    no_ctrl.split_whitespace().collect::<Vec<_>>().join(" ").chars().take(PET_NAME_MAX).collect()
}

/// The pet's name and emoji for notification text.
fn pet_voice(s: &ReminderSettings) -> (String, &'static str) {
    let (_, default_name, _, emoji) = pet_info(&s.pet);
    let name = clean_pet_name(&s.pet_name);
    (if name.is_empty() { default_name.to_string() } else { name }, emoji)
}

#[derive(Clone, Serialize, Deserialize, Default)]
struct Progress {
    date: String,
    total: u32,
    goal: u32,
    /// When > 0 the user counts in sips of this many ml; reminders say sips instead of ml.
    #[serde(default)]
    gulp_ml: u32,
}

#[derive(Clone, Serialize, Deserialize)]
struct Client {
    subscription: PushSub,
    settings: ReminderSettings,
    #[serde(default)]
    progress: Progress,
    #[serde(default)]
    last_sent: i64,
}

#[derive(Default, Serialize, Deserialize)]
struct Db {
    clients: HashMap<String, Client>,
}

struct AppState {
    db: Mutex<Db>,
    db_path: PathBuf,
    vapid_private: String,
    vapid_public: String,
    subject: String,
    push: HyperWebPushClient,
}

type Shared = Arc<AppState>;

// ---------- persistence ----------

async fn load_db(path: &Path) -> Db {
    match tokio::fs::read(path).await {
        Ok(bytes) => serde_json::from_slice(&bytes).unwrap_or_else(|e| {
            warn!("could not parse {}: {e}; starting fresh", path.display());
            Db::default()
        }),
        Err(_) => Db::default(),
    }
}

async fn save_db(state: &AppState, db: &Db) {
    let tmp = state.db_path.with_extension("json.tmp");
    match serde_json::to_vec_pretty(db) {
        Ok(bytes) => {
            if let Err(e) = tokio::fs::write(&tmp, bytes).await {
                warn!("save failed: {e}");
                return;
            }
            if let Err(e) = tokio::fs::rename(&tmp, &state.db_path).await {
                warn!("save rename failed: {e}");
            }
        }
        Err(e) => warn!("serialize failed: {e}"),
    }
}

#[derive(Serialize, Deserialize)]
struct VapidFile {
    private_key: String,
    public_key: String,
}

async fn load_or_create_vapid(data_dir: &Path) -> anyhow::Result<(String, String)> {
    if let (Ok(pk), Ok(pubk)) = (std::env::var("VAPID_PRIVATE_KEY"), std::env::var("VAPID_PUBLIC_KEY")) {
        return Ok((pk, pubk));
    }
    let path = data_dir.join("vapid.json");
    if let Ok(bytes) = tokio::fs::read(&path).await {
        let v: VapidFile = serde_json::from_slice(&bytes).context("vapid.json is corrupt")?;
        return Ok((v.private_key, v.public_key));
    }
    let secret = p256::SecretKey::random(&mut rand_core::OsRng);
    let private_key = URL_SAFE_NO_PAD.encode(secret.to_bytes());
    let public_key = URL_SAFE_NO_PAD.encode(secret.public_key().to_sec1_bytes());
    let v = VapidFile { private_key, public_key };
    tokio::fs::write(&path, serde_json::to_vec_pretty(&v)?).await?;
    info!("generated new VAPID keys at {}", path.display());
    Ok((v.private_key, v.public_key))
}

// ---------- push ----------

#[derive(Serialize)]
struct Payload<'a> {
    title: &'a str,
    body: String,
    tag: &'a str,
    url: &'a str,
}

enum SendOutcome {
    Sent,
    Gone,
    Failed,
}

async fn send_push(state: &AppState, sub: &PushSub, title: &str, body: String) -> SendOutcome {
    let info = SubscriptionInfo::new(sub.endpoint.as_str(), sub.keys.p256dh.as_str(), sub.keys.auth.as_str());
    let payload = match serde_json::to_vec(&Payload { title, body, tag: "mizu-reminder", url: "/" }) {
        Ok(p) => p,
        Err(_) => return SendOutcome::Failed,
    };

    let sig = (|| {
        let mut b = VapidSignatureBuilder::from_base64(&state.vapid_private, &info)?;
        b.add_claim("sub", state.subject.as_str());
        b.build()
    })();
    let sig = match sig {
        Ok(s) => s,
        Err(e) => {
            warn!("vapid signing failed: {e}");
            return SendOutcome::Failed;
        }
    };

    let mut mb = WebPushMessageBuilder::new(&info);
    mb.set_payload(ContentEncoding::Aes128Gcm, &payload);
    mb.set_vapid_signature(sig);
    mb.set_ttl(60 * 60);
    mb.set_urgency(Urgency::Normal);
    let msg = match mb.build() {
        Ok(m) => m,
        Err(e) => {
            warn!("build message failed: {e}");
            return SendOutcome::Failed;
        }
    };

    match tokio::time::timeout(Duration::from_secs(15), state.push.send(msg)).await {
        Ok(Ok(())) => SendOutcome::Sent,
        Ok(Err(WebPushError::EndpointNotFound(_) | WebPushError::EndpointNotValid(_))) => SendOutcome::Gone,
        Ok(Err(e)) => {
            warn!("push failed: {e}");
            SendOutcome::Failed
        }
        Err(_) => {
            warn!("push timed out");
            SendOutcome::Failed
        }
    }
}

fn parse_hm(s: &str) -> Option<u32> {
    let (h, m) = s.split_once(':')?;
    let h: u32 = h.trim().parse().ok()?;
    let m: u32 = m.trim().parse().ok()?;
    (h < 24 && m < 60).then_some(h * 60 + m)
}

/// `{name}` / `{emoji}` are the user's pet; `{left}` / `{pct}` their progress.
const MESSAGES: &[(&str, &str)] = &[
    ("{name} is thirsty 💧", "A few sips would make my fins happy. {left} to go!"),
    ("Splash break! 🌊", "Grab a glass — we still need {left} today."),
    ("Psst… it's me, {name} {emoji}", "My water orb is looking low. Top me up?"),
    ("Hydration check ✨", "You're at {pct}% of your goal. Let's float higher!"),
    ("Glug glug time 🥤", "{left} left until I start glowing."),
];

fn reminder_text(c: &Client, today: &str, seed: i64) -> (String, String) {
    let total = if c.progress.date == today { c.progress.total } else { 0 };
    let goal = c.progress.goal.max(1);
    let left = goal.saturating_sub(total);
    let pct = (total as f64 / goal as f64 * 100.0).round() as u32;
    let (title, body) = MESSAGES[(seed.unsigned_abs() as usize) % MESSAGES.len()];
    let (name, emoji) = pet_voice(&c.settings);
    // Fill the pet first, so a name that happens to contain "{left}" is never expanded.
    let fill = |t: &str| {
        let t = t.replace("{left}", &fmt_left(left, c.progress.gulp_ml)).replace("{pct}", &pct.to_string());
        t.replace("{emoji}", emoji).replace("{name}", &name)
    };
    (fill(title), fill(body))
}

/// "450 ml", or "15 sips" when the user measures in sips (rounded up so it never says 0 too early).
fn fmt_left(left_ml: u32, gulp_ml: u32) -> String {
    if gulp_ml == 0 {
        return format!("{left_ml} ml");
    }
    let g = left_ml.div_ceil(gulp_ml);
    format!("{g} sip{}", if g == 1 { "" } else { "s" })
}

/// Who is due for a reminder right now?
fn due(c: &Client, now: chrono::DateTime<Utc>) -> Option<String> {
    let tz: chrono_tz::Tz = c.settings.tz.parse().unwrap_or(chrono_tz::UTC);
    let local = tz.from_utc_datetime(&now.naive_utc());
    let minute = local.hour() * 60 + local.minute();
    let (start, end) = (parse_hm(&c.settings.start)?, parse_hm(&c.settings.end)?);
    let in_window = if start <= end { minute >= start && minute < end } else { minute >= start || minute < end };
    if !in_window {
        return None;
    }
    let interval = (c.settings.interval.clamp(15, 24 * 60) as i64) * 60;
    if now.timestamp() - c.last_sent < interval {
        return None;
    }
    let today = local.format("%Y-%m-%d").to_string();
    let total = if c.progress.date == today { c.progress.total } else { 0 };
    if c.progress.goal > 0 && total >= c.progress.goal {
        return None; // goal reached — leave them alone
    }
    Some(today)
}

/// When `due()` will next say yes: the first whole minute from now, looking up to two days ahead.
/// Stepping through the same check the scheduler uses keeps this exact (window, interval, goal, time zone).
/// The scheduler wakes every TICK_SECONDS, so the push itself can land up to one tick later.
fn next_due(c: &Client, now: chrono::DateTime<Utc>) -> Option<i64> {
    let start = now.timestamp() - now.timestamp().rem_euclid(60);
    (0..=2 * 24 * 60)
        .map(|m| start + m * 60)
        .find(|&t| t >= now.timestamp() - 60 && Utc.timestamp_opt(t, 0).single().is_some_and(|at| due(c, at).is_some()))
}

async fn scheduler(state: Shared, tick: u64) {
    let mut iv = tokio::time::interval(Duration::from_secs(tick));
    loop {
        iv.tick().await;
        let now = Utc::now();
        let batch: Vec<(String, Client, String)> = {
            let db = state.db.lock().await;
            db.clients
                .iter()
                .filter_map(|(id, c)| due(c, now).map(|today| (id.clone(), c.clone(), today)))
                .collect()
        };
        if batch.is_empty() {
            continue;
        }
        let mut sent = Vec::new();
        let mut gone = Vec::new();
        for (id, c, today) in batch {
            let (title, body) = reminder_text(&c, &today, now.timestamp() / 60 + id.len() as i64);
            match send_push(&state, &c.subscription, &title, body).await {
                SendOutcome::Sent => sent.push(id),
                SendOutcome::Gone => gone.push(id),
                SendOutcome::Failed => sent.push(id), // back off anyway; retry next interval
            }
        }
        let mut db = state.db.lock().await;
        for id in &sent {
            if let Some(c) = db.clients.get_mut(id) {
                c.last_sent = now.timestamp();
            }
        }
        for id in &gone {
            db.clients.remove(id);
        }
        info!("reminders: {} sent, {} expired removed", sent.len(), gone.len());
        save_db(&state, &db).await;
    }
}

// ---------- HTTP API ----------

#[derive(Deserialize)]
struct SubscribeReq {
    id: String,
    subscription: PushSub,
    settings: ReminderSettings,
    #[serde(default)]
    progress: Progress,
}

#[derive(Deserialize)]
struct IdReq {
    id: String,
}

#[derive(Serialize)]
struct NextResp {
    /// Unix seconds of the next reminder, or null when none is coming (e.g. not subscribed).
    next: Option<i64>,
}

#[derive(Deserialize)]
struct ProgressReq {
    id: String,
    progress: Progress,
}

#[derive(Deserialize)]
struct SettingsReq {
    id: String,
    settings: ReminderSettings,
    progress: Option<Progress>,
}

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn valid_settings(s: &ReminderSettings) -> bool {
    parse_hm(&s.start).is_some()
        && parse_hm(&s.end).is_some()
        && s.tz.len() < 64
        && s.tz.parse::<chrono_tz::Tz>().is_ok()
        && s.pet.len() <= 16
        && s.pet_name.len() <= 256
}

/// Store only what notifications need: a known pet id and a cleaned name.
fn normalize_settings(mut s: ReminderSettings) -> ReminderSettings {
    s.pet = pet_info(&s.pet).0.to_string();
    s.pet_name = clean_pet_name(&s.pet_name);
    s
}

async fn vapid_key(State(s): State<Shared>) -> impl IntoResponse {
    ([(header::CONTENT_TYPE, "text/plain")], s.vapid_public.clone())
}

async fn subscribe(State(s): State<Shared>, Json(r): Json<SubscribeReq>) -> StatusCode {
    // Real push services are always https. MIZU_DEV_ALLOW_HTTP=1 lets local tests use a mock endpoint.
    let dev_http = std::env::var("MIZU_DEV_ALLOW_HTTP").is_ok() && r.subscription.endpoint.starts_with("http://127.0.0.1");
    if !valid_id(&r.id)
        || !(r.subscription.endpoint.starts_with("https://") || dev_http)
        || !valid_settings(&r.settings)
    {
        return StatusCode::BAD_REQUEST;
    }
    let mut db = s.db.lock().await;
    if !db.clients.contains_key(&r.id) && db.clients.len() >= MAX_SUBS {
        return StatusCode::SERVICE_UNAVAILABLE;
    }
    db.clients.insert(
        r.id,
        Client {
            subscription: r.subscription,
            settings: normalize_settings(r.settings),
            progress: r.progress,
            // Don't ping immediately after subscribing; first reminder comes one interval later.
            last_sent: Utc::now().timestamp(),
        },
    );
    save_db(&s, &db).await;
    StatusCode::NO_CONTENT
}

async fn unsubscribe(State(s): State<Shared>, Json(r): Json<IdReq>) -> StatusCode {
    let mut db = s.db.lock().await;
    if db.clients.remove(&r.id).is_some() {
        save_db(&s, &db).await;
    }
    StatusCode::NO_CONTENT
}

async fn next(State(s): State<Shared>, Json(r): Json<IdReq>) -> Result<Json<NextResp>, StatusCode> {
    let db = s.db.lock().await;
    let c = db.clients.get(&r.id).ok_or(StatusCode::NOT_FOUND)?;
    Ok(Json(NextResp { next: next_due(c, Utc::now()) }))
}

async fn progress(State(s): State<Shared>, Json(r): Json<ProgressReq>) -> StatusCode {
    let mut db = s.db.lock().await;
    match db.clients.get_mut(&r.id) {
        Some(c) => {
            c.progress = r.progress;
            save_db(&s, &db).await;
            StatusCode::NO_CONTENT
        }
        None => StatusCode::NOT_FOUND,
    }
}

async fn settings(State(s): State<Shared>, Json(r): Json<SettingsReq>) -> StatusCode {
    if !valid_settings(&r.settings) {
        return StatusCode::BAD_REQUEST;
    }
    let mut db = s.db.lock().await;
    match db.clients.get_mut(&r.id) {
        Some(c) => {
            c.settings = normalize_settings(r.settings);
            if let Some(p) = r.progress {
                c.progress = p;
            }
            save_db(&s, &db).await;
            StatusCode::NO_CONTENT
        }
        None => StatusCode::NOT_FOUND,
    }
}

async fn test_push(State(s): State<Shared>, Json(r): Json<IdReq>) -> StatusCode {
    let (sub, name) = {
        let db = s.db.lock().await;
        match db.clients.get(&r.id) {
            Some(c) => (c.subscription.clone(), pet_voice(&c.settings).0),
            None => return StatusCode::NOT_FOUND,
        }
    };
    let title = format!("{name} says hi 👋");
    match send_push(&s, &sub, &title, "Notifications are working! I'll nudge you when it's sip time.".into()).await {
        SendOutcome::Sent => StatusCode::NO_CONTENT,
        SendOutcome::Gone => {
            s.db.lock().await.clients.remove(&r.id);
            StatusCode::GONE
        }
        SendOutcome::Failed => StatusCode::BAD_GATEWAY,
    }
}

async fn health() -> &'static str {
    "ok"
}

// ---------- main ----------

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt()
        .with_env_filter(std::env::var("RUST_LOG").unwrap_or_else(|_| "info".into()))
        .init();

    let port: u16 = std::env::var("PORT").ok().and_then(|p| p.parse().ok()).unwrap_or(8080);
    let static_dir = PathBuf::from(std::env::var("STATIC_DIR").unwrap_or_else(|_| "../web/dist".into()));
    let data_dir = PathBuf::from(std::env::var("DATA_DIR").unwrap_or_else(|_| "./data".into()));
    let subject = std::env::var("VAPID_SUBJECT").unwrap_or_else(|_| "mailto:admin@example.com".into());
    let tick: u64 = std::env::var("TICK_SECONDS").ok().and_then(|t| t.parse().ok()).unwrap_or(60);

    tokio::fs::create_dir_all(&data_dir).await?;
    let (vapid_private, vapid_public) = load_or_create_vapid(&data_dir).await?;
    let db_path = data_dir.join("subscriptions.json");
    let db = load_db(&db_path).await;
    info!("loaded {} subscriptions", db.clients.len());

    let state: Shared = Arc::new(AppState {
        db: Mutex::new(db),
        db_path,
        vapid_private,
        vapid_public,
        subject,
        push: HyperWebPushClient::new(),
    });

    tokio::spawn(scheduler(state.clone(), tick.max(5)));

    let api = Router::new()
        .route("/health", get(health))
        .route("/vapid-public-key", get(vapid_key))
        .route("/subscribe", post(subscribe))
        .route("/unsubscribe", post(unsubscribe))
        .route("/progress", post(progress))
        .route("/next", post(next))
        .route("/settings", post(settings))
        .route("/test", post(test_push))
        .with_state(state);

    // Static PWA: SPA fallback to index.html; never cache html/sw/manifest so updates roll out.
    let spa = ServeDir::new(&static_dir).fallback(ServeFile::new(static_dir.join("index.html")));
    let app = Router::new()
        .nest("/api", api)
        .fallback_service(spa)
        .layer(axum::middleware::from_fn(cache_headers))
        .layer(CompressionLayer::new())
        .layer(SetResponseHeaderLayer::if_not_present(
            header::X_CONTENT_TYPE_OPTIONS,
            HeaderValue::from_static("nosniff"),
        ));

    let addr = std::net::SocketAddr::from(([0, 0, 0, 0], port));
    info!("Mizu listening on http://{addr} (static: {})", static_dir.display());
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, app).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

async fn cache_headers(req: axum::extract::Request, next: axum::middleware::Next) -> axum::response::Response {
    let path = req.uri().path().to_owned();
    let mut res = next.run(req).await;
    let h = res.headers_mut();
    if path.starts_with("/assets/") {
        h.insert(header::CACHE_CONTROL, HeaderValue::from_static("public, max-age=31536000, immutable"));
    } else if path.starts_with("/api/") || path == "/sw.js" || path == "/version.json" || path.ends_with(".webmanifest") || !path.contains('.') || path.ends_with(".html") {
        h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-cache"));
    }
    if path.ends_with(".webmanifest") {
        h.insert(header::CONTENT_TYPE, HeaderValue::from_static("application/manifest+json"));
    }
    res
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
    info!("shutting down");
}

#[cfg(test)]
mod tests {
    use super::*;

    fn client(pet: &str, pet_name: &str) -> Client {
        Client {
            subscription: PushSub { endpoint: String::new(), keys: Keys { p256dh: String::new(), auth: String::new() } },
            settings: ReminderSettings {
                tz: "UTC".into(),
                start: "08:00".into(),
                end: "22:00".into(),
                interval: 60,
                pet: pet.into(),
                pet_name: pet_name.into(),
            },
            progress: Progress { date: "2026-12-10".into(), total: 500, goal: 2000, gulp_ml: 0 },
            last_sent: 0,
        }
    }

    #[test]
    fn old_clients_without_pet_still_parse_and_use_mizu() {
        let s: ReminderSettings = serde_json::from_str(r#"{"tz":"UTC","start":"08:00","end":"22:00","interval":60}"#).unwrap();
        assert_eq!(pet_voice(&s), ("Mizu".to_string(), "🐉"));
    }

    #[test]
    fn uses_custom_name_or_creature_default() {
        assert_eq!(pet_voice(&client("puff", "  Bubbles  ").settings).0, "Bubbles");
        assert_eq!(pet_voice(&client("whale", "").settings), ("Kumo".to_string(), "🐳"));
        assert_eq!(pet_voice(&client("kraken", "").settings).0, "Mizu");
    }

    #[test]
    fn no_message_hardcodes_mizu_and_tokens_in_the_name_stay_literal() {
        let c = client("axo", "{left}");
        for seed in 0..MESSAGES.len() as i64 {
            let (title, body) = reminder_text(&c, "2026-12-10", seed);
            assert!(!title.contains("Mizu") && !body.contains("Mizu"), "{title} / {body}");
            assert!(!title.contains("{name}") && !title.contains("{emoji}"));
        }
        let (title, _) = reminder_text(&c, "2026-12-10", 0);
        assert_eq!(title, "{left} is thirsty 💧");
    }

    #[test]
    fn next_reminder_follows_interval_window_and_goal() {
        let at = |s: &str| chrono::DateTime::parse_from_rfc3339(s).unwrap().with_timezone(&Utc);
        let mut c = client("mizu", "");
        // Sent at 10:00, hourly: next at 11:00.
        c.last_sent = at("2026-12-10T10:00:00Z").timestamp();
        assert_eq!(next_due(&c, at("2026-12-10T10:20:00Z")), Some(at("2026-12-10T11:00:00Z").timestamp()));
        // After the 22:00 window end: tomorrow at 08:00.
        assert_eq!(next_due(&c, at("2026-12-10T22:30:00Z")), Some(at("2026-12-11T08:00:00Z").timestamp()));
        // Goal reached today: nothing more today, tomorrow at 08:00.
        c.progress.total = 2000;
        assert_eq!(next_due(&c, at("2026-12-10T10:20:00Z")), Some(at("2026-12-11T08:00:00Z").timestamp()));
    }

    #[test]
    fn names_are_cleaned_and_capped() {
        assert_eq!(clean_pet_name("a\u{7}b\n  c"), "ab c");
        assert_eq!(clean_pet_name("Supercalifragilistic").chars().count(), PET_NAME_MAX);
        let n = normalize_settings(client("nope", " x ").settings);
        assert_eq!((n.pet.as_str(), n.pet_name.as_str()), ("mizu", "x"));
    }
}
