import crypto from "node:crypto";
import { expect, test } from "@playwright/test";

const runOffset = 30 + crypto.randomInt(20_000);

function futureDate(days) {
  const date = new Date();
  date.setDate(date.getDate() + days);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

test("用户可以查询会议室并完成预约", async ({ page }) => {
  const date = futureDate(runOffset);
  const uniqueTitle = `端到端评审 ${Date.now()}`;

  await page.goto("/");
  await expect(page.getByRole("heading", { name: /找一间刚刚好的/ })).toBeVisible();
  await expect(page.getByTestId("api-status")).toContainText("服务连接正常");

  await page.getByTestId("date-input").fill(date);
  await page.getByTestId("start-time").fill("10:00");
  await page.getByTestId("end-time").fill("11:00");
  await page.getByTestId("refresh-rooms").click();

  const room = page.getByTestId("room-card").filter({ hasText: "海棠厅" });
  await expect(room).toContainText("可预约");
  await room.getByRole("button", { name: "选择这间" }).click();

  await page.getByTestId("meeting-title").fill(uniqueTitle);
  await page.getByTestId("organizer").fill("自动测试");
  await page.getByTestId("submit-booking").click();

  await expect(page.getByTestId("toast")).toContainText("预约成功");
  await expect(page.getByTestId("reservation-list")).toContainText(uniqueTitle);
  await expect(room).toContainText("时段冲突");
});

test("API 拒绝同一会议室的重叠预约", async ({ request }) => {
  const date = futureDate(runOffset + 1);
  const first = {
    roomId: "xinghe",
    date,
    startTime: "14:00",
    endTime: "15:00",
    organizer: "接口测试",
    title: "季度复盘"
  };

  const created = await request.post("/api/reservations", { data: first });
  expect(created.status()).toBe(201);

  const conflict = await request.post("/api/reservations", {
    data: {
      ...first,
      startTime: "14:30",
      endTime: "15:30",
      title: "冲突会议"
    }
  });

  expect(conflict.status()).toBe(409);
  await expect(conflict.json()).resolves.toMatchObject({
    error: expect.stringContaining("已被预约")
  });
});

test("用户可以取消预约并释放会议室时段", async ({ page, request }) => {
  const date = futureDate(runOffset + 2);
  const title = `待取消会议 ${Date.now()}`;
  const rebookTitle = `重新预约 ${Date.now()}`;

  await page.goto("/");
  await expect(page.getByTestId("api-status")).toContainText("服务连接正常");

  await page.getByTestId("date-input").fill(date);
  await page.getByTestId("start-time").fill("10:00");
  await page.getByTestId("end-time").fill("11:00");
  await page.getByTestId("refresh-rooms").click();

  const room = page.getByTestId("room-card").filter({ hasText: "海棠厅" });
  await expect(room).toContainText("可预约");
  await room.getByRole("button", { name: "选择这间" }).click();

  await page.getByTestId("meeting-title").fill(title);
  await page.getByTestId("organizer").fill("自动测试");
  await page.getByTestId("submit-booking").click();

  await expect(page.getByTestId("toast")).toContainText("预约成功");
  const list = page.getByTestId("reservation-list");
  await expect(list).toContainText(title);
  await expect(room).toContainText("时段冲突");

  const row = page.getByTestId("reservation-row").filter({ hasText: title });
  await expect(row).toBeVisible();
  const reservationId = await row.getAttribute("data-reservation-id");
  expect(reservationId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);

  let dialogMessage = "";
  page.once("dialog", async (dialog) => {
    dialogMessage = dialog.message();
    await dialog.accept();
  });
  await row.getByTestId("cancel-reservation").click();

  await expect(page.getByTestId("toast")).toContainText("预约已取消");
  expect(dialogMessage).toContain(`会议主题：${title}`);
  expect(dialogMessage).toContain("会议室：海棠厅");
  expect(dialogMessage).toContain("时段：10:00–11:00");

  await expect(list).not.toContainText(title);
  await expect(page.getByTestId("reservation-row").filter({ hasText: title })).toHaveCount(0);
  await expect(page.getByTestId("room-card").filter({ hasText: "海棠厅" })).toContainText("可预约");

  const roomsAfterCancel = await request.get(
    `/api/rooms?date=${date}&startTime=10:00&endTime=11:00`
  );
  expect(roomsAfterCancel.status()).toBe(200);
  const roomsBody = await roomsAfterCancel.json();
  expect(roomsBody.rooms.find((item) => item.id === "haitang")).toMatchObject({ available: true });

  const rebooked = await request.post("/api/reservations", {
    data: {
      roomId: "haitang",
      date,
      startTime: "10:00",
      endTime: "11:00",
      organizer: "自动测试",
      title: rebookTitle
    }
  });
  expect(rebooked.status()).toBe(201);

  const repeatedDelete = await request.delete(`/api/reservations/${reservationId}`);
  expect(repeatedDelete.status()).toBe(404);
  await expect(repeatedDelete.json()).resolves.toMatchObject({
    error: "预约不存在或已取消"
  });
});

test("取消确认框选择取消时不发起删除请求", async ({ page, request }) => {
  const date = futureDate(runOffset + 3);
  const title = `保留会议 ${Date.now()}`;

  const created = await request.post("/api/reservations", {
    data: {
      roomId: "yunshan",
      date,
      startTime: "15:00",
      endTime: "16:00",
      organizer: "接口测试",
      title
    }
  });
  expect(created.status()).toBe(201);

  await page.goto("/");
  await page.getByTestId("date-input").fill(date);
  await page.getByTestId("start-time").fill("15:00");
  await page.getByTestId("end-time").fill("16:00");
  await page.getByTestId("refresh-rooms").click();

  const list = page.getByTestId("reservation-list");
  const row = page.getByTestId("reservation-row").filter({ hasText: title });
  await expect(row).toBeVisible();

  const deleteRequests = [];
  page.on("request", (item) => {
    if (item.method() === "DELETE") deleteRequests.push(item.url());
  });

  let dialogMessage = "";
  page.once("dialog", async (dialog) => {
    dialogMessage = dialog.message();
    await dialog.dismiss();
  });
  await row.getByTestId("cancel-reservation").click();

  await page.getByTestId("refresh-rooms").click();
  await expect(list).toContainText(title);
  await expect(row.getByTestId("cancel-reservation")).toBeEnabled();
  expect(dialogMessage).toContain(`会议主题：${title}`);
  expect(deleteRequests).toEqual([]);
  await expect(page.getByTestId("toast")).not.toContainText("预约已取消");
});

test("取消一条预约不影响同一天的其他预约", async ({ page, request }) => {
  const date = futureDate(runOffset + 4);
  const cancelTitle = `待取消会议 ${Date.now()}`;
  const keepTitle = `保留会议 ${Date.now()}`;

  const cancelled = await request.post("/api/reservations", {
    data: {
      roomId: "haitang",
      date,
      startTime: "14:00",
      endTime: "15:00",
      organizer: "接口测试",
      title: cancelTitle
    }
  });
  expect(cancelled.status()).toBe(201);

  const kept = await request.post("/api/reservations", {
    data: {
      roomId: "xinghe",
      date,
      startTime: "14:00",
      endTime: "15:00",
      organizer: "接口测试",
      title: keepTitle
    }
  });
  expect(kept.status()).toBe(201);

  await page.goto("/");
  await page.getByTestId("date-input").fill(date);
  await page.getByTestId("start-time").fill("14:00");
  await page.getByTestId("end-time").fill("15:00");
  await page.getByTestId("refresh-rooms").click();

  const list = page.getByTestId("reservation-list");
  await expect(list).toContainText(cancelTitle);
  await expect(list).toContainText(keepTitle);

  const row = page.getByTestId("reservation-row").filter({ hasText: cancelTitle });
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByTestId("cancel-reservation").click();

  await expect(page.getByTestId("toast")).toContainText("预约已取消");
  await expect(list).not.toContainText(cancelTitle);
  await expect(list).toContainText(keepTitle);
  await expect(page.getByTestId("reservation-row").filter({ hasText: keepTitle })).toBeVisible();

  const reservations = await request.get(`/api/reservations?date=${date}`);
  expect(reservations.status()).toBe(200);
  const reservationsBody = await reservations.json();
  expect(reservationsBody.reservations).toHaveLength(1);
  expect(reservationsBody.reservations[0]).toMatchObject({
    title: keepTitle,
    roomId: "xinghe",
    organizer: "接口测试"
  });

  const rooms = await request.get(`/api/rooms?date=${date}&startTime=14:00&endTime=15:00`);
  expect(rooms.status()).toBe(200);
  const roomsBody = await rooms.json();
  expect(roomsBody.rooms.find((item) => item.id === "xinghe")).toMatchObject({ available: false });
  expect(roomsBody.rooms.find((item) => item.id === "haitang")).toMatchObject({ available: true });
});

test("取消接口的 400 与 404 错误契约", async ({ request }) => {
  for (const invalidId of ["not-a-uuid", "abc", "123"]) {
    const invalid = await request.delete(`/api/reservations/${invalidId}`);
    expect(invalid.status()).toBe(400);
    await expect(invalid.json()).resolves.toMatchObject({ error: "预约 ID 格式不合法" });
  }

  const missing = await request.delete(
    "/api/reservations/00000000-0000-4000-8000-000000000000"
  );
  expect(missing.status()).toBe(404);
  await expect(missing.json()).resolves.toMatchObject({ error: "预约不存在或已取消" });
});
