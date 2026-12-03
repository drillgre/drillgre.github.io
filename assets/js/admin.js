
// ============================================================
// DrillGRE Admin
// Supabase configuration
// ============================================================

const SUPABASE_URL = "https://aayzpcfryixauwsytphd.supabase.co";
const SUPABASE_KEY = "sb_publishable_hdrTlMQ0yEIzHYzJMOBDIQ_u0rWfRNz";

const db = supabase.createClient(SUPABASE_URL, SUPABASE_KEY);

const $ = id => document.getElementById(id);

let user = null;
let lessonsCache = [];
let figureUrl = null;
let figurePath = null;
let stimulusFigureUrl = null;
let stimulusGroupsCache = [];
let vocabCache = [];
let vocabImportRows = [];
let vocabImportFileName = "";
let learnersCache = [];
let learnerPage = 1;
const LEARNER_PAGE_SIZE = 25;
let selectedLearner = null;
let adminQuestionsCache = null;
const loadedAdminTabs = new Set();
const adminTabLoads = new Map();

const typeNames = {
  quantitative_comparison: "Quantitative Comparison",
  multiple_choice_single: "Multiple Choice: Single Answer",
  multiple_choice_multiple: "Multiple Choice: Multiple Answers",
  numeric_entry: "Numeric Entry",
  data_interpretation: "Data Interpretation"
};

// Standard GRE Quant taxonomy. Use these exact IDs in CSV imports.
const categorySubtopics = {
  arithmetic: [
    ["number_properties", "Number properties"],
    ["divisibility_factors_multiples", "Divisibility, factors and multiples"],
    ["fractions_decimals", "Fractions and decimals"],
    ["ratios_proportions", "Ratios and proportions"],
    ["percentages", "Percentages"],
    ["exponents_roots", "Exponents and roots"],
    ["absolute_value", "Absolute value"]
  ],
  algebra: [
    ["algebraic_expressions", "Algebraic expressions"],
    ["linear_equations", "Linear equations"],
    ["systems_of_equations", "Systems of equations"],
    ["quadratic_equations", "Quadratic equations"],
    ["inequalities", "Inequalities"],
    ["functions", "Functions"],
    ["sequences_series", "Sequences and series"],
    ["word_problems", "Algebraic word problems"]
  ],
  geometry: [
    ["lines_angles", "Lines and angles"],
    ["triangles", "Triangles"],
    ["quadrilaterals_polygons", "Quadrilaterals and polygons"],
    ["circles", "Circles"],
    ["coordinate_geometry", "Coordinate geometry"],
    ["area_perimeter", "Area and perimeter"],
    ["solid_geometry", "Three-dimensional geometry"]
  ],
  data_analysis: [
    ["data_interpretation", "Data interpretation"],
    ["descriptive_statistics", "Descriptive statistics"],
    ["probability", "Probability"],
    ["combinatorics", "Combinatorics"],
    ["sets_venn_diagrams", "Sets and Venn diagrams"],
    ["statistical_distributions", "Statistical distributions"]
  ]
};
const categoryLabels = {
  arithmetic: "Arithmetic",
  algebra: "Algebra",
  geometry: "Geometry",
  data_analysis: "Data Analysis"
};

// Accept either canonical subtopic IDs or their display labels in CSV files.
// The legacy "counting" value is mapped to the standard "combinatorics" ID.
function normalizeImportSubtopic(category, value) {
  const raw = importText(value).toLowerCase();
  const options = categorySubtopics[category] || [];
  const match = options.find(([id, label]) =>
    id === raw || label.toLowerCase() === raw
  );
  if (match) return match[0];
  if (category === "data_analysis" && raw === "counting") return "combinatorics";
  return raw.replace(/[\s-]+/g, "_");
}

const slug = s =>
  s.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

const esc = s =>
  String(s ?? "").replace(/[&<>"']/g, c => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[c]));

function showAdminDialog({ title = "Information", message = "", confirmText = "Okay", showCancel = false } = {}) {
  const dialog = $("adminConfirmDialog");
  if (!dialog) {
    if (showCancel) return Promise.resolve(window.confirm(message));
    window.alert(message);
    return Promise.resolve(true);
  }
  $("adminConfirmTitle").textContent = title;
  $("adminConfirmMessage").textContent = message;
  $("adminConfirmAccept").textContent = confirmText;
  $("adminConfirmCancel").hidden = !showCancel;
  $("adminConfirmClose").hidden = !showCancel;
  return new Promise(resolve => {
    let settled = false;
    const finish = value => {
      if (settled) return;
      settled = true;
      $("adminConfirmAccept").removeEventListener("click", accept);
      $("adminConfirmCancel").removeEventListener("click", cancel);
      $("adminConfirmClose").removeEventListener("click", cancel);
      dialog.removeEventListener("cancel", onCancel);
      dialog.removeEventListener("close", onClose);
      if (dialog.open) dialog.close();
      resolve(value);
    };
    const accept = () => finish(true);
    const cancel = () => finish(false);
    const onCancel = event => { event.preventDefault(); finish(false); };
    const onClose = () => finish(false);
    $("adminConfirmAccept").addEventListener("click", accept);
    $("adminConfirmCancel").addEventListener("click", cancel);
    $("adminConfirmClose").addEventListener("click", cancel);
    dialog.addEventListener("cancel", onCancel);
    dialog.addEventListener("close", onClose);
    dialog.showModal();
  });
}
function showAdminConfirm({ title = "Confirm action", message = "Are you sure you want to continue?", confirmText = "Confirm" } = {}) {
  return showAdminDialog({ title, message, confirmText, showCancel: true });
}
function showAdminNotice(message, title = "Notice") {
  return showAdminDialog({ title, message: String(message ?? ""), confirmText: "Okay", showCancel: false });
}

const FIGURE_EXTENSIONS = Object.freeze({
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif"
});

function validateFigureFile(file, messageId, inputId) {
  if (!Object.prototype.hasOwnProperty.call(FIGURE_EXTENSIONS, file.type)) {
    message(messageId, "Use a PNG, JPEG, WebP, or GIF image. SVG and other file types are not accepted.");
    $(inputId).value = "";
    return null;
  }
  if (file.size > 5 * 1024 * 1024) {
    message(messageId, "The image must be smaller than 5 MB.");
    $(inputId).value = "";
    return null;
  }
  return FIGURE_EXTENSIONS[file.type];
}

function message(id, text, success = false) {
  const el = $(id);
  if (!el) return;

  el.textContent = text;
  el.style.color = success ? "#147d54" : "#b42318";
}


// ============================================================
// YouTube URL handling
// ============================================================

function getYouTubeEmbedUrl(url) {
  if (!url) return null;

  try {
    const parsed = new URL(url.trim());
    const hostname = parsed.hostname.toLowerCase();

    let videoId = "";

    if (hostname === "youtu.be" || hostname.endsWith(".youtu.be")) {
      videoId = parsed.pathname.split("/").filter(Boolean)[0] || "";
    }

    else if (
      hostname === "youtube.com" ||
      hostname.endsWith(".youtube.com") ||
      hostname === "youtube-nocookie.com" ||
      hostname.endsWith(".youtube-nocookie.com")
    ) {
      if (parsed.pathname === "/watch") {
        videoId = parsed.searchParams.get("v") || "";
      }

      else if (parsed.pathname.startsWith("/embed/")) {
        videoId = parsed.pathname.split("/embed/")[1].split("/")[0];
      }

      else if (parsed.pathname.startsWith("/shorts/")) {
        videoId = parsed.pathname.split("/shorts/")[1].split("/")[0];
      }
    }

    if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
      return null;
    }

    return `https://www.youtube-nocookie.com/embed/${videoId}`;

  } catch {
    return null;
  }
}


// ============================================================
// Explanation format controls
// ============================================================

function updateExplanationFields() {
  const type = $("explanationType").value;

  $("textExplanationField").hidden = type === "video";
  $("videoExplanationField").hidden = type === "text";

  $("explanation").required =
    type === "text" || type === "both";

  $("explanationVideo").required =
    type === "video" || type === "both";
}

$("explanationType").addEventListener(
  "change",
  updateExplanationFields
);


// ============================================================
// Authentication
// ============================================================

async function adminCheck(u) {
  const { data, error } = await db
    .from("profiles")
    .select("role")
    .eq("id", u.id)
    .single();

  if (error || data?.role !== "admin") {
    throw Error("This account does not have the DrillGRE admin role.");
  }
}

async function enter(u) {
  user = u;

  try {
    await adminCheck(u);
  } catch (e) {
    await db.auth.signOut();

    $("login").hidden = false;
    $("dashboard").hidden = true;

    message("loginMsg", e.message);
    return;
  }

  $("login").hidden = true;
  $("dashboard").hidden = false;
  const { data: adminProfile } = await db
    .from("profiles")
    .select("name")
    .eq("id", u.id)
    .maybeSingle();
  const adminFirstName = String(adminProfile?.name || u.user_metadata?.name || u.email || "Admin").trim().split(/\s+/)[0];
  $("who").textContent = adminFirstName + " · Admin workspace";

  // Load only the default Lessons tab. Other large datasets are loaded
  // on first visit to their tab, avoiding a costly all-dashboard startup.
  await loadLessons();
  loadedAdminTabs.add("lessons");
}

$("loginForm").onsubmit = async e => {
  e.preventDefault();

  message("loginMsg", "Signing in…");

  const { data, error } = await db.auth.signInWithPassword({
    email: $("email").value.trim(),
    password: $("password").value
  });

  if (error) {
    message("loginMsg", error.message);
  } else {
    await enter(data.user);
  }
};

$("logout").onclick = async () => {
  const button = $("logout");
  button.disabled = true;
  button.textContent = "Signing out…";
  try {
    const { error } = await db.auth.signOut({ scope: "local" });
    if (error) throw error;
    window.location.replace("/");
  } catch (error) {
    button.disabled = false;
    button.textContent = "Sign out";
    message("loginMsg", "Sign out failed. Please try again. " + (error.message || ""));
  }
};

(async () => {
  const { data } = await db.auth.getSession();

  if (data.session) {
    await enter(data.session.user);
  }
})();


// ============================================================
// Lessons
// ============================================================

function escapeLessonHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

// Convert legacy Markdown lesson content to safe, editable HTML.
function legacyMarkdownToHtml(markdown) {
  const lines = String(markdown || "").split(/\r?\n/);
  const out = [];
  let listType = null;

  const closeList = () => {
    if (listType) out.push(listType === "ul" ? "</ul>" : "</ol>");
    listType = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) { closeList(); continue; }

    const heading = line.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      closeList();
      const level = heading[1].length;
      out.push(`<h${level}>${escapeLessonHtml(heading[2])}</h${level}>`);
      continue;
    }

    const bullet = line.match(/^[-*+]\s+(.+)$/);
    const numbered = line.match(/^\d+[.)]\s+(.+)$/);
    if (bullet || numbered) {
      const wanted = bullet ? "ul" : "ol";
      if (listType !== wanted) {
        closeList();
        out.push(wanted === "ul" ? "<ul>" : "<ol>");
        listType = wanted;
      }
      out.push(`<li>${escapeLessonHtml((bullet || numbered)[1])}</li>`);
      continue;
    }

    closeList();
    out.push(`<p>${escapeLessonHtml(line)}</p>`);
  }

  closeList();
  return out.join("") || "<p></p>";
}

function setLessonEditorContent(content) {
  let html = "";
  if (content && typeof content === "object" && typeof content.html === "string") {
    html = content.html;
  } else if (content && typeof content === "object" && typeof content.markdown === "string") {
    html = legacyMarkdownToHtml(content.markdown);
  } else if (typeof content === "string") {
    html = legacyMarkdownToHtml(content);
  }
  $("lessonSource").value = html;
}

function updateLessonVideoPreview() {
  const input = $("lessonVideo").value.trim();
  const embedUrl = input ? getYouTubeEmbedUrl(input) : "";

  if (!input) {
    $("lessonVideoPreview").innerHTML = "";
    return;
  }

  if (!embedUrl) {
    $("lessonVideoPreview").innerHTML =
      '<p class="field-note">Enter a valid YouTube video URL to preview it.</p>';
    return;
  }

  $("lessonVideoPreview").innerHTML = `
    <div class="lesson-video-preview-wrap">
      <iframe
        class="lesson-video-preview"
        src="${esc(embedUrl)}"
        title="Lesson teaching video preview"
        loading="lazy"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowfullscreen></iframe>
    </div>
  `;
}

async function loadLessons() {
  const { data, error } = await db
    .from("lessons")
    .select("id,title,slug,module_id,sort_order,published,modules(id,title,slug)")
    .order("sort_order");

  if (error) {
    $("lessonList").textContent = error.message;
    return;
  }

  lessonsCache = data || [];

  // Group lessons by their parent module/topic instead of mixing all lessons
  // into one global list. Keep the existing lesson-level actions unchanged.
  const lessonGroups = new Map();
  lessonsCache.forEach(lesson => {
    const groupId = String(lesson.module_id || "unassigned");
    if (!lessonGroups.has(groupId)) {
      lessonGroups.set(groupId, {
        title: lesson.modules?.title || "Unassigned topic",
        lessons: []
      });
    }
    lessonGroups.get(groupId).lessons.push(lesson);
  });

  const sortedGroups = [...lessonGroups.entries()].sort((a, b) =>
    a[1].title.localeCompare(b[1].title)
  );

  $("lessonList").innerHTML = lessonsCache.length
    ? `
      <div class="panel" style="padding:12px 14px;margin:0 0 16px;display:flex;align-items:center;gap:12px;flex-wrap:wrap">
        <label style="display:flex;align-items:center;gap:8px;font-weight:600;margin:0">
          <input type="checkbox" id="selectAllLessons" style="width:17px;height:17px">
          Select all lessons
        </label>
        <span id="selectedLessonCount" class="meta">0 selected</span>
        <button type="button" id="bulkPublishLessons" disabled>Publish selected</button>
        <button type="button" class="secondary" id="bulkUnpublishLessons" disabled>Unpublish selected</button>
        <button type="button" class="del" id="bulkDeleteLessons" disabled>Delete selected</button>
      </div>
      ` + sortedGroups.map(([groupId, group]) => {
        const publishedCount = group.lessons.filter(lesson => lesson.published).length;
        const draftCount = group.lessons.length - publishedCount;
        const lessonCards = group.lessons
          .slice()
          .sort((a, b) => Number(a.sort_order || 0) - Number(b.sort_order || 0) ||
            String(a.title).localeCompare(String(b.title)))
          .map(l => `
            <div class="entry">
              <label style="display:flex;align-items:center;gap:10px;min-width:0;margin:0">
                <input type="checkbox" class="lesson-select" data-lesson-select="${esc(l.id)}" aria-label="Select ${esc(l.title)}" style="width:17px;height:17px;flex:0 0 auto">
                <span style="min-width:0">
                  <strong>${esc(l.title)}</strong>
                <div class="meta">
                  ${l.published ? "Published" : "Draft"}
                  · order ${l.sort_order}
                </div>
                </span>
              </label>
              <div class="buttons">
                <button type="button" data-view="${l.id}">View</button>
                <button type="button" data-edit="${l.id}">Edit</button>
                <button type="button" data-pub="${l.id}">
                  ${l.published ? "Unpublish" : "Publish"}
                </button>
                <button type="button" class="del" data-del="${l.id}">Delete</button>
              </div>
            </div>
          `).join("");

        return `
          <section class="lesson-topic-group" data-topic-group="${esc(groupId)}" style="margin:0 0 26px">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding:12px 16px;margin-bottom:10px;background:#eef3ff;border:1px solid #dbe5ff;border-radius:12px">
              <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap">
                <label style="display:flex !important;flex-direction:row !important;align-items:center;justify-content:flex-start;gap:9px;margin:0;cursor:pointer;white-space:nowrap;width:auto">
                  <input type="checkbox" class="topic-select" data-topic-select="${esc(groupId)}" aria-label="Select all lessons in ${esc(group.title)}" style="width:18px;height:18px;min-width:18px;flex:0 0 18px;margin:0">
                  <strong style="display:inline;font-size:16px;color:#173b78;white-space:nowrap">${esc(group.title)}</strong>
                </label>
                ${groupId !== "unassigned" ? `<button type="button" class="secondary" data-rename-module="${esc(groupId)}">Rename topic</button>` : ""}
              </div>
              <span class="meta">${group.lessons.length} lessons · ${publishedCount} published · ${draftCount} drafts</span>
            </div>
            <div class="lesson-topic-items">${lessonCards}</div>
          </section>
        `;
      }).join("")
    : "<p>No lessons yet. Create your first lesson.</p>";

  const lessonSelectBoxes = [...$("lessonList").querySelectorAll("[data-lesson-select]")];
  const topicSelectBoxes = [...$("lessonList").querySelectorAll("[data-topic-select]")];
  const selectAllLessons = $("selectAllLessons");
  const bulkDeleteLessons = $("bulkDeleteLessons");
  const selectedLessonCount = $("selectedLessonCount");
  const refreshLessonSelection = () => {
    const selected = lessonSelectBoxes.filter(box => box.checked).length;
    selectedLessonCount.textContent = selected + " selected";
    bulkDeleteLessons.disabled = selected === 0;
    $("bulkPublishLessons").disabled = selected === 0;
    $("bulkUnpublishLessons").disabled = selected === 0;
    selectAllLessons.checked = selected > 0 && selected === lessonSelectBoxes.length;
    selectAllLessons.indeterminate = selected > 0 && selected < lessonSelectBoxes.length;

    topicSelectBoxes.forEach(topicBox => {
      const group = topicBox.closest("[data-topic-group]");
      const groupLessons = [...group.querySelectorAll("[data-lesson-select]")];
      const groupSelected = groupLessons.filter(box => box.checked).length;
      topicBox.checked = groupLessons.length > 0 && groupSelected === groupLessons.length;
      topicBox.indeterminate = groupSelected > 0 && groupSelected < groupLessons.length;
    });
  };
  lessonSelectBoxes.forEach(box => box.addEventListener("change", refreshLessonSelection));
  topicSelectBoxes.forEach(topicBox => {
    topicBox.addEventListener("change", () => {
      const group = topicBox.closest("[data-topic-group]");
      group.querySelectorAll("[data-lesson-select]").forEach(box => {
        box.checked = topicBox.checked;
      });
      refreshLessonSelection();
    });
  });
  selectAllLessons.addEventListener("change", () => {
    lessonSelectBoxes.forEach(box => { box.checked = selectAllLessons.checked; });
    refreshLessonSelection();
  });
  bulkDeleteLessons.addEventListener("click", deleteSelectedLessons);
  $("bulkPublishLessons").addEventListener("click", () => setSelectedLessonsPublished(true));
  $("bulkUnpublishLessons").addEventListener("click", () => setSelectedLessonsPublished(false));
  $("lessonList").querySelectorAll("[data-rename-module]").forEach(button => {
    button.onclick = () => renameModule(button.dataset.renameModule);
  });
  refreshLessonSelection();

  $("lessonList").querySelectorAll("[data-view]").forEach(button => {
    button.onclick = () => {
      const lesson = lessonsCache.find(item => String(item.id) === String(button.dataset.view));
      if (lesson) window.open("/quant/lesson/?slug=" + encodeURIComponent(lesson.slug) + "&admin=1", "_blank", "noopener");
    };
  });
  $("lessonList").querySelectorAll("[data-edit]").forEach(button => {
    button.onclick = () => editLesson(button.dataset.edit);
  });
  $("lessonList").querySelectorAll("[data-pub]").forEach(button => {
    button.onclick = () => toggleLesson(button.dataset.pub);
  });
  $("lessonList").querySelectorAll("[data-del]").forEach(button => {
    button.onclick = () => deleteLesson(button.dataset.del);
  });
}

async function loadLessonOptions() {
  const { data, error } = await db
    .from("lessons")
    .select("id,title")
    .order("title");

  if (error) return;

  $("linkedLesson").innerHTML =
    '<option value="">None</option>' +
    (data || []).map(l =>
      `<option value="${esc(l.id)}">${esc(l.title)}</option>`
    ).join("");
}

$("newLesson").onclick = () => {
  $("lessonForm").reset();
  $("lessonId").value = "";
  $("lessonFormTitle").textContent = "New lesson";
  $("order").value = 0;
  $("moduleSlug").dataset.manual = "";
  $("slug").dataset.manual = "";
  $("lessonVideoPreview").innerHTML = "";
  setLessonEditorContent({ html: "<p></p>" });
  message("lessonMsg", "");
  $("lessonDialog").showModal();
};

$("moduleTitle").oninput = () => {
  if (!$("moduleSlug").dataset.manual) {
    $("moduleSlug").value = slug($("moduleTitle").value);
  }
};
$("moduleSlug").oninput = () => { $("moduleSlug").dataset.manual = "1"; };

$("title").oninput = () => {
  if (!$("slug").dataset.manual) {
    $("slug").value = slug($("title").value);
  }
};
$("slug").oninput = () => { $("slug").dataset.manual = "1"; };

$("lessonVideo").addEventListener("input", updateLessonVideoPreview);

async function editLesson(id) {
  const { data, error } = await db
    .from("lessons")
    .select("*,modules(*)")
    .eq("id", id)
    .single();

  if (error) {
    showAdminNotice(error.message);
    return;
  }

  $("lessonId").value = data.id;
  $("moduleTitle").value = data.modules?.title || "";
  $("moduleSlug").value = data.modules?.slug || "";
  $("title").value = data.title || "";
  $("slug").value = data.slug || "";
  $("order").value = data.sort_order ?? 0;
  $("lessonPublished").checked = !!data.published;
  $("lessonVideo").value = data.content?.video_url || "";
  $("lessonFormTitle").textContent = "Edit lesson";

  setLessonEditorContent(data.content);
  updateLessonVideoPreview();
  message("lessonMsg", "");
  $("lessonDialog").showModal();
}

$("lessonForm").onsubmit = async e => {
  e.preventDefault();
  message("lessonMsg", "Saving…");

  const moduleTitle = $("moduleTitle").value.trim();
  const moduleSlug = slug($("moduleSlug").value);
  const lessonTitle = $("title").value.trim();
  const lessonSlug = slug($("slug").value);
  const videoInput = $("lessonVideo").value.trim();
  const videoUrl = videoInput ? getYouTubeEmbedUrl(videoInput) : null;

  if (!moduleTitle || !moduleSlug || !lessonTitle || !lessonSlug) {
    message("lessonMsg", "Complete the module and lesson titles.");
    return;
  }
  if (videoInput && !videoUrl) {
    message("lessonMsg", "Please enter a valid YouTube URL.");
    return;
  }

  const html = $("lessonSource").value;
  const textContent = html.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").trim();
  if (!textContent) {
    message("lessonMsg", "Please write some lesson content before saving.");
    return;
  }

  let { data: mod, error } = await db
    .from("modules")
    .select("id")
    .eq("slug", moduleSlug)
    .maybeSingle();

  if (error) {
    message("lessonMsg", error.message);
    return;
  }

  if (!mod) {
    const result = await db
      .from("modules")
      .insert({
        title: moduleTitle,
        slug: moduleSlug,
        sort_order: +$("order").value || 0,
        published: $("lessonPublished").checked
      })
      .select("id")
      .single();

    if (result.error) {
      message("lessonMsg", result.error.message);
      return;
    }
    mod = result.data;
  } else {
    const result = await db
      .from("modules")
      .update({
        title: moduleTitle,
        sort_order: +$("order").value || 0
      })
      .eq("id", mod.id);

    if (result.error) {
      message("lessonMsg", result.error.message);
      return;
    }
  }

  const body = {
    module_id: mod.id,
    title: lessonTitle,
    slug: lessonSlug,
    sort_order: +$("order").value || 0,
    published: $("lessonPublished").checked,
    content: {
      html,
      video_url: videoUrl
    },
    updated_at: new Date().toISOString()
  };

  const id = $("lessonId").value;
  const result = id
    ? await db.from("lessons").update(body).eq("id", id)
    : await db.from("lessons").insert(body);

  if (result.error) {
    message("lessonMsg", result.error.message);
    return;
  }

  $("lessonDialog").close();
  // Keep the editor responsive after save; refresh the background lists without
  // holding the form workflow open for two additional database round trips.
  void Promise.all([loadLessons(),loadLessonOptions()]).catch(error =>
    console.warn("Lesson saved, but the admin lists could not be refreshed:",error)
  );
};

async function toggleLesson(id) {
  const lesson = lessonsCache.find(x => String(x.id) === String(id));
  if (!lesson) return;

  const result = await db
    .from("lessons")
    .update({
      published: !lesson.published,
      updated_at: new Date().toISOString()
    })
    .eq("id", id);

  if (result.error) showAdminNotice(result.error.message);
  else await loadLessons();
}

async function setSelectedLessonsPublished(published) {
  const selectedIds = [...$("lessonList").querySelectorAll("[data-lesson-select]:checked")]
    .map(box => box.dataset.lessonSelect);
  if (!selectedIds.length) return;
  const action = published ? "publish" : "unpublish";
  if (!await showAdminConfirm({
    title: (published ? "Publish" : "Unpublish") + " selected lessons",
    message: "Are you sure you want to " + action + " " + selectedIds.length + " selected lesson(s)?",
    confirmText: published ? "Publish lessons" : "Unpublish lessons"
  })) return;

  $("bulkPublishLessons").disabled = true;
  $("bulkUnpublishLessons").disabled = true;
  const { error } = await db.from("lessons")
    .update({ published, updated_at: new Date().toISOString() })
    .in("id", selectedIds);
  if (error) {
    showAdminNotice("Could not " + action + " the selected lessons: " + error.message, "Update failed");
    return;
  }
  await loadLessons();
  showAdminNotice(selectedIds.length + " lesson(s) " + (published ? "published" : "unpublished") + " successfully.",
    published ? "Lessons published" : "Lessons unpublished");
}

let renamingModuleId = null;

async function renameModule(moduleId) {
  const moduleLessons = lessonsCache.filter(item => String(item.module_id) === String(moduleId));
  const currentTitle = moduleLessons[0]?.modules?.title || "";
  if (!currentTitle) return;
  renamingModuleId = moduleId;
  $("topicRenameInput").value = currentTitle;
  $("topicRenameMsg").textContent = "";
  $("topicRenameDialog").showModal();
  $("topicRenameInput").focus();
  $("topicRenameInput").select();
}

$("topicRenameClose").addEventListener("click", () => $("topicRenameDialog").close());
$("topicRenameCancel").addEventListener("click", () => $("topicRenameDialog").close());
$("topicRenameForm").addEventListener("submit", async event => {
  event.preventDefault();
  const title = $("topicRenameInput").value.trim();
  if (!title) {
    message("topicRenameMsg", "Topic name cannot be empty.");
    return;
  }
  if (!renamingModuleId) return;
  const currentTitle = lessonsCache.find(item => String(item.module_id) === String(renamingModuleId))?.modules?.title || "";
  if (title === currentTitle) {
    $("topicRenameDialog").close();
    return;
  }
  $("topicRenameSave").disabled = true;
  $("topicRenameSave").textContent = "Saving…";
  const { error } = await db.from("modules").update({ title }).eq("id", renamingModuleId);
  $("topicRenameSave").disabled = false;
  $("topicRenameSave").textContent = "Save topic name";
  if (error) {
    message("topicRenameMsg", "Could not rename this topic: " + error.message);
    return;
  }
  $("topicRenameDialog").close();
  renamingModuleId = null;
  await loadLessons();
  await loadLessonOptions();
  showAdminNotice("The topic has been renamed to “" + title + "”. All lessons under this topic now use the updated name.", "Topic renamed");
});

async function deleteSelectedLessons() {
  const selectedIds = [...$("lessonList").querySelectorAll("[data-lesson-select]:checked")]
    .map(box => box.dataset.lessonSelect);
  if (!selectedIds.length) return;
  if (!await showAdminConfirm({
    title: "Delete selected lessons",
    message: "Permanently delete " + selectedIds.length + " selected lesson(s)? This action cannot be undone.",
    confirmText: "Delete lessons"
  })) return;

  const button = $("bulkDeleteLessons");
  button.disabled = true;
  button.textContent = "Deleting…";
  const failures = [];
  let deleted = 0;
  for (const id of selectedIds) {
    const lesson = lessonsCache.find(item => String(item.id) === String(id));
    const result = await db.from("lessons").delete().eq("id", id);
    if (result.error) failures.push((lesson?.title || id) + ": " + result.error.message);
    else deleted++;
  }
  await Promise.all([loadLessons(), loadLessonOptions()]);
  if (failures.length) {
    showAdminNotice(
      deleted + " lesson(s) deleted. " + failures.length + " could not be deleted:\n" +
      failures.join("\n"),
      "Bulk deletion partially completed"
    );
  } else {
    showAdminNotice(deleted + " lesson(s) deleted successfully.", "Lessons deleted");
  }
}

async function deleteLesson(id) {
  if (!await showAdminConfirm({ title: "Delete lesson", message: "Are you sure you want to delete this lesson? This action cannot be undone.", confirmText: "Delete" })) return;

  const result = await db
    .from("lessons")
    .delete()
    .eq("id", id);

  if (result.error) showAdminNotice(result.error.message);
  else {
    await loadLessons();
    await loadLessonOptions();
  }
}


// ============================================================
// Question option helpers
// ============================================================

function parseOptions(raw) {
  if (Array.isArray(raw)) {
    return raw.map((x, i) =>
      typeof x === "string"
        ? {
            label: String.fromCharCode(65 + i),
            text: x
          }
        : x
    );
  }

  if (typeof raw === "string") {
    try {
      return parseOptions(JSON.parse(raw));
    } catch {
      return raw
        .split("\n")
        .filter(Boolean)
        .map((text, i) => ({
          label: String.fromCharCode(65 + i),
          text
        }));
    }
  }

  return [];
}

function answerString(raw) {
  if (Array.isArray(raw)) return raw;

  if (raw && typeof raw === "object") {
    return raw.answer ?? raw.value ?? raw.selected ?? "";
  }

  return raw ?? "";
}

function optionRow(o, i) {
  const label = o.label || String.fromCharCode(65 + i);

  return `
    <div class="option-row">
      <span class="option-label">${esc(label)}.</span>

      <input
        class="option-text"
        aria-label="Option ${esc(label)}"
        value="${esc(o.text ?? "")}"
        placeholder="Enter option ${esc(label)}">

      <button
        type="button"
        class="secondary remove-option"
        data-remove-option>
        Remove
      </button>
    </div>
  `;
}

function collectOptions() {
  return [
    ...document.querySelectorAll("#optionRows .option-row")
  ].map((row, i) => ({
    label: String.fromCharCode(65 + i),
    text: row.querySelector(".option-text").value.trim()
  })).filter(o => o.text);
}

function renumberOptions() {
  document.querySelectorAll("#optionRows .option-row")
    .forEach((row, i) => {
      row.querySelector(".option-label").textContent =
        String.fromCharCode(65 + i) + ".";
    });
}

function syncCorrectChoices() {
  const type = $("qType").value;
  const multiple = type === "multiple_choice_multiple";

  const prior = [
    ...document.querySelectorAll("#correctChoices input:checked")
  ].map(x => x.value);

  const options = collectOptions();

  $("correctChoices").innerHTML = options.map(o => `
    <label class="choice">
      <input
        type="${multiple ? "checkbox" : "radio"}"
        name="dynamicAnswer"
        value="${esc(o.label)}"
        ${prior.includes(o.label) ? "checked" : ""}
        ${!multiple ? "required" : ""}>

      <span>
        <b>${esc(o.label)}.</b> ${esc(o.text)}
      </span>
    </label>
  `).join("");
}


// ============================================================
// Dynamic question fields
// ============================================================

function renderDynamicFields(
  existingOptions = [],
  existingAnswer = "",
  extra = {}
) {
  const type = $("qType").value;

  const opts = parseOptions(existingOptions);
  const ans = answerString(existingAnswer);

  const answerList = Array.isArray(ans)
    ? ans.map(String)
    : String(ans).split(",").map(s => s.trim()).filter(Boolean);

  let html = "";

  if (type === "quantitative_comparison") {
    const qa = extra.quantity_a ?? opts[0]?.text ?? "";
    const qb = extra.quantity_b ?? opts[1]?.text ?? "";

    html = `
      <div class="dynamic-card">
        <h3>Quantitative Comparison</h3>

        <label>Quantity A</label>
        <textarea id="quantityA" rows="2">${esc(qa)}</textarea>

        <label>Quantity B</label>
        <textarea id="quantityB" rows="2">${esc(qb)}</textarea>

        <label>Correct answer</label>

        <div class="answer-choices">
          ${[
            ["A", "Quantity A is greater"],
            ["B", "Quantity B is greater"],
            ["C", "The two quantities are equal"],
            ["D", "The relationship cannot be determined"]
          ].map(([v, t]) => `
            <label class="choice">
              <input
                type="radio"
                name="dynamicAnswer"
                value="${v}"
                ${String(ans) === v ? "checked" : ""}
                required>

              <span><b>${v}.</b> ${t}</span>
            </label>
          `).join("")}
        </div>
      </div>
    `;

  } else if (type === "numeric_entry") {
    const numeric = extra.numeric_answer ??
      (typeof ans === "object" ? ans.value : ans) ?? "";

    const tolerance = extra.tolerance ?? "";

    html = `
      <div class="dynamic-card">
        <h3>Numeric Entry</h3>

        <label>Correct numerical answer</label>
        <input
          id="numericAnswer"
          type="text"
          inputmode="decimal"
          value="${esc(numeric)}"
          placeholder="e.g. 12.5"
          required>

        <label>Optional tolerance</label>
        <input
          id="numericTolerance"
          type="number"
          min="0"
          step="any"
          value="${esc(tolerance)}"
          placeholder="e.g. 0.01">

        <p class="field-note">
          Tolerance allows answers close to the correct value to be accepted.
        </p>
      </div>
    `;

  } else {
    const multiple = type === "multiple_choice_multiple";

    const defaultOptions = opts.length
      ? opts
      : [
          { label: "A", text: "" },
          { label: "B", text: "" },
          { label: "C", text: "" },
          { label: "D", text: "" }
        ];

    html = `
      <div class="dynamic-card">
        <h3>Answer options</h3>

        <p class="field-note">
          For a linked Data Interpretation set, create a shared stimulus above
          and associate all three questions with the same group.
        </p>

        <div id="optionRows">
          ${defaultOptions.map((o, i) => optionRow(o, i)).join("")}
        </div>

        <button
          type="button"
          class="secondary add-option"
          id="addOption">
          + Add option
        </button>

        <label>Correct answer${multiple ? "s" : ""}</label>

        <div class="answer-choices" id="correctChoices">
          ${defaultOptions.map((o, i) => {
            const v = o.label || String.fromCharCode(65 + i);

            return `
              <label class="choice">
                <input
                  type="${multiple ? "checkbox" : "radio"}"
                  name="dynamicAnswer"
                  value="${esc(v)}"
                  ${answerList.includes(v) ? "checked" : ""}
                  ${!multiple ? "required" : ""}>

                <span>
                  <b>${esc(v)}.</b>
                  ${esc(o.text || "Option " + v)}
                </span>
              </label>
            `;
          }).join("")}
        </div>
      </div>
    `;
  }

  $("dynamicFields").innerHTML = html;

  if (
    type !== "quantitative_comparison" &&
    type !== "numeric_entry"
  ) {
    $("addOption")?.addEventListener("click", () => {
      const rows = $("optionRows");
      const n = rows.querySelectorAll(".option-row").length;

      const row = document.createElement("div");

      row.innerHTML = optionRow({
        label: String.fromCharCode(65 + n),
        text: ""
      }, n);

      rows.appendChild(row.firstElementChild);

      syncCorrectChoices();
    });

    $("optionRows")?.addEventListener("input", syncCorrectChoices);

    $("optionRows")?.addEventListener("click", e => {
      if (e.target.matches("[data-remove-option]")) {
        e.preventDefault();

        e.target.closest(".option-row").remove();

        renumberOptions();
        syncCorrectChoices();
      }
    });
  }
}

$("qType").addEventListener("change", () => {
  renderDynamicFields();
});


// ============================================================
// GRE topic classification and shared Data Analysis stimuli
// ============================================================

function fillSubtopicOptions(selected = "") {
  const category = $("topicCategory").value;
  const options = categorySubtopics[category] || [];
  $("subtopic").innerHTML = options.map(([value,label]) =>
    `<option value="${value}">${label}</option>`
  ).join("");
  if (selected && options.some(([value]) => value === selected)) {
    $("subtopic").value = selected;
  }
}

function updateStimulusPanel() {
  const isDataAnalysis = $("topicCategory").value === "data_analysis";
  $("stimulusPanel").hidden = !isDataAnalysis;
  if (!isDataAnalysis) {
    $("stimulusGroup").value = "";
    $("stimulusEditor").hidden = true;
    renderSelectedStimulusPreview();
  }
}

function renderSelectedStimulusPreview() {
  const id = $("stimulusGroup").value;
  const group = stimulusGroupsCache.find(item => item.id === id);
  const target = $("stimulusSelectedPreview");
  if (!target || !group) {
    if (target) target.innerHTML = "";
    return;
  }
  target.innerHTML = `
    <div class="field-note"><b>${esc(group.title)}</b></div>
    ${group.stimulus_text ? `<p>${esc(group.stimulus_text)}</p>` : ""}
    ${group.figure_url ? `<img src="${esc(group.figure_url)}" alt="Shared stimulus figure preview">` : ""}
  `;
}

function stimulusQuestionCount(stimulusId) {
  return (adminQuestionsCache || []).filter(row => String(row.stimulus_id || "") === String(stimulusId)).length;
}

function updateStimulusBatchControls() {
  const isDataAnalysis = $("topicCategory")?.value === "data_analysis";
  const groupId = isDataAnalysis ? ($("stimulusGroup")?.value || "") : "";
  const isNewQuestion = !$("questionId")?.value;
  const addButton = $("saveAndAddQuestion");
  const status = $("stimulusBatchStatus");
  if (!addButton) return;
  const count = groupId ? stimulusQuestionCount(groupId) : 0;
  const remaining = Math.max(0,3-count);
  // Keep the action visible as soon as Data Analysis is selected.
  // It becomes enabled once an existing stimulus group is selected.
  addButton.hidden = !isDataAnalysis || !isNewQuestion || remaining === 0;
  addButton.disabled = !groupId || !isNewQuestion || remaining === 0;
  if (status) {
    status.hidden = !groupId;
    status.textContent = groupId
      ? count + " of 3 questions added to this stimulus group. " + remaining + " remaining."
      : "";
  }
}

function resetQuestionFieldsForStimulusBatch() {
  $("questionId").value = "";
  $("qText").value = "";
  $("explanation").value = "";
  $("explanationVideo").value = "";
  $("figure").value = "";
  $("preview").innerHTML = "";
  figureUrl = null;
  figurePath = null;
  $("qPublished").checked = false;
  renderDynamicFields();
  updateExplanationFields();
  message("questionMsg", "");
  $("qText").focus();
}

async function loadStimulusGroups(selectedId = "") {
  const select = $("stimulusGroup");
  if (!select) return;

  const groupsResult = await db.from("question_stimuli")
    .select("id,title,stimulus_text,figure_url")
    .order("created_at", { ascending: false });

  if (groupsResult.error) {
    select.innerHTML = '<option value="">No shared stimulus (standalone question)</option>';
    message("stimulusMsg", groupsResult.error.message);
    return;
  }

  const counts = {};
  const publishedCounts = {};
  (adminQuestionsCache || []).forEach(row => {
    if (row.stimulus_id) {
      counts[row.stimulus_id] = (counts[row.stimulus_id] || 0) + 1;
      if (row.published) publishedCounts[row.stimulus_id] = (publishedCounts[row.stimulus_id] || 0) + 1;
    }
  });

  stimulusGroupsCache = groupsResult.data || [];
  select.innerHTML = '<option value="">No shared stimulus (standalone question)</option>' +
    stimulusGroupsCache.map(group => {
      const count = counts[group.id] || 0;
      return `<option value="${esc(group.id)}">${esc(group.title)} · ${count}/3 linked, ${publishedCounts[group.id] || 0}/3 published</option>`;
    }).join("");

  if (selectedId) select.value = selectedId;
  renderSelectedStimulusPreview();
  updateStimulusBatchControls();
}

$("stimulusGroup").addEventListener("change", () => {
  renderSelectedStimulusPreview();
  updateStimulusBatchControls();
});

$("topicCategory").addEventListener("change", () => {
  fillSubtopicOptions();
  updateStimulusPanel();
  updateStimulusBatchControls();
});

$("newStimulusGroup").addEventListener("click", () => {
  $("stimulusTitle").value = "";
  $("stimulusText").value = "";
  $("stimulusFigure").value = "";
  $("stimulusFigurePreview").innerHTML = "";
  stimulusFigureUrl = null;
  $("stimulusEditor").hidden = false;
  message("stimulusMsg", "");
});

$("stimulusFigure").addEventListener("change", async () => {
  const file = $("stimulusFigure").files[0];
  if (!file) return;

  const ext = validateFigureFile(file, "stimulusMsg", "stimulusFigure");
  if (!ext) return;

  $("stimulusFigurePreview").textContent = "Uploading shared figure…";
  const path = `${user.id}/stimulus-${crypto.randomUUID()}.${ext}`;
  const { error } = await db.storage.from("question-figures").upload(path, file, {
    contentType: file.type
  });

  if (error) {
    message("stimulusMsg", "Upload failed: " + error.message);
    return;
  }

  const { data } = db.storage.from("question-figures").getPublicUrl(path);
  stimulusFigureUrl = data.publicUrl;
  $("stimulusFigurePreview").innerHTML =
    `<img src="${esc(stimulusFigureUrl)}" alt="Shared stimulus preview">`;
});

$("saveStimulusGroup").addEventListener("click", async () => {
  const title = $("stimulusTitle").value.trim();
  const stimulusText = $("stimulusText").value.trim();
  if (!title || (!stimulusText && !stimulusFigureUrl)) {
    message("stimulusMsg", "Enter a title and provide shared instructions or a figure.");
    return;
  }

  $("saveStimulusGroup").disabled = true;
  message("stimulusMsg", "Saving shared stimulus…");
  const { data, error } = await db.from("question_stimuli").insert({
    title,
    stimulus_text: stimulusText,
    figure_url: stimulusFigureUrl
  }).select("id").single();
  $("saveStimulusGroup").disabled = false;

  if (error) {
    message("stimulusMsg", error.message);
    return;
  }

  await loadStimulusGroups(data.id);
  $("stimulusEditor").hidden = true;
  message("stimulusMsg", "Stimulus saved. Link three Data Analysis questions to this group.", true);
});

// ============================================================
// New question
// ============================================================

$("newQuestion").onclick = async () => {
  await ensureAdminTabLoaded("questions");
  $("questionForm").reset();

  $("questionId").value = "";

  $("topicCategory").value = "arithmetic";
  $("questionUsage").value = "both";
  fillSubtopicOptions("number_properties");
  updateStimulusPanel();
  $("stimulusGroup").value = "";
  $("stimulusEditor").hidden = true;
  stimulusFigureUrl = null;

  figureUrl = null;
  figurePath = null;

  $("preview").innerHTML = "";

  $("questionFormTitle").textContent = "New question";

  message("questionMsg", "");
  updateStimulusBatchControls();

  updateExplanationFields();
  renderDynamicFields();

  $("questionDialog").showModal();
};


// ============================================================
// Figure upload
// ============================================================

$("figure").onchange = async () => {
  const file = $("figure").files[0];

  if (!file) return;

  const ext = validateFigureFile(file, "questionMsg", "figure");
  if (!ext) return;

  $("preview").textContent = "Uploading…";

  const path = `${user.id}/${crypto.randomUUID()}.${ext}`;

  const { error } = await db
    .storage
    .from("question-figures")
    .upload(path, file, {
      contentType: file.type
    });

  if (error) {
    $("preview").textContent = "Upload failed: " + error.message;
    return;
  }

  const { data } = db
    .storage
    .from("question-figures")
    .getPublicUrl(path);

  figureUrl = data.publicUrl;
  figurePath = path;

  $("preview").innerHTML = `
    <img
      src="${esc(figureUrl)}"
      alt="Question figure preview">
  `;
};


// ============================================================
// Load questions
// ============================================================

let selectedQuestionIds = new Set();

function updateQuestionBulkControls() {
  const selected = selectedQuestionIds.size;
  $("questionSelectionCount").textContent = selected + " selected";
  $("deleteSelectedQuestions").disabled = selected === 0;
  $("publishSelectedQuestions").disabled = selected === 0;
  $("publishSelectedQuestions").textContent = "[Un]Publish selected";
  $("selectAllQuestions").checked = false;
  const visible = [...$("questionList").querySelectorAll("[data-qselect]")];
  $("selectAllQuestions").checked = visible.length > 0 && visible.every(input => input.checked);
  $("selectAllQuestions").indeterminate = visible.some(input => input.checked) && !visible.every(input => input.checked);
  const category = $("categoryFilter").value;
  $("deleteCategoryQuestions").disabled = !category;
  $("deleteCategoryQuestions").textContent = category
    ? "Delete all in category"
    : "Delete category";
  $("publishCategoryQuestions").disabled = !category;
  $("publishCategoryQuestions").textContent = "[Un]Publish category";
}

function populateSubtopicFilter(reset = false) {
  const select = $("subtopicFilter");
  if (!select) return;
  const category = $("categoryFilter").value;
  const previous = reset ? "" : select.value;
  const entries = category
    ? (categorySubtopics[category] || [])
    : Object.values(categorySubtopics).flat();
  const unique = [...new Map(entries.map(([id, label]) => [id, label])).entries()];
  select.innerHTML = '<option value="">All subcategories</option>' +
    unique.map(([id, label]) => '<option value="' + esc(id) + '">' + esc(label) + '</option>').join("");
  if (unique.some(([id]) => id === previous)) select.value = previous;
}

async function loadQuestions() {
  const { data, error } = await db
    .from("questions")
    .select("id,topic,topic_category,subtopic,stimulus_id,question_type,difficulty,question_usage,question_text,published")
    .order("created_at", { ascending: false });

  if (error) {
    $("questionList").textContent = error.message;
    return;
  }

  adminQuestionsCache = data || [];
  const search = $("search").value.toLowerCase();
  const category = $("categoryFilter").value;
  const subtopic = $("subtopicFilter").value;
  const type = $("typeFilter").value;
  const level = $("levelFilter").value;
  const status = $("statusFilter").value;

  const rows = (data || []).filter(x =>
    (!category || x.topic_category === category) &&
    (!subtopic || x.subtopic === subtopic) &&
    (!search ||
      (x.topic + " " + x.question_text)
        .toLowerCase()
        .includes(search)) &&
    (!type || x.question_type === type) &&
    (!level || String(x.difficulty) === level) &&
    (!status || (status === "published" ? x.published === true : x.published !== true))
  );

  const visibleIds = new Set(rows.map(x => String(x.id)));
  selectedQuestionIds = new Set([...selectedQuestionIds].filter(id => visibleIds.has(id)));

  $("questionList").innerHTML = rows.length
    ? rows.map(x => `
      <div class="entry question-entry">
        <label class="question-select">
          <input type="checkbox" data-qselect="${esc(x.id)}" ${selectedQuestionIds.has(String(x.id)) ? "checked" : ""} aria-label="Select question">
        </label>
        <div class="question-entry-content">
          <strong>
            ${esc(categoryLabels[x.topic_category] || x.topic_category || "Unclassified")} · ${esc((x.subtopic || "").replaceAll("_"," "))} · Level ${x.difficulty}
          </strong>
          <div class="meta">
            ${esc(typeNames[x.question_type] || x.question_type)}
            · ${x.stimulus_id ? "Shared stimulus group" : "Standalone"}
            · ${x.question_usage === "mock" ? "Mock only" : x.question_usage === "practice" ? "Practice only" : "Mock + practice"}
            · ${x.published ? "Published" : "Draft"}
            · ${esc(x.question_text.slice(0, 130))}
          </div>
        </div>
        <div class="buttons">
          <button type="button" data-qview="${esc(x.id)}">View</button>
          <button type="button" data-qcopy="${esc(x.id)}">Make a copy</button>
          <button type="button" data-qedit="${esc(x.id)}">Edit</button>
          <button type="button" data-qpub="${esc(x.id)}" data-published="${x.published}">
            ${x.published ? "Unpublish" : "Publish"}
          </button>
          <button type="button" class="del" data-qdel="${esc(x.id)}">Delete</button>
        </div>
      </div>
    `).join("")
    : "<p>No matching questions.</p>";

  $("questionList").querySelectorAll("[data-qselect]").forEach(input => {
    input.addEventListener("change", () => {
      const id = String(input.dataset.qselect);
      if (input.checked) selectedQuestionIds.add(id);
      else selectedQuestionIds.delete(id);
      updateQuestionBulkControls();
    });
  });

  $("questionList").querySelectorAll("[data-qview]").forEach(b => {
    b.onclick = () => viewQuestion(b.dataset.qview);
  });

  $("questionList").querySelectorAll("[data-qcopy]").forEach(b => {
    b.onclick = () => copyQuestion(b.dataset.qcopy);
  });

  $("questionList").querySelectorAll("[data-qedit]").forEach(b => {
    b.onclick = () => editQuestion(b.dataset.qedit);
  });

  $("questionList").querySelectorAll("[data-qpub]").forEach(b => {
    b.onclick = () => toggleQuestion(
      b.dataset.qpub,
      b.dataset.published === "true"
    );
  });

  $("questionList").querySelectorAll("[data-qdel]").forEach(b => {
    b.onclick = () => deleteQuestion(b.dataset.qdel);
  });

  updateQuestionBulkControls();
}

$("selectAllQuestions").addEventListener("change", event => {
  $("questionList").querySelectorAll("[data-qselect]").forEach(input => {
    input.checked = event.target.checked;
    const id = String(input.dataset.qselect);
    if (input.checked) selectedQuestionIds.add(id);
    else selectedQuestionIds.delete(id);
  });
  updateQuestionBulkControls();
});

$("publishSelectedQuestions").addEventListener("click", async () => {
  const ids = [...selectedQuestionIds];
  if (!ids.length) return;
  if (!await showAdminConfirm({
    title: "Update selected questions",
    message: "You are about to switch the publication status of " + ids.length + " selected questions. Published questions will become drafts, and draft questions will be published.",
    confirmText: "Update status"
  })) return;
  const button = $("publishSelectedQuestions");
  button.disabled = true;
  button.textContent = "Updating…";
  const current = await db.from("questions").select("id,published").in("id", ids);
  if (current.error) { showAdminNotice("Could not read selected question statuses: " + current.error.message); updateQuestionBulkControls(); return; }
  const publishIds = (current.data || []).filter(row => !row.published).map(row => row.id);
  const unpublishIds = (current.data || []).filter(row => row.published).map(row => row.id);
  const timestamp = new Date().toISOString();
  const results = await Promise.all([
    publishIds.length ? db.from("questions").update({ published: true, updated_at: timestamp }).in("id", publishIds) : Promise.resolve({ error: null }),
    unpublishIds.length ? db.from("questions").update({ published: false, updated_at: timestamp }).in("id", unpublishIds) : Promise.resolve({ error: null })
  ]);
  if (results.some(result => result.error)) { showAdminNotice("Could not update all selected questions: " + results.filter(result => result.error).map(result => result.error.message).join("; ")); updateQuestionBulkControls(); return; }
  selectedQuestionIds.clear();
  showAdminNotice((current.data || []).length + " question(s) had their publication status toggled.");
  await loadQuestions();
});

$("publishCategoryQuestions").addEventListener("click", async () => {
  const category = $("categoryFilter").value;
  if (!category) return;
  const label = categoryLabels[category] || category.replaceAll("_", " ");
  if (!await showAdminConfirm({
    title: "Update topic question status",
    message: "You are about to switch the publication status of every question in " + label + ". Published questions will become drafts, and draft questions will be published.",
    confirmText: "Update status"
  })) return;
  const button = $("publishCategoryQuestions");
  button.disabled = true;
  button.textContent = "Updating…";
  const current = await db.from("questions").select("id,published").eq("topic_category", category);
  if (current.error) { showAdminNotice("Could not read category question statuses: " + current.error.message); updateQuestionBulkControls(); return; }
  const publishIds = (current.data || []).filter(row => !row.published).map(row => row.id);
  const unpublishIds = (current.data || []).filter(row => row.published).map(row => row.id);
  const timestamp = new Date().toISOString();
  const results = await Promise.all([
    publishIds.length ? db.from("questions").update({ published: true, updated_at: timestamp }).in("id", publishIds) : Promise.resolve({ error: null }),
    unpublishIds.length ? db.from("questions").update({ published: false, updated_at: timestamp }).in("id", unpublishIds) : Promise.resolve({ error: null })
  ]);
  if (results.some(result => result.error)) { showAdminNotice("Could not update all category questions: " + results.filter(result => result.error).map(result => result.error.message).join("; ")); updateQuestionBulkControls(); return; }
  selectedQuestionIds.clear();
  showAdminNotice((current.data || []).length + " question(s) in " + label + " had their publication status toggled.");
  await loadQuestions();
});
$("deleteSelectedQuestions").addEventListener("click", async () => {
  const ids = [...selectedQuestionIds];
  if (!ids.length) return;
  if (!await showAdminConfirm({ title: "Delete selected questions", message: "Permanently delete " + ids.length + " selected questions? This action cannot be undone.", confirmText: "Delete questions" })) return;

  const button = $("deleteSelectedQuestions");
  button.disabled = true;
  button.textContent = "Deleting…";
  const result = await db.from("questions").delete().in("id", ids);
  button.textContent = "Delete selected";

  if (result.error) {
    showAdminNotice("Could not delete selected questions: " + result.error.message);
    updateQuestionBulkControls();
    return;
  }

  selectedQuestionIds.clear();
  await Promise.all([loadQuestions(), loadStimulusGroups()]);
});

$("deleteCategoryQuestions").addEventListener("click", async () => {
  const category = $("categoryFilter").value;
  if (!category) return;
  const label = categoryLabels[category] || category.replaceAll("_", " ");
  if (!await showAdminConfirm({ title: "Delete topic questions", message: "Permanently delete every question in " + label + "? This includes published and draft questions. This action cannot be undone.", confirmText: "Delete all questions" })) return;

  const button = $("deleteCategoryQuestions");
  button.disabled = true;
  button.textContent = "Deleting…";
  const result = await db.from("questions").delete().eq("topic_category", category);
  button.textContent = "Delete all in category";

  if (result.error) {
    showAdminNotice("Could not delete category questions: " + result.error.message);
    updateQuestionBulkControls();
    return;
  }

  selectedQuestionIds.clear();
  await Promise.all([loadQuestions(), loadStimulusGroups()]);
});

populateSubtopicFilter(true);
["search", "subtopicFilter", "typeFilter", "levelFilter", "statusFilter"].forEach(id => {
  $(id).addEventListener(
    id === "search" ? "input" : "change",
    loadQuestions
  );
});
$("categoryFilter").addEventListener("change", () => {
  populateSubtopicFilter(true);
  loadQuestions();
});

// ============================================================
// View and duplicate questions
// ============================================================

async function loadAdminQuestionDetails(id) {
  const { data, error } = await db.rpc("admin_get_question", {
    p_question_id: String(id)
  });
  if (error || !data) {
    showAdminNotice(error?.message || "Question details could not be loaded.");
    return null;
  }
  return data;
}

async function viewQuestion(id) {
  const data = await loadAdminQuestionDetails(id);
  if (!data) return;

  const options = parseOptions(data.options);
  const answer = answerString(data.correct_answer);
  const answerLabel = Array.isArray(answer)
    ? answer.join(", ")
    : typeof answer === "object"
      ? String(answer.value ?? answer.answer ?? JSON.stringify(answer))
      : String(answer ?? "");

  let stimulusHtml = "";
  if (data.stimulus_id) {
    const { data: stimulus, error } = await db
      .from("question_stimuli")
      .select("title,stimulus_text,figure_url")
      .eq("id", data.stimulus_id)
      .maybeSingle();
    if (!error && stimulus) {
      stimulusHtml = '<section class="admin-question-preview-stimulus"><h3>' +
        esc(stimulus.title || "Shared stimulus") + '</h3>' +
        (stimulus.stimulus_text ? '<div class="admin-question-preview-copy">' + esc(stimulus.stimulus_text) + '</div>' : '') +
        (stimulus.figure_url ? '<img src="' + esc(stimulus.figure_url) + '" alt="Shared stimulus figure">' : '') +
        '</section>';
    }
  }

  const videoUrl = data.explanation_video_url ? getYouTubeEmbedUrl(data.explanation_video_url) : null;
  const typeLabel = typeNames[data.question_type] || data.question_type || "Question";
  const categoryLabel = categoryLabels[data.topic_category] || data.topic_category || "Unclassified";
  $("adminQuestionPreviewTitle").textContent = data.topic || "Question preview";
  $("adminQuestionPreviewBody").innerHTML =
    '<div class="admin-question-preview-meta">' +
      '<span>' + esc(categoryLabel) + '</span><span>' + esc((data.subtopic || "").replaceAll("_"," ")) + '</span>' +
      '<span>' + esc(typeLabel) + '</span><span>Difficulty ' + esc(data.difficulty) + '/5</span>' +
      '<span>' + (data.published ? 'Published' : 'Draft') + '</span>' +
    '</div>' +
    stimulusHtml +
    '<section class="admin-question-preview-section"><h3>Question</h3><div class="admin-question-preview-copy">' +
      esc(data.question_text || "") + '</div>' +
      (data.figure_url ? '<img class="admin-question-preview-figure" src="' + esc(data.figure_url) + '" alt="Question figure">' : '') +
      (options.length ? '<div class="admin-question-preview-options">' + options.map((option,index) =>
        '<div><strong>' + esc(option.label || String.fromCharCode(65+index)) + '.</strong> ' + esc(option.text || "") + '</div>'
      ).join("") + '</div>' : '') +
    '</section>' +
    '<section class="admin-question-preview-answer"><strong>Correct answer:</strong> ' + esc(answerLabel || "Not specified") + '</section>' +
    (data.explanation ? '<section class="admin-question-preview-section"><h3>Explanation</h3><div class="admin-question-preview-copy">' + esc(data.explanation) + '</div></section>' : '') +
    (videoUrl ? '<section class="admin-question-preview-section"><h3>Video explanation</h3><iframe class="admin-question-preview-video" src="' + esc(videoUrl) + '" title="Question explanation video" allowfullscreen loading="lazy"></iframe></section>' : '') +
    '<p class="field-note">Usage: ' + esc(data.question_usage || "both") + (data.lesson_id ? ' · Linked lesson' : '') + '</p>';

  try {
    if (window.DrillGREMath?.render) {
      window.DrillGREMath.render($("adminQuestionPreviewBody"));
    } else if (window.renderMathInElement) {
      window.renderMathInElement($("adminQuestionPreviewBody"), {
        delimiters: [
          {left:"\\\\(",right:"\\\\)",display:false},
          {left:"\\\\[",right:"\\\\]",display:true},
          {left:String.fromCharCode(36,36),right:String.fromCharCode(36,36),display:true},
          {left:String.fromCharCode(36),right:String.fromCharCode(36),display:false}
        ],
        throwOnError:false,
        ignoredTags:["script","noscript","style","textarea","pre","code"]
      });
    } else {
      console.warn("Admin question preview: KaTeX auto-render is not loaded.");
    }
  } catch (error) {
    console.warn("Admin question preview math rendering skipped:",error);
  }
  $("adminQuestionPreviewDialog").showModal();
}

async function copyQuestion(id) {
  await editQuestion(id);
  if (!$("questionDialog").open) return;
  $("questionId").value = "";
  $("qPublished").checked = false;
  $("questionFormTitle").textContent = "Make a copy";
  message("questionMsg", "This will create a new draft. The original question will remain unchanged.");
}


// ============================================================
// Edit question
// ============================================================

async function editQuestion(id) {
  await ensureAdminTabLoaded("questions");
  const { data, error } = await db.rpc("admin_get_question", {
    p_question_id: String(id)
  });

  if (error || !data) {
    showAdminNotice(error?.message || "Question details could not be loaded.");
    return;
  }

  $("questionId").value = data.id;

  $("topicCategory").value = data.topic_category || "arithmetic";
  fillSubtopicOptions(data.subtopic || "arithmetic_other");
  updateStimulusPanel();
  $("stimulusGroup").value = data.stimulus_id || "";
  updateStimulusBatchControls();
  $("stimulusEditor").hidden = true;

  $("topic").value = data.topic;
  $("questionUsage").value = data.question_usage || "both";
  $("qType").value = data.question_type;
  $("difficulty").value = data.difficulty;
  $("linkedLesson").value = data.lesson_id || "";

  $("qText").value = data.question_text;
  $("qPublished").checked = data.published;

  $("explanation").value = data.explanation || "";

  $("explanationType").value =
    data.explanation_type || "text";

  $("explanationVideo").value =
    data.explanation_video_url || "";

  figureUrl = data.figure_url || null;
  figurePath = null;

  $("figure").value = "";

  $("preview").innerHTML = figureUrl
    ? `<img src="${esc(figureUrl)}" alt="Figure preview">`
    : "";

  const opts = parseOptions(data.options);

  const extra = {};

  if (data.question_type === "quantitative_comparison") {
    extra.quantity_a = opts[0]?.text || "";
    extra.quantity_b = opts[1]?.text || "";
  }

  if (data.question_type === "numeric_entry") {
    extra.numeric_answer = answerString(data.correct_answer);

    if (
      data.correct_answer &&
      typeof data.correct_answer === "object"
    ) {
      extra.tolerance = data.correct_answer.tolerance ?? "";
    }
  }

  $("questionFormTitle").textContent = "Edit question";

  message("questionMsg", "");

  updateExplanationFields();

  renderDynamicFields(
    data.options,
    data.correct_answer,
    extra
  );

  $("questionDialog").showModal();
}


// ============================================================
// Save question
// ============================================================

$("questionForm").onsubmit = async e => {
  e.preventDefault();

  message("questionMsg", "Saving…");

  const type = $("qType").value;

  let options = [];
  let correct;

  if (type === "quantitative_comparison") {
    options = [
      {
        label: "Quantity A",
        text: $("quantityA").value.trim()
      },
      {
        label: "Quantity B",
        text: $("quantityB").value.trim()
      }
    ];

    correct = document.querySelector(
      'input[name="dynamicAnswer"]:checked'
    )?.value || "";

    if (!options[0].text || !options[1].text || !correct) {
      message(
        "questionMsg",
        "Enter both quantities and select the correct answer."
      );

      return;
    }

  } else if (type === "numeric_entry") {
    const value = $("numericAnswer").value.trim();
    const tolerance = $("numericTolerance").value.trim();

    if (!value || !Number.isFinite(Number(value))) {
      message("questionMsg", "Enter a valid numerical answer.");
      return;
    }

    correct = {
      value,
      tolerance: tolerance === "" ? null : Number(tolerance)
    };

    options = [];

  } else {
    options = collectOptions();

    const selected = [
      ...document.querySelectorAll("#correctChoices input:checked")
    ].map(x => x.value);

    if (!options.length || !selected.length) {
      message(
        "questionMsg",
        "Add answer options and select the correct answer."
      );

      return;
    }

    if (type === "multiple_choice_multiple") {
      correct = selected;
    } else {
      correct = selected[0];
    }
  }


  // Explanation validation

  const explanationType = $("explanationType").value;

  const explanationText = $("explanation").value.trim();

  const explanationVideoInput =
    $("explanationVideo").value.trim();

  const explanationVideoUrl =
    getYouTubeEmbedUrl(explanationVideoInput);

  if (
    (explanationType === "text" ||
      explanationType === "both") &&
    !explanationText
  ) {
    message(
      "questionMsg",
      "Please enter the written explanation."
    );

    return;
  }

  if (
    (explanationType === "video" ||
      explanationType === "both") &&
    !explanationVideoUrl
  ) {
    message(
      "questionMsg",
      "Please enter a valid YouTube video URL."
    );

    return;
  }


  // Question database record

  const topicCategory = $("topicCategory").value;
  const subtopic = $("subtopic").value;
  const stimulusId = topicCategory === "data_analysis"
    ? ($("stimulusGroup").value || null)
    : null;

  if (stimulusId && subtopic !== "data_interpretation") {
    message("questionMsg", "Questions linked to a shared figure must use the Data Interpretation subtopic.");
    return;
  }

  const body = {
    topic: $("topic").value.trim(),
    topic_category: topicCategory,
    subtopic,
    stimulus_id: stimulusId,
    question_usage: $("questionUsage").value,

    question_type: type,

    difficulty: +$("difficulty").value,

    lesson_id: $("linkedLesson").value || null,

    question_text: $("qText").value.trim(),

    options,

    correct_answer: correct,

    figure_url: figureUrl,

    explanation: explanationText,

    explanation_type: explanationType,

    explanation_video_url: explanationVideoUrl,

    published: $("qPublished").checked,

    updated_at: new Date().toISOString()
  };


  const id = $("questionId").value;
  const addAnother = e.submitter?.id === "saveAndAddQuestion";
  if (addAnother && (!stimulusId || id)) {
    message("questionMsg", "Save & add another is available for new questions linked to a stimulus group.");
    return;
  }
  if (addAnother && stimulusQuestionCount(stimulusId) >= 3) {
    message("questionMsg", "This stimulus group already has three questions.");
    return;
  }

  const result = id
    ? await db.from("questions").update(body).eq("id", id)
    : await db.from("questions").insert(body).select("id").single();

  if (result.error) {
    message("questionMsg", result.error.message);
    return;
  }

  if (id) {
    adminQuestionsCache = (adminQuestionsCache || []).map(row =>
      String(row.id) === String(id) ? {...row,...body,id} : row
    );
  } else {
    adminQuestionsCache = [...(adminQuestionsCache || []), {...body,id:result.data.id}];
  }

  const savedGroupCount = stimulusId ? stimulusQuestionCount(stimulusId) : 0;
  if (addAnother && savedGroupCount < 3) {
    resetQuestionFieldsForStimulusBatch();
    updateStimulusBatchControls();
    message("questionMsg", "Question saved. Add the next question to this stimulus group.", true);
    void loadQuestions().catch(error => console.warn("Question saved, but the question list could not be refreshed:",error));
    return;
  }

  $("questionDialog").close();
  // Refresh the list and stimulus counts after the editor closes.
  void loadQuestions()
    .then(() => loadStimulusGroups(stimulusId || ""))
    .catch(error => console.warn("Question saved, but the admin lists could not be refreshed:",error));

  if (addAnother && savedGroupCount === 3) {
    await showAdminNotice("All three questions have been added to this stimulus group.","Stimulus group complete");
  }
};


// ============================================================
// Publish / unpublish / delete question
// ============================================================

async function toggleQuestion(id, published) {
  const result = await db
    .from("questions")
    .update({
      published: !published,
      updated_at: new Date().toISOString()
    })
    .eq("id", id);

  if (result.error) {
    showAdminNotice(result.error.message);
  } else {
    await loadQuestions();
  }
}

async function deleteQuestion(id) {
  if (!await showAdminConfirm({ title: "Delete question", message: "Are you sure you want to delete this question? This action cannot be undone.", confirmText: "Delete" })) return;

  const result = await db
    .from("questions")
    .delete()
    .eq("id", id);

  if (result.error) {
    showAdminNotice(result.error.message);
  } else {
    await Promise.all([loadQuestions(), loadStimulusGroups()]);
  }
}



/* ============================================================
   Bulk question import
   Accepts CSV / Excel with the template columns, or JSON records.
   ============================================================ */

let questionImportRows = [];
let questionImportFileName = "";

const questionImportTypes = new Set([
  "quantitative_comparison",
  "multiple_choice_single",
  "multiple_choice_multiple",
  "numeric_entry",
  "data_interpretation"
]);

function importText(value) {
  return String(value ?? "").trim();
}

function importHeaderRow(row) {
  const result = {};
  Object.entries(row || {}).forEach(([key, value]) => {
    result[String(key).trim().toLowerCase().replace(/[\s-]+/g, "_")] = value;
  });
  return result;
}

function parseImportJsonCell(value, label, rowNumber, errors) {
  if (value === null || value === undefined || value === "") return undefined;
  if (typeof value === "object") return value;
  try {
    return JSON.parse(String(value));
  } catch (_) {
    errors.push("Row " + rowNumber + ": " + label + " must contain valid JSON.");
    return undefined;
  }
}

function importBoolean(value, defaultValue = false) {
  if (value === null || value === undefined || String(value).trim() === "") return defaultValue;
  if (typeof value === "boolean") return value;
  const text = String(value).trim().toLowerCase();
  if (["true", "1", "yes", "y", "published"].includes(text)) return true;
  if (["false", "0", "no", "n", "draft"].includes(text)) return false;
  return null;
}

function importQuestionRecord(rawRow, rowNumber) {
  const row = importHeaderRow(rawRow);
  const errors = [];

  const category = importText(row.topic_category).toLowerCase();
  const subtopic = normalizeImportSubtopic(category, row.subtopic);
  const type = importText(row.question_type).toLowerCase();
  const difficulty = Number(row.difficulty);
  const questionText = importText(row.question_text);
  const topic = importText(row.topic);
  const usage = importText(row.question_usage || "both").toLowerCase();
  const explanationType = importText(row.explanation_type || "text").toLowerCase();

  if (!topic) errors.push("Topic is required.");
  if (!categorySubtopics[category]) errors.push("Invalid topic_category. Use arithmetic, data_analysis, algebra, or geometry.");
  if (categorySubtopics[category] && !categorySubtopics[category].some(item => item[0] === subtopic)) {
    errors.push("Invalid subtopic for " + category + ".");
  }
  if (!questionImportTypes.has(type)) errors.push("Invalid question_type.");
  if (!Number.isInteger(difficulty) || difficulty < 1 || difficulty > 5) errors.push("Difficulty must be an integer from 1 to 5.");
  if (!questionText) errors.push("Question text is required.");
  if (!["mock", "practice", "both"].includes(usage)) errors.push("question_usage must be mock, practice, or both.");
  if (!["text", "video", "both"].includes(explanationType)) errors.push("explanation_type must be text, video, or both.");

  let options = parseImportJsonCell(row.options_json, "options_json", rowNumber, errors);
  if (options === undefined && row.options !== undefined && row.options !== "") {
    options = parseImportJsonCell(row.options, "options", rowNumber, errors);
  }

  let correct = parseImportJsonCell(row.correct_answer_json, "correct_answer_json", rowNumber, errors);
  if (correct === undefined && row.correct_answer !== undefined && row.correct_answer !== "") {
    const rawAnswer = row.correct_answer;
    correct = rawAnswer && typeof rawAnswer === "object"
      ? rawAnswer
      : typeof rawAnswer === "number" ? String(rawAnswer) : importText(rawAnswer);
  }

  if (type === "quantitative_comparison") {
    const existingQuantityA = Array.isArray(options)
      ? options.find(item => String(item.label || "").toLowerCase() === "quantity a")?.text
      : "";
    const existingQuantityB = Array.isArray(options)
      ? options.find(item => String(item.label || "").toLowerCase() === "quantity b")?.text
      : "";
    const qa = importText(row.quantity_a || existingQuantityA || (Array.isArray(options) ? options[0]?.text : ""));
    const qb = importText(row.quantity_b || existingQuantityB || (Array.isArray(options) ? options[1]?.text : ""));
    if (!qa || !qb) errors.push("Quantitative Comparison requires quantity_a and quantity_b.");
    options = [
      { label: "Quantity A", text: qa },
      { label: "Quantity B", text: qb }
    ];
    const answer = importText(correct).toUpperCase();
    if (!["A", "B", "C", "D"].includes(answer)) errors.push("Quantitative Comparison correct_answer must be A, B, C, or D.");
    correct = answer;
  } else if (type === "numeric_entry") {
    const numericValue = row.numeric_answer !== undefined && row.numeric_answer !== ""
      ? row.numeric_answer
      : (correct && typeof correct === "object" ? correct.value : correct);
    const toleranceValue = row.numeric_tolerance !== undefined && row.numeric_tolerance !== ""
      ? row.numeric_tolerance
      : (correct && typeof correct === "object" ? correct.tolerance : null);
    if (numericValue === null || numericValue === undefined || importText(numericValue) === "" || !Number.isFinite(Number(numericValue))) {
      errors.push("Numeric Entry requires a valid numeric_answer.");
    }
    if (toleranceValue !== null && toleranceValue !== undefined && toleranceValue !== "" &&
        (!Number.isFinite(Number(toleranceValue)) || Number(toleranceValue) < 0)) {
      errors.push("numeric_tolerance must be a non-negative number.");
    }
    correct = {
      value: importText(numericValue),
      tolerance: toleranceValue === null || toleranceValue === undefined || toleranceValue === "" ? null : Number(toleranceValue)
    };
    options = [];
  } else {
    if (!Array.isArray(options) || !options.length) {
      options = [];
      for (let i = 0; i < 6; i++) {
        const label = String.fromCharCode(65 + i);
        const value = importText(row["option_" + label.toLowerCase()]);
        if (value) options.push({ label, text: value });
      }
    }
    options = Array.isArray(options) ? options.map((item, index) => {
      if (typeof item === "string") return { label: String.fromCharCode(65 + index), text: item };
      return {
        label: importText(item.label || String.fromCharCode(65 + index)),
        text: importText(item.text)
      };
    }) : [];

    if (options.length < 2) errors.push("Multiple-choice questions require at least two options.");
    if (options.some(item => !item.text)) errors.push("Every supplied option must have text.");

    if (correct === undefined || correct === null || correct === "") {
      errors.push("correct_answer is required.");
    } else {
      const answers = Array.isArray(correct)
        ? correct.map(x => importText(x).toUpperCase())
        : importText(correct).split(",").map(x => x.trim().toUpperCase()).filter(Boolean);
      const labels = options.map(item => item.label.toUpperCase());
      if (!answers.length || answers.some(x => !labels.includes(x))) errors.push("correct_answer must reference existing option labels, such as A or A,C.");
      else if (type === "multiple_choice_multiple") correct = answers;
      else {
        if (answers.length !== 1) errors.push("This question type requires exactly one correct option.");
        correct = answers[0] || "";
      }
    }
  }

  const explanation = importText(row.explanation);
  const explanationVideoInput = importText(row.explanation_video_url);
  const explanationVideoUrl = explanationVideoInput ? getYouTubeEmbedUrl(explanationVideoInput) : null;

  if ((explanationType === "text" || explanationType === "both") && !explanation) {
    errors.push("Written explanation is required for the selected explanation_type.");
  }
  if ((explanationType === "video" || explanationType === "both") && !explanationVideoUrl) {
    errors.push("A valid YouTube explanation URL is required for the selected explanation_type.");
  }

  let figureUrl = importText(row.figure_url) || null;
  if (figureUrl) {
    try {
      const parsed = new URL(figureUrl);
      if (!["http:", "https:"].includes(parsed.protocol)) throw new Error("invalid protocol");
    } catch (_) {
      errors.push("figure_url must be a valid http or https URL.");
    }
  }

  const published = importBoolean(row.published, false);
  if (published === null) errors.push("published must be TRUE or FALSE.");

  const lessonId = importText(row.lesson_id) || null;
  const stimulusId = importText(row.stimulus_id) || null;
  if (stimulusId && (category !== "data_analysis" || subtopic !== "data_interpretation")) {
    errors.push("stimulus_id can only be used with Data Analysis / Data Interpretation questions.");
  }

  const record = {
    topic,
    topic_category: category,
    subtopic,
    stimulus_id: stimulusId,
    question_usage: usage,
    question_type: type,
    difficulty,
    lesson_id: lessonId,
    question_text: questionText,
    options: Array.isArray(options) ? options : [],
    correct_answer: correct,
    figure_url: figureUrl,
    explanation,
    explanation_type: explanationType,
    explanation_video_url: explanationVideoUrl,
    published: published === null ? false : published,
    updated_at: new Date().toISOString()
  };

  return { rowNumber, record, errors, duplicate: false, imported: false };
}

function renderQuestionImportPreview() {
  const rows = questionImportRows;
  const valid = rows.filter(row => !row.errors.length && !row.duplicate && !row.imported).length;
  const duplicates = rows.filter(row => row.duplicate).length;
  const invalid = rows.filter(row => row.errors.length).length;
  const imported = rows.filter(row => row.imported).length;

  $("questionImportSummary").hidden = false;
  $("questionImportSummary").innerHTML =
    '<div class="rule-grid" style="margin:12px 0">' +
      '<div class="rule"><strong>' + valid + '</strong><span>Ready to import</span></div>' +
      '<div class="rule"><strong>' + duplicates + '</strong><span>Duplicates skipped</span></div>' +
      '<div class="rule"><strong>' + invalid + '</strong><span>Rows with errors</span></div>' +
      '<div class="rule"><strong>' + imported + '</strong><span>Imported</span></div>' +
    '</div>';

  const preview = rows.slice(0, 30);
  $("questionImportPreview").innerHTML = preview.length
    ? '<table style="width:100%;border-collapse:collapse;font-size:12px">' +
      '<thead><tr><th style="text-align:left;padding:8px">Row</th><th style="text-align:left;padding:8px">Question</th><th style="text-align:left;padding:8px">Category / type</th><th style="text-align:left;padding:8px">Status</th></tr></thead>' +
      '<tbody>' + preview.map(row => {
        const status = row.imported ? "Imported" : row.errors.length ? row.errors.join(" ") : row.duplicate ? "Duplicate of an existing question" : "Ready";
        const colour = row.imported ? "#147d54" : row.errors.length ? "#b42318" : row.duplicate ? "#8a5a00" : "#147d54";
        return '<tr style="border-top:1px solid #e2e8f0">' +
          '<td style="padding:8px;vertical-align:top">' + row.rowNumber + '</td>' +
          '<td style="padding:8px;vertical-align:top;min-width:260px">' + esc(row.record.question_text.slice(0, 150)) + '</td>' +
          '<td style="padding:8px;vertical-align:top">' + esc(row.record.topic_category) + ' · ' + esc(row.record.question_type) + ' · L' + esc(row.record.difficulty) + '</td>' +
          '<td style="padding:8px;vertical-align:top;color:' + colour + ';min-width:180px">' + esc(status) + '</td>' +
        '</tr>';
      }).join("") + '</tbody></table>' +
      (rows.length > preview.length ? '<p class="field-note">Showing the first ' + preview.length + ' of ' + rows.length + ' rows.</p>' : '')
    : '<p class="field-note">No question rows found.</p>';

  $("runQuestionImport").disabled = valid === 0;
  $("runQuestionImport").textContent = valid ? "Import " + valid + " valid questions" : "No valid questions to import";
}

const questionCsvHeaders = [
  "topic","topic_category","subtopic","question_type","difficulty","question_text",
  "option_a","option_b","option_c","option_d","option_e","option_f",
  "quantity_a","quantity_b","correct_answer","numeric_answer","numeric_tolerance",
  "figure_url","explanation","explanation_type","explanation_video_url",
  "question_usage","published","lesson_id","stimulus_id"
];

function downloadCsvFile(filename, rows) {
  const escapeCell = value => {
    const text = String(value ?? "");
    return /[",\\r\\n]/.test(text) ? '"' + text.replace(/"/g, '""') + '"' : text;
  };
  const csv = rows.map(row => row.map(escapeCell).join(",")).join("\r\n") + "\r\n";
  const blob = new Blob(["\\uFEFF", csv], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function downloadQuestionCsvTemplate() {
  downloadCsvFile("drillgre-question-import-template.csv", [questionCsvHeaders]);
}

function downloadQuestionCsvExample() {
  // Build rows by column name rather than positional arrays. This prevents
  // column shifts that can turn difficulty into NaN or misplace answer fields.
  const example = fields => questionCsvHeaders.map(header =>
    fields[header] === undefined || fields[header] === null ? "" : fields[header]
  );

  const examples = [
    // Multiple Choice: Single Answer
    example({
      topic: "GCD and divisibility",
      topic_category: "arithmetic",
      subtopic: "divisibility_factors_multiples",
      question_type: "multiple_choice_single",
      difficulty: 2,
      question_text: "What is the greatest common divisor of 24 and 36?",
      option_a: "6", option_b: "8", option_c: "12", option_d: "18",
      correct_answer: "C",
      explanation: "The greatest common divisor is the largest positive integer that divides both numbers. The answer is 12.",
      explanation_type: "text",
      question_usage: "both",
      published: "FALSE"
    }),
    // Multiple Choice: Multiple Answers
    example({
      topic: "Properties of integers",
      topic_category: "arithmetic",
      subtopic: "number_properties",
      question_type: "multiple_choice_multiple",
      difficulty: 3,
      question_text: "Which of the following are prime numbers? Select all that apply.",
      option_a: "2", option_b: "9", option_c: "11", option_d: "15", option_e: "17",
      correct_answer: "A,C,E",
      explanation: "A prime number has exactly two positive factors. Therefore, 2, 11 and 17 are prime.",
      explanation_type: "text",
      question_usage: "both",
      published: "FALSE"
    }),
    // Quantitative Comparison
    example({
      topic: "Linear expressions",
      topic_category: "algebra",
      subtopic: "algebraic_expressions",
      question_type: "quantitative_comparison",
      difficulty: 2,
      question_text: "Compare Quantity A and Quantity B. Assume x can be any real number.",
      quantity_a: "2x + 1",
      quantity_b: "7",
      correct_answer: "D",
      explanation: "The value of x is not specified. Quantity A can be less than, equal to, or greater than Quantity B, so the relationship cannot be determined.",
      explanation_type: "text",
      question_usage: "both",
      published: "FALSE"
    }),
    // Numeric Entry
    example({
      topic: "Linear equations",
      topic_category: "algebra",
      subtopic: "linear_equations",
      question_type: "numeric_entry",
      difficulty: 2,
      question_text: "If 3x + 5 = 20, what is the value of x?",
      numeric_answer: "5",
      numeric_tolerance: "0",
      correct_answer: "5",
      explanation: "Subtract 5 from both sides and divide by 3. Therefore, x = 5.",
      explanation_type: "text",
      question_usage: "both",
      published: "FALSE"
    }),
    // Data Interpretation
    example({
      topic: "Data interpretation",
      topic_category: "data_analysis",
      subtopic: "data_interpretation",
      question_type: "data_interpretation",
      difficulty: 2,
      question_text: "Monthly sales were 20, 25 and 30 units in three successive months. What were total sales?",
      option_a: "65", option_b: "70", option_c: "75", option_d: "80",
      correct_answer: "C",
      explanation: "Add the three monthly figures: 20 + 25 + 30 = 75 units. For linked questions, supply the shared stimulus_id.",
      explanation_type: "text",
      question_usage: "practice",
      published: "FALSE"
    })
  ];

  downloadCsvFile("drillgre-question-import-example.csv", [questionCsvHeaders, ...examples]);
}

function parseQuestionCsvText(source) {
  // CSV answer choices must remain literal text. Do not pass CSV through a
  // spreadsheet date parser, which can turn values such as 21/8 into dates.
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  const input = String(source || "").replace(/^\uFEFF/, "");

  for (let i = 0; i < input.length; i++) {
    const char = input[i];
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
    } else if (char === '"' && field === "") {
      quoted = true;
    } else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && input[i + 1] === "\n") i++;
      row.push(field);
      if (row.some(value => value.trim() !== "")) rows.push(row);
      row = [];
      field = "";
    } else {
      field += char;
    }
  }
  row.push(field);
  if (row.some(value => value.trim() !== "")) rows.push(row);
  if (!rows.length) return [];

  const headers = rows.shift().map(value => value.trim());
  return rows.map(values => {
    const record = {};
    headers.forEach((header, index) => {
      if (header) record[header] = values[index] ?? "";
    });
    return record;
  });
}

async function readQuestionImportFile(file) {
  const name = file.name.toLowerCase();
  if (name.endsWith(".json")) {
    const parsed = JSON.parse(await file.text());
    if (!Array.isArray(parsed)) throw new Error("JSON import must be an array of question records.");
    return parsed;
  }

  if (name.endsWith(".csv")) {
    return parseQuestionCsvText(await file.text());
  }

  if (!window.XLSX) throw new Error("The spreadsheet reader could not load. Refresh the admin page and try again.");
  const workbook = window.XLSX.read(await file.arrayBuffer(), {
    type: "array",
    raw: true,
    cellDates: false
  });
  const firstSheet = workbook.Sheets[workbook.SheetNames[0]];
  if (!firstSheet) throw new Error("The workbook does not contain a worksheet.");
  return window.XLSX.utils.sheet_to_json(firstSheet, { defval: "", raw: true });
}

async function validateQuestionImport() {
  const file = $("questionImportFile").files[0];
  if (!file) {
    message("questionImportStatus", "Choose an .xlsx, .xls, .csv, or .json file first.");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    message("questionImportStatus", "The import file must be 10 MB or smaller.");
    return;
  }

  $("validateQuestionImport").disabled = true;
  $("runQuestionImport").disabled = true;
  message("questionImportStatus", "Reading and validating the file…");

  try {
    const rawRows = await readQuestionImportFile(file);
    if (!rawRows.length) throw new Error("The file contains no question rows.");

    const parsedRows = rawRows
      .map((row, index) => ({ row, index }))
      .filter(item => item.row && Object.values(item.row).some(value => String(value ?? "").trim() !== ""))
      .map(item => importQuestionRecord(item.row, item.index + 2));

    if (!parsedRows.length) throw new Error("No non-empty question rows were found.");

    message("questionImportStatus", "Checking for existing questions…");
    const existing = new Set();
    let offset = 0;
    while (true) {
      const { data, error } = await db
        .from("questions")
        .select("question_type,question_text")
        .range(offset, offset + 999);
      if (error) throw new Error("Could not check existing questions for duplicates: " + error.message);
      (data || []).forEach(item => {
        existing.add(String(item.question_type) + "::" + String(item.question_text || "").trim().toLowerCase().replace(/\s+/g, " "));
      });
      if (!data || data.length < 1000) break;
      offset += 1000;
    }

    const seen = new Set();
    parsedRows.forEach(item => {
      const key = String(item.record.question_type) + "::" +
        String(item.record.question_text || "").trim().toLowerCase().replace(/\s+/g, " ");
      if (!item.errors.length && (existing.has(key) || seen.has(key))) item.duplicate = true;
      if (!item.errors.length) seen.add(key);
    });

    questionImportRows = parsedRows;
    questionImportFileName = file.name;
    renderQuestionImportPreview();
    const valid = questionImportRows.filter(item => !item.errors.length && !item.duplicate).length;
    message("questionImportStatus", "Validated " + parsedRows.length + " rows from " + file.name + ". " + valid + " are ready to import.", true);
  } catch (error) {
    questionImportRows = [];
    $("questionImportSummary").hidden = true;
    $("questionImportPreview").innerHTML = "";
    message("questionImportStatus", error.message || "Could not read this file.");
  } finally {
    $("validateQuestionImport").disabled = false;
  }
}

async function runQuestionImport() {
  const rows = questionImportRows.filter(item => !item.errors.length && !item.duplicate && !item.imported);
  if (!rows.length) return;
  if (!await showAdminConfirm({ title: "Import questions", message: "Import " + rows.length + " questions from " + questionImportFileName + "? Existing and invalid rows will be skipped.", confirmText: "Import questions" })) return;

  $("runQuestionImport").disabled = true;
  $("validateQuestionImport").disabled = true;
  let imported = 0;
  const failures = [];

  for (let i = 0; i < rows.length; i++) {
    const item = rows[i];
    $("runQuestionImport").textContent = "Importing " + (i + 1) + " of " + rows.length + "…";
    const { error } = await db.from("questions").insert(item.record);
    if (error) {
      item.errors.push("Import failed: " + error.message);
      failures.push("Row " + item.rowNumber + ": " + error.message);
    } else {
      item.imported = true;
      imported++;
    }
    if (i % 5 === 0) renderQuestionImportPreview();
  }

  await Promise.all([loadQuestions(), loadStimulusGroups()]);
  renderQuestionImportPreview();
  $("validateQuestionImport").disabled = false;
  message(
    "questionImportStatus",
    imported + " questions imported successfully. " + failures.length + " rows failed. Review the preview for details.",
    failures.length === 0
  );
  $("runQuestionImport").textContent = "Import remaining valid questions";
}

$("importQuestions").addEventListener("click", () => {
  questionImportRows = [];
  questionImportFileName = "";
  $("questionImportFile").value = "";
  $("questionImportSummary").hidden = true;
  $("questionImportPreview").innerHTML = "";
  $("runQuestionImport").disabled = true;
  $("runQuestionImport").textContent = "Import valid questions";
  message("questionImportStatus", "");
  $("importQuestionsDialog").showModal();
});
$("downloadQuestionTemplate").addEventListener("click", downloadQuestionCsvTemplate);
$("downloadQuestionExample").addEventListener("click", downloadQuestionCsvExample);
$("validateQuestionImport").addEventListener("click", validateQuestionImport);
$("runQuestionImport").addEventListener("click", runQuestionImport);



// ============================================================
// Unified course-package importer
// One JSON file creates lessons and links their practice questions.
// Existing lessons are matched by slug and are never overwritten.
// ============================================================

let coursePackagePlan = null;
let coursePackageName = "";

function coursePackageSlug(value) {
  return String(value || "").trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

function coursePackageHtml(content) {
  if (typeof content === "string") return content;
  if (content && typeof content.html === "string") return content.html;
  if (content && typeof content.markdown === "string") return legacyMarkdownToHtml(content.markdown);
  return "";
}

async function readCoursePackage(file) {
  if (!file || !file.name.toLowerCase().endsWith(".json")) {
    throw new Error("Choose a course-package .json file.");
  }
  if (file.size > 10 * 1024 * 1024) throw new Error("The package must be 10 MB or smaller.");
  const parsed = JSON.parse(await file.text());
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("The package root must be a JSON object.");
  }
  return parsed;
}

async function validateCoursePackage() {
  const file = $("coursePackageFile").files[0];
  if (!file) {
    message("coursePackageStatus", "Choose a course-package JSON file first.");
    return;
  }
  $("validateCoursePackage").disabled = true;
  $("runCoursePackage").disabled = true;
  message("coursePackageStatus", "Reading package and checking lessons and questions…");

  try {
    const pkg = await readCoursePackage(file);
    if (![1, "1"].includes(pkg.schema_version)) throw new Error("Unsupported schema_version. Use schema_version: 1.");
    if (!pkg.module || typeof pkg.module !== "object") throw new Error("The package must include a module object.");
    const moduleTitle = importText(pkg.module.title);
    const moduleSlug = coursePackageSlug(pkg.module.slug || moduleTitle);
    if (!moduleTitle || !moduleSlug) throw new Error("Module title and slug are required.");
    if (!Array.isArray(pkg.lessons) || !pkg.lessons.length) throw new Error("Add at least one lesson to the lessons array.");

    const { data: moduleRows, error: moduleError } = await db.from("modules")
      .select("id,title,slug").eq("slug", moduleSlug).limit(1);
    if (moduleError) throw new Error("Could not check the module: " + moduleError.message);
    const existingModule = moduleRows?.[0] || null;

    const lessonsBySlug = new Map();
    let lessonOffset = 0;
    while (true) {
      const { data, error } = await db.from("lessons")
        .select("id,title,slug,module_id").range(lessonOffset, lessonOffset + 999);
      if (error) throw new Error("Could not check existing lessons: " + error.message);
      (data || []).forEach(item => lessonsBySlug.set(item.slug, item));
      if (!data || data.length < 1000) break;
      lessonOffset += 1000;
    }

    const existingQuestionByKey = new Map();
    let questionOffset = 0;
    while (true) {
      const { data, error } = await db.from("questions")
        .select("id,question_type,question_text").range(questionOffset, questionOffset + 999);
      if (error) throw new Error("Could not check existing questions: " + error.message);
      (data || []).forEach(item => existingQuestionByKey.set(
        String(item.question_type) + "::" +
        String(item.question_text || "").trim().toLowerCase().replace(/\s+/g, " "),
        item
      ));
      if (!data || data.length < 1000) break;
      questionOffset += 1000;
    }

    const planLessons = [];
    const packageStimuli = Array.isArray(pkg.stimuli) ? pkg.stimuli : [];
    const stimulusKeys = new Set();
    const planStimuli = packageStimuli.map(item => {
      const key = importText(item?.key);
      const title = importText(item?.title);
      const stimulusText = importText(item?.stimulus_text);
      const figureUrl = importText(item?.figure_url);
      if (!key || stimulusKeys.has(key)) throw new Error("Each package stimulus needs a unique key.");
      stimulusKeys.add(key);
      if (!title || (!stimulusText && !figureUrl)) throw new Error("Each package stimulus needs a title and text or figure.");
      if (figureUrl) {
        try { const parsed = new URL(figureUrl); if (!["http:", "https:"].includes(parsed.protocol)) throw new Error(); }
        catch { throw new Error("Stimulus figure_url must be a valid http or https URL."); }
      }
      return { key, title, stimulus_text: stimulusText || null, figure_url: figureUrl || null };
    });
    const packageLessonSlugs = new Set();
    const packageQuestionKeys = new Set();
    let questionCount = 0;
    let invalidCount = 0;
    let duplicateCount = 0;

    for (let i = 0; i < pkg.lessons.length; i++) {
      const source = pkg.lessons[i] || {};
      const title = importText(source.title);
      const lessonSlug = coursePackageSlug(source.slug || title);
      const htmlContent = coursePackageHtml(source.content);
      const plainText = htmlContent.replace(/<[^>]*>/g, " ").replace(/&nbsp;/g, " ").trim();
      const errors = [];
      if (!title) errors.push("Lesson title is required.");
      if (!lessonSlug) errors.push("Lesson slug is required.");
      if (packageLessonSlugs.has(lessonSlug)) errors.push("Duplicate lesson slug within this package.");
      packageLessonSlugs.add(lessonSlug);
      if (!plainText) errors.push("Lesson content is empty.");
      const videoInput = importText(source.video_url || source.content?.video_url);
      const videoUrl = videoInput ? getYouTubeEmbedUrl(videoInput) : null;
      if (videoInput && !videoUrl) errors.push("Invalid YouTube video URL.");

      const existingLesson = lessonsBySlug.get(lessonSlug) || null;
      if (existingLesson && existingModule && existingLesson.module_id !== existingModule.id) {
        errors.push("This lesson slug already exists under a different module.");
      }
      if (existingLesson && !existingModule) {
        errors.push("This lesson already exists, but its module could not be matched.");
      }

      const rawQuestions = Array.isArray(source.questions) ? source.questions : [];
      if (!Array.isArray(source.questions)) errors.push("Each lesson must contain a questions array.");
      const parsedQuestions = rawQuestions.map((raw, qIndex) => {
        const parsed = importQuestionRecord({
          ...raw,
          lesson_id: existingLesson?.id || "pending",
          published: false
        }, (i + 1) * 1000 + qIndex + 1);
        parsed.record.published = false;
        parsed.record.lesson_id = existingLesson?.id || null;
        const stimulusKey = importText(raw?.stimulus_key);
        if (stimulusKey && !stimulusKeys.has(stimulusKey)) parsed.errors.push("Unknown stimulus_key: " + stimulusKey);
        if (stimulusKey && (parsed.record.topic_category !== "data_analysis" || parsed.record.subtopic !== "data_interpretation")) {
          parsed.errors.push("stimulus_key can only be used with Data Analysis / Data Interpretation questions.");
        }
        parsed.stimulusKey = stimulusKey || null;
        const key = String(parsed.record.question_type) + "::" +
          String(parsed.record.question_text || "").trim().toLowerCase().replace(/\s+/g, " ");
        if (!parsed.errors.length) {
          const existingQuestion = existingQuestionByKey.get(key) || null;
          if (existingQuestion || packageQuestionKeys.has(key)) {
            parsed.duplicate = true;
            parsed.existingQuestion = existingQuestion;
            duplicateCount++;
          }
          packageQuestionKeys.add(key);
        }
        questionCount++;
        if (parsed.errors.length) invalidCount++;
        return parsed;
      });

      if (errors.length) invalidCount++;
      planLessons.push({
        title, slug: lessonSlug,
        sort_order: Number.isInteger(Number(source.sort_order)) ? Number(source.sort_order) : i + 1,
        html: htmlContent, video_url: videoUrl,
        existingLesson, errors, questions: parsedQuestions
      });
    }

    coursePackagePlan = {
      module: { title: moduleTitle, slug: moduleSlug, existingModule },
      stimuli: planStimuli,
      lessons: planLessons,
      validQuestions: planLessons.reduce((n, lesson) =>
        n + lesson.questions.filter(q => !q.errors.length && !q.duplicate).length, 0),
      updateableQuestions: planLessons.reduce((n, lesson) =>
        n + lesson.questions.filter(q => !q.errors.length && q.duplicate && q.existingQuestion).length, 0),
      questionCount
    };
    coursePackageName = file.name;
    renderCoursePackagePreview();
    const newLessons = planLessons.filter(x => !x.existingLesson).length;
    const reusedLessons = planLessons.length - newLessons;
    const invalidQuestions = planLessons.reduce((n, l) => n + l.questions.filter(q => q.errors.length).length, 0);
    message("coursePackageStatus",
      "Validated " + planLessons.length + " lessons (" + newLessons + " new, " + reusedLessons +
      " existing) and " + questionCount + " questions. " + coursePackagePlan.validQuestions +
      " new questions are ready; " + duplicateCount + " duplicates and " + invalidQuestions +
      " invalid questions will be skipped.", true);
    const updateMode = $("coursePackageMode")?.value === "update";
    $("runCoursePackage").disabled = newLessons === 0 && coursePackagePlan.validQuestions === 0 &&
      (!updateMode || coursePackagePlan.updateableQuestions === 0);
  } catch (error) {
    coursePackagePlan = null;
    $("coursePackageSummary").hidden = true;
    $("coursePackagePreview").innerHTML = "";
    message("coursePackageStatus", error.message || "Could not validate this package.");
  } finally {
    $("validateCoursePackage").disabled = false;
  }
}

function renderCoursePackagePreview() {
  const plan = coursePackagePlan;
  if (!plan) return;
  const newLessons = plan.lessons.filter(x => !x.existingLesson).length;
  const rows = plan.lessons.map(lesson => {
    const valid = lesson.questions.filter(q => !q.errors.length && !q.duplicate).length;
    const duplicates = lesson.questions.filter(q => q.duplicate).length;
    const invalid = lesson.questions.filter(q => q.errors.length).length;
    return "<tr style='border-top:1px solid #e2e8f0'>" +
      "<td style='padding:8px;vertical-align:top'>" + esc(lesson.title) +
      "<div class='field-note'>" + (lesson.existingLesson ? "Existing lesson, questions will be added" : "New lesson draft") +
      (lesson.errors.length ? " · " + esc(lesson.errors.join(" ")) : "") + "</div></td>" +
      "<td style='padding:8px;vertical-align:top'>" + lesson.questions.length + "</td>" +
      "<td style='padding:8px;vertical-align:top'>" + valid + "</td>" +
      "<td style='padding:8px;vertical-align:top'>" + duplicates + "</td>" +
      "<td style='padding:8px;vertical-align:top'>" + invalid + "</td></tr>";
  }).join("");
  $("coursePackageSummary").hidden = false;
  $("coursePackageSummary").innerHTML =
    "<div class='panel' style='padding:12px;margin:12px 0'><strong>" + esc(plan.module.title) +
    "</strong><div class='field-note'>" + newLessons + " new lessons · " +
    (plan.lessons.length - newLessons) + " existing lessons · " +
    plan.questionCount + " total questions · " + plan.validQuestions + " new questions ready</div></div>";
  $("coursePackagePreview").innerHTML =
    "<div style='overflow:auto'><table style='width:100%;border-collapse:collapse;font-size:13px'>" +
    "<thead><tr><th style='text-align:left;padding:8px'>Lesson</th><th>Questions</th><th>Ready</th><th>Duplicates</th><th>Invalid</th></tr></thead>" +
    "<tbody>" + rows + "</tbody></table></div>";
}

async function runCoursePackageImport() {
  const plan = coursePackagePlan;
  if (!plan) return;
  const ready = plan.validQuestions;
  const updateMode = $("coursePackageMode")?.value === "update";
  const newLessons = plan.lessons.filter(x => !x.existingLesson).length;
  const lessonsToUpdate = updateMode ? plan.lessons.filter(x => x.existingLesson).length : 0;
  const questionsToUpdate = updateMode ? (plan.updateableQuestions || 0) : 0;
  if (!newLessons && !ready && !lessonsToUpdate && !questionsToUpdate) return;
  const confirmation = updateMode
    ? "Create " + newLessons + " new lessons, update " + lessonsToUpdate + " existing lessons, add " + ready + " new questions and update " + questionsToUpdate + " matching questions? Updated content will remain unpublished drafts. Unmatched existing questions will not be deleted."
    : "Import " + newLessons + " new lessons, " + (plan.stimuli || []).length + " shared figures/data sets and " + ready + " new questions? Existing lesson content and duplicate questions will be left unchanged. All imported content will remain unpublished drafts.";
  if (!await showAdminConfirm({ title: updateMode ? "Update course package" : "Import course package", message: confirmation, confirmText: updateMode ? "Update package" : "Import package" })) return;

  $("runCoursePackage").disabled = true;
  $("validateCoursePackage").disabled = true;
  let moduleId = plan.module.existingModule?.id || null;
  let lessonsCreated = 0;
  let lessonsUpdated = 0;
  let questionsCreated = 0;
  let questionsUpdated = 0;
  const failures = [];

  try {
    if (!moduleId) {
      const { data, error } = await db.from("modules").insert({
        title: plan.module.title, slug: plan.module.slug,
        sort_order: 0, published: false
      }).select("id").single();
      if (error) throw new Error("Module creation failed: " + error.message);
      moduleId = data.id;
    }

    const stimulusIdByKey = new Map();
    for (const stimulus of plan.stimuli || []) {
      const { data: existingStimuli, error: stimulusLookupError } = await db.from("question_stimuli")
        .select("id,title,stimulus_text,figure_url").eq("title", stimulus.title).limit(1);
      if (stimulusLookupError) throw new Error("Could not check shared stimuli: " + stimulusLookupError.message);
      let stimulusId = existingStimuli?.[0]?.id || null;
      if (!stimulusId) {
        const { data, error } = await db.from("question_stimuli").insert({
          title: stimulus.title, stimulus_text: stimulus.stimulus_text, figure_url: stimulus.figure_url
        }).select("id").single();
        if (error) throw new Error("Could not create shared stimulus " + stimulus.title + ": " + error.message);
        stimulusId = data.id;
      } else if (updateMode) {
        const { error } = await db.from("question_stimuli").update({
          stimulus_text: stimulus.stimulus_text, figure_url: stimulus.figure_url
        }).eq("id", stimulusId);
        if (error) throw new Error("Could not update shared stimulus " + stimulus.title + ": " + error.message);
      }
      stimulusIdByKey.set(stimulus.key, stimulusId);
    }

    for (let i = 0; i < plan.lessons.length; i++) {
      const lesson = plan.lessons[i];
      let lessonId = lesson.existingLesson?.id || null;
      if (lessonId && updateMode) {
        const { error } = await db.from("lessons").update({
          title: lesson.title, sort_order: lesson.sort_order, published: false,
          content: { html: lesson.html, video_url: lesson.video_url },
          updated_at: new Date().toISOString()
        }).eq("id", lessonId);
        if (error) {
          failures.push(lesson.title + ": lesson update failed: " + error.message);
          continue;
        }
        lessonsUpdated++;
      }
      if (!lessonId) {
        $("runCoursePackage").textContent = "Creating lesson " + (i + 1) + " of " + plan.lessons.length + "…";
        const { data, error } = await db.from("lessons").insert({
          module_id: moduleId,
          title: lesson.title,
          slug: lesson.slug,
          sort_order: lesson.sort_order,
          published: false,
          content: { html: lesson.html, video_url: lesson.video_url },
          updated_at: new Date().toISOString()
        }).select("id").single();
        if (error) {
          failures.push(lesson.title + ": lesson creation failed: " + error.message);
          continue;
        }
        lessonId = data.id;
        lessonsCreated++;
      }

      const questions = lesson.questions.filter(q => !q.errors.length &&
        (!q.duplicate || (updateMode && q.existingQuestion)));
      for (let qIndex = 0; qIndex < questions.length; qIndex++) {
        const item = questions[qIndex];
        $("runCoursePackage").textContent = "Importing questions " + (questionsCreated + 1) + "…";
        const record = {
          ...item.record,
          lesson_id: lessonId,
          stimulus_id: item.stimulusKey ? (stimulusIdByKey.get(item.stimulusKey) || null) : null,
          published: false
        };
        if (item.duplicate && updateMode && item.existingQuestion) {
          const { error } = await db.from("questions").update(record).eq("id", item.existingQuestion.id);
          if (error) failures.push(lesson.title + " question " + item.rowNumber + " update: " + error.message);
          else questionsUpdated++;
        } else {
          const { error } = await db.from("questions").insert(record);
          if (error) failures.push(lesson.title + " question " + item.rowNumber + ": " + error.message);
          else questionsCreated++;
        }
      }
    }

    await Promise.all([loadLessons(), loadLessonOptions(), loadQuestions()]);
    message("coursePackageStatus",
      (updateMode ? "Update finished: " : "Import finished: ") + lessonsCreated + " lessons created, " +
      lessonsUpdated + " lessons updated, " + questionsCreated + " questions added and " +
      questionsUpdated + " questions updated as drafts. " + failures.length + " errors." +
      (failures.length ? " First issue: " + failures[0] : ""), failures.length === 0);
    $("runCoursePackage").textContent = "Import completed";
  } catch (error) {
    message("coursePackageStatus", error.message || "Import failed. Some earlier records may already have been created.");
    $("runCoursePackage").textContent = "Retry import";
  } finally {
    $("validateCoursePackage").disabled = false;
    $("runCoursePackage").disabled = true;
    if (failures.length) console.error("Course package import issues:", failures);
  }
}

$("coursePackageMode")?.addEventListener("change", () => {
  if (!coursePackagePlan) return;
  const updateMode = $("coursePackageMode").value === "update";
  const newLessons = coursePackagePlan.lessons.filter(item => !item.existingLesson).length;
  const canRun = newLessons > 0 || coursePackagePlan.validQuestions > 0 ||
    (updateMode && (coursePackagePlan.lessons.some(item => item.existingLesson) ||
      coursePackagePlan.updateableQuestions > 0));
  $("runCoursePackage").disabled = !canRun;
  $("runCoursePackage").textContent = updateMode ? "Update course package" : "Import course package";
});
$("importCoursePackage").addEventListener("click", () => {
  coursePackagePlan = null;
  coursePackageName = "";
  $("coursePackageFile").value = "";
  if ($("coursePackageMode")) $("coursePackageMode").value = "add";
  $("coursePackageSummary").hidden = true;
  $("coursePackagePreview").innerHTML = "";
  $("runCoursePackage").disabled = true;
  $("runCoursePackage").textContent = "Import course package";
  message("coursePackageStatus", "");
  $("importCoursePackageDialog").showModal();
});
function downloadCoursePackageExample() {
  const sample = {
    schema_version: 1,
    module: { title: "GRE Quantitative Reasoning: Sample Module", slug: "gre-sample-module" },
    lessons: [{
      title: "Sample Lesson: Integer Properties",
      slug: "sample-integer-properties",
      sort_order: 1,
      content: {
        html: "<h2>Learning objectives</h2><p>Explain the key concept here. Use $x^2$ for inline mathematics and $x^2+y^2=z^2$ for displayed mathematics.</p><h2>Worked example</h2><p>Show a step-by-step solution.</p>",
        video_url: null
      },
      questions: [{
        topic: "Integer properties",
        topic_category: "arithmetic",
        subtopic: "number_properties",
        question_type: "multiple_choice_single",
        difficulty: 2,
        question_usage: "practice",
        question_text: "Which of the following integers is even?",
        options: [
          { label: "A", text: "7" },
          { label: "B", text: "11" },
          { label: "C", text: "14" },
          { label: "D", text: "19" }
        ],
        correct_answer: "C",
        explanation: "An even integer is divisible by 2. Since 14 = 2 × 7, the correct answer is C.",
        explanation_type: "text"
      }]
    }]
  };
  const blob = new Blob([JSON.stringify(sample, null, 2)], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "drillgre-course-package-example.json";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

$("downloadCoursePackageExample").addEventListener("click", downloadCoursePackageExample);

$("validateCoursePackage").addEventListener("click", validateCoursePackage);
$("runCoursePackage").addEventListener("click", runCoursePackageImport);


// ============================================================
// Vocab Mountain management
// ============================================================

function vocabText(value) {
  return String(value ?? "").trim();
}

function vocabNormalizeHeader(value) {
  const key = String(value ?? "").trim().toLowerCase().replace(/[^a-z0-9]/g, "");
  const aliases = {
    serial:"sn", serialnumber:"sn", daynumber:"day", synonym:"synonyms",
    meaningone:"meaning1", meaningtwo:"meaning2", meaningthree:"meaning3",
    exampleone:"example1", exampletwo:"example2", examplethree:"example3",
    published:"ispublished"
  };
  return aliases[key] || key;
}

function vocabNormalizeRow(raw) {
  const row = {};
  Object.entries(raw || {}).forEach(([key,value]) => {
    row[vocabNormalizeHeader(key)] = value;
  });
  return row;
}

function vocabBoolean(value, fallback = true) {
  if (value === null || value === undefined || String(value).trim() === "") return fallback;
  if (typeof value === "boolean") return value;
  const v = String(value).trim().toLowerCase();
  if (["true","1","yes","y","published"].includes(v)) return true;
  if (["false","0","no","n","draft"].includes(v)) return false;
  return null;
}

function vocabRecord(raw, rowNumber = 0) {
  const row = vocabNormalizeRow(raw);
  const errors = [];
  const dayValue = vocabText(row.day);
  const day = Number(dayValue);
  const snValue = vocabText(row.sn);
  const sn = snValue === "" ? null : Number(snValue);
  const word = vocabText(row.word);
  if (!Number.isInteger(day) || day < 1) errors.push("Day must be a positive whole number.");
  if (sn !== null && (!Number.isInteger(sn) || sn < 1)) errors.push("SN must be a positive whole number when supplied.");
  if (!word) errors.push("Word is required.");
  if (![1,2,3].some(n => vocabText(row["meaning"+n]))) errors.push("At least one meaning is required.");
  const published = vocabBoolean(row.ispublished, true);
  if (published === null) errors.push("is_published must be TRUE or FALSE.");
  const record = {
    day, sn, word,
    category:vocabText(row.category) || null,
    meaning1:vocabText(row.meaning1) || null,
    meaning2:vocabText(row.meaning2) || null,
    meaning3:vocabText(row.meaning3) || null,
    synonyms:vocabText(row.synonyms) || null,
    example1:vocabText(row.example1) || null,
    example2:vocabText(row.example2) || null,
    example3:vocabText(row.example3) || null,
    is_published:published === null ? true : published,
    updated_at:new Date().toISOString()
  };
  return {rowNumber,record,errors,duplicate:false,imported:false};
}

function vocabMeaningSummary(record) {
  return [record.meaning1,record.meaning2,record.meaning3].filter(Boolean).join(" · ");
}

function renderVocabWords() {
  const search = $("vocabSearch").value.trim().toLowerCase();
  const day = $("vocabDayFilter").value;
  const published = $("vocabPublishFilter").value;
  const rows = vocabCache.filter(item => {
    const text = [item.word,item.category,item.meaning1,item.meaning2,item.meaning3,item.synonyms].filter(Boolean).join(" ").toLowerCase();
    return (!search || text.includes(search)) &&
      (!day || String(item.day) === day) &&
      (published === "" || String(item.is_published) === published);
  });
  $("vocabCount").textContent = rows.length + " shown · " + vocabCache.length + " vocabulary words in database";
  $("vocabWordList").innerHTML = rows.length ? rows.map(item =>
    '<div class="entry"><div><strong>' + esc(item.word) +
    ' <span class="meta" style="font-weight:500">· Day ' + esc(item.day) +
    (item.sn ? " · SN " + esc(item.sn) : "") + '</span></strong>' +
    '<div class="meta">' + (item.category ? "Category: " + esc(item.category) + " · " : "") + esc(vocabMeaningSummary(item)) + '</div>' +
    '<div class="meta">' + (item.is_published ? "Published" : "Draft") +
    (item.synonyms ? " · Synonyms: " + esc(item.synonyms) : "") + '</div></div>' +
    '<div class="buttons"><button type="button" data-vocab-edit="' + esc(item.id) + '">Edit</button>' +
    '<button type="button" data-vocab-publish="' + esc(item.id) + '" data-published="' + item.is_published + '">' +
    (item.is_published ? "Unpublish" : "Publish") + '</button>' +
    '<button type="button" class="del" data-vocab-delete="' + esc(item.id) + '">Delete</button></div></div>'
  ).join("") : "<p>No vocabulary words match these filters.</p>";

  $("vocabWordList").querySelectorAll("[data-vocab-edit]").forEach(button => {
    button.onclick = () => editVocabWord(button.dataset.vocabEdit);
  });
  $("vocabWordList").querySelectorAll("[data-vocab-publish]").forEach(button => {
    button.onclick = () => toggleVocabPublished(button.dataset.vocabPublish,button.dataset.published === "true");
  });
  $("vocabWordList").querySelectorAll("[data-vocab-delete]").forEach(button => {
    button.onclick = () => deleteVocabWord(button.dataset.vocabDelete);
  });
}

function populateVocabDayFilter() {
  const current = $("vocabDayFilter").value;
  const days = [...new Set(vocabCache.map(item => Number(item.day)).filter(Number.isInteger))].sort((a,b)=>a-b);
  $("vocabDayFilter").innerHTML = '<option value="">All days</option>' +
    days.map(day => '<option value="' + day + '">Day ' + day + '</option>').join("");
  if (days.includes(Number(current))) $("vocabDayFilter").value = current;
}

async function loadVocabWords() {
  const {data,error} = await db.from("vocab_words")
    .select("id,day,sn,word,category,meaning1,meaning2,meaning3,synonyms,example1,example2,example3,is_published,created_at")
    .order("day",{ascending:true})
    .order("sn",{ascending:true,nullsFirst:false})
    .limit(10000);
  if (error) {
    $("vocabStatus").textContent = "Vocab Mountain database is not ready. Run supabase/vocab-mountain.sql in the Supabase SQL Editor. " + error.message;
    $("vocabStatus").style.color = "#b42318";
    $("vocabCount").textContent = "Unable to load vocabulary";
    return;
  }
  vocabCache = data || [];
  populateVocabDayFilter();
  renderVocabWords();
  $("vocabStatus").textContent = vocabCache.length
    ? "Vocabulary is connected to Supabase. Changes made here are saved to the database."
    : "The database is ready but has no words yet. Add a word or import the existing vocabulary CSV.";
  $("vocabStatus").style.color = "#147d54";
}

function resetVocabForm() {
  $("vocabWordForm").reset();
  $("vocabWordId").value = "";
  $("vocabWordTitle").textContent = "Add vocabulary word";
  $("vocabPublished").checked = true;
  const maxDay = vocabCache.reduce((max,item)=>Math.max(max,Number(item.day)||0),0);
  $("vocabDay").value = String(Math.max(1,maxDay || 1));
  const maxSn = vocabCache.filter(item=>Number(item.day)===Number($("vocabDay").value))
    .reduce((max,item)=>Math.max(max,Number(item.sn)||0),0);
  $("vocabSn").value = maxSn ? String(maxSn+1) : "";
  message("vocabWordMsg","");
}

function editVocabWord(id) {
  const item = vocabCache.find(row => String(row.id) === String(id));
  if (!item) return;
  $("vocabWordForm").reset();
  $("vocabWordId").value = item.id;
  $("vocabWordTitle").textContent = "Edit vocabulary word";
  $("vocabDay").value = item.day;
  $("vocabSn").value = item.sn ?? "";
  $("vocabWord").value = item.word || "";
  $("vocabCategory").value = item.category || "";
  $("vocabMeaning1").value = item.meaning1 || "";
  $("vocabMeaning2").value = item.meaning2 || "";
  $("vocabMeaning3").value = item.meaning3 || "";
  $("vocabSynonyms").value = item.synonyms || "";
  $("vocabExample1").value = item.example1 || "";
  $("vocabExample2").value = item.example2 || "";
  $("vocabExample3").value = item.example3 || "";
  $("vocabPublished").checked = !!item.is_published;
  message("vocabWordMsg","");
  $("vocabWordDialog").showModal();
}

$("vocabWordForm").addEventListener("submit",async event => {
  event.preventDefault();
  const result = vocabRecord({
    day:$("vocabDay").value, sn:$("vocabSn").value, word:$("vocabWord").value,
    category:$("vocabCategory").value,
    meaning1:$("vocabMeaning1").value, meaning2:$("vocabMeaning2").value,
    meaning3:$("vocabMeaning3").value, synonyms:$("vocabSynonyms").value,
    example1:$("vocabExample1").value, example2:$("vocabExample2").value,
    example3:$("vocabExample3").value, is_published:$("vocabPublished").checked
  });
  if (result.errors.length) {
    message("vocabWordMsg",result.errors.join(" "));
    return;
  }
  const id = $("vocabWordId").value;
  const button = $("saveVocabWord");
  button.disabled = true;
  button.textContent = "Saving…";
  try {
    const query = id
      ? db.from("vocab_words").update(result.record).eq("id",id)
      : db.from("vocab_words").insert(result.record);
    const {error} = await query;
    if (error) throw error;
    $("vocabWordDialog").close();
    await loadVocabWords();
  } catch (error) {
    message("vocabWordMsg",/duplicate key|unique/i.test(error.message)
      ? "This word already exists. Edit the existing entry instead."
      : "Could not save this word. " + error.message);
  } finally {
    button.disabled = false;
    button.textContent = "Save word";
  }
});

async function toggleVocabPublished(id,published) {
  const {error} = await db.from("vocab_words")
    .update({is_published:!published,updated_at:new Date().toISOString()})
    .eq("id",id);
  if (error) {
    message("vocabStatus","Could not update publication status. " + error.message);
    return;
  }
  await loadVocabWords();
}

async function deleteVocabWord(id) {
  const item = vocabCache.find(row=>String(row.id)===String(id));
  if (!item || !await showAdminConfirm({ title: "Delete vocabulary word", message: 'Delete "' + item.word + '" from Vocab Mountain? This action cannot be undone.', confirmText: "Delete word" })) return;
  const {error} = await db.from("vocab_words").delete().eq("id",id);
  if (error) {
    message("vocabStatus","Could not delete this word. " + error.message);
    return;
  }
  await loadVocabWords();
}

function downloadVocabCsvTemplate() {
  const headers = ["day","sn","word","category","meaning1","meaning2","meaning3","synonyms","example1","example2","example3","is_published"];
  const sample = ["1","1","abound","Abundance","to exist in large numbers","to be plentiful","","plentiful; numerous","The flowers abound in the garden.","Opportunities abound for prepared students.","","TRUE"];
  const quote = value => '"' + String(value ?? "").replace(/"/g,'""') + '"';
  const csv = [headers,sample].map(row=>row.map(quote).join(",")).join("\r\n") + "\r\n";
  const url = URL.createObjectURL(new Blob([csv],{type:"text/csv;charset=utf-8;"}));
  const link = document.createElement("a");
  link.href = url;
  link.download = "drillgre-vocabulary-template.csv";
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

function renderVocabImportPreview() {
  const valid = vocabImportRows.filter(row=>!row.errors.length && !row.duplicate && !row.imported).length;
  const duplicates = vocabImportRows.filter(row=>row.duplicate).length;
  const invalid = vocabImportRows.filter(row=>row.errors.length).length;
  const imported = vocabImportRows.filter(row=>row.imported).length;
  $("vocabImportSummary").hidden = false;
  $("vocabImportSummary").innerHTML =
    '<div class="rule-grid" style="margin:12px 0">' +
      '<div class="rule"><strong>' + valid + '</strong><span>Ready to import</span></div>' +
      '<div class="rule"><strong>' + duplicates + '</strong><span>Duplicates skipped</span></div>' +
      '<div class="rule"><strong>' + invalid + '</strong><span>Rows with errors</span></div>' +
      '<div class="rule"><strong>' + imported + '</strong><span>Imported</span></div></div>';
  const preview = vocabImportRows.slice(0,40);
  $("vocabImportPreview").innerHTML = preview.length
    ? '<table style="width:100%;border-collapse:collapse;font-size:12px"><thead><tr><th>Row</th><th>Word</th><th>Category</th><th>Day</th><th>Meaning</th><th>Status</th></tr></thead><tbody>' +
      preview.map(row => {
        const status = row.imported ? "Imported" : row.errors.length ? row.errors.join(" ") : row.duplicate ? "Duplicate, skipped" : "Ready";
        const colour = row.imported ? "#147d54" : row.errors.length ? "#b42318" : row.duplicate ? "#8a5a00" : "#147d54";
        return '<tr><td>' + row.rowNumber + '</td><td><strong>' + esc(row.record.word) + '</strong></td><td>' + esc(row.record.category || "—") + '</td><td>' + esc(row.record.day) + '</td><td>' + esc(vocabMeaningSummary(row.record).slice(0,120)) + '</td><td style="color:' + colour + '">' + esc(status) + '</td></tr>';
      }).join("") + '</tbody></table>' +
      (vocabImportRows.length > preview.length ? '<p class="field-note">Showing the first ' + preview.length + ' of ' + vocabImportRows.length + ' rows.</p>' : '')
    : '<p class="field-note">No vocabulary rows found.</p>';
  $("runVocabImport").disabled = valid === 0;
  $("runVocabImport").textContent = valid ? "Import " + valid + " valid words" : "No valid words to import";
}

async function validateVocabImport() {
  const file = $("vocabImportFile").files[0];
  if (!file) {
    message("vocabImportStatus","Choose a CSV or Excel workbook first.");
    return;
  }
  if (file.size > 10 * 1024 * 1024) {
    message("vocabImportStatus","The CSV file must be 10 MB or smaller.");
    return;
  }
  $("validateVocabImport").disabled = true;
  $("runVocabImport").disabled = true;
  message("vocabImportStatus","Reading and validating the vocabulary file…");
  try {
    if (!window.XLSX) throw new Error("The CSV reader could not load. Refresh the admin page and try again.");
    const workbook = window.XLSX.read(await file.arrayBuffer(),{type:"array"});
    const sheet = workbook.Sheets[workbook.SheetNames[0]];
    if (!sheet) throw new Error("The CSV file contains no data.");
    const rawRows = window.XLSX.utils.sheet_to_json(sheet,{defval:"",raw:false});
    if (!rawRows.length) throw new Error("The CSV file contains no vocabulary rows.");
    const parsed = rawRows.map((row,index)=>vocabRecord(row,index+2))
      .filter(item=>Object.values(item.record).some(value=>value!==null && value!=="" && value!==false));
    const existing = new Set(vocabCache.map(item=>String(item.word||"").trim().toLowerCase()));
    const seen = new Set();
    parsed.forEach(item=>{
      const key = String(item.record.word||"").trim().toLowerCase();
      if (!item.errors.length && (existing.has(key)||seen.has(key))) item.duplicate=true;
      if (!item.errors.length) seen.add(key);
    });
    vocabImportRows = parsed;
    vocabImportFileName = file.name;
    renderVocabImportPreview();
    const valid = parsed.filter(item=>!item.errors.length&&!item.duplicate).length;
    message("vocabImportStatus","Validated " + parsed.length + " rows from " + file.name + ". " + valid + " new words are ready to import.",true);
  } catch (error) {
    vocabImportRows = [];
    $("vocabImportSummary").hidden = true;
    $("vocabImportPreview").innerHTML = "";
    message("vocabImportStatus",error.message || "Could not read this CSV file.");
  } finally {
    $("validateVocabImport").disabled = false;
  }
}

async function runVocabImport() {
  const rows = vocabImportRows.filter(item=>!item.errors.length&&!item.duplicate&&!item.imported);
  if (!rows.length) return;
  if (!await showAdminConfirm({ title: "Import vocabulary", message: "Import " + rows.length + " new vocabulary words from " + vocabImportFileName + "? Existing words will be skipped.", confirmText: "Import words" })) return;
  $("runVocabImport").disabled = true;
  $("validateVocabImport").disabled = true;
  let imported = 0;
  const failures = [];
  for (let index=0; index<rows.length; index++) {
    const item=rows[index];
    $("runVocabImport").textContent="Importing " + (index+1) + " of " + rows.length + "…";
    const {error}=await db.from("vocab_words").insert(item.record);
    if(error) {
      item.errors.push("Import failed: " + error.message);
      failures.push("Row " + item.rowNumber + ": " + error.message);
    } else {
      item.imported=true;
      imported++;
    }
    if(index%5===0) renderVocabImportPreview();
  }
  await loadVocabWords();
  renderVocabImportPreview();
  $("validateVocabImport").disabled=false;
  $("runVocabImport").textContent="Import remaining valid words";
  message("vocabImportStatus",imported + " words imported. " + failures.length + " rows failed. Review the preview for details.",failures.length===0);
}

$("newVocabWord").addEventListener("click",()=>{
  resetVocabForm();
  $("vocabWordDialog").showModal();
});
$("importVocab").addEventListener("click",()=>{
  vocabImportRows=[];
  vocabImportFileName="";
  $("vocabImportFile").value="";
  $("vocabImportSummary").hidden=true;
  $("vocabImportPreview").innerHTML="";
  $("runVocabImport").disabled=true;
  $("runVocabImport").textContent="Import valid words";
  message("vocabImportStatus","");
  $("importVocabDialog").showModal();
});
$("downloadVocabTemplate").addEventListener("click",downloadVocabCsvTemplate);
$("validateVocabImport").addEventListener("click",validateVocabImport);
$("runVocabImport").addEventListener("click",runVocabImport);
["vocabSearch","vocabDayFilter","vocabPublishFilter"].forEach(id=>{
  $(id).addEventListener(id==="vocabSearch"?"input":"change",renderVocabWords);
});


/* Learner management */
function learnerDate(value){if(!value)return "Never";const d=new Date(value);return Number.isNaN(d.getTime())?"—":d.toLocaleDateString(undefined,{year:"numeric",month:"short",day:"numeric"});}
function learnerEscape(value){return String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));}
function learnerFilteredRows(){
 const term=String($("learnerSearch")?.value||"").trim().toLowerCase(),country=$("learnerCountryFilter")?.value||"";
 const rows=learnersCache.filter(row=>(!term||[row.full_name,row.email,row.country].some(v=>String(v||"").toLowerCase().includes(term)))&&(!country||row.country===country));
 const sort=$("learnerSort")?.value||"newest";
 rows.sort((a,b)=>sort==="oldest"?new Date(a.created_at)-new Date(b.created_at):sort==="active"?new Date(b.last_activity_at||0)-new Date(a.last_activity_at||0):sort==="attempts"?(Number(b.mock_attempts)+Number(b.topic_quizzes)+Number(b.question_bank_completed))-(Number(a.mock_attempts)+Number(a.topic_quizzes)+Number(a.question_bank_completed)):new Date(b.created_at)-new Date(a.created_at));
 return rows;
}
function renderLearners(){
 const rows=learnerFilteredRows(),pages=Math.max(1,Math.ceil(rows.length/LEARNER_PAGE_SIZE));learnerPage=Math.min(learnerPage,pages);
 const start=(learnerPage-1)*LEARNER_PAGE_SIZE,visible=rows.slice(start,start+LEARNER_PAGE_SIZE);
 $("learnerTableBody").innerHTML=visible.length?visible.map(row=>{
  const id=learnerEscape(row.learner_id),practice=Number(row.mock_attempts||0)+Number(row.topic_quizzes||0)+Number(row.question_bank_completed||0);
  return '<tr><td><div class="learner-name">'+learnerEscape(row.full_name||"Unnamed learner")+'</div><div class="learner-email">'+learnerEscape(row.email)+'</div></td><td>'+learnerEscape(row.country||"—")+'</td><td>'+learnerDate(row.created_at)+'</td><td>'+learnerDate(row.last_activity_at)+'</td><td><strong>'+practice.toLocaleString()+'</strong><div class="learner-email">Mocks '+Number(row.mock_attempts||0)+' · Quizzes '+Number(row.topic_quizzes||0)+'</div></td><td><div class="learner-actions"><button type="button" data-learner-view="'+id+'">View</button><button type="button" class="delete" data-learner-delete="'+id+'">Delete</button></div></td></tr>';
 }).join(""):'<tr><td colspan="6" style="padding:24px;text-align:center;color:#64748b">No learners match these filters.</td></tr>';
 $("learnerPageInfo").textContent=rows.length?"Showing "+(start+1)+"–"+Math.min(start+LEARNER_PAGE_SIZE,rows.length)+" of "+rows.length:"No learners";
 $("learnerPrev").disabled=learnerPage<=1;$("learnerNext").disabled=learnerPage>=pages;
 $("learnerTotal").textContent=learnersCache.length.toLocaleString();
 const cutoff=Date.now()-30*86400000;
 $("learnerNew").textContent=learnersCache.filter(x=>new Date(x.created_at).getTime()>=cutoff).length.toLocaleString();
 $("learnerActive").textContent=learnersCache.filter(x=>new Date(x.last_activity_at||0).getTime()>=cutoff).length.toLocaleString();
 $("learnerAttempts").textContent=learnersCache.reduce((sum,x)=>sum+Number(x.mock_attempts||0)+Number(x.topic_quizzes||0)+Number(x.question_bank_completed||0),0).toLocaleString();
}
async function loadLearners(){
 const status=$("learnerStatus");if(status)status.textContent="Loading learner accounts…";
 const {data,error}=await db.rpc("admin_list_learners",{p_search:null,p_limit:5000});
 if(error){if(status)status.textContent="Learner management needs one-time platform setup. "+(error.message||"");return;}
 learnersCache=Array.isArray(data)?data:[];
 const countries=[...new Set(learnersCache.map(x=>String(x.country||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
 const select=$("learnerCountryFilter"),current=select.value;
 select.innerHTML='<option value="">All countries</option>'+countries.map(x=>'<option value="'+learnerEscape(x)+'">'+learnerEscape(x)+'</option>').join("");
 if(countries.includes(current))select.value=current;
 learnerPage=1;renderLearners();status.textContent="Loaded "+learnersCache.length.toLocaleString()+" learner account(s).";
}
function showLearnerDetails(id){
 const row=learnersCache.find(x=>x.learner_id===id);if(!row)return;selectedLearner=row;
 const practice=Number(row.mock_attempts||0)+Number(row.topic_quizzes||0)+Number(row.question_bank_completed||0);
 const items=[["Name",row.full_name||"Not provided"],["Email",row.email],["Country",row.country||"Not provided"],["Education",row.education||"Not provided"],["Age range",row.age_range||"Not provided"],["Registered",learnerDate(row.created_at)],["Last sign-in",learnerDate(row.last_sign_in_at)],["Last activity",learnerDate(row.last_activity_at)],["Mock tests",row.mock_attempts],["Topic quizzes",row.topic_quizzes],["Question Bank completed",row.question_bank_completed],["Vocabulary classified",row.vocabulary_classified],["Total practice attempts",practice]];
 $("learnerDetailsContent").innerHTML='<div class="learner-detail-grid">'+items.map(([label,value])=>'<div class="learner-detail-item"><small>'+learnerEscape(label)+'</small><strong>'+learnerEscape(value??"0")+'</strong></div>').join("")+'</div>';
 $("learnerResetPassword").disabled=!row.email;$("learnerDetailsDialog").showModal();
}
async function deleteLearner(id){
 const row=learnersCache.find(x=>x.learner_id===id);if(!row)return;
 const ok=await showAdminConfirm({title:"Permanently delete learner?",message:"Delete "+(row.full_name||row.email||"this learner")+"? This permanently removes the account, profile, practice progress, and identifiable mock and quiz attempts. This action cannot be undone.",confirmText:"Delete learner"});
 if(!ok)return;$("learnerStatus").textContent="Deleting learner account…";
 const {data,error}=await db.rpc("admin_delete_learner",{p_learner_id:id});
 if(error||!data?.success){await showAdminNotice(error?.message||"The learner could not be deleted.","Deletion failed");$("learnerStatus").textContent="Deletion failed.";return;}
 learnersCache=learnersCache.filter(x=>x.learner_id!==id);renderLearners();$("learnerStatus").textContent="Learner account and associated personal progress deleted.";
}
function exportLearnersCsv(){
 const rows=learnerFilteredRows(),headers=["Name","Email","Country","Education","Age range","Registered","Last sign-in","Last activity","Mock attempts","Topic quizzes","Question Bank completed","Vocabulary classified"];
 const fields=["full_name","email","country","education","age_range","created_at","last_sign_in_at","last_activity_at","mock_attempts","topic_quizzes","question_bank_completed","vocabulary_classified"];
 const csv=[headers,...rows.map(row=>fields.map(key=>row[key]??""))].map(line=>line.map(value=>'"'+String(value).replace(/"/g,'""')+'"').join(",")).join("\r\n");
 const url=URL.createObjectURL(new Blob(["\ufeff"+csv],{type:"text/csv;charset=utf-8"})),a=document.createElement("a");a.href=url;a.download="drillgre-learners-"+new Date().toISOString().slice(0,10)+".csv";a.click();URL.revokeObjectURL(url);
}
$("learnerSearch").addEventListener("input",()=>{learnerPage=1;renderLearners();});
$("learnerCountryFilter").addEventListener("change",()=>{learnerPage=1;renderLearners();});
$("learnerSort").addEventListener("change",()=>{learnerPage=1;renderLearners();});
$("refreshLearners").addEventListener("click",loadLearners);$("exportLearners").addEventListener("click",exportLearnersCsv);
$("learnerPrev").addEventListener("click",()=>{learnerPage=Math.max(1,learnerPage-1);renderLearners();});
$("learnerNext").addEventListener("click",()=>{learnerPage++;renderLearners();});
$("learnerTableBody").addEventListener("click",event=>{const view=event.target.closest("[data-learner-view]"),del=event.target.closest("[data-learner-delete]");if(view)showLearnerDetails(view.dataset.learnerView);if(del)deleteLearner(del.dataset.learnerDelete);});
$("learnerResetPassword").addEventListener("click",async()=>{
 if(!selectedLearner?.email)return;const button=$("learnerResetPassword");button.disabled=true;button.textContent="Sending…";
 const {error}=await db.auth.resetPasswordForEmail(selectedLearner.email);button.disabled=false;button.textContent="Send password reset email";
 if(error)await showAdminNotice(error.message,"Password reset");else await showAdminNotice("A password reset email has been sent to "+selectedLearner.email+".","Password reset sent");
});



function adminFormatBytes(bytes) {
  const n=Number(bytes||0);if(!n)return "0 B";
  const units=["B","KB","MB","GB","TB"];const i=Math.min(Math.floor(Math.log(n)/Math.log(1024)),units.length-1);
  return (n/Math.pow(1024,i)).toFixed(i?1:0)+" "+units[i];
}
function renderAdminTrend(target,rows) {
  $(target).innerHTML=rows?.length?rows.map(row=>`<article class="platform-row"><strong>${platformEscape(row.week_start)}</strong><small>${Number(row.attempts||0).toLocaleString()} attempts · ${Number(row.completed||0).toLocaleString()} completed</small></article>`).join(""):"<p>No activity recorded in this period.</p>";
}
async function loadPlatformAnalytics() {
  const status=$("analyticsStatus");status.textContent="Loading analytics…";
  const {data,error}=await db.rpc("admin_platform_analytics");
  if(error){status.textContent="Analytics unavailable: "+error.message;return;}
  const values={analyticsLearners:data.learners_total,analyticsNewLearners:data.learners_30d,analyticsMocks:data.mock_completed,analyticsAverageScore:data.mock_average_score??"—",analyticsQuizzes:data.quiz_completed,analyticsQuestionAttempts:data.question_attempts,analyticsVocab:data.vocabulary_classifications,analyticsIncompleteMocks:data.mock_incomplete};
  Object.entries(values).forEach(([id,value])=>$(id).textContent=Number.isFinite(Number(value))&&value!=="—"?Number(value).toLocaleString():value);
  renderAdminTrend("analyticsMockTrend",data.weekly_mocks);renderAdminTrend("analyticsQuizTrend",data.weekly_quizzes);
  status.textContent="Analytics refreshed.";
}
async function loadAdminAssessments() {
  const status=$("assessmentStatus");status.textContent="Loading assessment records…";
  const {data,error}=await db.rpc("admin_assessment_records",{p_limit:100});
  if(error){status.textContent="Assessment records unavailable: "+error.message;return;}
  $("assessmentMocks").innerHTML=(data.mocks||[]).map(x=>`<article class="platform-row"><strong>Mock test · ${platformEscape(x.status)}</strong><small>${platformDate(x.created_at)} · Score: ${platformEscape(x.scaled_score??"—")} · Correct: ${platformEscape(x.total_correct??"—")}</small><small>Learner: ${platformEscape(x.learner_id||"Guest")}</small></article>`).join("")||"<p>No mock-test attempts found.</p>";
  $("assessmentQuizzes").innerHTML=(data.quizzes||[]).map(x=>`<article class="platform-row"><strong>Topic quiz · ${platformEscape(x.status)}</strong><small>${platformDate(x.created_at)} · Correct: ${platformEscape(x.total_correct??"—")} of ${platformEscape(x.question_count)}</small><small>Mode: ${platformEscape(x.timing_mode)} · Learner: ${platformEscape(x.learner_id||"Guest")}</small></article>`).join("")||"<p>No topic-quiz attempts found.</p>";
  status.textContent="Loaded "+(data.mocks||[]).length+" mock tests and "+(data.quizzes||[]).length+" topic quizzes.";
}
async function loadAdminSecurity() {
  const status=$("securityStatus");status.textContent="Loading administrator access records…";
  const {data,error}=await db.rpc("admin_security_overview");
  if(error){status.textContent="Security overview unavailable: "+error.message;return;}
  $("securityAdminRows").innerHTML=(data||[]).map(x=>`<tr><td>${platformEscape(x.name||"Not provided")}</td><td>${platformEscape(x.email)}</td><td>${platformEscape(x.role)}</td><td>${platformDate(x.created_at)}</td><td>${platformDate(x.last_sign_in_at)}</td></tr>`).join("")||'<tr><td colspan="5">No administrator accounts found.</td></tr>';
  status.textContent="Loaded "+(data||[]).length+" administrator account(s).";
}
async function loadAdminSystemHealth() {
  const status=$("systemStatus");status.textContent="Checking system health…";
  const {data,error}=await db.rpc("admin_system_health");
  if(error){status.textContent="System health checks unavailable: "+error.message;return;}
  const values={systemDbSize:adminFormatBytes(data.database_size_bytes),systemStorageObjects:data.storage_objects,systemQuestionFigures:data.question_figure_objects,systemBuckets:data.storage_buckets,systemOpenReports:data.open_question_reports,systemVersions:data.content_versions,systemAuditEvents:data.audit_events};
  Object.entries(values).forEach(([id,value])=>$(id).textContent=typeof value==="number"?value.toLocaleString():value);
  $("systemApplicationErrors").textContent=Number(data.application_errors||0).toLocaleString();
  status.textContent="System checks completed.";
}
$("refreshAnalytics").addEventListener("click",loadPlatformAnalytics);
$("refreshAssessments").addEventListener("click",loadAdminAssessments);
$("refreshSecurity").addEventListener("click",loadAdminSecurity);
$("refreshSystem").addEventListener("click",loadAdminSystemHealth);

function platformEscape(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
}
function platformDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "—" : date.toLocaleString();
}
async function loadPlatformOperations() {
  const status=$("platformStatus");
  status.textContent="Loading platform data…";
  try {
    const {data:overview,error:overviewError}=await db.rpc("admin_platform_overview");
    if(overviewError) throw new Error("Could not load platform counts: "+overviewError.message);
    $("platformLearners").textContent=Number(overview.learners||0).toLocaleString();
    $("platformLessons").textContent=Number(overview.lessons||0).toLocaleString();
    $("platformQuestions").textContent=Number(overview.questions||0).toLocaleString();
    $("platformVocab").textContent=Number(overview.vocabulary||0).toLocaleString();
    const [reports,activity,versions,announcements,flags]=await Promise.all([
      db.from("question_reports").select("id,question_id,learner_id,report_type,details,status,admin_notes,created_at").order("created_at",{ascending:false}).limit(30),
      db.from("admin_activity_log").select("id,action,entity_type,entity_id,summary,created_at").order("created_at",{ascending:false}).limit(25),
      db.from("admin_content_versions").select("id,entity_type,entity_id,version_number,change_kind,created_at").order("created_at",{ascending:false}).limit(25),
      db.from("platform_announcements").select("id,title,message,audience,status,publish_at,expires_at,created_at").order("created_at",{ascending:false}).limit(20),
      db.from("platform_feature_flags").select("flag_key,enabled,description,updated_at").order("flag_key")
    ]);
    for (const result of [reports,activity,versions,announcements,flags]) if(result.error) throw result.error;
    renderPlatformReports(reports.data||[]);
    renderPlatformActivity(activity.data||[]);
    renderPlatformVersions(versions.data||[]);
    renderPlatformAnnouncements(announcements.data||[]);
    renderPlatformFlags(flags.data||[]);
    status.textContent="Platform data refreshed.";
  } catch(error) {
    console.error("Platform operations:",error);
    status.textContent="Some platform data could not be loaded: "+(error.message||"Unknown error");
  }
}
function renderPlatformReports(rows) {
  $("platformReports").innerHTML=rows.length?rows.map(row=>`
    <article class="platform-row">
      <strong>Question ${platformEscape(row.question_id)} · ${platformEscape(row.report_type)}</strong>
      <p>${platformEscape(row.details||"No details provided")}</p>
      <small>${platformDate(row.created_at)} · ${platformEscape(row.status)}</small>
      <div class="actions"><select data-report-status="${platformEscape(row.id)}"><option value="open" ${row.status==="open"?"selected":""}>Open</option><option value="reviewing" ${row.status==="reviewing"?"selected":""}>Reviewing</option><option value="resolved" ${row.status==="resolved"?"selected":""}>Resolved</option><option value="dismissed" ${row.status==="dismissed"?"selected":""}>Dismissed</option></select><button type="button" class="secondary" data-report-save="${platformEscape(row.id)}">Update</button></div>
    </article>`).join(""):"<p>No learner reports have been submitted.</p>";
}
function renderPlatformActivity(rows) {
  $("platformActivity").innerHTML=rows.length?rows.map(row=>`<article class="platform-row"><strong>${platformEscape(row.summary||row.action||"Admin action")}</strong><small>${platformEscape(row.entity_type||"Platform")} · ${platformDate(row.created_at)}</small></article>`).join(""):"<p>No activity has been recorded yet.</p>";
}
function renderPlatformVersions(rows) {
  $("platformVersions").innerHTML=rows.length?rows.map(row=>`<article class="platform-row"><strong>${platformEscape(row.entity_type)} · ${platformEscape(row.entity_id)}</strong><small>Version ${platformEscape(row.version_number)} · ${platformEscape(row.change_kind)} · ${platformDate(row.created_at)}</small></article>`).join(""):"<p>No content versions are available yet.</p>";
}
function renderPlatformAnnouncements(rows) {
  $("platformAnnouncements").innerHTML=rows.length?rows.map(row=>`<article class="platform-row"><strong>${platformEscape(row.title)}</strong><p>${platformEscape(row.message)}</p><small>${platformEscape(row.audience)} · ${platformEscape(row.status)} · ${platformDate(row.created_at)}</small><div class="actions"><button type="button" class="secondary" data-announcement-toggle="${platformEscape(row.id)}" data-next-status="${row.status==="published"?"draft":"published"}">${row.status==="published"?"Unpublish":"Publish"}</button></div></article>`).join(""):"<p>No announcements yet.</p>";
}
function renderPlatformFlags(rows) {
  $("platformFlags").innerHTML=rows.length?rows.map(row=>`<article class="platform-row platform-flag"><div><strong>${platformEscape(row.flag_key)}</strong><small>${platformEscape(row.description||"No description")}</small></div><label class="check"><input type="checkbox" data-flag-toggle="${platformEscape(row.flag_key)}" ${row.enabled?"checked":""}> Enabled</label></article>`).join(""):"<p>No feature flags configured.</p>";
}
$("refreshPlatform").addEventListener("click",loadPlatformOperations);
$("platformReports").addEventListener("click",async event=>{
 const button=event.target.closest("[data-report-save]");if(!button)return;
 const id=button.dataset.reportSave,select=$("platformReports").querySelector('[data-report-status="'+id+'"]');
 button.disabled=true;
 const {error}=await db.from("question_reports").update({status:select.value,resolved_at:["resolved","dismissed"].includes(select.value)?new Date().toISOString():null}).eq("id",id);
 button.disabled=false;
 if(error) await showAdminNotice(error.message,"Report update failed"); else await loadPlatformOperations();
});
$("platformAnnouncementForm").addEventListener("submit",async event=>{
 event.preventDefault();const button=event.submitter;button.disabled=true;
 const payload={title:$("announcementTitle").value.trim(),message:$("announcementMessage").value.trim(),audience:$("announcementAudience").value,status:$("announcementStatus").value,created_by:user.id};
 const {error}=await db.from("platform_announcements").insert(payload);
 button.disabled=false;
 if(error){await showAdminNotice(error.message,"Announcement could not be saved");return;}
 event.target.reset();await loadPlatformOperations();
});
$("platformAnnouncements").addEventListener("click",async event=>{
 const button=event.target.closest("[data-announcement-toggle]");if(!button)return;
 button.disabled=true;const {error}=await db.from("platform_announcements").update({status:button.dataset.nextStatus}).eq("id",button.dataset.announcementToggle);
 if(error)await showAdminNotice(error.message,"Announcement update failed");await loadPlatformOperations();
});
$("platformFlagForm").addEventListener("submit",async event=>{
 event.preventDefault();const button=event.submitter;button.disabled=true;
 const {error}=await db.from("platform_feature_flags").insert({flag_key:$("featureFlagKey").value.trim(),description:$("featureFlagDescription").value.trim(),enabled:false,updated_by:user.id});
 button.disabled=false;
 if(error){await showAdminNotice(error.message,"Feature flag could not be created");return;}
 event.target.reset();await loadPlatformOperations();
});
$("platformFlags").addEventListener("change",async event=>{
 const input=event.target.closest("[data-flag-toggle]");if(!input)return;
 input.disabled=true;const {error}=await db.from("platform_feature_flags").update({enabled:input.checked,updated_by:user.id,updated_at:new Date().toISOString()}).eq("flag_key",input.dataset.flagToggle);
 if(error){await showAdminNotice(error.message,"Feature flag update failed");input.checked=!input.checked;}input.disabled=false;
});


$("runQuestionQuality").addEventListener("click",async()=>{
 const button=$("runQuestionQuality"),status=$("questionQualityStatus");button.disabled=true;status.textContent="Checking question quality…";
 try{
  const [quality,performance]=await Promise.all([
   db.rpc("admin_question_quality_report"),
   db.rpc("admin_question_performance",{p_limit:100})
  ]);
  if(quality.error)throw quality.error;if(performance.error)throw performance.error;
  const q=quality.data;
  status.textContent="Checked "+Number(q.total||0).toLocaleString()+" questions. "+Number(q.with_issues||0).toLocaleString()+" have one or more quality issues; "+Number(q.duplicate_slugs||0).toLocaleString()+" duplicate slugs.";
  $("questionQualityResults").innerHTML=(q.items||[]).map(x=>`<article class="platform-row"><strong>Question ${platformEscape(x.question_id)} · ${platformEscape(x.topic||"Uncategorised")}</strong><small>${x.published?"Published":"Draft"} · ${(x.issues||[]).map(platformEscape).join(", ")}</small></article>`).join("")||"<p>No question completeness issues found.</p>";
  $("questionCalibrationResults").innerHTML='<h4>First-attempt performance calibration</h4>'+((performance.data||[]).map(x=>`<article class="platform-row"><strong>${platformEscape(x.topic||"Uncategorised")} · Difficulty ${platformEscape(x.difficulty??"—")}</strong><small>${Number(x.learners_attempted||0)} learners · ${Number(x.attempts||0)} attempts · ${x.first_attempt_accuracy===null?"No accuracy":Number(x.first_attempt_accuracy).toFixed(1)+"% first-attempt accuracy"}</small></article>`).join("")||"<p>No learner attempt data is available yet.</p>");
 }catch(error){status.textContent="Quality check failed: "+(error.message||"Unknown error");}
 finally{button.disabled=false;}
});

async function ensureAdminTabLoaded(tabId) {
  if (loadedAdminTabs.has(tabId)) return;
  if (adminTabLoads.has(tabId)) return adminTabLoads.get(tabId);
  const load = (async () => {
    if (tabId === "questions") {
      await loadQuestions();
      await Promise.all([loadLessonOptions(),loadStimulusGroups()]);
    } else if (tabId === "vocabulary") await loadVocabWords();
    else if (tabId === "learners") await loadLearners();
    else if (tabId === "platform") await loadPlatformOperations();
    else if (tabId === "analytics") await loadPlatformAnalytics();
    else if (tabId === "assessments") await loadAdminAssessments();
    else if (tabId === "security") await loadAdminSecurity();
    else if (tabId === "system") await loadAdminSystemHealth();
    loadedAdminTabs.add(tabId);
  })();
  adminTabLoads.set(tabId, load);
  try { await load; }
  finally { adminTabLoads.delete(tabId); }
}

// ============================================================
// Full content backup
// ============================================================

async function fetchAllAdminRows(table) {
  // Question answer and explanation columns are intentionally not granted
  // for direct SELECT. Export them through an admin-checked SECURITY DEFINER RPC.
  if (table === "questions") {
    const {data,error} = await db.rpc("admin_export_questions");
    if (error) throw new Error("Could not export questions: " + error.message);
    return data || [];
  }

  const pageSize = 1000;
  const rows = [];
  for (let offset = 0; ; offset += pageSize) {
    const {data,error} = await db.from(table).select("*").range(offset,offset + pageSize - 1);
    if (error) throw new Error("Could not export " + table + ": " + error.message);
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) break;
  }
  return rows;
}

$("downloadContentBackup").addEventListener("click", async () => {
  const button = $("downloadContentBackup");
  const originalLabel = button.textContent;
  button.disabled = true;
  button.textContent = "Preparing backup…";
  try {
    const [modules,lessons,questions,stimuli] = await Promise.all([
      fetchAllAdminRows("modules"),
      fetchAllAdminRows("lessons"),
      fetchAllAdminRows("questions"),
      fetchAllAdminRows("question_stimuli")
    ]);
    const backup = {
      application: "DrillGRE",
      backup_type: "lessons_and_questions",
      exported_at: new Date().toISOString(),
      record_counts: {
        modules: modules.length,
        lessons: lessons.length,
        questions: questions.length,
        question_stimuli: stimuli.length
      },
      modules,
      lessons,
      questions,
      question_stimuli: stimuli
    };
    const date = new Date().toISOString().slice(0,10);
    const blob = new Blob([JSON.stringify(backup,null,2)],{type:"application/json;charset=utf-8"});
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "drillgre-content-backup-" + date + ".json";
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),1000);
    button.textContent = "Backup downloaded";
    setTimeout(() => { button.textContent = originalLabel; },2200);
  } catch (error) {
    console.error("Content backup failed:",error);
    await showAdminNotice(error.message || "The content backup could not be created.","Backup failed");
    button.textContent = originalLabel;
  } finally {
    button.disabled = false;
  }
});



$("restoreContentFile").addEventListener("change",()=>{$("restoreContentBackup").disabled=!$("restoreContentFile").files?.length;});
$("restoreContentBackup").addEventListener("click",async()=>{
 const file=$("restoreContentFile").files?.[0],button=$("restoreContentBackup"),status=$("restoreBackupStatus");
 if(!file)return;
 if(file.size>25*1024*1024){status.textContent="Backup exceeds the 25 MB browser restore limit.";return;}
 button.disabled=true;status.textContent="Validating backup file…";
 try{
  const backup=JSON.parse(await file.text());
  if(backup.application!=="DrillGRE"||!["full_content","lessons_and_questions"].includes(backup.backup_type))throw Error("Unsupported backup. Choose a DrillGRE content backup JSON file.");
  const tables=["modules","question_stimuli","lessons","questions","vocab_words"];
  const counts={};for(const key of tables){if(backup[key]!==undefined&&!Array.isArray(backup[key]))throw Error("Invalid backup section: "+key);counts[key]=backup[key]?.length||0;}
  const summary=tables.filter(k=>counts[k]>0).map(k=>k+": "+counts[k]).join("\n");
  if(!summary)throw Error("The backup contains no restorable content records.");
  const confirmed=await showAdminConfirm({title:"Merge content backup?",message:"This will insert missing records and update matching records by ID. It will not delete records. Existing content may be overwritten by the backup.\n\n"+summary,confirmText:"Merge backup"});
  if(!confirmed){status.textContent="Restore cancelled.";return;}
  status.textContent="Restoring content…";
  const {data,error}=await db.rpc("admin_restore_content",{p_backup:backup});
  if(error)throw error;
  if(!data?.success)throw Error("The database did not confirm the restore.");
  status.textContent="Restore completed. Upserted records: "+Object.entries(data.upserted||{}).map(([k,v])=>k+" "+v).join(", ")+".";
  $("restoreContentFile").value="";
 }catch(error){status.textContent="Restore failed: "+(error.message||"Invalid backup file.");}
 finally{button.disabled=!$("restoreContentFile").files?.length;}
});

$("downloadFullBackup").addEventListener("click",async()=>{
 const button=$("downloadFullBackup");button.disabled=true;button.textContent="Preparing backup…";
 try{
  const [modules,lessons,questions,stimuli,vocabulary]=await Promise.all([
   fetchAllAdminRows("modules"),fetchAllAdminRows("lessons"),fetchAllAdminRows("questions"),
   fetchAllAdminRows("question_stimuli"),fetchAllAdminRows("vocab_words")
  ]);
  const backup={application:"DrillGRE",backup_type:"full_content",schema_version:1,exported_at:new Date().toISOString(),
   record_counts:{modules:modules.length,lessons:lessons.length,questions:questions.length,question_stimuli:stimuli.length,vocab_words:vocabulary.length},
   modules,lessons,questions,question_stimuli:stimuli,vocab_words:vocabulary};
  const blob=new Blob([JSON.stringify(backup,null,2)],{type:"application/json;charset=utf-8"});
  const url=URL.createObjectURL(blob),a=document.createElement("a");a.href=url;a.download="drillgre-full-content-backup-"+new Date().toISOString().slice(0,10)+".json";a.click();setTimeout(()=>URL.revokeObjectURL(url),1500);
  button.textContent="Backup downloaded";
 }catch(error){await showAdminNotice(error.message||"Full backup failed","Backup failed");button.textContent="Download full content backup";}
 finally{button.disabled=false;}
});

// ============================================================
// Dialog controls
// ============================================================

document.querySelectorAll("[data-close]").forEach(b => {
  b.onclick = () => $(b.dataset.close).close();
});

document.querySelectorAll(".tab").forEach(b => {
  b.onclick = async () => {
    const tabId = b.dataset.tab;
    document.querySelectorAll(".tab").forEach(x => {
      x.classList.toggle("selected", x === b);
    });
    ["lessons", "questions", "vocabulary", "learners", "platform", "analytics", "assessments", "security", "system"].forEach(id => {
      $(id).hidden = id !== tabId;
    });
    try {
      await ensureAdminTabLoaded(tabId);
    } catch (error) {
      console.error("Admin tab failed to load:", tabId, error);
    }
  };
});
