(() => {
  "use strict";

  const db = window.supabase.createClient(
    "https://aayzpcfryixauwsytphd.supabase.co",
    "sb_publishable_hdrTlMQ0yEIzHYzJMOBDIQ_u0rWfRNz"
  );
  const $ = id => document.getElementById(id);
  const today = () => {
    const d = new Date();
    return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  };
  const monday = () => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - (d.getDay() + 6) % 7);
    return d;
  };
  const key = d => d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
  const escapeHtml = value => String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
  const activityNames = { lesson: "Lesson", quiz: "Topic quiz", mock: "Mock test", vocabulary: "Vocabulary practice" };

  let plan = { items: [], targets: [] };
  let quantByDate = {};
  let editingId = null;
  let loading = false;

  function setStatus(message, error = false) {
    const host = $("studyPlanStatus");
    if (!host) return;
    host.textContent = message;
    host.classList.toggle("error", error);
  }

  function setBusy(value) {
    loading = value;
    ["saveStudyTargets", "studyPlanSubmit"].forEach(id => {
      const button = $(id);
      if (button) button.disabled = value;
    });
    const editSave = $("studyPlanEditSave");
    if (editSave) editSave.disabled = value;
  }

  function weekBounds() {
    const start = monday();
    const end = new Date(start);
    end.setDate(end.getDate() + 6);
    return { start, end, startKey: key(start), endKey: key(end) };
  }

  function updateDateLimits() {
    const bounds = weekBounds();
    const dateInput = $("studyActivityDate");
    const editDate = $("studyPlanEditDate");
    [dateInput, editDate].forEach(input => {
      if (!input) return;
      input.min = bounds.startKey;
      input.max = bounds.endKey;
    });
    if (dateInput && (!dateInput.value || dateInput.value < bounds.startKey || dateInput.value > bounds.endKey)) {
      dateInput.value = today();
    }
  }

  async function load() {
    if (loading) return;
    setBusy(true);
    setStatus("Loading your saved activities…");
    try {
      const { data: sessionData, error: sessionError } = await db.auth.getSession();
      if (sessionError) throw sessionError;
      if (!sessionData?.session) {
        setStatus("Sign in to view and manage your personal study plan.", true);
        return;
      }

      updateDateLimits();
      const [planResult, analyticsResult] = await Promise.all([
        db.rpc("get_gre_study_plan", { p_week_start: weekBounds().startKey }),
        db.rpc("get_learner_quant_analytics")
      ]);

      if (planResult.error) {
        console.error("Study plan could not be loaded:", planResult.error);
        setStatus("Your study plan could not be loaded. Please refresh and try again. " + planResult.error.message, true);
        return;
      }

      plan = planResult.data || { items: [], targets: [] };
      quantByDate = {};
      (analyticsResult.data?.daily_activity || []).forEach(item => {
        quantByDate[item.activity_date] = Number(item.answered || 0);
      });
      render();
      setStatus((plan.items || []).length
        ? "Your activities are saved to your account and will be available when you sign in on another device."
        : "Your week is ready. Add a lesson, quiz, mock test, or vocabulary session to get started.");
    } catch (error) {
      console.error("Study plan loading failed:", error);
      setStatus("We couldn't load your study plan. Check your connection and refresh the page. " + (error?.message || ""), true);
    } finally {
      setBusy(false);
    }
  }

  function render() {
    const bounds = weekBounds();
    const items = Array.isArray(plan.items) ? plan.items : [];
    const targets = Array.isArray(plan.targets) ? plan.targets : [];
    const todayKey = today();
    const target = targets.find(item => item.target_date === todayKey) || {
      quant_target: 20, vocab_target: 10, vocab_completed: 0
    };
    const quantDone = quantByDate[todayKey] || 0;
    const quantTarget = Number(target.quant_target || 0);
    const vocabTarget = Number(target.vocab_target || 0);
    const vocabDone = Number(target.vocab_completed || 0);

    $("studyQuantTarget").value = quantTarget;
    $("studyVocabTarget").value = vocabTarget;
    $("studyVocabDone").value = vocabDone;
    $("studyQuantProgress").textContent = quantDone + " / " + quantTarget;
    $("studyVocabProgress").textContent = vocabDone + " / " + vocabTarget;
    $("studyQuantBar").style.width = (quantTarget ? Math.min(100, quantDone / quantTarget * 100) : 0) + "%";
    $("studyVocabBar").style.width = (vocabTarget ? Math.min(100, vocabDone / vocabTarget * 100) : 0) + "%";

    const completed = items.filter(item => item.completed).length;
    const percent = items.length ? Math.round(completed / items.length * 100) : 0;
    $("studyPlanCompletion").textContent = percent + "%";
    const heading = $("studyPlanCompletion")?.closest(".study-plan-rate");
    if (heading) heading.setAttribute("aria-label", completed + " of " + items.length + " weekly activities completed");

    $("studyPlanWeek").innerHTML = Array.from({ length: 7 }, (_, index) => {
      const date = new Date(bounds.start);
      date.setDate(date.getDate() + index);
      const dateKey = key(date);
      const dayItems = items.filter(item => item.activity_date === dateKey);
      const dayDone = dayItems.filter(item => item.completed).length;
      const dateLabel = date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
      const weekday = date.toLocaleDateString(undefined, { weekday: "short" });
      const activityList = dayItems.length
        ? dayItems.map(item => {
          const id = escapeHtml(item.id);
          const title = escapeHtml(item.title || "Untitled activity");
          const type = escapeHtml(activityNames[item.activity_type] || item.activity_type || "Activity");
          const done = Boolean(item.completed);
          return '<article class="study-plan-item ' + (done ? "done" : "") + '">' +
            '<strong>' + title + '</strong><small>' + type + ' · ' + (done ? "Completed" : "Planned") + '</small>' +
            '<div class="study-plan-item-actions">' +
            '<button type="button" data-action="toggle" data-id="' + id + '" aria-label="' + (done ? "Mark " + title + " as not complete" : "Mark " + title + " complete") + '">' + (done ? "Undo" : "Mark complete") + '</button>' +
            '<button type="button" data-action="edit" data-id="' + id + '" aria-label="Edit ' + title + '">Edit</button>' +
            '<button type="button" data-action="delete" data-id="' + id + '" aria-label="Remove ' + title + '">Remove</button>' +
            '</div></article>';
        }).join("")
        : '<div class="study-plan-empty">No activities planned</div>';
      const isToday = dateKey === todayKey;
      const allDone = dayItems.length > 0 && dayDone === dayItems.length;
      return '<section class="study-plan-day ' + (isToday ? "today" : "") + (allDone ? " all-done" : "") + '" aria-label="' + weekday + ", " + dateLabel + '">' +
        '<div class="study-plan-day-head"><strong>' + weekday + (isToday ? ' <span class="study-plan-today-tag">TODAY</span>' : "") + '</strong><span>' + dateLabel + '</span></div>' +
        '<div class="study-plan-day-count">' + (dayItems.length ? dayDone + " of " + dayItems.length + " done" : "Rest / flexible") + '</div>' +
        activityList + '</section>';
    }).join("");
  }

  async function saveTargets() {
    const button = $("saveStudyTargets");
    const quantTarget = Number($("studyQuantTarget").value);
    const vocabTarget = Number($("studyVocabTarget").value);
    const vocabDone = Number($("studyVocabDone").value);
    if (!Number.isInteger(quantTarget) || quantTarget < 0 || quantTarget > 500 ||
        !Number.isInteger(vocabTarget) || vocabTarget < 0 || vocabTarget > 200 ||
        !Number.isInteger(vocabDone) || vocabDone < 0 || vocabDone > 200) {
      setStatus("Enter valid whole-number daily targets within the stated limits.", true);
      return;
    }
    if (button) button.disabled = true;
    setStatus("Saving your daily goals…");
    try {
      const start = weekBounds().start;
      const results = await Promise.all(Array.from({ length: 7 }, (_, index) => {
        const date = new Date(start);
        date.setDate(date.getDate() + index);
        const dateKey = key(date);
        const existing = (plan.targets || []).find(item => item.target_date === dateKey);
        return db.rpc("set_gre_study_plan_target", {
          p_target_date: dateKey,
          p_quant_target: quantTarget,
          p_vocab_target: vocabTarget,
          p_vocab_completed: dateKey === today() ? vocabDone : Number(existing?.vocab_completed || 0)
        });
      }));
      const failed = results.find(result => result.error);
      if (failed) throw failed.error;
      await load();
    } catch (error) {
      console.error("Study targets could not be saved:", error);
      setStatus("Your daily goals could not be saved. Please try again. " + (error?.message || ""), true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  async function addActivity(event) {
    event.preventDefault();
    if (loading) return;
    const date = $("studyActivityDate").value;
    const title = $("studyActivityTitle").value.trim();
    const bounds = weekBounds();
    if (!date || date < bounds.startKey || date > bounds.endKey || !title) {
      setStatus("Choose a day in the current week and enter an activity title.", true);
      return;
    }
    const button = $("studyPlanSubmit");
    if (button) button.disabled = true;
    setStatus("Adding activity to your week…");
    try {
      const result = await db.rpc("save_gre_study_plan_item", {
        p_id: null,
        p_activity_date: date,
        p_activity_type: $("studyActivityType").value,
        p_title: title,
        p_details: null
      });
      if (result.error) throw result.error;
      $("studyActivityTitle").value = "";
      await load();
    } catch (error) {
      console.error("Study activity could not be added:", error);
      setStatus("We couldn't add that activity. Please try again. " + (error?.message || ""), true);
    } finally {
      if (button) button.disabled = false;
    }
  }

  function openEdit(item) {
    editingId = item.id;
    $("studyPlanEditType").value = item.activity_type || "lesson";
    $("studyPlanEditName").value = item.title || "";
    $("studyPlanEditDate").value = item.activity_date || today();
    $("studyPlanEditStatus").textContent = "";
    updateDateLimits();
    $("studyPlanEditDialog").showModal();
    $("studyPlanEditName").focus();
  }

  async function saveEdit(event) {
    event.preventDefault();
    if (!editingId || loading) return;
    const title = $("studyPlanEditName").value.trim();
    const date = $("studyPlanEditDate").value;
    const bounds = weekBounds();
    if (!title || !date || date < bounds.startKey || date > bounds.endKey) {
      $("studyPlanEditStatus").textContent = "Enter a title and choose a date within this week.";
      return;
    }
    const button = $("studyPlanEditSave");
    button.disabled = true;
    $("studyPlanEditStatus").textContent = "Saving changes…";
    try {
      const item = plan.items.find(row => String(row.id) === String(editingId));
      const result = await db.rpc("save_gre_study_plan_item", {
        p_id: editingId,
        p_activity_date: date,
        p_activity_type: $("studyPlanEditType").value,
        p_title: title,
        p_details: item?.details || null
      });
      if (result.error) throw result.error;
      $("studyPlanEditStatus").textContent = "Activity updated.";
      $("studyPlanEditDialog").close();
      editingId = null;
      await load();
    } catch (error) {
      console.error("Study activity could not be updated:", error);
      $("studyPlanEditStatus").textContent = "Could not save changes. " + (error?.message || "");
    } finally {
      button.disabled = false;
    }
  }

  async function handleActivityAction(event) {
    const button = event.target.closest("button[data-action]");
    if (!button || loading) return;
    const item = plan.items.find(row => String(row.id) === String(button.dataset.id));
    if (!item) return;
    if (button.dataset.action === "edit") {
      openEdit(item);
      return;
    }
    button.disabled = true;
    try {
      let result;
      if (button.dataset.action === "toggle") {
        result = await db.rpc("set_gre_study_plan_item_completed", {
          p_id: item.id, p_completed: !item.completed
        });
      } else if (button.dataset.action === "delete") {
        const confirmed = window.DrillGREModal?.confirm
          ? await window.DrillGREModal.confirm({
              title: "Remove this activity?",
              message: "This activity will be removed from your weekly plan.",
              confirmText: "Remove activity",
              cancelText: "Keep activity",
              tone: "danger"
            })
          : window.confirm("Remove this activity from your weekly plan?");
        if (!confirmed) return;
        result = await db.rpc("delete_gre_study_plan_item", { p_id: item.id });
      }
      if (result?.error) throw result.error;
      setStatus(button.dataset.action === "toggle" ? "Updating activity…" : "Removing activity…");
      await load();
    } catch (error) {
      console.error("Study activity action failed:", error);
      setStatus("That change could not be saved. Please try again. " + (error?.message || ""), true);
    } finally {
      button.disabled = false;
    }
  }

  $("saveStudyTargets")?.addEventListener("click", saveTargets);
  $("studyPlanForm")?.addEventListener("submit", addActivity);
  $("studyPlanWeek")?.addEventListener("click", handleActivityAction);
  $("studyPlanEditForm")?.addEventListener("submit", saveEdit);
  document.querySelectorAll("[data-close-study-edit]").forEach(button => {
    button.addEventListener("click", () => $("studyPlanEditDialog").close());
  });
  $("studyPlanEditDialog")?.addEventListener("close", () => { editingId = null; });
  document.addEventListener("DOMContentLoaded", load);
})();
