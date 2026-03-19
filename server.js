const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const config = require("./config");

const PORT = config.PORT || 3000;
const PUBLIC = path.join(__dirname, "public");

const MIME = {
  ".html": "text/html", ".css": "text/css", ".js": "application/javascript",
  ".json": "application/json", ".png": "image/png", ".jpg": "image/jpeg",
  ".svg": "image/svg+xml", ".ico": "image/x-icon"
};

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = "";
    req.on("data", chunk => data += chunk);
    req.on("end", () => { try { resolve(JSON.parse(data)); } catch { resolve({}); } });
    req.on("error", reject);
  });
}

function httpsPost(url, payload) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(payload);
    const u = new URL(url);
    const options = {
      hostname: u.hostname, path: u.pathname + u.search, method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }
    };
    const req = https.request(options, res => {
      let data = "";
      res.on("data", c => data += c);
      res.on("end", () => { try { resolve(JSON.parse(data)); } catch { resolve({ error: "Parse error" }); } });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function httpPost(url, body) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const options = {
      hostname: u.hostname, port: u.port || 80, path: u.pathname + u.search, method: "POST",
      headers: { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(body) }
    };
    const req = http.request(options, res => {
      let data = "";
      res.on("data", c => data += c);
      res.on("end", () => { try { resolve(JSON.parse(data)); } catch { resolve({ error: "Parse error" }); } });
    });
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

function serveStatic(req, res) {
  const filePath = path.join(PUBLIC, req.url === "/" ? "/index.html" : req.url);
  const ext = path.extname(filePath);
  fs.readFile(filePath, (err, data) => {
    if (err) {
      fs.readFile(path.join(PUBLIC, "index.html"), (e2, d2) => {
        if (e2) { res.writeHead(404); res.end("Not found"); }
        else { res.writeHead(200, { "Content-Type": "text/html" }); res.end(d2); }
      });
    } else {
      res.writeHead(200, { "Content-Type": MIME[ext] || "text/plain" });
      res.end(data);
    }
  });
}

function json(res, code, data) {
  res.writeHead(code, { "Content-Type": "application/json", "Access-Control-Allow-Origin": "*" });
  res.end(JSON.stringify(data));
}

async function handleGeminiReport(req, res) {
  const { claim } = await readBody(req);
  if (!claim) return json(res, 400, { error: "No claim data" });
  const key = config.GEMINI_API_KEY;
  if (!key || key === "AIzaSyCdPo3-q0Jffw7CVa-97Wb5-75uuTQM_Jw") return json(res, 503, { error: "Set your Gemini API key in config.js" });

  const prompt = `You are a senior insurance fraud investigator at a major Indian insurer. Write a professional investigation report (150-200 words) for this claim. End with a clear RECOMMENDED ACTION.

Claim ID: ${claim.claim_id} | Claimant: ${claim.claimant_name}
Incident: ${claim.incident_type} in ${claim.incident_city}, ${claim.incident_state}
Vehicle: ${claim.auto_year} ${claim.auto_make} ${claim.auto_model}
Claim Amount: Rs.${claim.total_claim_amount?.toLocaleString()}
Ensemble Fraud Score: ${claim.ensemble}% (${claim.risk} RISK)
XGBoost: ${claim.xgb_score}% | Neural Net: ${claim.nn_score}% | Random Forest: ${claim.rf_score}%
Top Risk Factors: ${claim.top3?.map(r => r.label).join(", ")}
Image-Story Consistency: ${claim.img_match}%
Police Report: ${claim.police_report_available} | Customer for: ${claim.months_as_customer} months
Incident Hour: ${claim.incident_hour_of_the_day}:00 | Bodily Injuries: ${claim.bodily_injuries}`;

  try {
    const result = await httpsPost(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
      { contents: [{ parts: [{ text: prompt }] }] }
    );
    if (result.error) return json(res, 500, { error: result.error.message });
    const text = result.candidates?.[0]?.content?.parts?.[0]?.text || "";
    json(res, 200, { report: text });
  } catch (err) { json(res, 500, { error: err.message }); }
}

async function handleGeminiVerify(req, res) {
  const { imageBase64, mimeType, story, claim } = await readBody(req);
  const key = config.GEMINI_API_KEY;
  if (!key || key === "AIzaSyCdPo3-q0Jffw7CVa-97Wb5-75uuTQM_Jw") return json(res, 503, { error: "Set your Gemini API key in config.js" });

  const prompt = `You are a senior insurance fraud analyst specializing in vehicle damage forensics. Your job is to compare the claimant's written story against the submitted photo evidence and rate their consistency.

Analyze the following carefully:
1. Does the damage TYPE in the image match the claimed incident type (${claim?.incident_type})?
2. Does the damage SEVERITY justify the claimed amount (₹${claim?.total_claim_amount?.toLocaleString()})?
3. Are there signs the damage is OLD (rust, paint fading, dirt accumulation) vs FRESH (clean metal, sharp edges)?
4. Does the VEHICLE in the image match the policy vehicle (${claim?.auto_year} ${claim?.auto_make} ${claim?.auto_model})?
5. Any STAGING signs — placed objects, multiple isolated impact points, controlled fire/burn patterns?
6. Does the ENVIRONMENT (lighting, road, surroundings) match the claimed date/time/location context?

Claimant's story: "${story}"
Incident type: ${claim?.incident_type} | Severity: ${claim?.incident_severity} | Hour: ${claim?.incident_hour_of_the_day}:00 | Police report: ${claim?.police_report_available}

Return ONLY valid JSON with no markdown, no explanation outside JSON:
{"match_score":<0-100 overall consistency>,"verdict":"<one concise verdict sentence>","flags":[{"type":"<finding name>","detail":"<specific observation from image or story>","severity":"HIGH|MEDIUM|LOW"}]}

Be precise and evidence-based. Each flag must reference something specific you observed.`;

  const parts = [{ text: prompt }];
  if (imageBase64) parts.push({ inline_data: { mime_type: mimeType || "image/jpeg", data: imageBase64 } });

  try {
    const result = await httpsPost(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
      { contents: [{ parts }] }
    );
    if (result.error) return json(res, 500, { error: result.error.message });
    let text = result.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    text = text.replace(/```json|```/g, "").trim();
    try { json(res, 200, JSON.parse(text)); }
    catch { json(res, 200, { match_score: 50, verdict: text, flags: [] }); }
  } catch (err) { json(res, 500, { error: err.message }); }
}

async function handleAnalyzeClaim(req, res) {
  const payload = await readBody(req);
  if (!payload || !payload.claim) return json(res, 400, { error: "No claim data" });
  
  const { claim, story, imageBase64, mimeType } = payload;
  
  // 1. Call Python ML API
  let mlResult = { xgb_score: 50, rf_score: 50, nn_score: 50, ensemble_score: 50 };
  let mlError = false;
  try {
    const pyRes = await httpPost("http://127.0.0.1:8000/predict", JSON.stringify(claim));
    if (pyRes.error || pyRes.detail) {
      mlError = true;
      console.error("Python ML Error:", pyRes);
    } else {
      mlResult = pyRes;
    }
  } catch (err) {
    mlError = true;
    console.error("Failed to reach Python ML API", err);
  }

  // 2. Call Gemini API if image/story is present
  let geminiData = null;
  const key = config.GEMINI_API_KEY;
  if (key && key !== "AIzaSyCdPo3-q0Jffw7CVa-97Wb5-75uuTQM_Jw" && (imageBase64 || story)) {
    const prompt = `You are a senior insurance fraud analyst specializing in vehicle damage forensics. Your job is to compare the claimant's written story against the submitted photo evidence and rate their consistency.

Analyze the following carefully:
1. Does the damage TYPE in the image match the claimed incident type (${claim?.incident_type})?
2. Does the damage SEVERITY justify the claimed amount (₹${claim?.total_claim_amount?.toLocaleString()})?
3. Are there signs the damage is OLD (rust, paint fading, dirt accumulation) vs FRESH (clean metal, sharp edges)?
4. Does the VEHICLE in the image match the policy vehicle (${claim?.auto_year} ${claim?.auto_make} ${claim?.auto_model})?
5. Any STAGING signs — placed objects, multiple isolated impact points, controlled fire/burn patterns?
6. Does the ENVIRONMENT (lighting, road, surroundings) match the claimed date/time/location context?

Claimant's story: "${story}"
Incident type: ${claim?.incident_type} | Severity: ${claim?.incident_severity} | Hour: ${claim?.incident_hour_of_the_day}:00 | Police report: ${claim?.police_report_available}

Return ONLY valid JSON with no markdown, no explanation outside JSON:
{"match_score":<0-100 overall consistency>,"verdict":"<one concise verdict sentence>","flags":[{"type":"<finding name>","detail":"<specific observation from image or story>","severity":"HIGH|MEDIUM|LOW"}]}

Be precise and evidence-based. Each flag must reference something specific you observed.`;

    const parts = [{ text: prompt }];
    if (imageBase64) parts.push({ inline_data: { mime_type: mimeType || "image/jpeg", data: imageBase64 } });

    try {
      const gRes = await httpsPost(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.0-flash:generateContent?key=${key}`,
        { contents: [{ parts }] }
      );
      if (!gRes.error) {
        let text = gRes.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
        text = text.replace(/```json|```/g, "").trim();
        try { geminiData = JSON.parse(text); } catch(e) {}
      }
    } catch (err) {
      console.error("Gemini Error:", err);
    }
  }

  // 3. Blend Scores
  let finalScore = mlResult.ensemble_score;
  const imgMatchScore = geminiData?.match_score ?? 100;
  
  if (geminiData && typeof geminiData.match_score === 'number') {
    const aiPenalty = Math.round((100 - geminiData.match_score) * 0.45);
    finalScore = Math.min(99, Math.max(5, Math.round(finalScore * 0.7 + aiPenalty * 0.3 + aiPenalty * 0.15)));
  }

  const trustVal = Math.max(5, 100 - finalScore - (claim.police_report_available === 'NO' ? 10 : 0));

  res.writeHead(200, { "Content-Type": "application/json" });
  res.end(JSON.stringify({
    ml_scores: mlResult,
    gemini: geminiData,
    final_score: finalScore,
    trust_score: trustVal,
    ml_error: mlError
  }));
}

const server = http.createServer(async (req, res) => {
  const url = req.url.split("?")[0];
  if (req.method === "OPTIONS") {
    res.writeHead(204, { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "Content-Type" });
    return res.end();
  }
  if (req.method === "POST" && url === "/api/gemini/report") return handleGeminiReport(req, res);
  if (req.method === "POST" && url === "/api/gemini/verify-image") return handleGeminiVerify(req, res);
  if (req.method === "POST" && url === "/api/analyze-claim") return handleAnalyzeClaim(req, res);
  
  return serveStatic(req, res);
});

server.listen(PORT, () => {
  console.log("\n  ╔══════════════════════════════════════╗");
  console.log("  ║  🛡  ClaimShield ML                  ║");
  console.log(`  ║  ✓  Running → http://localhost:${PORT}  ║`);
  console.log("  ║  ✓  Gemini proxy ready               ║");
  console.log("  ╚══════════════════════════════════════╝\n");
});
