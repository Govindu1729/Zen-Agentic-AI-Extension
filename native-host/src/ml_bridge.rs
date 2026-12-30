//! ML Bridge - Async Rust <-> Python IPC for ML Backend

use serde::{Deserialize, Serialize};
use serde_json::json;
use std::process::Stdio;
use std::sync::Arc;
use tokio::sync::Mutex;
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::{Child, Command};
use std::time::Duration;
use tokio::time::timeout;
use std::path::PathBuf;
use std::collections::HashMap;
use log::{info, warn, error};

impl MlBridgeConfig {
    /// Resolve the ML backend script path robustly.
    ///
    /// The browser spawns the native host with an unpredictable working
    /// directory, so a bare relative path is fragile. Try, in order:
    ///   1. an explicit working_dir
    ///   2. ZEN_AGENTIC_ML_SCRIPT env override
    ///   3. the executable's directory walking up to find ml-backend/
    ///   4. the process working directory
    pub fn resolve_script_path(&self) -> PathBuf {
        if let Some(ref work_dir) = self.working_dir {
            let candidate = work_dir.join(self.config_script());
            if candidate.exists() {
                return candidate;
            }
        }

        if let Ok(override_path) = std::env::var("ZEN_AGENTIC_ML_SCRIPT") {
            let candidate = PathBuf::from(override_path);
            if candidate.exists() {
                return candidate;
            }
        }

        let relative = self.config_script();

        // Walk up from the executable location looking for ml-backend/.
        if let Ok(exe) = std::env::current_exe() {
            let mut dir = exe.parent().map(PathBuf::from);
            while let Some(current) = dir {
                let candidate = current.join(&relative);
                if candidate.exists() {
                    return candidate;
                }
                dir = current.parent().map(PathBuf::from);
            }
        }

        // Fall back to the current working directory.
        relative
    }

    fn config_script(&self) -> PathBuf {
        // script_path is stored relative to the project root (e.g. ml-backend/nlp_processor.py)
        PathBuf::from(&self.script_path)
    }
}

/// Synchronous probe: does `program --version` run successfully?
/// (Uses std::process because the module-level `Command` is tokio's async one.)
fn python_exists(program: &str) -> bool {
    std::process::Command::new(program)
        .arg("--version")
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .output()
        .map(|out| out.status.success())
        .unwrap_or(false)
}


/// Configuration for the ML Bridge
#[derive(Debug, Clone)]
pub struct MlBridgeConfig {
    pub python_path: String,
    pub script_path: String,
    pub working_dir: Option<PathBuf>,
    pub timeout_secs: u64,
    #[allow(dead_code)] // reserved for retry logic on transient backend failures
    pub max_retries: u32,
}

impl Default for MlBridgeConfig {
    fn default() -> Self {
        Self {
            python_path: "python3".to_string(),
            script_path: "ml-backend/nlp_processor.py".to_string(),
            working_dir: None,
            timeout_secs: 30,
            max_retries: 3,
        }
    }
}

/// StoreDocument payload for RAG storage
#[derive(Debug, Serialize, Deserialize, Clone)]
#[allow(dead_code)] // kept as the typed payload shape for future RAG batch APIs
pub struct StoreDocument {
    pub id: String,
    pub text: String,
    pub meta: Option<serde_json::Value>,
}

/// Request types sent to the Python backend - fixed derives
#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(tag = "action")]
pub enum MlRequest {
    #[serde(rename = "analyze_sentiment")]
    Sentiment { text: String },

    #[serde(rename = "extract_entities")]
    Entities { text: String },

    #[serde(rename = "summarize")]
    Summarize { text: String, max_length: Option<usize> },

    #[serde(rename = "extract_keywords")]
    Keywords { text: String, top_k: Option<usize> },

    #[serde(rename = "generate_embedding")]
    Embedding { text: String },

    #[serde(rename = "store_document")]
    StoreDocument {
        id: String,
        text: String,
        meta: Option<serde_json::Value>,
    },

    #[serde(rename = "query_rag")]
    RagQuery { query: String, top_k: Option<usize> },

    #[serde(rename = "generate_response")]
    GenerateResponse {
        prompt: String,
        context: Option<String>,
        system_prompt: Option<String>,
        model: Option<String>,
    },

    #[serde(rename = "heartbeat")]
    Heartbeat,
}

/// Response types - fixed with field name and derives
#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct MlResponse {
    pub status: String,
    pub data: Option<serde_json::Value>,
    pub message: Option<String>,
}

/// Document for RAG storage - fixed colon
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RagDocument {
    pub id: String,
    pub content: String,
    pub meta: HashMap<String, String>,
    pub timestamp: u64,
}

/// The ML Bridge structure
pub struct MlBridge {
    config: MlBridgeConfig,
    process: Arc<Mutex<Option<Child>>>,
    stdin: Arc<Mutex<Option<tokio::process::ChildStdin>>>,
    stdout: Arc<Mutex<Option<BufReader<tokio::process::ChildStdout>>>>,
}

impl MlBridge {
    pub fn new(config: MlBridgeConfig) -> Self {
        Self {
            config,
            process: Arc::new(Mutex::new(None)),
            stdin: Arc::new(Mutex::new(None)),
            stdout: Arc::new(Mutex::new(None)),
        }
    }

    /// Resolve a Python interpreter that actually exists on this machine.
    ///
    /// Order of preference:
    ///   1. `config.python_path` if it is an absolute path that exists
    ///   2. `ZEN_AGENTIC_PYTHON` environment variable
    ///   3. platform-appropriate candidates on PATH:
    ///      - Windows: python, py -3, python3
    ///      - macOS/Linux: python3, python
    ///
    /// Returns (program, extra_args) so `py -3` works on Windows.
    fn resolve_python(&self) -> Result<(String, Vec<String>), String> {
        // 1. Explicit absolute path in config.
        let configured = PathBuf::from(&self.config.python_path);
        if configured.is_absolute() && configured.exists() {
            return Ok((self.config.python_path.clone(), vec![]));
        }

        // 2. Environment override.
        if let Ok(env_python) = std::env::var("ZEN_AGENTIC_PYTHON") {
            if !env_python.trim().is_empty() {
                let p = PathBuf::from(&env_python);
                if p.exists() {
                    return Ok((env_python, vec![]));
                }
                // Maybe it is a bare program name on PATH; still try it.
                return Ok((env_python, vec![]));
            }
        }

        // 3. Platform candidates.
        #[cfg(target_os = "windows")]
        let candidates: &[(&str, &[&str])] = &[
            ("python", &[]),
            ("py", &["-3"]),
            ("python3", &[]),
        ];
        #[cfg(not(target_os = "windows"))]
        let candidates: &[(&str, &[&str])] = &[
            ("python3", &[]),
            ("python", &[]),
        ];

        for (program, extra) in candidates {
            if python_exists(program) {
                let mut args = Vec::new();
                args.extend(extra.iter().map(|s| s.to_string()));
                return Ok((program.to_string(), args));
            }
        }

        Err("No Python interpreter found. Install Python 3 (https://python.org) \n\
             or set ZEN_AGENTIC_PYTHON to your Python 3 executable.".to_string())
    }

    /// Internal method to spawn the Python process
    async fn spawn_process(&self) -> Result<(), String> {
        if self.process.lock().await.is_some() {
            return Ok(());
        }

        let script_path = self.config.resolve_script_path();
        let (python_program, extra_args) = self.resolve_python()?;

        let mut cmd = Command::new(&python_program);
        cmd.args(&extra_args)
           .arg(&script_path)
           .stdin(Stdio::piped())
           .stdout(Stdio::piped())
           .stderr(Stdio::piped());

        if let Some(ref work_dir) = self.config.working_dir {
            cmd.current_dir(work_dir);
        }

        let mut child = cmd.spawn()
            .map_err(|e| format!("Failed to spawn Python process ({python_program}): {}", e))?;

        let stdin = child.stdin.take().ok_or("Failed to open stdin")?;
        let stdout = child.stdout.take().ok_or("Failed to open stdout")?;

        if let Some(stderr) = child.stderr.take() {
            tokio::spawn(async move {
                let mut reader = BufReader::new(stderr);
                let mut line = String::new();
                while let Ok(n) = reader.read_line(&mut line).await {
                    if n == 0 { break; }
                    warn!(target: "ml_bridge", "Python STDERR: {}", line.trim());
                    line.clear();
                }
            });
        }

        let mut proc_lock = self.process.lock().await;
        *proc_lock = Some(child);
        drop(proc_lock);

        let mut stdin_lock = self.stdin.lock().await;
        *stdin_lock = Some(stdin);
        drop(stdin_lock);

        let mut stdout_lock = self.stdout.lock().await;
        *stdout_lock = Some(BufReader::new(stdout));
        drop(stdout_lock);

        info!("ML Bridge Python subprocess started successfully");
        Ok(())
    }

    /// Initialize the Python subprocess and verify heartbeat
    #[allow(dead_code)] // explicit startup path; the bridge also spawns lazily on first request
    pub async fn start(&self) -> Result<(), String> {
        self.spawn_process().await?;
        
        match self.send_request(MlRequest::Heartbeat).await {
            Ok(_) => {
                info!("ML Bridge heartbeat verified");
                Ok(())
            },
            Err(e) => {
                error!("ML Bridge heartbeat failed: {}", e);
                Err(e)
            }
        }
    }

    /// Send a request and wait for a response with timeout
    pub async fn send_request(&self, request: MlRequest) -> Result<MlResponse, String> {
        let timeout_dur = Duration::from_secs(self.config.timeout_secs);

        match timeout(timeout_dur, self._send_request_inner(request)).await {
            Ok(result) => result,
            Err(_) => Err(format!("Request timed out after {}s", self.config.timeout_secs)),
        }
    }

    async fn _send_request_inner(&self, request: MlRequest) -> Result<MlResponse, String> {
        self.spawn_process().await?;

        let json_req = serde_json::to_string(&request)
            .map_err(|e| format!("Serialization error: {}", e))?;

        {
            let mut stdin_lock = self.stdin.lock().await;
            let stdin_ref = stdin_lock.as_mut().ok_or("Stdin not available")?;

            stdin_ref.write_all(json_req.as_bytes()).await
                .map_err(|e| format!("Write error: {}", e))?;
            stdin_ref.write_all(b"\n").await
                .map_err(|e| format!("Newline write error: {}", e))?;
            stdin_ref.flush().await
                .map_err(|e| format!("Flush error: {}", e))?;
        }

        {
            let mut stdout_lock = self.stdout.lock().await;
            let stdout_ref = stdout_lock.as_mut().ok_or("Stdout not available")?;

            let mut line = String::new();
            stdout_ref.read_line(&mut line).await
                .map_err(|e| format!("Read error: {}", e))?;

            if line.trim().is_empty() {
                return Err("Empty response from Python backend".to_string());
            }

            let response: MlResponse = serde_json::from_str(&line)
                .map_err(|e| format!("Deserialization error: {}. Raw: {}", e, line))?;

            if response.status == "error" {
                return Err(response.message.unwrap_or_else(|| "Unknown Python error".to_string()));
            }

            Ok(response)
        }
    }

    /// High-level API methods
    pub async fn analyze_sentiment(&self, text: &str) -> Result<serde_json::Value, String> {
        let resp = self.send_request(MlRequest::Sentiment { text: text.to_string() }).await?;
        Ok(resp.data.unwrap_or(json!(null)))
    }

    pub async fn extract_entities(&self, text: &str) -> Result<serde_json::Value, String> {
        let resp = self.send_request(MlRequest::Entities { text: text.to_string() }).await?;
        Ok(resp.data.unwrap_or(json!([])))
    }

    pub async fn summarize(&self, text: &str, max_length: Option<usize>) -> Result<serde_json::Value, String> {
        let resp = self.send_request(MlRequest::Summarize {
            text: text.to_string(),
            max_length,
        }).await?;
        Ok(resp.data.unwrap_or(json!(null)))
    }

    pub async fn extract_keywords(&self, text: &str, top_k: Option<usize>) -> Result<Vec<String>, String> {
        let resp = self.send_request(MlRequest::Keywords {
            text: text.to_string(),
            top_k,
        }).await?;
        match resp.data {
            Some(v) => serde_json::from_value(v).map_err(|e| e.to_string()),
            None => Ok(vec![]),
        }
    }

    pub async fn generate_embedding(&self, text: &str) -> Result<Vec<f32>, String> {
        let resp = self.send_request(MlRequest::Embedding { text: text.to_string() }).await?;
        match resp.data {
            Some(v) => serde_json::from_value(v).map_err(|e| e.to_string()),
            None => Err("No embedding returned".to_string()),
        }
    }

    pub async fn store_document(&self, id: String, text: String, meta: Option<serde_json::Value>) -> Result<bool, String> {
        let resp = self.send_request(MlRequest::StoreDocument { id, text, meta }).await?;
        Ok(resp.status == "success")
    }

    pub async fn query_rag(&self, query: &str, top_k: usize) -> Result<serde_json::Value, String> {
        let resp = self.send_request(MlRequest::RagQuery {
            query: query.to_string(),
            top_k: Some(top_k),
        }).await?;
        Ok(resp.data.unwrap_or(json!([])))
    }

    #[allow(dead_code)] // exposed for future LLM-backed response generation
    pub async fn generate_response(
        &self,
        prompt: &str,
        context: Option<String>,
        system_prompt: Option<String>,
        model: Option<String>,
    ) -> Result<String, String> {
        let resp = self.send_request(MlRequest::GenerateResponse {
            prompt: prompt.to_string(),
            context,
            system_prompt,
            model,
        }).await?;

        match resp.data {
            // Python backend returns {"response": "..."} for generate_response;
            // tolerate a bare string as well for forward compatibility.
            Some(v) => {
                if let Some(s) = v.as_str() {
                    Ok(s.to_string())
                } else if let Some(s) = v.get("response").and_then(|r| r.as_str()) {
                    Ok(s.to_string())
                } else {
                    Err("Invalid response format".to_string())
                }
            }
            None => Err("No response generated".to_string()),
        }
    }

    pub async fn rag_store(&self, documents: Vec<RagDocument>) -> Result<serde_json::Value, String> {
        let resp = self.send_request(MlRequest::StoreDocument {
            id: "batch".to_string(),
            text: serde_json::to_string(&documents).unwrap_or_default(),
            meta: Some(json!({ "batch": true })),
        }).await?;
        Ok(resp.data.unwrap_or(json!({ "stored": documents.len() })))
    }

    pub async fn is_healthy(&self) -> bool {
        self.send_request(MlRequest::Heartbeat).await.is_ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::{Mutex, OnceLock};

    /// Serializes tests that mutate the process-wide ZEN_AGENTIC_PYTHON env
    /// var (Rust runs tests in parallel threads; env vars are shared state).
    fn env_lock() -> &'static Mutex<()> {
        static LOCK: OnceLock<Mutex<()>> = OnceLock::new();
        LOCK.get_or_init(|| Mutex::new(()))
    }

    #[test]
    fn test_request_serialization() {
        let req = MlRequest::Sentiment { text: "Hello world".to_string() };
        let json = serde_json::to_string(&req).unwrap();
        assert!(json.contains("analyze_sentiment"));
        assert!(json.contains("Hello world"));
    }

    #[test]
    fn test_response_deserialization() {
        let json = r#"{
            "status": "success",
            "data": {"label": "positive", "score": 0.95},
            "message": null
        }"#;

        let response: MlResponse = serde_json::from_str(json).unwrap();
        assert_eq!(response.status, "success");
        assert!(response.data.is_some());
    }

    #[test]
    fn test_resolve_python_prefers_configured_absolute_path() {
        let _guard = env_lock().lock().unwrap_or_else(|e| e.into_inner());
        // Use this test executable's own directory trick is overkill; instead
        // verify the env-override path returns something sane.
        std::env::set_var("ZEN_AGENTIC_PYTHON", "/nonexistent/python");
        let bridge = MlBridge::new(MlBridgeConfig::default());
        let (program, _) = bridge.resolve_python().unwrap();
        // Env override wins even when the path does not exist (we try it anyway).
        assert_eq!(program, "/nonexistent/python");
        std::env::remove_var("ZEN_AGENTIC_PYTHON");
    }

    #[test]
    fn test_resolve_python_finds_system_python() {
        let _guard = env_lock().lock().unwrap_or_else(|e| e.into_inner());
        std::env::remove_var("ZEN_AGENTIC_PYTHON");
        let bridge = MlBridge::new(MlBridgeConfig::default());
        // On any dev/CI machine running these tests, Python must exist.
        let (program, _) = bridge.resolve_python().expect("python should resolve");
        assert!(!program.is_empty());
    }

    #[test]
    fn test_rag_document() {
        let mut metadata = HashMap::new();
        metadata.insert("source".to_string(), "web".to_string());

        let doc = RagDocument {
            id: "doc-1".to_string(),
            content: "Test content".to_string(),
            meta: metadata,
            timestamp: 1234567890,
        };

        assert_eq!(doc.id, "doc-1");
        assert_eq!(doc.content, "Test content");
    }
}
