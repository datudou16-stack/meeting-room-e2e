# Meeting Room E2E

会议室预约演示项目的部署与端到端测试仓库。它把相邻目录中的 Web 和 API 仓库组合为一个可运行应用。

## 一键部署

确保三个仓库目录互为同级目录：

```text
meeting-room-web/
meeting-room-api/
meeting-room-e2e/
```

然后执行：

```bash
docker compose up --build
```

浏览器访问：<http://localhost:8080>

停止服务：

```bash
docker compose down
```

## 端到端验证

```bash
npm install
npm run stack:up
npm run test:e2e
npm run stack:down
```

测试覆盖会议室查询、预约成功、时间冲突拦截，以及预约取消链路（确认界面、取消后列表移除与时段恢复可预约、同一会议室同一时段重新预约、重复取消返回 404、取消不影响同一天的其他预约）。
