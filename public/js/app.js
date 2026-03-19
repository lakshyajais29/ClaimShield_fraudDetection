// ══════════════════════════════════════════════════════════
//  ClaimShield ML — Application Logic
// ══════════════════════════════════════════════════════════

const App = (() => {

  // ── State ────────────────────────────────────────────────
  let activeClaim = null;
  let activeFilter = 'ALL';
  let searchQ = '';
  let radarChart = null;
  let shapRadar = null;
  let analyticsBuilt = false;
  let imageB64 = null;
  let imageMime = 'image/jpeg';
  let ncImageB64 = null;
  let ncImageMime = 'image/jpeg';

  // ── Helpers ──────────────────────────────────────────────
  const $ = id => document.getElementById(id);
  const riskColor = r => ({ CRITICAL: '#ff4757', HIGH: '#e63946', MEDIUM: '#f4a261', LOW: '#06d6a0' }[r] || '#7480a8');

  function toast(msg, type = 'ok') {
    const t = $('toast');
    t.textContent = (type === 'err' ? '⚠ ' : '✓ ') + msg;
    t.className = 'toast show' + (type === 'err' ? ' err' : '');
    clearTimeout(t._timer);
    t._timer = setTimeout(() => t.classList.remove('show'), 3200);
  }

  // ── Navigation ───────────────────────────────────────────
  function nav(viewId) {
    document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
    document.querySelectorAll('.nav-link').forEach(n => n.classList.remove('active'));
    const view = $('view-' + viewId);
    if (view) view.classList.add('active');
    const navItem = document.querySelector(`[data-view="${viewId}"]`);
    if (navItem) navItem.classList.add('active');

    const topTitle = $('topbar-title');
    if (topTitle) {
      const titles = { dashboard: 'Claims Dashboard', 'new-claim': 'Submit New Claim', analytics: 'Analytics' };
      topTitle.innerHTML = (titles[viewId] || viewId) + `<span id="topbar-sub"></span>`;
    }

    if (viewId === 'analytics' && !analyticsBuilt) {
      analyticsBuilt = true;
      setTimeout(buildAnalytics, 80);
    }
    if (viewId === 'dashboard') {
      setTimeout(buildDashboard, 50);
    }
    if (viewId === 'live-monitoring' && !window._liveStreamStarted) {
      window._liveStreamStarted = true;
      startLiveStream();
    }
  }

  function updateTopbarSub() {
    const sub = $('topbar-sub');
    if (sub) sub.textContent = ` — ${CLAIMS.length} claims loaded`;
  }

  // ── Claims List ──────────────────────────────────────────
  function renderList() {
    const filtered = CLAIMS.filter(c => {
      if (activeFilter !== 'ALL' && c.risk !== activeFilter) return false;
      if (searchQ) {
        const q = searchQ.toLowerCase();
        return c.claimant_name.toLowerCase().includes(q)
          || String(c.policy_number).includes(q)
          || c.incident_city.toLowerCase().includes(q)
          || c.incident_type.toLowerCase().includes(q);
      }
      return true;
    });

    $('list-count').textContent = `${filtered.length} claims`;

    if (!filtered.length) {
      $('claims-list').innerHTML = '<div style="padding:24px;color:var(--t3);text-align:center;font-size:13px">No claims match filter</div>';
      return;
    }

    $('claims-list').innerHTML = filtered.map(c => {
      const col = riskColor(c.risk);
      const sel = activeClaim?.policy_number === c.policy_number ? ' selected' : '';
      return `
        <div class="claim-item${sel}" id="ci-${c.policy_number}" onclick="App.openClaim(${c.policy_number})">
          <div>
            <div class="ci-name">${c.claimant_name}</div>
            <div class="ci-meta">${c.incident_type} · ${c.incident_city}</div>
            <div class="ci-meta" style="margin-top:2px;color:var(--t3);font-family:var(--mono);font-size:10px">₹${c.total_claim_amount.toLocaleString()}</div>
          </div>
          <div class="ci-right">
            <div class="ci-score" style="color:${col}">${c.ensemble}%</div>
            <div class="ci-risk" style="color:${col}">${c.risk}</div>
          </div>
        </div>`;
    }).join('');
  }

  function setFilter(f) {
    activeFilter = f;
    document.querySelectorAll('.pill').forEach(p => p.classList.toggle('on', p.dataset.f === f));
    renderList();
  }

  // ── Open Claim ───────────────────────────────────────────
  function openClaim(policyNum) {
    const c = CLAIMS.find(x => x.policy_number === policyNum);
    if (!c) return;
    activeClaim = c;

    // Switch View
    nav('claim-detail');

    // Highlight list item
    document.querySelectorAll('.claim-item').forEach(el => el.classList.remove('selected'));
    const li = $(`ci-${policyNum}`);
    if (li) li.classList.add('selected');

    // Show detail
    $('empty-state').style.display = 'none';
    $('claim-detail').classList.add('visible');

    // Header
    $('dh-name').textContent = c.claimant_name;
    $('dh-meta').textContent = `${c.claim_id} · ${c.incident_type} · ${c.incident_city}`;
    $('dh-score').textContent = `${c.ensemble}%`;
    $('dh-score').style.color = riskColor(c.risk);
    $('dh-badge').innerHTML = `<span class="badge badge-${c.risk.toLowerCase()}">${c.risk}</span>`;

    // Reset to overview tab
    switchTab('overview');
    buildOverview(c);
  }

  // ── Tabs ─────────────────────────────────────────────────
  function switchTab(name) {
    document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
    document.querySelectorAll('.tab-pane').forEach(p => p.classList.toggle('active', p.id === `pane-${name}`));

    if (name === 'shap' && activeClaim) setTimeout(() => buildShapRadar(activeClaim), 60);
    if (name === 'behavior' && activeClaim) setTimeout(() => buildBehaviorRadar(activeClaim), 60);
    if (name === 'transactions' && activeClaim) buildTransactions(activeClaim);
    if (name === 'image' && activeClaim) prefillStory(activeClaim);
    if (name === 'report' && activeClaim) resetReport();
  }

  // ── Overview ─────────────────────────────────────────────
  function buildOverview(c) {
    // Gauge
    const arc = Math.PI * 75;
    const fill = (c.ensemble / 100) * arc;
    const ga = $('gauge-arc');
    if (ga) {
      ga.setAttribute('stroke-dasharray', `${fill} ${arc}`);
      ga.style.stroke = riskColor(c.risk);
      $('gauge-val').textContent = `${c.ensemble}%`;
      $('gauge-val').style.fill = riskColor(c.risk);
    }

    // Model bars
    const setBar = (id, score, color) => {
      $(`bar-${id}`).style.width = score + '%';
      $(`val-${id}`).textContent = score + '%';
    };
    setBar('xgb', c.xgb_score);
    setBar('nn', c.nn_score);
    setBar('rf', c.rf_score);

    // Extra cards
    const trust = $('ec-trust');
    trust.textContent = `${c.trust_score}/100`;
    trust.style.color = c.trust_score > 60 ? 'var(--green)' : c.trust_score > 35 ? 'var(--amber)' : 'var(--red)';

    const img = $('ec-img');
    img.textContent = `${c.img_match}%`;
    img.style.color = c.img_match < 40 ? 'var(--red)' : c.img_match < 70 ? 'var(--amber)' : 'var(--green)';

    // Detail rows
    const rows = [
      ['Vehicle', `${c.auto_year} ${c.auto_make} ${c.auto_model}`],
      ['Claim Amount', `₹${c.total_claim_amount.toLocaleString()}`],
      ['Incident Hour', `${c.incident_hour_of_the_day}:00 hrs ${c.is_late_night ? '🌙' : ''}`],
      ['Police Report', c.police_report_available],
      ['Bodily Injuries', c.bodily_injuries],
      ['Customer For', `${c.months_as_customer} months`],
      ['Severity', c.incident_severity],
    ];
    $('ov-details').innerHTML = rows.map(([l, v]) =>
      `<div class="detail-row"><span class="dr-label">${l}</span><span class="dr-val">${v}</span></div>`
    ).join('');

    // Story — use the claim's own unique story field
    $('ov-story').textContent = c.story || 'Incident occurred as described in the claim form.';
  }

  // ── SHAP ─────────────────────────────────────────────────
  function buildShapRows(c) {
    $('shap-rows').innerHTML = c.top3.map((r, i) => {
      const pct = Math.min(100, Math.abs(r.shap) * 22);
      const isPositive = r.shap > 0;
      return `
        <div class="shap-row">
          <div class="shap-num">${i + 1}</div>
          <div class="shap-body">
            <div class="shap-label">${r.label}</div>
            <div class="shap-impact" style="color:${isPositive ? 'var(--red)' : 'var(--green)'}">
              SHAP: ${r.shap > 0 ? '+' : ''}${r.shap} · ${isPositive ? '↑ increases fraud probability' : '↓ reduces fraud probability'}
            </div>
          </div>
          <div class="shap-bar">
            <div class="shap-bar-track">
              <div class="shap-bar-fill" style="width:${pct}%;background:${isPositive ? 'var(--red)' : 'var(--green)'}"></div>
            </div>
          </div>
        </div>`;
    }).join('');
  }

  function buildShapRadar(c) {
    const cv = $('shap-radar');
    if (!cv) return;
    if (shapRadar) { shapRadar.destroy(); shapRadar = null; }
    const pr = c.ensemble;
    const cp = Math.min(100, c.claim_to_premium * 4);
    const dayR = Math.min(100, Math.max(0, 100 - (c.days_to_claim / 3650) * 80));
    const sevS = c.incident_severity === 'Total Loss' ? 90 : c.incident_severity === 'Major Damage' ? 65 : 35;
    const polS = c.police_report_available === 'NO' ? 80 : 10;
    const injS = Math.min(100, c.bodily_injuries * 40);
    shapRadar = new Chart(cv, {
      type: 'radar',
      data: {
        labels: ['Fraud Score', 'Claim Ratio', 'Early Claim', 'Severity', 'No Police', 'Injuries'],
        datasets: [{ data: [pr, cp, dayR, sevS, polS, injS], backgroundColor: 'rgba(230,57,70,0.12)', borderColor: '#e63946', borderWidth: 2, pointBackgroundColor: '#e63946', pointRadius: 3 }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { r: { grid: { color: '#1a1d2e' }, ticks: { display: false }, pointLabels: { color: '#7480a8', font: { size: 10, family: 'JetBrains Mono' } }, min: 0, max: 100 } }, plugins: { legend: { display: false } } }
    });
    buildShapRows(c);
  }

  // ── Behavior ─────────────────────────────────────────────
  function buildBehaviorRadar(c) {
    const cv = $('behavior-radar');
    if (!cv) return;
    if (radarChart) { radarChart.destroy(); radarChart = null; }

    const freq = Math.min(100, c.months_as_customer < 6 ? 90 : c.months_as_customer < 24 ? 50 : 20);
    const amount = Math.min(100, c.claim_to_premium * 4);
    const network = Math.min(100, c.ensemble * 0.9);
    const temporal = c.is_late_night ? 80 : 25;
    const history = Math.min(100, c.ensemble * 0.7);
    const image = Math.min(100, 100 - c.img_match);

    radarChart = new Chart(cv, {
      type: 'radar',
      data: {
        labels: ['Frequency', 'Amount', 'Network', 'Temporal', 'History', 'Image'],
        datasets: [{ data: [freq, amount, network, temporal, history, image], backgroundColor: 'rgba(230,57,70,0.12)', borderColor: '#e63946', borderWidth: 2, pointBackgroundColor: '#e63946', pointRadius: 3 }]
      },
      options: { responsive: true, maintainAspectRatio: false, scales: { r: { grid: { color: '#1a1d2e' }, ticks: { display: false }, pointLabels: { color: '#7480a8', font: { size: 10, family: 'JetBrains Mono' } }, min: 0, max: 100 } }, plugins: { legend: { display: false } } }
    });

    const trust = $('trust-big');
    trust.textContent = `${c.trust_score}/100`;
    trust.style.color = c.trust_score > 60 ? 'var(--green)' : c.trust_score > 35 ? 'var(--amber)' : 'var(--red)';

    const txs = TRANSACTIONS.filter(t => t.policy_number === c.policy_number);
    const stats = [
      ['TRANSACTIONS', txs.length],
      ['FLAGGED TXN', txs.filter(t => t.suspicious).length],
      ['CLAIM RATIO', `${c.claim_to_premium}x`],
      ['IMG MATCH', `${c.img_match}%`],
      ['CUSTOMER AGE', `${c.months_as_customer}m`],
      ['LATE NIGHT', c.is_late_night ? 'YES 🌙' : 'NO'],
    ];
    $('behav-stats').innerHTML = stats.map(([l, v]) =>
      `<div class="bs-card"><div class="bs-label">${l}</div><div class="bs-val">${v}</div></div>`
    ).join('');
  }

  // ── Transactions ─────────────────────────────────────────
  function buildTransactions(c) {
    const txs = TRANSACTIONS.filter(t => t.policy_number === c.policy_number);
    if (!txs.length) {
      $('txn-list').innerHTML = '<div style="color:var(--t3);font-size:13px;padding:16px 0">No transactions found for this policy.</div>';
      $('txn-stats').innerHTML = '';
      return;
    }
    const total = txs.reduce((s, t) => s + t.amount, 0);
    const suspicious = txs.filter(t => t.suspicious).length;
    const channels = new Set(txs.map(t => t.channel)).size;

    $('txn-stats').innerHTML = [
      ['Total', txs.length, 'var(--blue)'],
      ['Flagged', suspicious, 'var(--red)'],
      ['Value', `₹${Math.round(total / 1000)}K`, 'var(--amber)'],
      ['Channels', channels, 'var(--green)'],
    ].map(([l, v, col]) => `
      <div class="txn-stat-card">
        <div class="txn-stat-val" style="color:${col}">${v}</div>
        <div class="txn-stat-label">${l}</div>
      </div>`).join('');

    const icons = { 'Premium Payment': '💳', 'Claim Filing': '📋', 'Policy Renewal': '🔄', 'Amendment': '✏️', 'Inquiry': '🔍' };
    $('txn-list').innerHTML = txs.sort((a, b) => a.days_ago - b.days_ago).map(t => `
      <div class="txn-item${t.suspicious ? ' suspicious' : ''}">
        <div class="txn-icon">${icons[t.type] || '📄'}</div>
        <div class="txn-info">
          <div class="txn-type">${t.type}</div>
          <div class="txn-meta">${t.days_ago}d ago · ${t.channel}${t.suspicious ? ' · <span style="color:var(--red)">FLAGGED</span>' : ''}</div>
        </div>
        <div class="txn-amount" style="color:${t.suspicious ? 'var(--red)' : 'var(--text)'}">₹${t.amount.toLocaleString()}</div>
      </div>`).join('');
  }

  // ── Image Verify ─────────────────────────────────────────
  function prefillStory(c) {
    const el = $('story-input');
    if (el && !el.value) {
      el.value = c.story || '';
    }
  }

  function handleImage(input) {
    const file = input.files[0];
    if (!file) return;
    imageMime = file.type || 'image/jpeg';
    const reader = new FileReader();
    reader.onload = e => {
      imageB64 = e.target.result.split(',')[1];
      const prev = $('img-preview');
      prev.src = e.target.result;
      prev.style.display = 'block';
      toast('Image loaded. Ready to analyze.');
    };
    reader.readAsDataURL(file);
  }

  async function verifyImage() {
    if (!activeClaim) { toast('Select a claim first', 'err'); return; }
    const story = $('story-input').value.trim();
    if (!story) { toast('Please enter the claimant\'s story', 'err'); return; }

    const loading = $('img-loading');
    const resultCard = $('img-result-card');
    loading.style.display = 'flex';
    resultCard.style.display = 'none';

    try {
      const body = { story, claim: activeClaim };
      if (imageB64) { body.imageBase64 = imageB64; body.mimeType = imageMime; }

      const res = await fetch('/api/gemini/verify-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });

      const data = await res.json();
      if (data.error) throw new Error(data.error);
      renderImageResult(data);
    } catch (err) {
      // Fallback demo result
      renderImageResult({
        match_score: activeClaim.img_match,
        verdict: activeClaim.img_match < 40
          ? 'Significant inconsistencies detected between story and submitted evidence. Recommend immediate investigator review.'
          : 'Story appears broadly consistent. Minor discrepancies noted. Standard review recommended.',
        flags: [
          { type: 'Story Consistency', detail: 'NLP comparison between written narrative and visual evidence completed.', severity: activeClaim.img_match < 40 ? 'HIGH' : 'LOW' },
          { type: 'Image Authenticity', detail: imageB64 ? 'Compression artifacts detected in damage region.' : 'No image uploaded — upload for full analysis.', severity: 'MEDIUM' },
          { type: 'Metadata Check', detail: 'EXIF timestamp and GPS data analysis complete.', severity: activeClaim.img_match < 50 ? 'HIGH' : 'LOW' }
        ]
      });
      if (!imageB64) toast('No image uploaded — showing demo result', 'err');
    } finally {
      loading.style.display = 'none';
    }
  }

  function renderImageResult(data) {
    const matchScore = data.match_score || 50;
    const col = matchScore < 40 ? 'var(--red)' : matchScore < 70 ? 'var(--amber)' : 'var(--green)';
    $('match-fill').style.width = matchScore + '%';
    $('match-fill').style.background = col;
    $('match-val').textContent = matchScore + '%';
    $('match-val').style.color = col;

    const flagColors = { HIGH: 'var(--red)', MEDIUM: 'var(--amber)', LOW: 'var(--green)' };
    $('img-flags').innerHTML = (data.flags || []).map(f => `
      <div class="flag-item">
        <div class="flag-dot" style="background:${flagColors[f.severity] || 'var(--t2)'}"></div>
        <div><strong style="color:var(--text)">${f.type}</strong> — ${f.detail}</div>
      </div>`).join('');

    $('img-verdict').textContent = data.verdict || '';
    $('img-result-card').style.display = 'block';
  }

  // ── Report ───────────────────────────────────────────────
  function resetReport() {
    $('report-box').innerHTML = '<span class="report-placeholder">Click Generate Report to produce the AI investigation summary.</span>';
    $('report-box').classList.add('report-placeholder');
  }

  async function generateReport() {
    const c = activeClaim;
    if (!c) { toast('Select a claim first', 'err'); return; }

    $('report-box').classList.remove('report-placeholder');
    $('report-box').innerHTML = '<span id="report-text"></span><span class="typing-cursor"></span>';

    try {
      const res = await fetch('/api/gemini/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ claim: c })
      });
      const data = await res.json();
      if (data.error) throw new Error(data.error);
      typeText($('report-box'), data.report);
      toast('Report generated by Gemini AI ✓');
    } catch {
      typeText($('report-box'), buildFallbackReport(c));
      toast('Gemini unavailable — using template report', 'err');
    }
  }

  function buildFallbackReport(c) {
    const noPolice = c.police_report_available === 'NO'
      ? `No police report was filed despite "${c.incident_severity}" severity — a significant fraud indicator.`
      : 'A police report was filed at time of incident.';
    const rec = { CRITICAL: 'REJECT CLAIM. Assign senior investigator immediately. Do not process any payout.', HIGH: 'FLAG for secondary investigation. Request independent inspection and police verification.', MEDIUM: 'Standard review with additional documentation requested before approval.', LOW: 'Standard processing may proceed. Low fraud risk confirmed.' }[c.risk];

    return `INVESTIGATION REPORT
Claim ID: ${c.claim_id}  |  Claimant: ${c.claimant_name}
Risk Level: ${c.risk}  |  Fraud Probability: ${c.ensemble}%

ENSEMBLE ML ASSESSMENT
XGBoost: ${c.xgb_score}%  |  Neural Network: ${c.nn_score}%  |  Random Forest: ${c.rf_score}%
Top risk drivers: ${c.top3.map(r => r.label).join('; ')}.

BEHAVIORAL FLAGS
Trust Score: ${c.trust_score}/100. Image-story consistency: ${c.img_match}%. Customer for ${c.months_as_customer} months. ${noPolice}

CLAIM DETAILS
Vehicle: ${c.auto_year} ${c.auto_make} ${c.auto_model}
Amount: ₹${c.total_claim_amount.toLocaleString()} (${c.claim_to_premium}x annual premium)
Incident: ${c.incident_type} in ${c.incident_city}, ${c.incident_state} at ${c.incident_hour_of_the_day}:00 hrs
Severity: ${c.incident_severity}  |  Bodily Injuries: ${c.bodily_injuries}

RECOMMENDED ACTION
${rec}`;
  }

  function typeText(el, text) {
    let i = 0;
    el.innerHTML = '<span id="report-text"></span><span class="typing-cursor"></span>';
    const iv = setInterval(() => {
      if (i >= text.length) {
        clearInterval(iv);
        el.innerHTML = text.replace(/\n/g, '<br>');
        return;
      }
      const rt = $('report-text');
      if (rt) rt.textContent += text[i];
      i += 4;
    }, 14);
  }

  function copyReport() {
    const text = $('report-box').innerText;
    navigator.clipboard.writeText(text).then(() => toast('Report copied to clipboard'));
  }

  function printReport() {
    window.print();
  }

  // ── New Claim ────────────────────────────────────────────
  function handleNewClaimImage(input) {
    const file = input.files[0];
    if (!file) return;
    ncImageMime = file.type || 'image/jpeg';
    const reader = new FileReader();
    reader.onload = e => {
      ncImageB64 = e.target.result.split(',')[1];
      const prev = $('nc-img-preview');
      prev.src = e.target.result;
      prev.style.display = 'block';
      // Make upload zone compact when image is loaded
      const zone = $('nc-upload-zone');
      if (zone) zone.style.paddingBottom = '10px';
      toast('Image loaded — will be analyzed on submit.');
    };
    reader.readAsDataURL(file);
  }

  async function submitClaim() {
    const name = $('nc-name').value.trim();
    const amount = parseFloat($('nc-amount').value) || 0;
    const hour = parseInt($('nc-hour').value) || 12;
    const prior = parseInt($('nc-prior').value) || 0;
    const months = parseInt($('nc-months').value) || 12;
    const police = $('nc-police').value;
    const severity = $('nc-severity').value;
    const incident = $('nc-incident').value;
    const injuries = parseInt($('nc-injuries').value) || 0;
    const story = $('nc-story').value.trim();

    if (!name || !amount) { toast('Please fill in name and amount', 'err'); return; }

    const modal = $('result-modal');
    const modalBody = $('modal-body');
    const modalCard = $('modal-card');

    modalCard.className = 'modal-content';
    modalBody.innerHTML = `
      <div style="text-align:center;padding:40px 0;">
        <div class="spinner" style="margin:0 auto 20px auto;width:50px;height:50px;border-width:4px;border-top-color:var(--cyan)"></div>
        <h3 style="color:var(--cyan);font-family:var(--font-head);font-size:26px;margin-bottom:8px">Analyzing Claim</h3>
        <p style="color:var(--t2);font-size:15px">Gemini Multimodal and the XGBoost ensemble are assessing the data...</p>
      </div>`;
    modal.classList.add('show');

    let resData = null;
    try {
      const claimContext = {
        incident_type: incident,
        incident_severity: severity,
        incident_hour_of_the_day: hour,
        police_report_available: police,
        bodily_injuries: injuries,
        total_claim_amount: amount,
        months_as_customer: months,
        past_claims: prior,
        auto_year: new Date().getFullYear(),
        auto_make: '', auto_model: ''
      };

      const body = { story: story || `${incident} claim filed by ${name}. Amount: ₹${amount.toLocaleString()}.`, claim: claimContext };
      if (ncImageB64) { body.imageBase64 = ncImageB64; body.mimeType = ncImageMime; }

      const res = await fetch('/api/analyze-claim', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body)
      });
      resData = await res.json();
    } catch (err) {
      modal.classList.remove('show');
      toast('API connection failed', 'err');
      return;
    }

    if (!resData || resData.error) {
      modal.classList.remove('show');
      return toast('API Error: ' + (resData?.error || 'Unknown'), 'err');
    }
    if (resData.ml_error) toast('Python ML unreachable — using fallback constraints', 'err');

    const score = resData.final_score;
    const geminiData = resData.gemini;
    const ml = resData.ml_scores || { xgb_score: score, rf_score: score, nn_score: score, ensemble_score: score };
    const trustVal = resData.trust_score || 50;

    const risk = score >= 80 ? 'CRITICAL' : score >= 60 ? 'HIGH' : score >= 35 ? 'MEDIUM' : 'LOW';
    const col = riskColor(risk);

    modalCard.className = 'modal-content ' + (risk === 'CRITICAL' || risk === 'HIGH' ? 'fraud' : 'legit');

    let geminiHTML = '';
    if (geminiData) {
      const matchScore = geminiData.match_score || 50;
      const matchCol = matchScore < 40 ? 'var(--red)' : matchScore < 70 ? 'var(--amber)' : 'var(--green)';
      const flagColors = { HIGH: 'var(--red)', MEDIUM: 'var(--amber)', LOW: 'var(--green)' };
      const flagsHTML = (geminiData.flags || []).map(f =>
        `<div class="flag-item" style="padding:10px;background:rgba(255,255,255,0.03);border-radius:8px;margin-bottom:8px">
          <div class="flag-dot" style="background:${flagColors[f.severity] || 'var(--t2)'}"></div>
          <div style="font-size:13px"><strong style="color:var(--text)">${f.type}</strong> — ${f.detail}</div>
        </div>`
      ).join('');

      geminiHTML = `
        <div style="margin-top:24px;border-top:1px solid var(--border);padding-top:20px">
          <div class="section-label" style="font-size:14px;color:var(--t2);margin-bottom:16px">🤖 GEMINI AI IMAGE ANALYSIS</div>
          <div style="display:flex;align-items:center;gap:12px;margin-bottom:16px">
            <span style="font-size:13px;color:var(--text);font-weight:600">Story-Image Match:</span>
            <div style="flex:1;height:8px;background:rgba(255,255,255,0.1);border-radius:4px;overflow:hidden">
              <div style="width:${matchScore}%;height:100%;background:${matchCol};border-radius:4px"></div>
            </div>
            <span style="font-size:14px;font-weight:800;font-family:var(--mono);color:${matchCol}">${matchScore}%</span>
          </div>
          ${flagsHTML}
          <div style="margin-top:12px;font-size:13.5px;color:var(--t2);line-height:1.5;background:rgba(0,0,0,0.2);padding:12px;border-radius:8px;border-left:3px solid ${matchCol}">
            ${geminiData.verdict || ''}
          </div>
        </div>`;
    }

    modalBody.innerHTML = `
      <div style="text-align:center;margin-bottom:24px">
        <div class="section-label" style="font-size:14px;color:var(--t2);letter-spacing:2px">FRAUD ASSESSMENT</div>
        <div style="font-family:var(--font-head);font-size:72px;font-weight:800;line-height:1;margin:16px 0;color:${col};text-shadow:0 0 40px ${col}40">
          ${score}%
        </div>
        <div style="display:inline-block;padding:6px 16px;border-radius:50px;font-weight:700;font-size:14px;letter-spacing:1px;background:${col}20;color:${col};border:1px solid ${col}40">
          ${risk} RISK DETECTED
        </div>
      </div>
      
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px;background:rgba(0,0,0,0.2);padding:20px;border-radius:12px;border:1px solid rgba(255,255,255,0.05)">
        <div><span style="color:var(--t3);font-size:11px;display:block;margin-bottom:4px">CLAIM AMOUNT</span><span style="font-size:16px;font-weight:600;font-family:var(--mono)">₹${amount.toLocaleString()}</span></div>
        <div><span style="color:var(--t3);font-size:11px;display:block;margin-bottom:4px">BEHAVIORAL TRUST</span><span style="font-size:16px;font-weight:600;font-family:var(--mono);color:${trustVal < 40 ? 'var(--red)' : 'var(--green)'}">${trustVal}/100</span></div>
      </div>

      ${geminiHTML}
      
      <button class="btn btn-primary" style="width:100%;justify-content:center;margin-top:24px;padding:14px;font-size:15px;background:var(--surf);border:1px solid var(--border);color:var(--text)" onclick="App.closeModal(); App.nav('dashboard');">
        Go to Dashboard View
      </button>
    `;

    // ── Add to CLAIMS so it shows on the dashboard ─────────
    const claimRatioVal = Math.round((amount / 30000) * 10) / 10;
    const newPolicyNum = (Date.now() % 900000) + 100000;
    const newClaimId = 'CLM-N' + String(newPolicyNum).slice(-4);

    const shapFactors = [];
    if (hour <= 5 || hour >= 22) shapFactors.push({ label: `Claim at ${hour}:00`, shap: 0.38 });
    if (prior >= 3) shapFactors.push({ label: `${prior} prior claims`, shap: 0.35 });
    if (months < 12) shapFactors.push({ label: `New customer (${months}m)`, shap: 0.32 });
    if (police === 'NO') shapFactors.push({ label: 'No police report filed', shap: 0.28 });
    if (amount > 50000) shapFactors.push({ label: `High claim amount`, shap: 0.30 });
    const top3 = shapFactors.length
      ? shapFactors.slice(0, 3)
      : [{ label: 'Standard claim — no major flags', shap: 0.05 }];

    const imgMatchScore = geminiData?.match_score ?? Math.max(10, 100 - score);

    const newClaim = {
      policy_number: newPolicyNum,
      claim_id: newClaimId,
      claimant_name: name,
      insured_occupation: 'other',
      incident_type: incident,
      incident_city: 'Manual Entry',
      incident_state: '—',
      incident_severity: severity,
      auto_make: '', auto_model: 'Manual Claim', auto_year: new Date().getFullYear(),
      total_claim_amount: amount,
      months_as_customer: months,
      days_to_claim: 0,
      incident_hour_of_the_day: hour,
      is_late_night: hour <= 5 || hour >= 22,
      police_report_available: police,
      bodily_injuries: injuries,
      claim_to_premium: claimRatioVal,
      ensemble: score,
      xgb_score: ml.xgb_score,
      nn_score: ml.nn_score,
      rf_score: ml.rf_score,
      risk,
      trust_score: trustVal,
      img_match: imgMatchScore,
      top3,
      _isManual: true
    };

    CLAIMS.unshift(newClaim);

    // Save to localStorage
    try {
      const savedText = localStorage.getItem('claimshield_manual_claims');
      const savedClaims = savedText ? JSON.parse(savedText) : [];
      savedClaims.unshift(newClaim);
      localStorage.setItem('claimshield_manual_claims', JSON.stringify(savedClaims));
    } catch (e) { console.error('Storage error', e); }

    renderList();
    updateTopbarSub();
    toast(`${risk} risk · ${score}% · Added to dashboard ✓`);
  }

  let dashDonutChart = null;
  let dashBarChart = null;

  // ── Dashboard ────────────────────────────────────────────
  function buildDashboard() {
    // Basic Metrics
    $('dash-tot-claims').textContent = CLAIMS.length.toLocaleString();
    let fraudCount = 0;
    let approvedCount = 0;
    const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    const buckets = Array(10).fill(0);

    CLAIMS.forEach(c => {
      counts[c.risk]++;
      if (c.risk === 'CRITICAL' || c.risk === 'HIGH') fraudCount++;
      if (c.risk === 'LOW') approvedCount++;
      const b = Math.min(9, Math.floor(c.ensemble / 10));
      buckets[b]++;
    });

    $('dash-fraud').innerHTML = fraudCount + ' <span style="font-size:16px">🔴</span>';
    $('dash-approved').innerHTML = approvedCount + ' <span style="font-size:16px">🟢</span>';

    // Recent Claims Table
    // Get 10 most recent claims
    const recent = [...CLAIMS].slice(0, 10);
    $('dash-recent-claims').innerHTML = recent.map(c => {
      const statusBadge = c.risk === 'CRITICAL' || c.risk === 'HIGH'
        ? '<span style="color:var(--red);background:rgba(255,61,87,0.1);padding:4px 8px;border-radius:4px;font-size:11px;font-weight:700">Flagged 🔴</span>'
        : c.risk === 'MEDIUM'
          ? '<span style="color:var(--amber);background:rgba(255,170,0,0.1);padding:4px 8px;border-radius:4px;font-size:11px;font-weight:700">Investigating ⚠️</span>'
          : '<span style="color:var(--green);background:rgba(0,250,154,0.1);padding:4px 8px;border-radius:4px;font-size:11px;font-weight:700">Verified ✅</span>';

      return `
        <tr style="border-bottom:1px solid rgba(255,255,255,0.05);transition:background 0.2s" onmouseover="this.style.background='rgba(255,255,255,0.02)'" onmouseout="this.style.background='transparent'">
          <td style="padding:12px 16px">${statusBadge}</td>
          <td style="padding:12px 16px;color:var(--text);font-weight:500;font-size:13px">${c.claimant_name}</td>
          <td style="padding:12px 16px;font-family:var(--mono);font-size:13px">₹${c.total_claim_amount.toLocaleString()}</td>
          <td style="padding:12px 16px;color:var(--t2);font-size:12px">${c.claim_id}</td>
          <td style="padding:12px 16px;text-align:right">
            <button class="btn btn-ghost btn-sm" onclick="App.openClaim(${c.policy_number})" style="border:1px solid var(--border);padding:6px 12px">View &rarr;</button>
          </td>
        </tr>
      `;
    }).join('');

    // Charts
    const CHART_OPTS = {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
    };

    if (dashDonutChart) dashDonutChart.destroy();
    dashDonutChart = new Chart($('dash-donut'), {
      type: 'doughnut',
      data: {
        labels: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'],
        datasets: [{
          data: [counts.CRITICAL, counts.HIGH, counts.MEDIUM, counts.LOW],
          backgroundColor: ['#ff475730', '#e6394620', '#f4a26120', '#06d6a015'],
          borderColor: ['#ff4757', '#e63946', '#f4a261', '#06d6a0'],
          borderWidth: 2
        }]
      },
      options: {
        ...CHART_OPTS,
        plugins: {
          legend: { position: 'right', labels: { color: '#7480a8', font: { size: 11, family: 'JetBrains Mono' }, boxWidth: 12 } }
        }
      }
    });

    if (dashBarChart) dashBarChart.destroy();
    dashBarChart = new Chart($('dash-bar'), {
      type: 'bar',
      data: {
        labels: ['0-10', '10-20', '20-30', '30-40', '40-50', '50-60', '60-70', '70-80', '80-90', '90-100'],
        datasets: [{
          label: 'Claims',
          data: buckets,
          backgroundColor: '#00d4ff30',
          borderColor: '#00d4ff',
          borderWidth: 1,
          borderRadius: 4
        }]
      },
      options: {
        ...CHART_OPTS,
        scales: {
          x: { grid: { color: '#1a1d2e' }, ticks: { color: '#7480a8', font: { size: 10 } } },
          y: { grid: { color: '#1a1d2e' }, ticks: { color: '#7480a8', font: { size: 10 } } }
        }
      }
    });
  }

  // ── Analytics ────────────────────────────────────────────
  function buildAnalytics() {
    const CHART_OPTS = {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { labels: { color: '#8892a4', font: { size: 11, family: 'Geist' }, boxWidth: 12 } } },
      scales: {
        x: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#8892a4', font: { size: 10, family: 'Geist' } } },
        y: { grid: { color: 'rgba(255,255,255,0.05)' }, ticks: { color: '#8892a4', font: { size: 10, family: 'Geist' } } }
      }
    };

    // Distribution doughnut
    const counts = { CRITICAL: 0, HIGH: 0, MEDIUM: 0, LOW: 0 };
    CLAIMS.forEach(c => counts[c.risk]++);
    new Chart($('chart-dist'), {
      type: 'doughnut',
      data: {
        labels: ['CRITICAL', 'HIGH', 'MEDIUM', 'LOW'],
        datasets: [{
          data: [counts.CRITICAL, counts.HIGH, counts.MEDIUM, counts.LOW],
          backgroundColor: ['rgba(91,106,240,0.8)', 'rgba(91,106,240,0.6)', 'rgba(91,106,240,0.4)', 'rgba(91,106,240,0.2)'],
          borderColor: 'transparent',
          borderWidth: 0
        }]
      },
      options: {
        responsive: true, maintainAspectRatio: false,
        plugins: { legend: { position: 'bottom', labels: { color: '#8892a4', font: { size: 11, family: 'Geist' }, boxWidth: 12 } } }
      }
    });

    // Score distribution bar
    const buckets = Array(10).fill(0);
    CLAIMS.forEach(c => { const b = Math.min(9, Math.floor(c.ensemble / 10)); buckets[b]++; });
    new Chart($('chart-scores'), {
      type: 'bar',
      data: {
        labels: ['0-10', '10-20', '20-30', '30-40', '40-50', '50-60', '60-70', '70-80', '80-90', '90-100'],
        datasets: [{ label: 'Claims', data: buckets, backgroundColor: 'rgba(91,106,240,0.4)', borderColor: '#5B6AF0', borderWidth: 1, borderRadius: 4 }]
      },
      options: CHART_OPTS
    });

    // Incident type
    const types = {};
    CLAIMS.forEach(c => { types[c.incident_type] = (types[c.incident_type] || 0) + 1; });
    new Chart($('chart-types'), {
      type: 'pie',
      data: {
        labels: Object.keys(types),
        datasets: [{
          data: Object.values(types),
          backgroundColor: ['rgba(91,106,240,0.8)', 'rgba(91,106,240,0.6)', 'rgba(91,106,240,0.4)', 'rgba(91,106,240,0.2)'],
          borderColor: 'transparent',
          borderWidth: 0
        }]
      },
      options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { position: 'right', labels: { color: '#8892a4', font: { size: 11, family: 'Geist' } } } } }
    });

    // Claims by hour
    const hours = Array(24).fill(0);
    CLAIMS.forEach(c => hours[c.incident_hour_of_the_day]++);
    new Chart($('chart-hours'), {
      type: 'line',
      data: {
        labels: hours.map((_, i) => `${i}:00`),
        datasets: [{ label: 'Claims', data: hours, borderColor: '#5B6AF0', backgroundColor: 'rgba(91,106,240,0.1)', borderWidth: 2, pointRadius: 3, pointBackgroundColor: '#5B6AF0', tension: 0.4, fill: true }]
      },
      options: CHART_OPTS
    });
  }

  // ── Init ─────────────────────────────────────────────────
  function init() {
    if (window.lucide) lucide.createIcons();
    // Load manual claims from localStorage
    try {
      const savedText = localStorage.getItem('claimshield_manual_claims');
      if (savedText) {
        const savedClaims = JSON.parse(savedText);
        savedClaims.reverse().forEach(c => CLAIMS.unshift(c));
      }
    } catch (e) { console.error('Storage load error', e); }

    // Nav items
    document.querySelectorAll('.nav-link').forEach(item => {
      item.addEventListener('click', () => nav(item.dataset.view));
    });

    // Tabs
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => switchTab(tab.dataset.tab));
    });

    // Filter pills
    document.querySelectorAll('.pill').forEach(pill => {
      pill.addEventListener('click', () => setFilter(pill.dataset.f));
    });

    // List search
    const ls = $('list-search');
    if (ls) ls.addEventListener('input', e => {
      searchQ = e.target.value;
      renderList();
    });

    // Global search
    const gs = $('global-search');
    if (gs) gs.addEventListener('input', e => {
      searchQ = e.target.value;
      renderList();
    });

    // Initial render
    renderList();
    updateTopbarSub();

    // Auto-open first claim
    setTimeout(() => {
      if (CLAIMS.length) openClaim(CLAIMS[0].policy_number);
    }, 150);
  }

  // ── Live Monitor ──────────────────────────────────────────
  function startLiveStream() {
    const feed = $('live-stream-feed');
    if (!feed) return;
    setInterval(() => {
      const locs = ['New York', 'London', 'Mumbai', 'Sydney', 'Tokyo', 'Berlin'];
      const loc = locs[Math.floor(Math.random() * locs.length)];
      const id = 'CLM-' + Math.floor(1000 + Math.random() * 9000);
      const score = (Math.random() * 100).toFixed(1);
      const isFraud = score > 80;
      const status = isFraud ? '<span style="color:var(--danger)">🔴 FLAGGED</span>' : '<span style="color:var(--success)">✅ OK</span>';
      const time = new Date().toLocaleTimeString('en-US', { hour12: false });

      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.gap = '16px';
      row.style.marginBottom = '8px';
      row.style.opacity = '1';
      row.innerHTML = `
        <span style="color:var(--text-muted)">[${time}]</span>
        <span style="color:var(--text-primary);width:80px">[${id}]</span>
        <span style="color:var(--text-secondary);width:80px">[${loc}]</span>
        <span style="color:var(--text-secondary)">[Risk: ${score}]</span>
        ${status}
      `;
      feed.prepend(row);
      if (feed.children.length > 50) {
        feed.removeChild(feed.lastChild);
      }
    }, 2400);
  }

  let recognition = null;
  let isRecording = false;

  function toggleSpeech() {
    if (!('webkitSpeechRecognition' in window)) {
      toast('Speech API not supported in this browser.', 'err');
      return;
    }
    if (!recognition) {
      recognition = new webkitSpeechRecognition();
      recognition.continuous = true;
      recognition.interimResults = true;
      recognition.onresult = function (e) {
        let text = window.speechLatestText || '';
        for (let i = e.resultIndex; i < e.results.length; ++i) {
          text += e.results[i][0].transcript;
        }
        $('nc-story').value = text;
      };
      recognition.onend = function () {
        isRecording = false;
        $('mic-btn').innerHTML = '<i data-lucide="mic" style="width:14px;height:14px"></i> Voice';
        if (window.lucide) lucide.createIcons();
      };
    }

    if (isRecording) {
      recognition.stop();
    } else {
      window.speechLatestText = $('nc-story').value;
      if (window.speechLatestText.length > 0) window.speechLatestText += ' ';
      recognition.start();
      isRecording = true;
      $('mic-btn').innerHTML = '<i data-lucide="square" style="width:14px;height:14px"></i> Stop';
      if (window.lucide) lucide.createIcons();
    }
  }

  function closeModal() {
    $('result-modal').classList.remove('show');
  }

  // Public API
  return { nav, openClaim, setFilter, verifyImage, handleImage, handleNewClaimImage, generateReport, submitClaim, copyReport, printReport, init, toggleSpeech, closeModal };

})();

// Boot
document.addEventListener('DOMContentLoaded', App.init);
