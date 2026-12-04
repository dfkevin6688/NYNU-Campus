// Reads the dormitory power balance from the official Suixing Campus pages.
// Runs only in a page served from https://dk.nynu.edu.cn so the session cookies
// and the mandatory WeChat user agent are already in place.
// The caller injects this expression with one JSON argument and reads the result
// from window.__nynuPower.
(async (p) => {
  const ORIGIN = "https://dk.nynu.edu.cn";
  const SCHOOL = 4;
  const fail = (code, error) => ({code, error});
  if (location.origin !== ORIGIN) return fail("wrong_origin", "没有进入电费页面");
  if (!p || typeof p.mode !== "string") return fail("upstream", "查询参数无效");

  async function post(path, body) {
    let res;
    try {
      res = await fetch(ORIGIN + path, {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        // 未登录时服务端会 302 到统一认证或微信授权；manual 下表现为 opaqueredirect，
        // 这样不必跟随到别的源就能判断会话是否还在。
        redirect: "manual",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
          "X-Requested-With": "XMLHttpRequest",
        },
        body: new URLSearchParams(body || {}),
      });
    } catch (error) {
      throw {code: "upstream", error: "无法连接电费服务"};
    }
    if (res.type === "opaqueredirect" || res.status === 0)
      throw {code: "login_required", error: "需要先登录学校账号"};
    if (!res.ok) throw {code: "upstream", error: "电费服务暂不可用"};
    let data;
    try {
      data = await res.json();
    } catch (error) {
      throw {code: "upstream", error: "电费服务返回了无法识别的内容"};
    }
    if (!data || data.code !== 1) throw {code: "upstream", error: "电费接口返回异常"};
    return Array.isArray(data.data) ? data.data : [];
  }

  // value 的格式是 "id,数值"，数值部分可能带两位小数。
  const pair = (row) => String(row && row.value).split(",");

  try {
    if (p.mode === "areas") {
      const areas = (await post("/member/power/selectArea")).map((row) => ({
        id: String(row.areaID),
        name: String(row.areaName),
      }));
      const buildings = [];
      for (const area of areas) {
        const rows = await post("/member/power/buildings", {schoolId: SCHOOL, areaId: area.id});
        for (const row of rows) {
          const parts = pair(row);
          buildings.push({
            areaId: area.id,
            buildId: String(parts[0]),
            compCode: String(parts[1] || ""),
            title: String(row.title),
          });
        }
      }
      if (!areas.length) return fail("upstream", "电费服务没有返回校区");
      return {areas, buildings};
    }

    if (!p.areaId || !p.buildId) return fail("upstream", "还没有选择宿舍");
    const rooms = await post("/member/power/rooms", {
      schoolId: SCHOOL,
      areaId: p.areaId,
      buildId: p.buildId,
      compCode: p.compCode || "",
    });

    if (p.mode === "rooms") {
      return {
        rooms: rooms.map((row) => {
          const parts = pair(row);
          return {roomId: String(parts[0]), title: String(row.title), power: String(parts[1])};
        }),
      };
    }

    if (p.mode === "read") {
      const hit = rooms.find((row) => pair(row)[0] === String(p.roomId));
      if (!hit) return fail("room_missing", "房间号不在该楼栋列表中，可能已调整");
      const parts = pair(hit);
      return {power: String(parts[1]), roomName: String(hit.title), at: Date.now()};
    }

    return fail("upstream", "未知的查询模式");
  } catch (error) {
    if (error && typeof error.code === "string")
      return fail(error.code, error.error || "读取电费失败");
    return fail("upstream", "读取电费失败");
  }
})
