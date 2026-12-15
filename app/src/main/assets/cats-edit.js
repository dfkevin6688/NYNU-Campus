"use strict";
/**
 * 猫咪投稿与编辑：上传压缩、身份标注、管理员改状态/新增、介绍与纠错、我的投稿。
 * 依赖通过 create(env) 注入。需要的 env 键（均为 cats.js 等原文件里的原名，这里只改取值方式）：
 *   state                    cats.js 的 state 对象（upload / uploadBusy / open / mode / mySubmissions / appealBusy / appealTicket / serverNotes / localCreated 等）
 *   seed                     猫档案数组（window.CATS_SEED）
 *   device                   {role, token} 设备对象（对象，不是函数）
 *   service                  (operation, payload) => Promise
 *   redraw                   () => void     代替 cats.js 的 render()
 *   tabOf                    () => string   代替 app.js 的全局 tab 变量
 *   $                        (id) => Element 代替 app.js 的 $
 *   esc / btn / notice       ui-kit.js 的转义、按钮、toast
 *   showSheetDialog / closeSheet   sheets-page.js 的弹层开关
 *   photo / catHeading / icon     头像块、页内标题、图标
 *   statusLabel / description     状态文案表、介绍取值
 *   clearCatPageCache / primeCatImages  列表缓存清理、封面预载
 *   leaveList / loadGallery / loadDetailVote / openReview  跳详情、相册加载、投票加载、打开公审
 *   MAX_UPLOAD_BYTES / MAX_UPLOAD_DIMENSION  上传大小与像素上限
 */
window.CatsEdit = (function () {
  const activityKey = "nynu-cat-submissions";

  function create(env) {
    const {state} = env;
    // 以下函数逐字复制自 cats.js，只把跨模块标识符改成 env.xxx
    function openCatSheet(title, body, actions, className = "") {
      env.$("sheet").innerHTML = `<div class="cat-sheet ${className}">
        <div class="cat-panel-head"><h2>${env.esc(title)}</h2>
          <button type="button" class="sheet-close" data-act="close" aria-label="关闭"><span aria-hidden="true">×</span></button></div>
        ${body}<p class="cat-form-status" role="status"></p><div class="cat-sheet-actions">${actions}</div></div>`;
      env.showSheetDialog(env.$("dialog"), title);
    }
    function formBusy(form, busy, message = "") {
      if (!form?.isConnected) return;
      form.querySelector('[role="status"]').textContent = message;
      for (const control of form.querySelectorAll(".cat-sheet-actions button")) control.disabled = busy;
      form.setAttribute("aria-busy", String(busy));
    }
    function markedPhoto(url, identities) {
      return `<span class="cat-marked-photo"><img src="${env.esc(url)}" alt="照片">${identities
        .filter(mark => Number.isFinite(mark.x) && Number.isFinite(mark.y))
        .map(mark => `<span class="cat-photo-pin" style="--pin-x:${mark.x * 100}%;--pin-y:${mark.y * 100}%"
          aria-label="${env.esc(mark.name)}"><span>${env.esc(mark.name)}</span></span>`).join("")}</span>`;
    }
    function catIdentityPicker(cats, action) {
      return `<div class="cat-identity-picker" role="group" aria-label="照片里的猫咪">${cats.map(cat =>
        `<button type="button" class="cat-identity-option" data-act="${action}${env.esc(cat.id)}"
          data-cat-id="${env.esc(cat.id)}" aria-pressed="false">
          ${env.photo(cat, "cat-identity-avatar")}
          <span class="cat-identity-name">${env.esc(cat.name)}</span><span class="cat-identity-order" aria-hidden="true"></span>
        </button>`).join("")}</div>`;
    }
    function updateCatIdentityPicker(form, selected) {
      for (const tile of form.querySelectorAll(".cat-identity-option")) {
        const index = selected.indexOf(tile.dataset.catId);
        tile.setAttribute("aria-pressed", String(index >= 0));
        tile.querySelector(".cat-identity-order").textContent = index >= 0 ? String(index + 1) : "";
      }
    }
    function updateUploadChoices(form, upload) {
      for (const mode of form.querySelectorAll(".cat-upload-mode button")) {
        mode.setAttribute("aria-pressed", String(mode.dataset.mode === upload.mode));
      }
      const group = form.querySelector(".cat-upload-group");
      group.hidden = upload.mode === "single";
      form.classList.toggle("cat-photo-upload-multiple", !group.hidden);
      form.querySelector(".cat-upload-current").hidden = !group.hidden;
      group.querySelector(".cat-upload-count").textContent = `已选 ${upload.selected.length} 只`;
      group.querySelector("#cat-upload-unknown").setAttribute("aria-pressed", String(upload.unknownCats));
      updateCatIdentityPicker(group, upload.selected);
    }
    async function previewUpload(file, direct = false) {
      const cat = env.seed.find(item => item.id === state.open);
      if (!cat || state.uploadBusy) return;
      if (file.size > env.MAX_UPLOAD_BYTES) {
        env.notice("照片不能超过 20MB，请重新拍摄或选择");
        return;
      }
      const previous = state.upload;
      const upload = {cat, direct, mode: "single", selected: [cat.id], unknownCats: false};
      state.upload = upload;
      try {
        upload.url = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = reject;
          reader.readAsDataURL(file);
        });
        const preview = new Image();
        preview.src = upload.url;
        await preview.decode();
      } catch {
        if (state.upload === upload) state.upload = previous;
        env.notice("读不到这张照片，请重选。");
        return;
      }
      if (state.upload !== upload || state.open !== cat.id) return;
      const cats = [cat, ...seed.filter(item => item.id !== cat.id && !item.id.startsWith("cat-multi"))];
      openCatSheet(direct ? "发布照片" : "照片投稿",
        `<div class="cat-upload-main">
          <div class="cat-upload-summary">
            <img class="cat-upload-preview" src="${env.esc(upload.url)}" alt="所选照片">
            <div class="cat-upload-type">
              <h3>照片里有几只猫？</h3>
              <div class="cat-upload-mode" role="group" aria-label="猫咪数量">
                <button type="button" data-mode="single" data-act="cat-upload-single">单只</button>
                <button type="button" data-mode="multiple" data-act="cat-upload-multiple">多只</button>
              </div>
              <p class="cat-upload-current">投稿给 <strong>${env.esc(cat.name)}</strong></p>
            </div>
          </div>
          <div class="cat-upload-group" hidden>
            <div class="cat-upload-picker-heading"><h3>选择认识的猫咪</h3><span class="cat-upload-count"></span></div>
            ${catIdentityPicker(cats, "cat-upload-pick-")}
            <button type="button" id="cat-upload-unknown" class="cat-upload-unknown" data-act="cat-upload-unknown" aria-pressed="false">
              <span aria-hidden="true" class="cat-upload-unknown-check"></span>还有猫咪待确认
            </button>
          </div>
          <section class="cat-upload-location">
            <h3>拍摄区域</h3>
            ${choiceGroup("cat-upload-location", [["东区", "东区"], ["中区", "中区"], ["西区", "西区"]], "东区")}
          </section>
          <p class="cat-upload-consent">授权照片可用于档案和识别训练。${direct ? "发布后立即公开。" : "通过公审后公开展示。"}</p>
          <input id="cat-repick-input" type="file" accept="image/*" hidden>
        </div>`,
        env.btn("重选", "cat-repick", "cat-action ghost") +
        env.btn(direct ? "直接发布" : "提交公审", "cat-confirm-upload", "cat-action"), "cat-upload-sheet cat-photo-upload");
      updateUploadChoices(env.$("sheet").querySelector(".cat-upload-sheet"), upload);
    }
    function jpegBytes(dataUrl) {
      const comma = dataUrl.indexOf(",");
      return comma < 0 ? dataUrl.length : Math.ceil((dataUrl.length - comma - 1) * 3 / 4);
    }
    async function compressedCatPhoto(url, maxSide = 1707, targetBytes = 500 * 1024) {
      const image = new Image();
      image.src = url;
      await image.decode();
      if (image.width > env.MAX_UPLOAD_DIMENSION || image.height > env.MAX_UPLOAD_DIMENSION) {
        throw new Error("照片尺寸过大，请重新拍摄或选择");
      }
      let width = Math.max(1, Math.round(image.width));
      let height = Math.max(1, Math.round(image.height));
      const initial = Math.min(1, maxSide / Math.max(width, height));
      width = Math.max(1, Math.round(width * initial));
      height = Math.max(1, Math.round(height * initial));
      let last = "";
      for (let resize = 0; resize < 4; resize++) {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        canvas.getContext("2d").drawImage(image, 0, 0, width, height);
        for (let quality = 0.85; quality >= 0.56; quality -= 0.06) {
          const data = canvas.toDataURL("image/jpeg", quality);
          last = data;
          if (jpegBytes(data) <= targetBytes || (resize === 3 && quality < 0.6)) return data;
        }
        width = Math.max(1, Math.round(width * 0.85));
        height = Math.max(1, Math.round(height * 0.85));
      }
      return last;
    }
    async function uploadPhoto() {
      if (!state.upload || state.uploadBusy) return;
      const upload = state.upload;
      const {cat, url, direct, mode, selected} = upload;
      if (!url || (direct && env.device.role !== "admin")) return;
      const form = env.$("sheet").querySelector(".cat-upload-sheet");
      if (!form) return;
      const unknownCats = mode === "multiple" && upload.unknownCats;
      const catIds = mode === "single" ? [cat.id] : selected;
      if (!catIds.length || (catIds.length < 2 && mode === "multiple" && !unknownCats)) {
        formBusy(form, false, "请选择至少两只猫，或选择一只并勾选「还有猫咪待确认」。");
        return;
      }
      const primary = env.seed.find(item => item.id === catIds[0]);
      if (!primary) return;
      state.uploadBusy = true;
      formBusy(form, true, direct ? "正在直接发布…" : "正在压缩并提交…");
      try {
        const location = choiceValue("cat-upload-location") || "东区";
        const marks = catIds.slice(1).map(cat_id => ({cat_id}));
        const reply = await env.service("catUpload", {
          token: env.device.token, cat_id: primary.id, cat_name: primary.name,
          caption: "拍摄区域：" + location, image: await compressedCatPhoto(url), raw: true,
          direct, marks, unknown_cats: unknownCats,
        });
        const published = reply?.status === "approved";
        const message = published ? "已直接发布。" : "已提交，等待公审。";
        recordActivity(primary, "照片投稿", message);
        state.mySubmissions = null;
        if (form.isConnected) {
          openCatSheet(published ? "已发布" : "已提交公审",
            published
              ? '<p>照片已直接发布到公开相册。</p><p class="cat-form-status">当前状态：已公开</p>'
              : '<p>照片通过公审后会出现在公开相册。</p><p class="cat-form-status">当前状态：待公审</p>',
            env.btn("查看我的投稿", "cat-mine", "cat-action"));
          env.notice(message);
        }
        if (state.open === cat.id) {
          state.uploadStatus = message;
          if (env.tabOf() === "cats") env.redraw();
        }
      } catch (error) {
        formBusy(form, false, error?.message || "上传失败，请重试。");
      } finally {
        state.uploadBusy = false;
      }
    }
    function choiceGroup(id, options, selected) {
      return `<div class="cat-choice-group" id="${env.esc(id)}" role="radiogroup">` +
        options.map(([value, label]) => `<button type="button" role="radio" aria-checked="${value === selected}"
          class="cat-choice${value === selected ? " active" : ""}" data-value="${env.esc(value)}">${env.esc(label)}</button>`).join("") +
        "</div>";
    }
    function choiceValue(id) {
      return document.querySelector(`#${id} .cat-choice.active`)?.dataset.value || "";
    }
    function adminStatusOptions(selected = "campus") {
      return [["campus", "在校"], ["adopted", "已领养"], ["missing", "失踪"],
        ["pending", "待确认"], ["deceased", "已离世"]];
    }
    function adminStatusChoices(selected = "campus") {
      return choiceGroup("cat-admin-status-value", adminStatusOptions(), selected);
    }
    function editNote(direct = false) {
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat || (direct && env.device.role !== "admin")) return;
      openCatSheet(direct ? "编辑介绍 · " + cat.name : "建议修改 · " + cat.name,
        `<label class="cat-field">介绍<textarea id="cat-note-input" maxlength="1200"
          placeholder="写下这只猫的外貌、性格或经历">${env.esc(env.description(cat))}</textarea></label>`,
        direct ? env.btn("保存并发布", "cat-admin-save-note", "cat-action")
          : env.btn("提交公审", "cat-save-note", "cat-action"));
    }
    async function saveAdminNote() {
      if (env.device.role !== "admin") return;
      const form = env.$("sheet").querySelector(".cat-sheet");
      const text = document.getElementById("cat-note-input")?.value.trim() || "";
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat || state.uploadBusy) return;
      state.uploadBusy = true;
      formBusy(form, true, "正在保存…");
      try {
        const reply = await env.service("catAdmin", {
          token: env.device.token, action: "update", cat_id: cat.id, note: text,
        });
        cat.description = reply?.note ?? text;
        state.serverNotes[cat.id] = cat.description;
        recordActivity(cat, "介绍修改", "管理员已直接发布。");
        if (form.isConnected) { env.closeSheet(); env.notice("介绍已更新"); }
        if (env.tabOf() === "cats" && state.mode === "detail" && state.open === cat.id) env.redraw();
      } catch (error) {
        formBusy(form, false, error?.message || "保存失败，请重试。");
      } finally {
        state.uploadBusy = false;
      }
    }
    function openAdminStatus() {
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat) return;
      openCatSheet("修改" + cat.name + "的状态",
        `<label class="cat-field">状态${adminStatusChoices(cat.status)}</label>`,
        env.btn("取消", "close", "cat-action ghost") + env.btn("保存状态", "cat-admin-save-status", "cat-action"));
    }
    async function saveAdminStatus() {
      const form = env.$("sheet").querySelector(".cat-sheet");
      const cat = env.seed.find((item) => item.id === state.open);
      const status = choiceValue("cat-admin-status-value");
      if (!cat || !status || state.uploadBusy) return;
      state.uploadBusy = true;
      formBusy(form, true, "正在保存…");
      try {
        await env.service("catAdmin", {
          token: env.device.token, action: "update", cat_id: cat.id, status,
        });
        cat.status = status;
        env.clearCatPageCache();
        recordActivity(cat, "状态修改", env.statusLabel[status] || status);
        if (form.isConnected) { env.closeSheet(); env.notice("状态已更新"); }
        if (env.tabOf() === "cats" && state.mode === "detail" && state.open === cat.id) env.redraw();
      } catch (error) {
        formBusy(form, false, error?.message || "保存失败，请重试。");
      } finally {
        state.uploadBusy = false;
      }
    }
    function openAdminNewCat() {
      openCatSheet("新增小猫",
        `<label class="cat-field">名字<input id="cat-admin-name" maxlength="60" autocomplete="off" placeholder="猫的名字"></label>
         <label class="cat-field">状态${adminStatusChoices("campus")}</label>
         <label class="cat-field">介绍（可选）<textarea id="cat-admin-note" maxlength="1200" placeholder="外貌、性格或经历"></textarea></label>`,
        env.btn("取消", "close", "cat-action ghost") + env.btn("创建", "cat-admin-create", "cat-action"));
    }
    async function createAdminCat() {
      const form = env.$("sheet").querySelector(".cat-sheet");
      const name = document.getElementById("cat-admin-name")?.value.trim() || "";
      const status = choiceValue("cat-admin-status-value") || "campus";
      const note = document.getElementById("cat-admin-note")?.value.trim() || "";
      if (!name) { formBusy(form, false, "请填写猫的名字。"); return; }
      if (state.uploadBusy) return;
      state.uploadBusy = true;
      formBusy(form, true, "正在创建…");
      try {
        const reply = await env.service("catAdmin", {
          token: env.device.token, action: "create", name, status, note,
        });
        if (!reply?.cat_id) throw new Error("创建失败");
        const cat = {id: reply.cat_id, name: reply.name, aliases: "", shortAlias: "",
          status: reply.status, statusText: "", photo: "", description: reply.note || ""};
        state.localCreated.set(cat.id, Date.now());
        env.seed.push(cat);
        env.clearCatPageCache();
        env.primeCatImages();
        env.closeSheet();
        state.open = cat.id;
        state.noteStatus = "";
        state.uploadStatus = "";
        env.leaveList("detail", "cat-admin-new");
        env.loadGallery(cat.id);
        env.loadDetailVote(cat.id);
        env.notice("小猫已新增");
      } catch (error) {
        formBusy(form, false, error?.message || "创建失败，请重试。");
      } finally {
        state.uploadBusy = false;
      }
    }
    async function saveNote() {
      const form = env.$("sheet").querySelector(".cat-sheet");
      const text = document.getElementById("cat-note-input")?.value.trim() || "";
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat || state.uploadBusy) return;
      if (!text) { formBusy(form, false, "请先填写介绍。"); return; }
      state.uploadBusy = true;
      formBusy(form, true, "正在提交…");
      try {
        const reply = await env.service("catNote", {
          token: env.device.token, cat_id: cat.id, cat_name: cat.name, text,
        });
        const message = reply?.status === "pending" ? "已提交，等待公审。" : "已提交。";
        recordActivity(cat, "介绍修改", message);
        if (form.isConnected) { env.closeSheet(); env.notice(message); }
        if (state.open === cat.id) {
          state.noteStatus = message;
          if (env.tabOf() === "cats") env.redraw();
        }
      } catch (error) {
        formBusy(form, false, error?.message || "提交失败，请重试。");
      } finally {
        state.uploadBusy = false;
      }
    }
    function openAppeal(photo) {
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat) return;
      const target = photo?.id || cat.id;
      openCatSheet("纠正" + cat.name + "的信息",
        `<input id="cat-appeal-target" type="hidden" value="${env.esc(target)}" data-type="${photo?.id ? "photo" : "cat"}">
        ${photo ? `<img class="cat-appeal-thumb" src="${env.esc(photo.url)}" alt="所选照片">` : ""}
        <label class="cat-field">问题类型
          ${choiceGroup("cat-appeal-reason", [["name", "名字或别名有误"], ["photo", "照片不是这只猫"],
            ["status", "状态有误"], ["duplicate", "重复档案"], ["copyright", "侵权或不想展示"], ["other", "其他"]],
            photo ? "photo" : "name")}
        </label>
        <label class="cat-field">正确名字（可选）
          <input id="cat-appeal-name" maxlength="60" autocomplete="off" placeholder="例如：${env.esc(cat.name)}">
        </label>
        <label class="cat-field">正确状态（可选）
          ${choiceGroup("cat-appeal-status", [["", "保持原状"], ["campus", "在校"], ["adopted", "已领养"],
            ["missing", "失踪"], ["pending", "待确认"], ["deceased", "已离世"]], "")}
        </label>
        <label class="cat-field">说明<textarea id="cat-appeal-detail" maxlength="800"
          placeholder="请描述需要纠正的地方">${photo && !photo.id ? "档案封面照片与这只猫不符。" : ""}</textarea></label>
        <p class="cat-muted">照片纠错通过后会自动移除该照片，并把封面换成下一张可用照片。</p>`,
        env.btn("提交纠错", "cat-submit-appeal", "cat-action"));
    }
    async function submitAppeal() {
      const form = env.$("sheet").querySelector(".cat-sheet");
      const target = document.getElementById("cat-appeal-target");
      const cat = env.seed.find((item) => item.id === state.open);
      if (!cat || !target || state.appealBusy) return;
      state.appealBusy = true;
      formBusy(form, true, "正在提交…");
      try {
        const reply = await env.service("catAppeal", {
          token: env.device.token, target_type: target.dataset.type, target_id: target.value, cat_id: cat.id,
          reason_type: choiceValue("cat-appeal-reason") || "other",
          detail: document.getElementById("cat-appeal-detail").value, contact: "",
          suggest_name: document.getElementById("cat-appeal-name")?.value || "",
          suggest_status: choiceValue("cat-appeal-status") || "",
        });
        recordActivity(cat, "信息纠错", "已提交公审，等待确认。", reply?.ticket);
        state.appealTicket = reply?.ticket || "";
        if (form.isConnected) {
          openCatSheet("纠错已提交公审",
            '<p>已进入公审队列，等待其他审核者确认。</p><p class="cat-form-status">纠错编号：' +
            env.esc(reply?.ticket || "-") + '</p>',
            env.btn("取消本次纠错", "cat-cancel-appeal", "cat-action ghost"));
          env.notice("纠错已提交公审");
        }
      } catch (error) {
        formBusy(form, false, error?.message || "提交失败，请重试。");
      } finally {
        state.appealBusy = false;
      }
    }
    function removeActivityTicket(ticket) {
      try {
        const entries = readActivity().filter((entry) => entry.ticket !== ticket);
        localStorage.setItem(activityKey, JSON.stringify(entries));
      } catch {}
    }
    async function cancelAppealTicket(ticket) {
      if (!ticket || state.appealBusy) return;
      state.appealBusy = true;
      try {
        await env.service("catAppealCancel", { token: env.device.token, ticket });
        removeActivityTicket(ticket);
        env.closeSheet();
        env.notice("已撤销这条纠错");
        if (env.tabOf() === "cats" && state.mode === "mine") env.redraw();
      } catch (error) {
        openCatSheet("取消失败", '<p>这条纠错可能已经被处理，或网络暂时不可用。</p>',
          env.btn("重试", "cat-confirm-activity-appeal-" + ticket, "cat-action ghost"));
      } finally {
        state.appealBusy = false;
      }
    }
    async function cancelAppeal() {
      if (!state.appealTicket || state.appealBusy) return;
      const ticket = state.appealTicket;
      state.appealBusy = true;
      try {
        await env.service("catAppealCancel", {token: env.device.token, ticket});
        state.appealTicket = "";
        env.closeSheet();
        env.notice("已取消本次纠错");
      } catch (error) {
        if (env.$("dialog").open) {
          openCatSheet("取消失败", '<p>这次纠错可能已被处理，或网络暂时不可用。</p>',
            env.btn("重试", "cat-cancel-appeal", "cat-action ghost"));
        }
      } finally {
        state.appealBusy = false;
      }
    }
    function openReviewAppealCancel() {
      const task = state.reviewTask;
      if (!task || task.kind !== "appeal" || !task.own) return;
      openCatSheet("撤销这条纠错",
        "<p>撤销后，这条纠错会从公审队列移除，其他审核者不会再看到。</p>",
        env.btn("保留", "close", "cat-action ghost") +
        env.btn("确认撤销", "cat-review-cancel-appeal-confirm", "cat-action"));
    }
    async function cancelReviewAppeal() {
      const task = state.reviewTask;
      if (!task || task.kind !== "appeal" || !task.own || state.appealBusy) return;
      state.appealBusy = true;
      try {
        await env.service("catAppealCancel", { token: env.device.token, ticket: task.appeal_id });
        removeActivityTicket(task.appeal_id);
        env.closeSheet();
        env.notice("已撤销这条纠错");
        if (state.reviewTask === task) env.openReview();
      } catch (error) {
        openCatSheet("取消失败", '<p>这条纠错可能已经被处理，或网络暂时不可用。</p>',
          env.btn("重试", "cat-review-cancel-appeal", "cat-action ghost"));
      } finally {
        state.appealBusy = false;
      }
    }
    function minePage() {
      const entries = readActivity();
      const items = state.mySubmissions;
      const submissionStatus = {
        pending: "待公审",
        approved: "已公开",
        rejected: "未通过",
        cancelled: "已撤销",
      };
      const submissions = state.mySubmissionsLoading && !items
        ? '<p class="cat-rank-loading">正在读取投稿状态…</p>'
        : state.mySubmissionsError
          ? '<p class="cat-rank-empty">' + env.esc(state.mySubmissionsError) + '</p>'
          : items?.length
            ? '<div class="cat-submission-list">' + items.map((item) => `<div class="cat-submission">
                ${item.thumb ? `<img class="cat-submission-thumb" src="${env.esc(item.thumb)}" alt="${env.esc(item.cat_name)} 投稿照片">` : '<span class="cat-submission-thumb cat-letter">' + env.icon("cats") + '</span>'}
                <div class="cat-submission-copy"><strong>${env.esc(item.cat_name)}</strong>
                  <span class="cat-submission-status ${env.esc(item.status)}">${env.esc(submissionStatus[item.status] || item.status)}</span>
                  <small>${env.esc(new Date(item.created_at).toLocaleString("zh-CN"))}</small>
                  ${item.caption ? `<p>${env.esc(item.caption)}</p>` : ""}
                  ${item.status === "pending" ? `<button type="button" class="cat-submission-cancel" data-act="cat-cancel-submission-${env.esc(item.photo_id)}">撤销投稿</button>` : ""}</div>
              </div>`).join("") + '</div>'
            : items ? '<p class="cat-rank-empty">还没有提交过照片。</p>' : "";
      return `<section class="cat-page cat-detail">${env.catHeading("我的投稿")}
        <div class="cat-panel">
          <div class="cat-panel-head"><h2>照片投稿</h2>${env.btn("设备码", "cat-device", "cat-textbtn")}</div>
          <p class="cat-mine-hint">照片提交后进入公审，管理员通过后才会出现在公开相册。</p>
          ${submissions}
        </div>
        <div class="cat-panel">
          <div class="cat-panel-head"><h2>本机提交记录</h2></div>
          ${entries.length ? entries.map((entry) => `<div class="cat-activity">
            <strong>${env.esc(entry.cat)} · ${env.esc(entry.kind)}</strong>
            <span>${env.esc(new Date(entry.time).toLocaleString("zh-CN"))}</span>
            <p>提交时 · ${env.esc(entry.message)} ${entry.ticket ? "编号 " + env.esc(entry.ticket) : ""}</p>
            ${entry.ticket && entry.kind === "信息纠错" ? `<button type="button" class="cat-activity-cancel" data-act="cat-cancel-activity-appeal-${env.esc(entry.ticket)}">撤销纠错</button>` : ""}</div>`).join("")
            : "<p>暂无提交记录</p>"}
        </div></section>`;
    }
    async function cancelSubmission(photoId) {
      if (!photoId || state.submissionCancelling) return;
      state.submissionCancelling = true;
      try {
        await env.service("catCancelSubmission", {token: env.device.token, photo_id: photoId});
        env.closeSheet();
        state.mySubmissions = null;
        await loadMySubmissions();
        env.notice("已撤销本次投稿");
      } catch (error) {
        env.notice("撤销失败，可能已经通过公审或已撤销");
      } finally {
        state.submissionCancelling = false;
      }
    }
    async function loadMySubmissions() {
      if (state.mySubmissionsLoading) return;
      state.mySubmissionsLoading = true;
      state.mySubmissionsError = "";
      if (state.mode === "mine") env.redraw();
      try {
        const reply = await env.service("catSubmissions", {token: env.device.token});
        state.mySubmissions = Array.isArray(reply?.photos) ? reply.photos : [];
      } catch {
        state.mySubmissionsError = "投稿状态读取失败，请稍后重试";
      } finally {
        state.mySubmissionsLoading = false;
        if (state.mode === "mine") env.redraw();
      }
    }
    function readActivity() {
      try {
        const entries = JSON.parse(localStorage.getItem(activityKey) || "[]");
        return Array.isArray(entries) ? entries : [];
      }
      catch { return []; }
    }
    function recordActivity(cat, kind, message, ticket = "") {
      try {
        const entries = [{ cat: cat.name, kind, message, ticket, time: Date.now() }, ...readActivity()];
        localStorage.setItem(activityKey, JSON.stringify(entries.slice(0, 50)));
      } catch {}
    }
    return {
      openSheet: openCatSheet, formBusy, markedPhoto, identityPicker: catIdentityPicker,
      updateIdentityPicker: updateCatIdentityPicker, updateUploadChoices, previewUpload,
      jpegBytes, compressedPhoto: compressedCatPhoto, uploadPhoto,
      choiceGroup, choiceValue, adminStatusOptions, adminStatusChoices,
      editNote, saveAdminNote, openAdminStatus, saveAdminStatus, openAdminNewCat,
      createAdminCat, saveNote, openAppeal, submitAppeal, removeActivityTicket,
      cancelAppealTicket, cancelAppeal, openReviewAppealCancel, cancelReviewAppeal,
      minePage, cancelSubmission, loadMySubmissions, readActivity, recordActivity,
    };
  }

  return {create};
})();
