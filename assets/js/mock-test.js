(() => {
  "use strict";

  const SUPABASE_URL = "https://aayzpcfryixauwsytphd.supabase.co";
  const SUPABASE_KEY = "sb_publishable_hdrTlMQ0yEIzHYzJMOBDIQ_u0rWfRNz";
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

  const ACTIVE_KEY = "drillgre_active_mock_v1";
  const DRAFT_KEY = "drillgre_mock_answers_v1";
  const VISITOR_KEY = "drillgre_guest_visitor_key_v1";
  const GUEST_USED_KEY = "drillgre_guest_mocks_used_v1";
  const TIMING_MODE_KEY = "drillgre_mock_timing_mode_v1";
  const STANDARD_SECONDS = {1:21*60, 2:26*60};
  const $ = id => document.getElementById(id);
  let active = null;
  let currentQuestions = [];
  let currentQuestionIndex = 0;
  let markedQuestions = new Set();
  let guessedQuestions = new Set();
  let reviewFlaggedQuestions = new Set();
  let timerInterval = null;
  let timerSubmitting = false;
  let submissionInProgress = false;
  let trackedQuestionId = null;
  let trackedQuestionStartedAt = 0;
  let questionVisibility = new Map();
  let questionObserver = null;


  function showExamDialog(message,{title="DrillGRE",confirmLabel="Continue",cancelLabel="Cancel",showCancel=true}={}) {
    return new Promise(resolve => {
      const backdrop=document.createElement("div");
      backdrop.className="exam-dialog-backdrop";
      backdrop.innerHTML='<section class="exam-dialog" role="dialog" aria-modal="true" aria-labelledby="examDialogTitle"><div class="exam-dialog-head" id="examDialogTitle"></div><div class="exam-dialog-body"></div><div class="exam-dialog-actions"><button type="button" data-dialog-cancel></button><button type="button" class="primary" data-dialog-confirm></button></div></section>';
      backdrop.querySelector(".exam-dialog-head").textContent=title;
      backdrop.querySelector(".exam-dialog-body").textContent=message;
      const cancel=backdrop.querySelector("[data-dialog-cancel]"),yes=backdrop.querySelector("[data-dialog-confirm]");
      cancel.textContent=cancelLabel;yes.textContent=confirmLabel;cancel.hidden=!showCancel;
      const finish=value=>{document.removeEventListener("keydown",onKey);backdrop.remove();resolve(value);};
      const onKey=e=>{if(e.key==="Escape"){e.preventDefault();finish(false);}if(e.key==="Enter"){e.preventDefault();finish(true);}};
      cancel.addEventListener("click",()=>finish(false));yes.addEventListener("click",()=>finish(true));
      backdrop.addEventListener("click",e=>{if(e.target===backdrop)finish(false);});
      document.addEventListener("keydown",onKey);document.body.appendChild(backdrop);yes.focus();
    });
  }
  function setupProfessionalCalculator(displayId,keysId,transferSelector) {
    const display=$(displayId),keysNode=$(keysId);
    const keys=["MR","MC","M+","(",")","7","8","9","÷","C","4","5","6","×","CE","1","2","3","−","√","±","0",".","+","=","Transfer Display"];
    keysNode.innerHTML=keys.map(key=>'<button type="button" data-calc-key="'+key+'" '+(key==="Transfer Display"?'class="transfer-display"':"")+'>'+key+'</button>').join("");
    let expression="",memory=0;
    const show=value=>{display.value=String(value);};
    function evaluate(source) {
      const normalized=String(source).replace(/×/g,"*").replace(/÷/g,"/").replace(/−/g,"-").replace(/,/g,"");
      if(!normalized.trim()||!/^[0-9+*/().\-\s]+$/.test(normalized))throw new Error("Enter a valid calculation.");
      const tokens=normalized.match(/\d+(?:\.\d*)?|\.\d+|[()+*/-]/g)||[];let pos=0;
      function atom(){const t=tokens[pos++];if(t==="("){const v=expr();if(tokens[pos++]!==")")throw new Error("Check the parentheses.");return v;}if(t==="-")return -atom();if(t==="+")return atom();const n=Number(t);if(!Number.isFinite(n))throw new Error("Invalid number.");return n;}
      function term(){let v=atom();while(tokens[pos]==="*"||tokens[pos]==="/"){const op=tokens[pos++],n=atom();v=op==="*"?v*n:v/n;}return v;}
      function expr(){let v=term();while(tokens[pos]==="+"||tokens[pos]==="-"){const op=tokens[pos++],n=term();v=op==="+"?v+n:v-n;}return v;}
      const result=expr();if(pos!==tokens.length||!Number.isFinite(result))throw new Error("Check the calculation.");return result;
    }
    const format=n=>Number(n.toPrecision(12)).toString();
    function currentValue(){return evaluate(expression);}
    keysNode.addEventListener("click",async event=>{
      const key=event.target.closest("button")?.dataset.calcKey;if(!key)return;
      try{
        if(key==="C"){expression="";show("0");return;}
        if(key==="CE"){expression=expression.replace(/(?:\d+\.?\d*|\.\d+)$/,"");show(expression||"0");return;}
        if(key==="MR"){expression=format(memory);show(expression);return;}
        if(key==="MC"){memory=0;return;}
        if(key==="M+"){memory+=expression?currentValue():Number(display.value)||0;return;}
        if(key==="√"){const n=expression?currentValue():(Number(display.value)||0);if(n<0)throw new Error("Square root requires a non-negative number.");expression=format(Math.sqrt(n));show(expression);return;}
        if(key==="±"){const n=expression?currentValue():(Number(display.value)||0);expression=format(-n);show(expression);return;}
        if(key==="="){expression=format(currentValue());show(expression);return;}
        if(key==="Transfer Display"){
          const value=expression?format(currentValue()):"0",target=document.querySelector(transferSelector);
          if(!target){await showExamDialog("This question does not have a numeric-entry field. Select a numeric-entry question to transfer the calculator result.",{title:"Transfer Display",confirmLabel:"OK",showCancel:false});return;}
          target.value=value;target.dispatchEvent(new Event("input",{bubbles:true}));target.dispatchEvent(new Event("change",{bubbles:true}));target.focus();return;
        }
        expression+=key;show(expression);
      }catch(error){await showExamDialog(error.message||"Unable to complete this calculation.",{title:"Calculator",confirmLabel:"OK",showCancel:false});}
    });
    const panel=keysNode.closest(".ets-calculator,.exam-calculator");
    panel?.addEventListener("keydown",event=>{
      if(event.key==="Escape"){panel.hidden=true;return;}
      if(/^[0-9.]$/.test(event.key)){expression+=event.key;show(expression);}
      else if(["+","-","*","/","(",")"].includes(event.key)){expression+=event.key==="*"?"×":event.key==="/"?"÷":event.key;show(expression);}
      else if(event.key==="Enter"){try{expression=format(currentValue());show(expression);}catch{}}
      else if(event.key==="Backspace"){expression=expression.slice(0,-1);show(expression||"0");}
    });
    show("0");
  }

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"
  }[ch]));

  function token() {
    return crypto.randomUUID() + "-" + crypto.randomUUID();
  }

  function visitorKey() {
    let key = localStorage.getItem(VISITOR_KEY);
    if (!key || key.length < 32) {
      key = crypto.randomUUID() + "-" + crypto.randomUUID();
      localStorage.setItem(VISITOR_KEY, key);
    }
    return key;
  }

  function timingMode() {
    return active?.timing_mode || $("timingMode")?.value || localStorage.getItem(TIMING_MODE_KEY) || "standard";
  }
  function timingMultiplier(mode) {
    return mode === "time_and_half" ? 1.5 : mode === "double" ? 2 : 1;
  }
  function sectionAllowance(section, mode = timingMode()) {
    return mode === "untimed" ? null : Math.round(STANDARD_SECONDS[section] * timingMultiplier(mode));
  }
  function timingModeLabel(mode = timingMode()) {
    return ({standard:"Standard GRE timing",time_and_half:"50% extra time",double:"Double time",untimed:"Untimed practice"})[mode] || "Standard GRE timing";
  }
  function formatDuration(seconds) {
    const safe = Math.max(0, Math.round(Number(seconds) || 0));
    return String(Math.floor(safe / 60)).padStart(2,"0") + ":" + String(safe % 60).padStart(2,"0");
  }
  function persistActive() {
    if (active) localStorage.setItem(ACTIVE_KEY, JSON.stringify(active));
  }
  function flushTrackedQuestion() {
    if (!active || !trackedQuestionId || !trackedQuestionStartedAt) return;
    const elapsed = Math.max(0, (performance.now() - trackedQuestionStartedAt) / 1000);
    active.question_times = active.question_times || {};
    active.question_times[trackedQuestionId] = Number(active.question_times[trackedQuestionId] || 0) + elapsed;
    trackedQuestionStartedAt = performance.now();
    persistActive();
  }
  function stopTrackedQuestion() {
    flushTrackedQuestion();
    trackedQuestionId = null;
    trackedQuestionStartedAt = 0;
  }
  function trackQuestion(questionId) {
    const next = questionId ? String(questionId) : null;
    if (next === trackedQuestionId) return;
    stopTrackedQuestion();
    if (next && !document.hidden && active) {
      trackedQuestionId = next;
      trackedQuestionStartedAt = performance.now();
    }
  }
  function selectVisibleQuestion() {
    if (document.hidden) return trackQuestion(null);
    let bestId = null, bestRatio = 0.18;
    for (const [id, ratio] of questionVisibility.entries()) {
      if (ratio > bestRatio) { bestRatio = ratio; bestId = id; }
    }
    trackQuestion(bestId);
  }
  function setupQuestionTiming() {
    if (questionObserver) questionObserver.disconnect();
    questionObserver = null;
    questionVisibility = new Map();
    stopTrackedQuestion();
    if (!("IntersectionObserver" in window)) return;
    questionObserver = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = entry.target.dataset.qid;
        if (id) questionVisibility.set(String(id), entry.isIntersecting ? entry.intersectionRatio : 0);
      }
      selectVisibleQuestion();
    }, {threshold:[0,0.15,0.25,0.4,0.6,0.8,1]});
    $("questionStack").querySelectorAll(".mock-question[data-qid]").forEach(card => questionObserver.observe(card));
  }
  function questionTimesPayload() {
    flushTrackedQuestion();
    return Object.entries(active?.question_times || {}).map(([question_id,seconds]) => ({
      question_id, seconds:Math.max(0,Math.round(Number(seconds)||0))
    }));
  }
  function updateTimerDisplay() {
    if (!active || !$("sectionTimer")) return;
    const mode = timingMode(), card = $("timerCard");
    card.classList.remove("low-time");
    if (mode === "untimed" || !active.deadline_ts) {
      $("timerLabel").textContent = "Time";
      $("sectionTimer").textContent = "Untimed";
      $("timerModeLabel").textContent = timingModeLabel(mode);
      return;
    }
    const remaining = Math.max(0,Math.ceil((active.deadline_ts-Date.now())/1000));
    $("timerLabel").textContent = "Time remaining";
    $("sectionTimer").textContent = formatDuration(remaining);
    $("timerModeLabel").textContent = timingModeLabel(mode);
    if (remaining <= 300) card.classList.add("low-time");
    return remaining;
  }
  function stopSectionTimer() {
    if (timerInterval) clearInterval(timerInterval);
    timerInterval = null;
  }
  function startSectionTimer() {
    stopSectionTimer();
    timerSubmitting = false;
    const tick = () => {
      flushTrackedQuestion();
      const remaining = updateTimerDisplay();
      persistActive();
      if (remaining !== undefined && remaining <= 0 && !timerSubmitting) {
        timerSubmitting = true;
        stopTrackedQuestion();
        stopSectionTimer();
        setStatus("Time has expired. Submitting this section…");
        submitSection(true);
      }
    };
    tick();
    timerInterval = setInterval(tick,1000);
  }
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) trackQuestion(null);
    else selectVisibleQuestion();
  });

  async function refreshAccessNote(remaining = null) {
    const note = $("mockAccessNote");
    if (!note) return;
    const { data } = await db.auth.getSession();
    if (data.session) {
      note.innerHTML = 'You are signed in. You can create unlimited mock tests. <a href="../dashboard.html">Open your learner dashboard</a>.';
      return;
    }

    const used = Number(localStorage.getItem(GUEST_USED_KEY) || 0);
    const left = remaining === null ? Math.max(0, 2 - used) : remaining;
    if (left > 0) {
      note.innerHTML = `Guest access: ${left} of 2 free mock attempts remaining on this browser. <a href="../account.html">Sign in or create an account</a> for unlimited mocks.`;
    } else {
      note.innerHTML = 'You have used both free mock attempts on this browser. <a href="../account.html">Sign in with email and password</a> to continue with unlimited mocks.';
    }
  }

  function setStatus(text, error=false) {
    $("mockStatus").hidden = !text;
    $("mockStatus").textContent = text;
    $("mockStatus").classList.toggle("error",error);
  }

  function parseOptions(raw) {
    if (Array.isArray(raw)) return raw.map((item,index) => typeof item === "string"
      ? {label:String.fromCharCode(65+index),text:item}
      : item);
    if (typeof raw === "string") {
      try { return parseOptions(JSON.parse(raw)); } catch { return []; }
    }
    return [];
  }

  const categoryLabels = {
    arithmetic: "Arithmetic",
    data_analysis: "Data Analysis",
    algebra: "Algebra",
    geometry: "Geometry"
  };

  function topicLabel(q) {
    const broad = categoryLabels[q.topic_category] || q.topic || "Quantitative Reasoning";
    const sub = String(q.subtopic || "").replaceAll("_", " ");
    return sub ? broad + " · " + sub : broad;
  }

  function sharedStimulusMarkup(q) {
    const figure = q.stimulus_figure_url
      ? `<img class="question-figure" src="${esc(q.stimulus_figure_url)}" alt="${esc(q.stimulus_title || "Shared Data Analysis figure")}" loading="lazy">`
      : "";
    const context = q.stimulus_text
      ? `<p class="stimulus-context">${esc(q.stimulus_text)}</p>`
      : "";
    return `
      <section class="shared-stimulus">
        <div class="stimulus-label">Shared Data Analysis stimulus</div>
        <h3>${esc(q.stimulus_title || "Data set")}</h3>
        ${context}
        ${figure}
        <p class="stimulus-instruction">Use this same figure or data set for the three linked questions immediately below.</p>
      </section>`;
  }

  function questionAnswerMarkup(q) {
    if (q.question_type === "quantitative_comparison") {
      const opts = parseOptions(q.options);
      const a = opts.find(x => /quantity.?a/i.test(x.label || ""))?.text || opts[0]?.text || "";
      const b = opts.find(x => /quantity.?b/i.test(x.label || ""))?.text || opts[1]?.text || "";
      return `
        <div class="qc-comparison">
          <div class="qc-column"><div class="qc-label">Quantity A</div><div class="qc-value">${esc(a)}</div></div>
          <div class="qc-column"><div class="qc-label">Quantity B</div><div class="qc-value">${esc(b)}</div></div>
        </div>
        ${[
          ["A","Quantity A is greater"],
          ["B","Quantity B is greater"],
          ["C","The two quantities are equal"],
          ["D","The relationship cannot be determined"]
        ].map(([value,label])=>`
          <label class="mock-option"><input type="radio" name="q-${esc(q.id)}" value="${value}"><span><b>${value}.</b> ${label}</span></label>
        `).join("")}`;
    }

    if (q.question_type === "numeric_entry") {
      return `<label class="numeric-wrap">Your answer<input class="numeric-answer" id="numeric-${esc(q.id)}" type="number" step="any" inputmode="decimal" placeholder="Enter a number"></label>`;
    }

    const multiple = q.question_type === "multiple_choice_multiple";
    return parseOptions(q.options).map((opt,index) => {
      const value = String(opt.label || String.fromCharCode(65+index));
      return `
        <label class="mock-option">
          <input type="${multiple ? "checkbox" : "radio"}" name="q-${esc(q.id)}" value="${esc(value)}">
          <span><b>${esc(value)}.</b> ${esc(opt.text ?? "")}</span>
        </label>`;
    }).join("");
  }

  function collectResponses() {
    return currentQuestions.map(q => {
      const card = $("questionStack").querySelector('[data-qid="' + CSS.escape(String(q.id)) + '"]');
      if (!card) return null;
      if (q.question_type === "numeric_entry") {
        const value = card.querySelector(".numeric-answer")?.value.trim() || "";
        return value === "" ? null : {question_id:String(q.id),response:value};
      }
      const selected = [...card.querySelectorAll("input:checked")].map(input=>input.value);
      if (!selected.length) return null;
      const response = q.question_type === "multiple_choice_multiple" ? selected : selected[0];
      return {question_id:String(q.id),response};
    }).filter(Boolean);
  }

  function saveDraftResponses() {
    if (!active) return;
    flushTrackedQuestion();
    active.question_times = active.question_times || {};
    persistActive();
    const draft = {
      attempt_id: active.attempt_id,
      status: active.status,
      responses: collectResponses(),
      question_times: active.question_times
    };
    localStorage.setItem(DRAFT_KEY,JSON.stringify(draft));
  }

  function restoreDraftResponses() {
    if (!active) return;
    let draft;
    try { draft = JSON.parse(localStorage.getItem(DRAFT_KEY) || "null"); } catch {}
    if (!draft || draft.attempt_id !== active.attempt_id || draft.status !== active.status) return;

    if (draft.question_times && typeof draft.question_times === "object") {
      active.question_times = draft.question_times;
      persistActive();
    }
    (draft.responses || []).forEach(item => {
      const q = currentQuestions.find(question => String(question.id) === String(item.question_id));
      if (!q) return;
      const card = $("questionStack").querySelector('[data-qid="' + CSS.escape(String(q.id)) + '"]');
      if (!card) return;

      if (q.question_type === "numeric_entry") {
        const field = card.querySelector(".numeric-answer");
        if (field) field.value = String(item.response ?? "");
      } else {
        const values = Array.isArray(item.response) ? item.response.map(String) : [String(item.response)];
        card.querySelectorAll("input").forEach(input => {
          input.checked = values.includes(input.value);
        });
      }
      card.classList.add("answered");
    });
    updateProgress();
  }

  function updateProgress() {
    const answered = [...$("questionStack").querySelectorAll(".mock-question")]
      .filter(card => card.querySelectorAll("input:checked").length > 0 ||
        (card.querySelector(".numeric-answer")?.value.trim() || "") !== "").length;
    $("answeredCount").textContent = answered + " of " + currentQuestions.length + " answered";
    $("progressFill").style.width = (currentQuestions.length ? answered/currentQuestions.length*100 : 0) + "%";
  }

  function renderQuestions(questions) {
    currentQuestions = questions || [];
    $("questionStack").innerHTML = currentQuestions.map((q,index) => {
      const stimulus = q.stimulus_id ? sharedStimulusMarkup(q) : "";
      const individualFigure = !q.stimulus_id && q.figure_url
        ? `<img class="question-figure" src="${esc(q.figure_url)}" alt="Question figure" loading="lazy">`
        : "";
      return `
        <article class="mock-question" data-qid="${esc(q.id)}">
          ${stimulus}
          <div class="question-head"><span class="question-number">Question ${index+1} of ${currentQuestions.length}</span></div>
          <div class="question-prompt">${esc(q.question_text || "")}</div>
          ${individualFigure}
          <div class="answer-area">${questionAnswerMarkup(q)}</div>
        </article>`;
    }).join("");
    $("questionStack").querySelectorAll(".mock-question").forEach(card => {
      card.querySelectorAll("input").forEach(input => {
        const onChange = () => {
          card.classList.toggle("answered",card.querySelectorAll("input:checked").length>0 || (card.querySelector(".numeric-answer")?.value.trim()||"")!=="");
          updateProgress(); updateReviewGrid(); saveDraftResponses();
        };
        input.addEventListener("change",onChange); input.addEventListener("input",onChange);
      });
    });
    restoreDraftResponses();
    currentQuestionIndex = Math.min(currentQuestionIndex,Math.max(0,currentQuestions.length-1));
    showQuestionPage(currentQuestionIndex);
    updateProgress(); updateReviewGrid(); setupQuestionTiming();
  }

  function showQuestionPage(index) {
    if (!currentQuestions.length) return;
    flushTrackedQuestion();
    currentQuestionIndex = Math.max(0,Math.min(index,currentQuestions.length-1));
    const cards = [...$("questionStack").querySelectorAll(".mock-question")];
    cards.forEach((card,i)=>card.classList.toggle("current",i===currentQuestionIndex));
    $("questionPosition").textContent = `Question ${currentQuestionIndex+1} of ${currentQuestions.length}`;
    $("backQuestion").disabled = currentQuestionIndex===0;
    $("nextQuestion").disabled = currentQuestionIndex===currentQuestions.length-1;
    $("markQuestion").classList.toggle("active",markedQuestions.has(String(currentQuestions[currentQuestionIndex].id)));
    $("markQuestion").textContent = markedQuestions.has(String(currentQuestions[currentQuestionIndex].id)) ? "Marked" : "Mark";
    $("flagGuess").classList.toggle("active",guessedQuestions.has(String(currentQuestions[currentQuestionIndex].id)));
    $("flagReview").classList.toggle("active",reviewFlaggedQuestions.has(String(currentQuestions[currentQuestionIndex].id)));
    questionVisibility.clear();
    const qid=String(currentQuestions[currentQuestionIndex].id);
    questionVisibility.set(qid,1);
    trackQuestion(qid);
    updateReviewGrid();
    window.scrollTo({top:0,behavior:"smooth"});
  }

  function updateReviewGrid() {
    const grid=$("reviewGrid");
    if(!grid) return;
    grid.innerHTML=currentQuestions.map((q,i)=>{
      const card=$("questionStack").querySelector('[data-qid="'+CSS.escape(String(q.id))+'"]');
      const answered=!!card && (card.querySelectorAll("input:checked").length>0 || (card.querySelector(".numeric-answer")?.value.trim()||"")!=="");
      const marked=markedQuestions.has(String(q.id));
      return `<button type="button" data-review-index="${i}" class="${answered?"answered":""} ${marked?"marked":""}" aria-label="Question ${i+1}${answered?", answered":", unanswered"}${marked?", marked":""}">${i+1}${marked?" ⚑":""}</button>`;
    }).join("");
    grid.querySelectorAll("button").forEach(button=>button.addEventListener("click",()=>{
      showQuestionPage(Number(button.dataset.reviewIndex)); $("reviewPanel").hidden=true;
    }));
  }

  function displayAttemptSection(data) {
    const previous = active || {};
    const sameSection = Number(previous.section_number) === Number(data.section_number);
    const mode = previous.timing_mode || localStorage.getItem(TIMING_MODE_KEY) || "standard";
    const allowance = sectionAllowance(data.section_number, mode);
    active = {
      attempt_id:data.attempt_id,
      session_token:previous.session_token,
      visitor_key:previous.visitor_key || null,
      status:data.status,
      section_number:data.section_number,
      timing_mode:mode,
      deadline_ts:allowance === null ? null :
        (sameSection && previous.deadline_ts ? previous.deadline_ts : Date.now()+allowance*1000),
      question_times:previous.question_times || {},
      marked_questions:previous.marked_questions || [],
      guessed_questions:previous.guessed_questions || [],
      review_flagged_questions:previous.review_flagged_questions || []
    };
    localStorage.setItem(ACTIVE_KEY,JSON.stringify(active));
    $("introPanel").hidden = true;
    $("resultPanel").hidden = true;
    $("testPanel").hidden = false;
    $("sectionLabel").textContent = "QUANTITATIVE REASONING · SECTION " + data.section_number;
    $("sectionDescription").textContent = "Select one or more answer choices.";
    $("submitSection").textContent = data.section_number === 1 ? "Submit Section 1" : "Finish mock test";
    currentQuestionIndex=0;
    markedQuestions=new Set((active.marked_questions||[]).map(String));
    guessedQuestions=new Set((active.guessed_questions||[]).map(String));
    reviewFlaggedQuestions=new Set((active.review_flagged_questions||[]).map(String));
    renderQuestions(data.questions || []);
    persistActive();
    startSectionTimer();
    setStatus("");
  }

  async function startMock() {
    const sessionToken = token();
    const guestKey = visitorKey();
    const mode = $("timingMode")?.value || localStorage.getItem(TIMING_MODE_KEY) || "standard";
    localStorage.setItem(TIMING_MODE_KEY,mode);
    const { data: sessionData } = await db.auth.getSession();
    const isSignedIn = !!sessionData.session;

    $("startMock").disabled = true;
    $("startMock").textContent = "Preparing questions…";
    setStatus("Preparing your first section. Please wait.");

    const {data,error} = await db.rpc("start_gre_mock",{
      p_session_token:sessionToken,
      p_visitor_key:isSignedIn ? null : guestKey
    });
    $("startMock").disabled = false;
    $("startMock").textContent = "Start Quant mock";

    if(error) {
      if (error.message.includes("used both free mock attempts")) {
        localStorage.setItem(GUEST_USED_KEY, "2");
        await refreshAccessNote(0);
      }
      setStatus(error.message,true);
      return;
    }

    localStorage.removeItem(DRAFT_KEY);
    if (!data.is_authenticated && Number.isFinite(Number(data.guest_attempts_used))) {
      localStorage.setItem(GUEST_USED_KEY, String(data.guest_attempts_used));
    }
    active = {
      attempt_id:data.attempt_id,
      session_token:sessionToken,
      visitor_key:isSignedIn ? null : guestKey,
      status:data.status,
      section_number:1,
      timing_mode:mode,
      deadline_ts:null,
      question_times:{}
    };
    localStorage.setItem(ACTIVE_KEY,JSON.stringify(active));
    await refreshAccessNote(data.guest_attempts_remaining);
    displayAttemptSection(data);
    window.scrollTo({top:0,behavior:"smooth"});
  }

  async function resumeMock() {
    let saved;
    try { saved = JSON.parse(localStorage.getItem(ACTIVE_KEY) || "null"); } catch {}
    if(!saved?.attempt_id || !saved?.session_token) return;

    const { data: sessionData } = await db.auth.getSession();
    const guestKey = saved.visitor_key || (!sessionData.session ? visitorKey() : null);
    setStatus("Resuming your saved mock attempt…");
    const {data,error}=await db.rpc("resume_gre_mock",{
      p_attempt_id:saved.attempt_id,
      p_session_token:saved.session_token,
      p_visitor_key:guestKey
    });

    if(error) {
      localStorage.removeItem(ACTIVE_KEY);
      localStorage.removeItem(DRAFT_KEY);
      setStatus("Your previous mock could not be resumed. You can start a new mock. "+error.message,true);
      await refreshAccessNote();
      return;
    }

    if(data.status==="completed") {
      localStorage.removeItem(ACTIVE_KEY);
      localStorage.removeItem(DRAFT_KEY);
      setStatus("Your previous mock is already completed. Start a new mock to try another set.");
      return;
    }

    active={
      ...saved,
      attempt_id:saved.attempt_id,
      session_token:saved.session_token,
      visitor_key:guestKey,
      status:data.status,
      section_number:saved.section_number || data.section_number,
      timing_mode:saved.timing_mode || localStorage.getItem(TIMING_MODE_KEY) || "standard",
      question_times:saved.question_times || {}
    };
    displayAttemptSection(data);
  }

  async function submitSection(automatic = false) {
    if(!active || submissionInProgress) return;
    stopTrackedQuestion();
    const responses=collectResponses();
    const section=active.status==="section1" ? 1 : 2;
    const prompt=automatic
      ? "Time has expired. Submit this section now?"
      : "Submit this section? You will not be able to return to it after submission.";
    if(!automatic && !(await showExamDialog(prompt,{title:"Submit Section",confirmLabel:"Submit Section"}))) {
      selectVisibleQuestion();
      return;
    }
    submissionInProgress=true;
    stopSectionTimer();
    $("submitSection").disabled=true;
    $("submitSection").textContent=section===1?"Submitting Section 1…":"Calculating score…";
    setStatus("Recording your answers…");

    const rpc=section===1 ? "submit_gre_mock_section1" : "finish_gre_mock";
    const {data,error}=await db.rpc(rpc,{
      p_attempt_id:active.attempt_id,
      p_session_token:active.session_token,
      p_responses:responses,
      p_visitor_key:active.visitor_key || null,
      p_question_times:questionTimesPayload()
    });

    $("submitSection").disabled=false;
    $("submitSection").textContent=section===1?"Submit Section 1":"Finish mock test";
    if(error) {
      submissionInProgress=false;
      setStatus(error.message,true);
      if (!automatic && !(active.deadline_ts && active.deadline_ts <= Date.now())) startSectionTimer();
      return;
    }

    if(section===1) {
      submissionInProgress=false;
      localStorage.removeItem(DRAFT_KEY);
      displayAttemptSection(data);
      window.scrollTo({top:0,behavior:"smooth"});
    } else {
      localStorage.removeItem(ACTIVE_KEY);
      localStorage.removeItem(DRAFT_KEY);
      stopSectionTimer();
      renderResult(data);
      window.scrollTo({top:0,behavior:"smooth"});
    }
  }

  function correctAnswerText(item) {
    const q=item.question;
    const answer=item.correct_answer;
    if(q.question_type==="numeric_entry") {
      return String(answer && typeof answer==="object" ? answer.value : answer ?? "");
    }
    if(Array.isArray(answer)) return answer.join(", ");
    if(q.question_type==="quantitative_comparison") {
      return ({
        A:"Quantity A is greater",
        B:"Quantity B is greater",
        C:"The two quantities are equal",
        D:"The relationship cannot be determined"
      })[String(answer)] || String(answer);
    }
    return String(answer ?? "");
  }

  function answerDisplay(item) {
    if(item.response===null || item.response===undefined) return "Not answered";
    if(Array.isArray(item.response)) return item.response.join(", ");
    return String(item.response);
  }

  function reviewOptionMarkup(question) {
    const options = parseOptions(question.options);
    if (question.question_type === "quantitative_comparison") {
      const a = options.find(x => /quantity.?a/i.test(x.label || ""))?.text || options[0]?.text || "";
      const b = options.find(x => /quantity.?b/i.test(x.label || ""))?.text || options[1]?.text || "";
      return `<div class="qc-comparison">
        <div class="qc-column"><div class="qc-label">Quantity A</div><div class="qc-value">${esc(a)}</div></div>
        <div class="qc-column"><div class="qc-label">Quantity B</div><div class="qc-value">${esc(b)}</div></div>
      </div>`;
    }
    if (!options.length) return "";
    return `<ul>${options.map((option,index)=>`<li><b>${esc(option.label || String.fromCharCode(65+index))}.</b> ${esc(option.text ?? "")}</li>`).join("")}</ul>`;
  }

  const MISTAKE_REASONS = [
    ["conceptual_misunderstanding","Conceptual misunderstanding"],
    ["calculation_error","Calculation error"],
    ["misread_question","Misreading the question"],
    ["time_management","Time management"],
    ["incorrect_strategy","Incorrect strategy"],
    ["careless_error","Careless error"],
    ["other","Other"]
  ];
  function mistakeReasonMarkup(questionId) {
    return '<div class="mock-mistake-reason" data-mistake-question="' + esc(questionId) + '">' +
      '<label>Why did you miss this question?</label><select class="mistake-reason-select"><option value="">Select a reason</option>' +
      MISTAKE_REASONS.map(([value,label]) => '<option value="' + value + '">' + label + '</option>').join("") +
      '</select><button type="button" class="mock-reason-save">Save reason</button><span class="mistake-save-status" aria-live="polite"></span></div>';
  }
  async function saveMistakeReason(questionId,reason,statusNode,button) {
    const {data:sessionData} = await db.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) throw new Error("Sign in to save mistake reasons to your learner dashboard.");
    button.disabled = true;
    const {error} = await db.from("gre_learner_mistake_notes").upsert({
      learner_id:user.id,question_id:String(questionId),reason,updated_at:new Date().toISOString()
    },{onConflict:"learner_id,question_id"});
    if (error) throw error;
    statusNode.textContent = "Saved to your learner dashboard.";
  }

  function renderReview(items) {
    const seenStimuli = new Set();
    $("reviewList").innerHTML=(items||[]).map((item,index)=>{
      const q=item.question||{};
      const embed=videoEmbed(item.explanation_video_url);
      let explanation="";
      if((item.explanation_type==="text"||item.explanation_type==="both")&&item.explanation) {
        explanation+=`<div class="review-explanation">${esc(item.explanation)}</div>`;
      }
      if((item.explanation_type==="video"||item.explanation_type==="both")&&embed) {
        explanation+=`<div class="review-video"><iframe src="${esc(embed)}" title="Question ${index+1} explanation" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>`;
      }
      const stimulus = q.stimulus_id && !seenStimuli.has(String(q.stimulus_id))
        ? (seenStimuli.add(String(q.stimulus_id)), sharedStimulusMarkup(q))
        : "";
      const individualFigure = !q.stimulus_id && q.figure_url
        ? `<img class="question-figure" src="${esc(q.figure_url)}" alt="Question figure">`
        : "";
      return `
        ${stimulus}
        <article class="review-question ${item.is_correct?"right":"wrong"}">
          <div class="question-head"><b>Q${index+1} · Section ${item.section_number}</b><span class="review-time">Time on question: ${formatDuration(item.time_spent_seconds || 0)}</span><strong>${item.is_correct?"Correct":"Incorrect / blank"}</strong></div>
          <p class="question-prompt">${esc(q.question_text||"")}</p>
          ${individualFigure}
          ${reviewOptionMarkup(q)}
          <div class="review-answer"><b>Your answer:</b> ${esc(answerDisplay(item))}<br><b>Correct answer:</b> ${esc(correctAnswerText(item))}</div>
          ${explanation}
          ${!item.is_correct ? mistakeReasonMarkup(q.id) : ""}
        </article>`;
    }).join("");

    $("reviewList").querySelectorAll(".mock-mistake-reason").forEach(box => {
      const button = box.querySelector(".mock-reason-save");
      button.addEventListener("click",async () => {
        const reason = box.querySelector(".mistake-reason-select").value;
        const statusNode = box.querySelector(".mistake-save-status");
        if (!reason) { statusNode.textContent = "Please select a reason."; return; }
        try { await saveMistakeReason(box.dataset.mistakeQuestion,reason,statusNode,button); }
        catch (error) { statusNode.textContent = error.message || "Could not save this reason."; button.disabled = false; }
      });
    });
  }

  function videoEmbed(raw) {
    if(!raw) return "";
    try {
      const u=new URL(raw.trim()); let id="";
      if(u.hostname==="youtu.be") id=u.pathname.split("/").filter(Boolean)[0]||"";
      else if(["youtube.com","www.youtube.com","m.youtube.com","youtube-nocookie.com","www.youtube-nocookie.com"].includes(u.hostname)) {
        if(u.pathname==="/watch") id=u.searchParams.get("v")||"";
        else if(/^\/(embed|shorts)\//.test(u.pathname)) id=u.pathname.split("/")[2]||"";
      }
      return /^[A-Za-z0-9_-]{11}$/.test(id)?"https://www.youtube-nocookie.com/embed/"+id:"";
    } catch { return ""; }
  }

  function renderResult(result) {
    $("testPanel").hidden=true;
    $("introPanel").hidden=true;
    $("resultPanel").hidden=false;
    $("scaledScore").textContent=result.scaled_score;
    $("totalCorrect").textContent=result.total_correct+" / 27";
    $("sectionOneResult").textContent=result.section1_correct+" / 12";
    $("sectionTwoResult").textContent=result.section2_correct+" / 15";
    const totalSeconds=(result.review||[]).reduce((sum,item)=>sum+Number(item.time_spent_seconds||0),0);
    $("totalTimeSpent").textContent=formatDuration(totalSeconds);
    renderReview(result.review);
  }

  $("startMock").addEventListener("click",startMock);
  $("backQuestion").addEventListener("click",()=>showQuestionPage(currentQuestionIndex-1));
  $("nextQuestion").addEventListener("click",()=>showQuestionPage(currentQuestionIndex+1));
  $("markQuestion").addEventListener("click",()=>{
    const id=String(currentQuestions[currentQuestionIndex]?.id); if(!id) return;
    markedQuestions.has(id)?markedQuestions.delete(id):markedQuestions.add(id);
    active.marked_questions=[...markedQuestions]; persistActive(); showQuestionPage(currentQuestionIndex);
  });
  $("flagGuess").addEventListener("click",()=>{
    const id=String(currentQuestions[currentQuestionIndex]?.id); if(!id) return;
    guessedQuestions.has(id)?guessedQuestions.delete(id):guessedQuestions.add(id);
    active.guessed_questions=[...guessedQuestions]; persistActive(); showQuestionPage(currentQuestionIndex);
  });
  $("flagReview").addEventListener("click",()=>{
    const id=String(currentQuestions[currentQuestionIndex]?.id); if(!id) return;
    reviewFlaggedQuestions.has(id)?reviewFlaggedQuestions.delete(id):reviewFlaggedQuestions.add(id);
    active.review_flagged_questions=[...reviewFlaggedQuestions]; persistActive(); showQuestionPage(currentQuestionIndex);
  });
  $("reviewToggle").addEventListener("click",()=>{$("reviewPanel").hidden=!$("reviewPanel").hidden;updateReviewGrid();});
  $("closeReview").addEventListener("click",()=>$("reviewPanel").hidden=true);
  $("reviewSubmit").addEventListener("click",()=>submitSection(false));
  $("quitSave").addEventListener("click",async()=>{
    if(!(await showExamDialog("Your progress will be saved. You can resume this attempt later.",{title:"Quit with Save",confirmLabel:"Save and Quit"}))) return;
    saveDraftResponses(); stopTrackedQuestion(); stopSectionTimer(); location.reload();
  });
  $("hideTimer").addEventListener("click",()=>{
    const hidden=$("sectionTimer").style.visibility==="hidden";
    $("sectionTimer").style.visibility=hidden?"visible":"hidden";
    $("hideTimer").textContent=hidden?"Hide Time":"Show Time";
  });
  $("calculatorToggle").addEventListener("click",()=>{$("calculatorPanel").hidden=!$("calculatorPanel").hidden;});
  $("closeCalculator").addEventListener("click",()=>$("calculatorPanel").hidden=true);
  setupProfessionalCalculator("calculatorDisplay","calculatorKeys",".mock-question.current .numeric-answer");
  $("submitSection").addEventListener("click",()=>submitSection(false));
  if ($("timingMode")) {
    $("timingMode").value=localStorage.getItem(TIMING_MODE_KEY)||"standard";
    $("timingMode").addEventListener("change",()=>localStorage.setItem(TIMING_MODE_KEY,$("timingMode").value));
  }
  $("newMock").addEventListener("click",()=>{
    stopSectionTimer();
    if (questionObserver) questionObserver.disconnect();
    active=null;
    currentQuestions=[];
    trackedQuestionId=null;
    trackedQuestionStartedAt=0;
    timerSubmitting=false;
    submissionInProgress=false;
    $("resultPanel").hidden=true;
    $("introPanel").hidden=false;
    localStorage.removeItem(ACTIVE_KEY);
    localStorage.removeItem(DRAFT_KEY);
    setStatus("");
    refreshAccessNote();
    window.scrollTo({top:0,behavior:"smooth"});
  });

  document.addEventListener("DOMContentLoaded",() => {
    refreshAccessNote();
    resumeMock();
  });
})();