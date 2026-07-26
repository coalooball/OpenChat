# OpenChat

一个基于 React、Vite 和 Express 的 ChatGPT 风格对话页面，服务端通过 OpenAI
Codex Responses API 兼容接口提供流式回复。

## 环境要求

- Node.js 22 或更高版本
- npm 10 或更高版本
- 可用的 OpenAI 兼容 Responses API Key

## 安装依赖

```bash
npm install
```

在中国大陆网络环境中，可以先切换到 npmmirror：

```bash
npm config set registry https://registry.npmmirror.com
npm install
```

## 配置环境变量

复制示例配置：

```bash
cp .env.example .env
```

编辑 `.env`：

```dotenv
OPENAI_API_KEY=your_api_key_here
OPENAI_BASE_URL=https://code.nextcloud.games
PORT=3001
```

- `OPENAI_API_KEY`：必填，用于请求模型服务。
- `OPENAI_BASE_URL`：Codex Responses API 兼容服务地址。服务端会按照
  `server/responses-client.js` 中的内置模板构建请求，并请求 `/responses` 接口。
- `PORT`：Express 服务端口，默认值为 `3001`。

如果导入 ChatGPT 分享链接需要代理，可以另外设置 `HTTPS_PROXY` 或
`HTTP_PROXY`。

## 开发环境启动

```bash
npm run dev
```

该命令会同时启动：

- 前端开发服务器：<http://localhost:5173>
- 后端 API 服务：<http://localhost:3001>

Vite 会将 `/api` 请求代理到 `http://localhost:3001`。可以通过以下地址检查后端配置：

```text
http://localhost:3001/api/health
```

也可以在两个终端中分别启动前后端：

```bash
npm run dev:server
```

```bash
npm run dev:client
```

## 生产环境编译与启动

先编译前端资源：

```bash
npm run build
```

编译产物会生成在 `dist/` 目录。然后启动生产服务：

```bash
npm start
```

生产模式下 Express 会同时提供 API 和 `dist/` 中的前端页面。默认访问地址：

```text
http://localhost:3001
```

## 检查项目

```bash
npm run format:check
npm run check
```

`npm run check` 会执行生产构建和 Node.js 测试。

## 常见问题

### 提示未配置 API Key

确认项目根目录存在 `.env`，并且其中的 `OPENAI_API_KEY` 已替换为真实值。修改后需要重启后端服务。

### 启动时报 `EMFILE: too many open files`

关闭不再使用的 Node.js、Vite 或其他文件监听进程后重新启动。也可以使用
`npm run dev:server` 和 `npm run dev:client` 分别启动，以便确定是哪个进程触发了文件监听上限。
