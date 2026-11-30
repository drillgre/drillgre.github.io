(() => {
  "use strict";

  const SUPABASE_URL = "https://aayzpcfryixauwsytphd.supabase.co";
  const SUPABASE_KEY = "sb_publishable_hdrTlMQ0yEIzHYzJMOBDIQ_u0rWfRNz";
  const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
  const $ = id => document.getElementById(id);

  const CATEGORY_LABELS = {
    arithmetic:"Arithmetic",
    data_analysis:"Data Analysis",
    algebra:"Algebra",
    geometry:"Geometry"
  };
  const TYPE_LABELS = {
    multiple_choice_single:"Single answer",
    multiple_choice_multiple:"Multiple answer",
    quantitative_comparison:"Quantitative Comparison",
    numeric_entry:"Numeric entry",
    data_interpretation:"Data interpretation"
  };

  let allQuestions = [];
  let visibleQuestions = [];
  let stimulusById = new Map();
  let completedIds = new Set();
  let progressById = new Map();
  let bookmarkedIds = new Set();
  let attemptCounts = new Map();
  let attemptSuccessRates = new Map();
  let likeCounts = new Map();
  let likedIds = new Set();
  let bookmarkFeatureAvailable = true;
  let attemptCountsAvailable = true;
  let likeFeatureAvailable = true;
  let currentQuestion = null;
  let isGuestUser = false;

  const esc = value => String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
  }[ch]));

  function humanize(value) {
    return String(value || "").replaceAll("_"," ").replace(/\b\w/g, ch => ch.toUpperCase());
  }

  function safeImageUrl(value) {
    try {
      const url = new URL(String(value || ""), window.location.href);
      return ["http:","https:"].includes(url.protocol) ? url.href : "";
    } catch {
      return "";
    }
  }

  function parseOptions(raw) {
    if (Array.isArray(raw)) {
      return raw.map((item,index) => typeof item === "string"
        ? {label:String.fromCharCode(65+index),text:item}
        : item);
    }
    if (typeof raw === "string") {
      try { return parseOptions(JSON.parse(raw)); }
      catch { return raw.split(/\r?\n/).filter(Boolean).map((text,index)=>({label:String.fromCharCode(65+index),text})); }
    }
    return [];
  }

  function questionTypeLabel(type) {
    return TYPE_LABELS[type] || humanize(type || "Question");
  }

  function optionMarkup(question) {
    const id = String(question.id);
    const type = question.question_type;

    if (type === "quantitative_comparison") {
      const quantities = parseOptions(question.options);
      const quantityA = quantities.find(item => /quantity.?a/i.test(item.label || ""))?.text || quantities[0]?.text || "";
      const quantityB = quantities.find(item => /quantity.?b/i.test(item.label || ""))?.text || quantities[1]?.text || "";
      const choices = [
        ["A","Quantity A is greater"],
        ["B","Quantity B is greater"],
        ["C","The two quantities are equal"],
        ["D","The relationship cannot be determined"]
      ];
      return '<div class="bank-qc">' +
        '<div class="bank-qc-col"><div class="bank-qc-label">Quantity A</div><div class="bank-qc-value">' + esc(quantityA) + '</div></div>' +
        '<div class="bank-qc-col"><div class="bank-qc-label">Quantity B</div><div class="bank-qc-value">' + esc(quantityB) + '</div></div>' +
      '</div>' + choices.map(choice =>
        '<label class="bank-answer-option"><input type="radio" name="answer-' + esc(id) + '" value="' + choice[0] + '"><span><b>' + choice[0] + '.</b> ' + choice[1] + '</span></label>'
      ).join("");
    }

    if (type === "numeric_entry") {
      return '<label class="numeric-wrap">Your answer<input class="bank-numeric" type="number" step="any" inputmode="decimal" id="numeric-' + esc(id) + '" placeholder="Enter your answer"></label>';
    }

    const options = parseOptions(question.options);
    const isMultiple = type === "multiple_choice_multiple";
    if (!options.length) return '<p class="empty">No answer choices are available for this question.</p>';
    return options.map((option,index) => {
      const value = String(option.label || String.fromCharCode(65+index));
      return '<label class="bank-answer-option">' +
        '<input type="' + (isMultiple ? "checkbox" : "radio") + '" name="answer-' + esc(id) + '" value="' + esc(value) + '">' +
        '<span><b>' + esc(value) + '.</b> ' + esc(option.text ?? option.value ?? "") + '</span>' +
      '</label>';
    }).join("");
  }

  function answerLabel(correct) {
    if (correct && typeof correct === "object" && !Array.isArray(correct)) return String(correct.value ?? "");
    if (Array.isArray(correct)) return correct.join(", ");
    return String(correct ?? "");
  }

  function videoEmbed(raw) {
    if (!raw) return "";
    try {
      const url = new URL(String(raw).trim());
      let id = "";
      if (url.hostname === "youtu.be") {
        id = url.pathname.split("/").filter(Boolean)[0] || "";
      } else if (["youtube.com","www.youtube.com","m.youtube.com","youtube-nocookie.com","www.youtube-nocookie.com"].includes(url.hostname)) {
        if (url.pathname === "/watch") id = url.searchParams.get("v") || "";
        else if (/^\/(embed|shorts)\//.test(url.pathname)) id = url.pathname.split("/")[2] || "";
      }
      return /^[A-Za-z0-9_-]{11}$/.test(id) ? "https://www.youtube-nocookie.com/embed/" + id : "";
    } catch {
      return "";
    }
  }

  function explanationMarkup(grade) {
    const parts = [];
    if ((grade?.explanation_type === "text" || grade?.explanation_type === "both" || !grade?.explanation_type) && grade?.explanation) {
      parts.push('<div class="bank-explanation">' + esc(grade.explanation) + '</div>');
    }
    if ((grade?.explanation_type === "video" || grade?.explanation_type === "both") && grade?.explanation_video_url) {
      const embed = videoEmbed(grade.explanation_video_url);
      if (embed) parts.push('<div class="bank-video"><iframe src="' + esc(embed) + '" title="Question explanation video" loading="lazy" allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share" allowfullscreen></iframe></div>');
    }
    return parts.join("");
  }

  function getStimulus(question) {
    return question.stimulus_id ? stimulusById.get(String(question.stimulus_id)) || null : null;
  }

  function figureMarkup(url, alt, className) {
    const src = safeImageUrl(url);
    return src
      ? '<img class="' + className + '" src="' + esc(src) + '" alt="' + esc(alt || "Question figure") + '" loading="lazy">'
      : "";
  }

  function attachImageFallback(host) {
    host.querySelectorAll("img").forEach(image => {
      image.addEventListener("error", () => {
        image.hidden = true;
        const card = image.closest(".bank-card");
        if (card) {
          card.classList.remove("has-figure");
          card.classList.add("no-figure");
        }
      }, { once:true });
    });
  }

  function stimulusMarkup(question, modal = false) {
    const stimulus = getStimulus(question);
    if (!stimulus) return "";
    const image = figureMarkup(stimulus.figure_url,stimulus.title || "Shared Data Analysis figure",modal ? "bank-modal-figure" : "bank-figure");
    const text = stimulus.stimulus_text ? '<p>' + esc(stimulus.stimulus_text) + '</p>' : "";
    // Do not show an empty stimulus box when neither its text nor figure exists.
    if (!image && !text) return "";
    return '<section class="' + (modal ? "bank-modal-stimulus" : "bank-stimulus") + '">' +
      '<div class="bank-stimulus-label">Shared Data Analysis material</div>' +
      (stimulus.title ? '<h3>' + esc(stimulus.title) + '</h3>' : "") +
      text + image +
    '</section>';
  }

  function bookmarkButtonMarkup(id) {
    const saved = bookmarkedIds.has(String(id));
    const disabled = !bookmarkFeatureAvailable;
    return '<button type="button" class="bank-bookmark" data-bookmark-question="' + esc(id) +
      '" aria-pressed="' + String(saved) + '"' + (disabled?' disabled title="Run the Question Bank bookmarks migration to enable saving"':'') + '>' +
      (saved ? '★ Saved' : '☆ Bookmark') + '</button>';
  }

  function likeButtonMarkup(id) {
    const key = String(id);
    const liked = likedIds.has(key);
    const count = Number(likeCounts.get(key) || 0);
    return '<button type="button" class="bank-like" data-like-question="' + esc(key) +
      '" aria-pressed="' + String(liked) + '"' +
      (likeFeatureAvailable ? '' : ' disabled title="Run the Question Bank likes migration to enable likes"') +
      '>' + (liked ? '♥ Liked' : '♡ Like') + ' · ' + count.toLocaleString() + '</button>';
  }

  function updateLikeUI() {
    document.querySelectorAll("[data-like-question]").forEach(button => {
      const key = String(button.dataset.likeQuestion);
      const liked = likedIds.has(key);
      const count = Number(likeCounts.get(key) || 0);
      button.setAttribute("aria-pressed",String(liked));
      button.disabled = !likeFeatureAvailable;
      button.textContent = (liked ? "♥ Liked" : "♡ Like") + " · " + count.toLocaleString();
    });
  }

  async function fetchLikes(questions) {
    likeFeatureAvailable = true;
    likeCounts = new Map();
    likedIds = new Set();
    const ids = questions.map(question => String(question.id));
    for (let index = 0; index < ids.length; index += 200) {
      const {data,error} = await db.rpc("get_gre_question_bank_likes",{p_question_ids:ids.slice(index,index+200)});
      if (error) {
        likeFeatureAvailable = false;
        likeCounts = new Map();
        likedIds = new Set();
        console.warn("Question likes unavailable:",error);
        updateLikeUI();
        return;
      }
      Object.entries(data || {}).forEach(([id,item]) => {
        const key = String(id);
        likeCounts.set(key,Number(item?.like_count || 0));
        if (item?.liked) likedIds.add(key);
      });
    }
    updateLikeUI();
  }

  async function toggleLike(id,button) {
    if (!likeFeatureAvailable) return;
    const key = String(id);
    const wasLiked = likedIds.has(key);
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    try {
      const result = wasLiked
        ? await db.from("gre_question_bank_likes").delete().eq("question_id",key)
        : await db.from("gre_question_bank_likes").insert({question_id:key});
      if (result.error) throw result.error;
      likedIds[wasLiked ? "delete" : "add"](key);
      likeCounts.set(key,Math.max(0,Number(likeCounts.get(key) || 0) + (wasLiked ? -1 : 1)));
      updateLikeUI();
      $("bankStatus").hidden = true;
    } catch(error) {
      if (button) button.disabled = false;
      updateLikeUI();
      $("bankStatus").hidden = false;
      $("bankStatus").classList.add("error");
      $("bankStatus").textContent = "Could not update this like. " + (error.message || "");
    }
  }

  function updateBookmarkUI() {
    const count = bookmarkedIds.size;
    $("bankBookmarkSummary").textContent = count.toLocaleString() + (count === 1 ? " question saved for Superquiz" : " questions saved for Superquiz");
    $("bankBookmarkSummary").hidden = !bookmarkFeatureAvailable;
    $("bankSuperquizLink").hidden = !bookmarkFeatureAvailable;
    $("bankSuperquizLink").textContent = count ? "Build Superquiz · " + count : "Build Superquiz";
    document.querySelectorAll("[data-bookmark-question]").forEach(button => {
      const saved = bookmarkedIds.has(String(button.dataset.bookmarkQuestion));
      button.setAttribute("aria-pressed",String(saved));
      button.disabled = !bookmarkFeatureAvailable;
      button.textContent = saved ? "★ Saved" : "☆ Bookmark";
    });
  }

  async function fetchBookmarks() {
    const {data,error} = await db.from("gre_question_bank_bookmarks")
      .select("question_id")
      .order("created_at",{ascending:true});
    if (error) {
      bookmarkFeatureAvailable = false;
      bookmarkedIds = new Set();
      updateBookmarkUI();
      $("bankStatus").hidden = false;
      $("bankStatus").textContent = "Bookmarks and Superquiz need the latest database migration. " + (error.message || "");
      return;
    }
    bookmarkFeatureAvailable = true;
    bookmarkedIds = new Set((data || []).map(row => String(row.question_id)));
    updateBookmarkUI();
  }

  async function fetchAttemptCounts(questions) {
    attemptCountsAvailable = true;
    attemptCounts = new Map();
    attemptSuccessRates = new Map();
    const ids = questions.map(question => String(question.id));
    for (let index=0; index<ids.length; index+=200) {
      const batch = ids.slice(index,index+200);
      const {data,error} = await db.rpc("get_gre_question_bank_attempt_stats",{p_question_ids:batch});
      if (error) {
        attemptCountsAvailable = false;
        attemptCounts = new Map();
        attemptSuccessRates = new Map();
        console.warn("Question attempt statistics unavailable:",error);
        break;
      }
      Object.entries(data || {}).forEach(([id,stats]) => {
        attemptCounts.set(String(id),Number(stats?.total_attempts || 0));
        attemptSuccessRates.set(String(id),stats?.first_attempt_success_rate === null || stats?.first_attempt_success_rate === undefined
          ? null : Number(stats.first_attempt_success_rate));
      });
    }
  }

  async function toggleBookmark(id,button) {
    if (!bookmarkFeatureAvailable) return;
    const key = String(id);
    const wasSaved = bookmarkedIds.has(key);
    if (button) { button.disabled = true; button.textContent = "Saving…"; }
    try {
      const result = wasSaved
        ? await db.from("gre_question_bank_bookmarks").delete().eq("question_id",key)
        : await db.from("gre_question_bank_bookmarks").insert({question_id:key});
      if (result.error) throw result.error;
      if (wasSaved) bookmarkedIds.delete(key);
      else bookmarkedIds.add(key);
      updateBookmarkUI();
      applyFilters();
      if (currentQuestion && String(currentQuestion.id) === key) {
        $("questionDialogBody").querySelectorAll("[data-bookmark-question]").forEach(item => {
          item.setAttribute("aria-pressed",String(bookmarkedIds.has(key)));
          item.textContent = bookmarkedIds.has(key) ? "★ Saved" : "☆ Bookmark";
        });
      }
      $("bankStatus").hidden = true;
    } catch(error) {
      if (button) {
        button.disabled = false;
        button.textContent = wasSaved ? "★ Saved" : "☆ Bookmark";
      }
      $("bankStatus").hidden = false;
      $("bankStatus").classList.add("error");
      $("bankStatus").textContent = "Could not update this bookmark. " + (error.message || "");
    }
  }

  function updateAttemptCount(id,count) {
    const key = String(id);
    attemptCounts.set(key,Number(count || 0));
    document.querySelectorAll('[data-attempt-count="' + CSS.escape(key) + '"]').forEach(element => {
      element.textContent = formatAttemptStats(key);
    });
    // Refresh the aggregate percentage after each newly submitted answer.
    fetchAttemptStatsForIds([key]);
  }

  function formatAttemptStats(id) {
    const count = Number(attemptCounts.get(String(id)) || 0);
    const rate = attemptSuccessRates.get(String(id));
    const rateLabel = rate === null || rate === undefined ? "—" : Number(rate).toFixed(1) + "%";
    return count.toLocaleString() + " attempts · " + rateLabel + " first-attempt success";
  }

  async function fetchAttemptStatsForIds(ids) {
    if (!attemptCountsAvailable || !ids.length) return;
    const {data,error} = await db.rpc("get_gre_question_bank_attempt_stats",{p_question_ids:ids});
    if (error) {
      console.warn("Could not refresh question success rate:",error);
      return;
    }
    Object.entries(data || {}).forEach(([id,stats]) => {
      attemptCounts.set(String(id),Number(stats?.total_attempts || 0));
      attemptSuccessRates.set(String(id),stats?.first_attempt_success_rate === null || stats?.first_attempt_success_rate === undefined
        ? null : Number(stats.first_attempt_success_rate));
      document.querySelectorAll('[data-attempt-count="' + CSS.escape(String(id)) + '"]').forEach(element => {
        element.textContent = formatAttemptStats(id);
      });
    });
  }

  function statusBadgeMarkup(status) {
    if (status === "done") return '<span class="bank-done">Done</span>';
    if (status === "review") return '<span class="bank-review">Review</span>';
    return "";
  }

  function updateCompletedSummary() {
    const count = [...progressById.values()].filter(item => item.status === "done").length;
    completedIds = new Set([...progressById.entries()].filter(([,item]) => item.status === "done").map(([id]) => id));
    $("bankCompletedSummary").textContent = count.toLocaleString() + " completed by you";
  }

  function shareQuestion(id) {
    const question = allQuestions.find(item => String(item.id) === String(id));
    if (!question) return;
    openQuestionShareDialog(question);
  }

  function shareOptionsForImage(question) {
    if (question.question_type === "quantitative_comparison") {
      const values = parseOptions(question.options);
      const a = values.find(item => /quantity.?a/i.test(item.label || ""))?.text || values[0]?.text || "";
      const b = values.find(item => /quantity.?b/i.test(item.label || ""))?.text || values[1]?.text || "";
      return ["Quantity A: " + a, "Quantity B: " + b, "A. Quantity A is greater", "B. Quantity B is greater", "C. The two quantities are equal", "D. The relationship cannot be determined"];
    }
    if (question.question_type === "numeric_entry") return ["Enter a numerical answer"];
    return parseOptions(question.options).map((item,index) => (item.label || String.fromCharCode(65+index)) + ". " + (item.text ?? item.value ?? ""));
  }

  function bankSocialShareUrl(questionId) {
    return "https://aayzpcfryixauwsytphd.supabase.co/functions/v1/share-question?id=" + encodeURIComponent(questionId);
  }

  async function publishBankSharePreview(blob, questionId) {
    const { data } = await db.auth.getSession();
    const token = data?.session?.access_token;
    if (!token) return { ok:false, message:"Sign in to publish the image preview for Facebook and other social platforms." };
    const dataUrl = await new Promise((resolve,reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    const endpoint = bankSocialShareUrl(questionId);
    const response = await fetch(endpoint, {
      method:"POST",
      headers:{"Authorization":"Bearer " + token,"apikey":SUPABASE_KEY,"Content-Type":"application/json"},
      body:JSON.stringify({image:dataUrl})
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not publish the social preview image.");
    return {ok:true};
  }

  async function copyBankShareImage() {
    const dialog = $("bankShareDialog");
    const blob = dialog?._shareBlob;
    if (!blob) return;
    if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error("Image copying is not supported in this browser. Use Download image instead.");
    await navigator.clipboard.write([new ClipboardItem({"image/png":blob})]);
    $("bankShareStatus").textContent = "Question image copied. Paste it into Facebook or another post.";
  }

  async function openQuestionShareDialog(question) {
    let dialog = $("bankShareDialog");
    if (!dialog) {
      document.body.insertAdjacentHTML("beforeend",
        '<dialog class="bank-share-dialog" id="bankShareDialog"><div class="bank-share-shell">' +
          '<div class="bank-share-head"><div><span class="bank-share-eyebrow">DRILLGRE QUESTION SHARE</span><h2>Share this question</h2></div><button type="button" class="bank-share-close" id="bankShareClose" aria-label="Close">×</button></div>' +
          '<div class="bank-share-content"><p class="bank-share-hint">Your question image and its public link are ready to copy together.</p><div class="bank-share-preview"><img id="bankSharePreview" alt="Generated DrillGRE question image"></div>' +
          '<label class="bank-share-link-label" for="bankShareUrl">Question link</label><input id="bankShareUrl" class="bank-share-url" readonly>' +
          '<div class="bank-share-actions"><button type="button" class="bank-share-copy" id="bankShareCopy">Copy Image + Link</button><button type="button" class="bank-share-secondary" id="bankShareCopyImage">Copy Image</button><button type="button" class="bank-share-secondary" id="bankShareDownload">Download image</button><button type="button" class="bank-share-secondary" id="bankShareCopyLink">Copy Social Link</button></div>' +
          '<p class="bank-share-status" id="bankShareStatus" role="status">Preparing image…</p><p class="bank-share-footnote">Paste into Facebook or Reddit. Clipboard support for image and text together depends on the browser and destination platform.</p></div></div></dialog>' +
        '<div id="bankShareCanvas" class="bank-share-canvas" aria-hidden="true"><div class="bank-share-card"><img class="bank-share-brand-logo" src="data:image/png;base64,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" alt="DrillGRE"><div class="bank-share-label">GRE QUANTITATIVE REASONING</div><div id="bankShareMeta" class="bank-share-meta"></div><div id="bankShareStimulus" class="bank-share-stimulus" hidden></div><div id="bankShareQuestionText" class="bank-share-question"></div><div id="bankShareFigure"></div><div id="bankShareOptions" class="bank-share-options"></div><div class="bank-share-footer">Try this question and practise for free at <strong>drillgre.com</strong><div id="bankShareCardUrl"></div></div></div></div>');
      dialog = $("bankShareDialog");
      $("bankShareClose").addEventListener("click", () => dialog.close());
      dialog.addEventListener("click", event => { if (event.target === dialog) dialog.close(); });
      $("bankShareCopy").addEventListener("click", copyBankShareImageAndLink);
      $("bankShareCopyImage").addEventListener("click", async () => { try { await copyBankShareImage(); } catch (error) { $("bankShareStatus").textContent = error.message || "Could not copy the image."; } });
      $("bankShareDownload").addEventListener("click", downloadBankShareImage);
      $("bankShareCopyLink").addEventListener("click", async () => {
        try { await navigator.clipboard.writeText($("bankShareUrl").value); $("bankShareStatus").textContent = "Social preview link copied. Paste this link into Facebook or another platform."; }
        catch (error) { $("bankShareStatus").textContent = "Could not copy the link. Select and copy it from the field above."; }
      });
    }

    const url = new URL("/question.html",window.location.origin);
    url.searchParams.set("id",String(question.id));
    const questionUrl = url.href;
    const link = bankSocialShareUrl(question.id);
    const stimulus = getStimulus(question);
    $("bankShareMeta").textContent = (CATEGORY_LABELS[question.topic_category] || question.topic || "GRE Quant") + " · Difficulty " + (question.difficulty ?? "—") + "/5";
    $("bankShareQuestionText").textContent = question.question_text || "";
    $("bankShareCardUrl").textContent = questionUrl;
    $("bankShareUrl").value = link;
    $("bankShareStimulus").hidden = !stimulus;
    $("bankShareStimulus").innerHTML = stimulus ? (stimulus.title ? "<strong>" + esc(stimulus.title) + "</strong><br>" : "") + (stimulus.stimulus_text ? esc(stimulus.stimulus_text) : "") + (stimulus.figure_url ? '<img crossorigin="anonymous" src="' + esc(stimulus.figure_url) + '" alt="Data Analysis material">' : "") : "";
    $("bankShareFigure").innerHTML = question.figure_url ? '<img crossorigin="anonymous" src="' + esc(question.figure_url) + '" alt="Question figure">' : "";
    $("bankShareOptions").innerHTML = shareOptionsForImage(question).map(value => '<div class="bank-share-option">' + esc(value) + '</div>').join("");
    $("bankShareStatus").textContent = "Preparing image…";
    $("bankShareCopy").disabled = true;
    $("bankSharePreview").removeAttribute("src");
    dialog.showModal();
    if (window.DrillGREMath?.render) window.DrillGREMath.render($("bankShareCanvas"));
    try {
      const card = $("bankShareCanvas");
      await Promise.all([...card.querySelectorAll("img")].map(img => img.complete ? Promise.resolve() : new Promise(resolve => { img.onload = resolve; img.onerror = resolve; })));
      if (!window.html2canvas) throw new Error("Image generator did not load. Refresh and try again.");
      const canvas = await window.html2canvas(card,{backgroundColor:"#f5f7fc",scale:1,useCORS:true,allowTaint:false,logging:false});
      const blob = await new Promise(resolve => canvas.toBlob(resolve,"image/png"));
      if (!blob) throw new Error("Could not generate the question image.");
      dialog.dataset.imageUrl = URL.createObjectURL(blob);
      dialog._shareBlob = blob;
      $("bankSharePreview").src = dialog.dataset.imageUrl;
      $("bankShareStatus").textContent = "Publishing social preview…";
      try {
        const published = await publishBankSharePreview(blob, question.id);
        $("bankShareStatus").textContent = published.ok
          ? "Social preview is ready. Copy the social link for Facebook, or copy the image separately."
          : published.message;
      } catch (publishError) {
        $("bankShareStatus").textContent = publishError.message || "Image generated locally, but the social preview could not be published.";
      }
      $("bankShareCopy").disabled = false;
    } catch (error) {
      $("bankShareStatus").textContent = error.message || "Could not generate the question image.";
    }
  }

  async function copyBankShareImageAndLink() {
    const dialog = $("bankShareDialog");
    const blob = dialog?._shareBlob;
    if (!blob) return;
    const link = $("bankShareUrl").value;
    const button = $("bankShareCopy");
    button.disabled = true;
    button.textContent = "Copying…";
    try {
      if (!navigator.clipboard?.write || !window.ClipboardItem) throw new Error("This browser does not support copying an image and link together.");
      const dataUrl = await new Promise((resolve,reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); });
      const richHtml = '<div><p><img src="' + dataUrl + '" alt="DrillGRE GRE practice question" style="max-width:100%"></p><p><a href="' + esc(link) + '">Try this question on DrillGRE</a></p></div>';
      const clipboardItem = new ClipboardItem({
        "image/png":blob,
        "text/html":new Blob([richHtml],{type:"text/html"}),
        "text/plain":new Blob(["Try this question on DrillGRE: " + link],{type:"text/plain"})
      });
      await navigator.clipboard.write([clipboardItem]);
      $("bankShareStatus").textContent = "Copied the question image and social preview link. Paste into Facebook or Reddit.";
      button.textContent = "Copied!";
    } catch (error) {
      $("bankShareStatus").textContent = "Your browser could not copy both items together. Use Download image and Copy link below.";
      button.textContent = "Copy Image + Link";
      button.disabled = false;
    }
  }

  function downloadBankShareImage() {
    const dialog = $("bankShareDialog");
    if (!dialog?._shareBlob) return;
    const url = URL.createObjectURL(dialog._shareBlob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "drillgre-question.png";
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url),1500);
  }

  function renderCard(question,index) {
    const id = String(question.id);
    const category = CATEGORY_LABELS[question.topic_category] || question.topic || "GRE Quant";
    const subtopic = humanize(question.subtopic);
    const excerpt = String(question.question_text || "").replace(/\s+/g," ").trim();
    const shortened = excerpt.length > 230 ? excerpt.slice(0,227).trimEnd() + "…" : excerpt;
    const progress = progressById.get(id);
    const stimulus = getStimulus(question);
    const cardFigureUrl = question.figure_url || stimulus?.figure_url;
    const hasFigure = !!safeImageUrl(cardFigureUrl);
    const cardFigure = figureMarkup(cardFigureUrl,question.question_text || "Question figure","bank-card-figure");
    return '<article class="bank-card ' + (hasFigure ? "has-figure" : "no-figure") + '" data-question-card="' + esc(id) + '">' +
      '<div class="bank-card-main">' +
        '<div class="bank-question-head">' +
          '<span class="bank-question-number">Question ' + (index+1) + '</span>' +
          '<span class="bank-tag">' + esc(category) + (subtopic ? ' · ' + esc(subtopic) : '') + '</span>' +
          '<span class="bank-tag">' + esc(questionTypeLabel(question.question_type)) + '</span>' +
          '<span class="bank-tag">Difficulty ' + esc(question.difficulty ?? "—") + '/5</span>' +
          '<span data-question-status>' + statusBadgeMarkup(progress?.status) + '</span>' +
          '<span class="bank-attempt-count" title="Total submitted attempts for this question" data-attempt-count="' + esc(id) + '">' + (attemptCountsAvailable ? formatAttemptStats(id) : "—") + '</span>' +
        '</div>' +
        '<p class="bank-excerpt">' + esc(shortened || "Question text unavailable.") + '</p>' +
        '<div class="bank-card-actions">' +
          '<button class="bank-open" type="button" data-open-question="' + esc(id) + '">Open full question</button>' +
          bookmarkButtonMarkup(id) +
          likeButtonMarkup(id) +
          '<button class="bank-share" type="button" data-share-question="' + esc(id) + '" aria-label="Share question" style="appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0;border:1px solid #cbd7f5;border-radius:8px;background:#fff;color:#3154c5;padding:8px 11px;font-family:inherit;font-size:12px;font-weight:800;line-height:normal;cursor:pointer;white-space:nowrap;vertical-align:middle;box-shadow:none"><span aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;min-width:14px;color:#3154c5"><svg viewBox="0 0 24 24" width="14" height="14" focusable="false" style="display:block;fill:currentColor"><path d="M14 3h7v7h-2V6.41l-9.3 9.3-1.4-1.42 9.29-9.29H14V3ZM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/></svg></span><span style="padding:0;font-size:12px;font-weight:800">Share</span></button>' +
          (question.stimulus_id ? '<span class="attempt-meta">Includes shared Data Analysis material</span>' : '') +
        '</div>' +
      '</div>' +
      cardFigure +
    '</article>';
  }

  function renderQuestions(questions) {
    const host = $("bankQuestionList");
    if (!questions.length) {
      host.innerHTML = '<div class="bank-empty">No questions match these filters. Try another topic or clear your search.</div>';
      return;
    }

    visibleQuestions = questions.slice();
    host.innerHTML = questions.map(renderCard).join("");
    if (window.DrillGREMath?.render) window.DrillGREMath.render(host);
    attachImageFallback(host);
    host.querySelectorAll("[data-open-question]").forEach(button => {
      button.addEventListener("click", () => {
        const question = allQuestions.find(item => String(item.id) === button.dataset.openQuestion);
        if (question) openQuestion(question);
      });
    });
    host.querySelectorAll("[data-bookmark-question]").forEach(button => {
      button.addEventListener("click", () => toggleBookmark(button.dataset.bookmarkQuestion,button));
    });
    host.querySelectorAll("[data-like-question]").forEach(button => {
      button.addEventListener("click", () => toggleLike(button.dataset.likeQuestion,button));
    });
    host.querySelectorAll("[data-share-question]").forEach(button => {
      button.addEventListener("click", () => shareQuestion(button.dataset.shareQuestion));
    });
  }

  function openQuestion(question) {
    currentQuestion = question;
    const id = String(question.id);
    const category = CATEGORY_LABELS[question.topic_category] || question.topic || "GRE Quant";
    const subtopic = humanize(question.subtopic);
    const progress = progressById.get(id);
    const dialog = $("questionDialog");
    const body = $("questionDialogBody");
    const figure = figureMarkup(question.figure_url,question.question_text || "Question figure","bank-modal-figure");

    body.innerHTML =
      '<div class="bank-question-head">' +
        '<span class="bank-question-number">' + esc(questionTypeLabel(question.question_type)) + '</span>' +
        '<span class="bank-tag">' + esc(category) + (subtopic ? ' · ' + esc(subtopic) : '') + '</span>' +
        '<span class="bank-tag">Difficulty ' + esc(question.difficulty ?? "—") + '/5</span>' +
        (isGuestUser ? '<span class="bank-tag">Guest practice</span>' : '<span data-dialog-status>' + statusBadgeMarkup(progress?.status) + '</span><span class="bank-attempt-count" data-attempt-count="' + esc(id) + '">' + (attemptCountsAvailable ? formatAttemptStats(id) : "—") + '</span>') +
      '</div>' +
      stimulusMarkup(question,true) +
      '<div class="bank-modal-prompt">' + esc(question.question_text || "") + '</div>' +
      figure +
      '<div class="bank-options">' + optionMarkup(question) + '</div>' +
      '<div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap;margin-top:12px">' +
        (isGuestUser ? '' : bookmarkButtonMarkup(id) + likeButtonMarkup(id)) +
        '<button class="bank-share" type="button" data-share-question="' + esc(id) + '" aria-label="Share question" style="appearance:none;-webkit-appearance:none;display:inline-flex;align-items:center;justify-content:center;gap:6px;margin:0;border:1px solid #cbd7f5;border-radius:8px;background:#fff;color:#3154c5;padding:8px 11px;font-family:inherit;font-size:12px;font-weight:800;line-height:normal;cursor:pointer;white-space:nowrap;vertical-align:middle;box-shadow:none"><span aria-hidden="true" style="display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;min-width:14px;color:#3154c5"><svg viewBox="0 0 24 24" width="14" height="14" focusable="false" style="display:block;fill:currentColor"><path d="M14 3h7v7h-2V6.41l-9.3 9.3-1.4-1.42 9.29-9.29H14V3ZM5 5h6v2H5v12h12v-6h2v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2Z"/></svg></span><span style="padding:0;font-size:12px;font-weight:800">Share</span></button>' +
        '<button class="bank-check" id="checkQuestionBankAnswer" type="button">Check answer</button>' +
      '</div>' +
      '<div class="bank-feedback" id="questionBankFeedback" hidden></div>' +
      (isGuestUser ? '<p class="attempt-meta" style="margin-top:12px">Guest practice: your answers are checked, but progress is not saved.</p>' : '<p class="attempt-meta" id="questionStatusHelp" style="margin-top:12px">A correct answer is marked Done. An incorrect answer is marked Review until you answer correctly.</p>');
    if (window.DrillGREMath?.render) window.DrillGREMath.render(body);

    const displayIndex = visibleQuestions.findIndex(item => String(item.id) === id);
    const displayNumber = displayIndex + 1;
    $("dialogQuestionTitle").textContent = "Question " + (displayNumber || "details") + (visibleQuestions.length ? " of " + visibleQuestions.length : "");
    const previousDisabled = displayIndex <= 0;
    const nextDisabled = displayIndex < 0 || displayIndex >= visibleQuestions.length - 1;
    const navigation = '<nav class="bank-modal-navigation" aria-label="Question navigation">' +
      '<button type="button" class="bank-modal-nav-button" data-question-nav="previous"' + (previousDisabled ? ' disabled' : '') + '>← Previous</button>' +
      '<span>' + (displayNumber || "—") + ' / ' + visibleQuestions.length + '</span>' +
      '<button type="button" class="bank-modal-nav-button primary" data-question-nav="next"' + (nextDisabled ? ' disabled' : '') + '>Next →</button>' +
      '</nav>';
    body.insertAdjacentHTML("beforeend", navigation);
    body.querySelectorAll("[data-question-nav]").forEach(button => {
      button.addEventListener("click", () => navigateQuestion(button.dataset.questionNav));
    });
    attachImageFallback(body);
    body.querySelectorAll("[data-bookmark-question]").forEach(button => {
      button.addEventListener("click", () => toggleBookmark(button.dataset.bookmarkQuestion,button));
    });
    body.querySelectorAll("[data-like-question]").forEach(button => {
      button.addEventListener("click", () => toggleLike(button.dataset.likeQuestion,button));
    });
    body.querySelectorAll("[data-share-question]").forEach(button => {
      button.addEventListener("click", () => shareQuestion(button.dataset.shareQuestion));
    });
    $("checkQuestionBankAnswer").addEventListener("click",checkCurrentAnswer);
    if (!dialog.open) dialog.showModal();
  }

  function navigateQuestion(direction) {
    if (!currentQuestion) return;
    const index = visibleQuestions.findIndex(item => String(item.id) === String(currentQuestion.id));
    const nextIndex = direction === "next" ? index + 1 : index - 1;
    if (nextIndex < 0 || nextIndex >= visibleQuestions.length) return;
    openQuestion(visibleQuestions[nextIndex]);
    $("questionDialogBody").scrollTop = 0;
  }

  function getResponse(question) {
    const id = String(question.id);
    if (question.question_type === "numeric_entry") {
      const response = $("numeric-" + id)?.value ?? "";
      if (String(response).trim() === "") throw new Error("Please enter a numerical answer.");
      return response;
    }
    const selected = [...$("questionDialogBody").querySelectorAll('input[name="answer-' + CSS.escape(id) + '"]:checked')]
      .map(input => input.value);
    if (!selected.length) throw new Error("Please select an answer.");
    return question.question_type === "multiple_choice_multiple" ? selected : selected[0];
  }

  function markCardStatus(id, status, grade) {
    const key = String(id);
    const previous = progressById.get(key) || {};
    progressById.set(key, {
      ...previous,
      status,
      attempts_count: Number(grade?.attempt_count ?? previous.attempts_count ?? 1),
      first_attempt_correct: grade?.first_attempt_correct ?? previous.first_attempt_correct ?? null
    });
    updateCompletedSummary();
    if (grade?.total_attempts !== undefined) updateAttemptCount(id,grade.total_attempts);

    const markup = statusBadgeMarkup(status);
    const card = $("bankQuestionList").querySelector('[data-question-card="' + CSS.escape(key) + '"]');
    const cardStatus = card?.querySelector("[data-question-status]");
    if (cardStatus) cardStatus.innerHTML = markup;
    const dialogStatus = $("questionDialogBody").querySelector("[data-dialog-status]");
    if (dialogStatus) dialogStatus.innerHTML = markup;
    const cardMeta = card?.querySelector(".attempt-meta");
    if (cardMeta) cardMeta.textContent = status === "done" ? "Correctly answered" : "Needs another attempt";
    const help = $("questionStatusHelp");
    if (help) help.textContent = status === "done"
      ? "Correctly answered. This question is marked Done."
      : "Your answer was incorrect. This question is marked Review. Try again when you are ready.";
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
    return '<div class="bank-mistake-reason" data-mistake-question="' + esc(questionId) + '">' +
      '<label>Why did you make this mistake?</label>' +
      '<select class="mistake-reason-select"><option value="">Select a reason</option>' +
      MISTAKE_REASONS.map(([value,label]) => '<option value="' + value + '">' + label + '</option>').join("") +
      '</select><button type="button" class="bank-check bank-save-mistake">Save reason</button>' +
      '<span class="attempt-meta mistake-save-status" aria-live="polite"></span></div>';
  }

  async function saveMistakeReason(questionId,reason,statusNode,button) {
    const {data:sessionData} = await db.auth.getSession();
    const user = sessionData?.session?.user;
    if (!user) throw new Error("Sign in to save mistake reasons to your learner dashboard.");
    button.disabled = true;
    const {error} = await db.from("gre_learner_mistake_notes").upsert({
      learner_id:user.id, question_id:String(questionId), reason, updated_at:new Date().toISOString()
    },{onConflict:"learner_id,question_id"});
    if (error) throw error;
    statusNode.textContent = "Saved to your learner dashboard.";
  }

  async function checkCurrentAnswer() {
    if (!currentQuestion) return;
    const button = $("checkQuestionBankAnswer");
    const feedback = $("questionBankFeedback");
    let response;
    try {
      response = getResponse(currentQuestion);
    } catch (error) {
      feedback.hidden = false;
      feedback.className = "bank-feedback incorrect";
      feedback.textContent = error.message;
      return;
    }

    button.disabled = true;
    button.textContent = "Checking…";
    feedback.hidden = false;
    feedback.className = "bank-feedback";
    feedback.textContent = "Checking your answer and saving progress…";

    try {
      const {data:grade,error} = isGuestUser
        ? await db.rpc("grade_gre_guest_question_bank_item", {
            p_question_id:String(currentQuestion.id),
            p_response:response
          })
        : await db.rpc("grade_gre_question_bank_item", {
            p_question_id:String(currentQuestion.id),
            p_response:response,
            p_time_spent_seconds:window.DrillGREQuestionBankTimer?.getElapsedSeconds?.() ?? 0
          });
      if (error) throw error;
      if (grade?.error) throw new Error(grade.error);

      const status = grade.status || (grade.correct ? "done" : "review");
      if (!isGuestUser) markCardStatus(currentQuestion.id, status, grade);
      feedback.className = "bank-feedback " + (grade.correct ? "correct" : "incorrect");
      feedback.innerHTML = '<strong>' + (grade.correct ? "Correct!" : "Not quite.") + '</strong>' +
        '<div>Correct answer: ' + esc(answerLabel(grade.correct_answer)) + '</div>' +
        explanationMarkup(grade);
      if (window.DrillGREMath?.render) window.DrillGREMath.render(feedback);
      button.textContent = grade.correct ? "Done" : "Try again";
      button.disabled = !!grade.correct;
      $("questionDialogBody").querySelectorAll("input").forEach(input => input.disabled = !!grade.correct);
      if (!grade.correct && !isGuestUser) {
        const oldReason = $("questionDialogBody").querySelector(".bank-mistake-reason");
        if (oldReason) oldReason.remove();
        feedback.insertAdjacentHTML("afterend",mistakeReasonMarkup(currentQuestion.id));
        const reasonBox = $("questionDialogBody").querySelector(".bank-mistake-reason");
        reasonBox.querySelector(".bank-save-mistake").addEventListener("click",async () => {
          const select = reasonBox.querySelector(".mistake-reason-select");
          const statusNode = reasonBox.querySelector(".mistake-save-status");
          if (!select.value) { statusNode.textContent = "Please select a reason."; return; }
          const saveButton = reasonBox.querySelector(".bank-save-mistake");
          try { await saveMistakeReason(currentQuestion.id,select.value,statusNode,saveButton); }
          catch (saveError) { statusNode.textContent = saveError.message || "Could not save this reason."; saveButton.disabled = false; }
        });
      }
    } catch (error) {
      feedback.className = "bank-feedback incorrect";
      feedback.textContent = "We could not check or save this question. " + (error.message || "Please try again.");
      button.disabled = false;
      button.textContent = "Try again";
    }
  }

  function populateFilters() {
    const categories = [...new Set(allQuestions.map(q => q.topic_category || "arithmetic"))]
      .sort((a,b) => (CATEGORY_LABELS[a] || a).localeCompare(CATEGORY_LABELS[b] || b));
    $("bankCategory").innerHTML = '<option value="">All topics</option>' + categories.map(value =>
      '<option value="' + esc(value) + '">' + esc(CATEGORY_LABELS[value] || humanize(value)) + '</option>'
    ).join("");

    const types = [...new Set(allQuestions.map(q => q.question_type).filter(Boolean))]
      .sort((a,b) => questionTypeLabel(a).localeCompare(questionTypeLabel(b)));
    $("bankType").innerHTML = '<option value="">All question types</option>' + types.map(value =>
      '<option value="' + esc(value) + '">' + esc(questionTypeLabel(value)) + '</option>'
    ).join("");
    updateSubtopicFilter();
  }

  function updateSubtopicFilter() {
    const category = $("bankCategory").value;
    const values = [...new Set(allQuestions
      .filter(q => !category || (q.topic_category || "arithmetic") === category)
      .map(q => q.subtopic || "arithmetic_other"))]
      .sort((a,b) => humanize(a).localeCompare(humanize(b)));
    const current = $("bankSubtopic").value;
    $("bankSubtopic").innerHTML = '<option value="">All subtopics</option>' + values.map(value =>
      '<option value="' + esc(value) + '">' + esc(humanize(value)) + '</option>'
    ).join("");
    if (values.includes(current)) $("bankSubtopic").value = current;
  }

  function applyFilters() {
    const search = $("bankSearch").value.trim().toLowerCase();
    const category = $("bankCategory").value;
    const subtopic = $("bankSubtopic").value;
    const type = $("bankType").value;
    const difficulty = $("bankDifficulty").value;
    const savedFilter = $("bankSavedFilter").value;

    const filtered = allQuestions.filter(question => {
      const topicCategory = question.topic_category || "arithmetic";
      const text = [
        question.question_text,
        question.topic,
        CATEGORY_LABELS[topicCategory] || topicCategory,
        humanize(question.subtopic),
        questionTypeLabel(question.question_type)
      ].join(" ").toLowerCase();
      return (!search || text.includes(search)) &&
        (!category || topicCategory === category) &&
        (!subtopic || (question.subtopic || "arithmetic_other") === subtopic) &&
        (!type || question.question_type === type) &&
        (!difficulty || String(question.difficulty) === difficulty) &&
        (!savedFilter || (savedFilter === "saved" && bookmarkedIds.has(String(question.id))));
    });

    $("bankResultCount").textContent = "Showing " + filtered.length + " of " + allQuestions.length + " practice questions";
    renderQuestions(filtered);
  }

  async function fetchAllQuestions() {
    const collected = [];
    const pageSize = 1000;
    let offset = 0;
    while (true) {
      const {data,error} = await db.from("questions")
        .select("id,topic,topic_category,subtopic,question_type,difficulty,question_text,options,figure_url,stimulus_id,question_usage,created_at")
        .eq("published",true)
        .in("question_usage",["practice","both"])
        .order("created_at",{ascending:true})
        .range(offset,offset+pageSize-1);
      if (error) throw error;
      const page = data || [];
      collected.push(...page);
      if (page.length < pageSize) break;
      offset += pageSize;
    }
    return collected;
  }

  async function fetchProgress() {
    const {data,error} = await db.rpc("get_gre_question_bank_progress");
    if (error) throw error;
    const rows = Array.isArray(data?.question_statuses) ? data.question_statuses : [];
    progressById = new Map(rows.map(row => [String(row.question_id), {
      status: row.status,
      attempts_count: Number(row.attempts_count || 0),
      first_attempt_correct: row.first_attempt_correct ?? null,
      difficulty: row.difficulty ?? null
    }]));

    // Older installations return only question_ids. Treat those legacy records
    // as Review because their original answer correctness was not retained.
    if (!rows.length && Array.isArray(data?.question_ids)) {
      progressById = new Map(data.question_ids.map(id => [String(id), {
        status: "review", attempts_count: 1, first_attempt_correct: null
      }]));
    }
    updateCompletedSummary();
  }

  function renderDiagnostics(data) {
    const body = $("bankDiagnosticsBody");
    const totalAttempted = Number(data?.total_attempted || 0);
    const totalCompleted = Number(data?.total_completed || 0);
    const totalRate = data?.total_first_attempt_success_rate;
    const rateLabel = totalRate === null || totalRate === undefined
      ? "—"
      : Number(totalRate).toFixed(1) + "%";
    const rows = Array.isArray(data?.by_difficulty) ? data.by_difficulty : [];
    const totalSeconds = Number(data?.total_time_spent_seconds || 0);
    const avgSeconds = Number(data?.average_time_per_attempt_seconds || 0);
    const formatDuration = seconds => {
      const value = Math.max(0,Math.round(Number(seconds)||0));
      const minutes = Math.floor(value/60);
      const remainder = value%60;
      return minutes ? minutes + "m " + remainder + "s" : remainder + "s";
    };

    body.innerHTML =
      '<div class="bank-diagnostics-summary">' +
        '<div class="bank-diagnostic-stat"><span>Questions attempted</span><strong>' + totalAttempted.toLocaleString() + '</strong></div>' +
        '<div class="bank-diagnostic-stat"><span>Correctly answered</span><strong>' + totalCompleted.toLocaleString() + '</strong></div>' +
        '<div class="bank-diagnostic-stat"><span>First-attempt success rate</span><strong>' + rateLabel + '</strong><small>' + Number(data?.total_first_attempts_recorded || 0).toLocaleString() + ' first attempts recorded</small></div>' +
        '<div class="bank-diagnostic-stat"><span>Average success rate</span><strong>' + (data?.average_success_rate === null || data?.average_success_rate === undefined ? "—" : Number(data.average_success_rate).toFixed(1) + "%") + '</strong><small>' + Number(data?.total_all_attempts || 0).toLocaleString() + ' total submissions</small></div>' +
        '<div class="bank-diagnostic-stat"><span>Total timed practice</span><strong>' + formatDuration(totalSeconds) + '</strong><small>' + formatDuration(avgSeconds) + ' average per question</small></div>' +
      '</div>' +
      '<h3 class="bank-diagnostics-subtitle">Performance by difficulty</h3>' +
      '<div class="bank-diagnostics-table-wrap"><table class="bank-diagnostics-table">' +
        '<thead><tr><th>Difficulty</th><th>Questions attempted</th><th>First attempts recorded</th><th>Correct first attempts</th><th>Success rate</th><th>Avg. time</th><th>Total time</th></tr></thead>' +
        '<tbody>' + rows.map(row => {
          const rate = row.first_attempt_success_rate;
          const rateText = rate === null || rate === undefined ? "—" : Number(rate).toFixed(1) + "%";
          return '<tr><td><strong>' + esc(row.difficulty) + '/5</strong></td>' +
            '<td>' + Number(row.questions_attempted || 0).toLocaleString() + '</td>' +
            '<td>' + Number(row.first_attempts_recorded || 0).toLocaleString() + '</td>' +
            '<td>' + Number(row.first_attempt_correct || 0).toLocaleString() + '</td>' +
            '<td><strong>' + rateText + '</strong></td>' +
            '<td>' + formatDuration(row.average_time_spent_seconds || 0) + '</td>' +
            '<td>' + formatDuration(row.total_time_spent_seconds || 0) + '</td></tr>';
        }).join("") + '</tbody>' +
      '</table></div>' +
      '<p class="bank-diagnostics-note">First-attempt success is calculated from recorded first submissions. Questions attempted before this diagnostics update remain in the attempted counts, but their first-answer correctness is unknown and is excluded from the success-rate calculation.</p>';
  }

  async function openDiagnostics() {
    const dialog = $("bankDiagnosticsDialog");
    const body = $("bankDiagnosticsBody");
    body.innerHTML = '<p class="bank-status">Loading your diagnostics…</p>';
    if (!dialog.open) dialog.showModal();
    try {
      const {data,error} = await db.rpc("get_gre_question_bank_diagnostics");
      if (error) throw error;
      renderDiagnostics(data || {});
    } catch (error) {
      body.innerHTML = '<div class="bank-status error">Diagnostics could not be loaded. Run <code>supabase/question-bank-diagnostics.sql</code> in your Supabase SQL Editor. ' + esc(error.message || "") + '</div>';
    }
  }

  async function fetchStimuli(questions) {
    const ids = [...new Set(questions.map(q => q.stimulus_id).filter(Boolean).map(String))];
    if (!ids.length) return;
    const {data,error} = await db.from("question_stimuli")
      .select("id,title,stimulus_text,figure_url")
      .in("id",ids);
    if (error) {
      $("bankStatus").hidden = false;
      $("bankStatus").textContent = "Questions loaded, but some shared Data Analysis material could not be retrieved. " + error.message;
      $("bankStatus").classList.add("error");
      return;
    }
    stimulusById = new Map((data || []).map(row => [String(row.id),row]));
  }

  async function fetchPublicQuestionCount() {
    const {data,error} = await db.rpc("get_public_question_bank_count");
    if (error) throw error;
    const count = Number(data);
    if (!Number.isInteger(count) || count < 0) {
      throw new Error("The public question count returned an invalid value.");
    }
    $("bankTotal").textContent = count.toLocaleString();
    return count;
  }

  async function init() {
    let publicQuestionCount = null;
    try {
      publicQuestionCount = await fetchPublicQuestionCount();
    } catch (error) {
      $("bankTotal").textContent = "—";
      console.warn("Public Question Bank count unavailable:", error);
    }

    const {data:sessionData,error:sessionError} = await db.auth.getSession();
    if (sessionError) {
      $("bankCompletedSummary").hidden = true;
      $("openBankDiagnostics").hidden = true;
      $("bankAuthGate").hidden = false;
      $("bankAuthGateMessage").textContent = "We could not verify your sign-in. Please refresh or sign in again to access the Question Bank.";
      return;
    }

    if (!sessionData?.session?.user) {
      $("bankCompletedSummary").hidden = true;
      $("openBankDiagnostics").hidden = true;
      $("bankAuthGate").hidden = true;
      isGuestUser = true;
      $("bankWorkspace").hidden = false;
      $("bankStatus").hidden = false;
      $("bankStatus").textContent = "Guest access: loading the fixed sample of 50 published practice questions. Sign in to save progress, bookmarks, and mistake reasons.";
      ["bankSearch","bankCategory","bankSubtopic","bankType","bankDifficulty","bankSavedFilter"].forEach(id => {
        $(id).addEventListener(id === "bankSearch" ? "input" : "change",() => {
          if (id === "bankCategory") updateSubtopicFilter();
          applyFilters();
        });
      });
      try {
        const {data:guestRows,error:guestError} = await db.rpc("get_guest_question_bank");
        if (guestError) throw guestError;
        allQuestions = Array.isArray(guestRows) ? guestRows : [];
        if (!allQuestions.length) {
          $("bankStatus").textContent = "Guest Question Bank access is currently disabled or no published practice questions are available. Create a free account to continue practising.";
          $("bankResultCount").textContent = "No guest questions available";
          return;
        }
        await fetchStimuli(allQuestions);
        populateFilters();
        applyFilters();
        $("bankTotal").textContent = allQuestions.length.toLocaleString();
        $("bankCountLabel").textContent = "of " + (publicQuestionCount ?? "—").toLocaleString() + " total questions";
        $("bankStatus").textContent = "You are viewing a fixed set of " + allQuestions.length + " questions out of " + (publicQuestionCount ?? "the total") + " published practice questions. Sign in to save your progress and use learner analytics.";
      } catch (guestError) {
        $("bankStatus").classList.add("error");
        $("bankStatus").textContent = "Guest questions could not be loaded. Please sign in or try again later. " + (guestError.message || "");
      }
      return;
    }

    $("bankCompletedSummary").hidden = false;
    $("openBankDiagnostics").hidden = false;
    $("bankWorkspace").hidden = false;
    ["bankSearch","bankCategory","bankSubtopic","bankType","bankDifficulty","bankSavedFilter"].forEach(id => {
      $(id).addEventListener(id === "bankSearch" ? "input" : "change",() => {
        if (id === "bankCategory") updateSubtopicFilter();
        applyFilters();
      });
    });

    const dialog = $("questionDialog");
    const diagnosticsDialog = $("bankDiagnosticsDialog");
    $("openBankDiagnostics").addEventListener("click",openDiagnostics);
    $("closeBankDiagnostics").addEventListener("click",() => diagnosticsDialog.close());
    diagnosticsDialog.addEventListener("click",event => {
      if (event.target === diagnosticsDialog) diagnosticsDialog.close();
    });
    $("closeQuestionDialog").addEventListener("click",() => dialog.close());
    dialog.addEventListener("click",event => {
      if (event.target === dialog) dialog.close();
    });
    dialog.addEventListener("close",() => { currentQuestion = null; });

    try {
      // Read the learner's saved completion state before rendering the list.
      await fetchProgress();
      allQuestions = await fetchAllQuestions();
      await fetchBookmarks();
      await fetchAttemptCounts(allQuestions);
      await fetchLikes(allQuestions);
      $("bankTotal").textContent = allQuestions.length.toLocaleString();
      $("bankStatus").hidden = bookmarkFeatureAvailable && attemptCountsAvailable && likeFeatureAvailable;
      if (!bookmarkFeatureAvailable || !attemptCountsAvailable || !likeFeatureAvailable) {
        $("bankStatus").classList.toggle("error",!bookmarkFeatureAvailable || !attemptCountsAvailable);
        $("bankStatus").textContent = !bookmarkFeatureAvailable
          ? "Bookmark and Superquiz features require supabase/question-bank-bookmarks-superquiz.sql. Question browsing remains available."
          : !attemptCountsAvailable
            ? "Question attempt counts and success rates require supabase/question-bank-success-rates.sql. Question practice remains available."
            : "Question likes require supabase/question-bank-likes.sql. Question browsing remains available.";
      }
      if (!allQuestions.length) {
        $("bankStatus").hidden = false;
        $("bankStatus").textContent = "There are no published questions currently marked for practice. Questions marked Practice or Both in the admin Question Bank will appear here after publication.";
        $("bankResultCount").textContent = "0 practice questions";
        renderQuestions([]);
        return;
      }

      await fetchStimuli(allQuestions);
      populateFilters();
      applyFilters();
      window.addEventListener("focus",async () => {
        await fetchBookmarks();
        await fetchAttemptCounts(allQuestions);
        await fetchLikes(allQuestions);
        applyFilters();
      });
    } catch (error) {
      $("bankStatus").hidden = false;
      $("bankStatus").classList.add("error");
      $("bankStatus").textContent = "The Question Bank could not be loaded. " + (error.message || "Check that supabase/question-bank-progress.sql has been run.");
      $("bankResultCount").textContent = "Unable to load questions";
    }
  }

  document.addEventListener("DOMContentLoaded",init);
})();