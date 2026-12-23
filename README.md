# 墨骨写作台 (Mogu Novel Studio) v4.0

> **开源 · 跨电脑账号云同步 · 中文商业网文去 AI 化写作工作台**  
> 专为长篇网文（番茄 / 起点 / 纵横竖屏阅读节奏）打造：内置分层总纲/卷纲/7 格节点章纲、设定库 Codex 自动关键词注入、状态账本与伏笔矩阵、实时双轨去 AI 味审计引擎，以及 **一键全流程去 AI 精写（稳守 2,400+ 有效字 + 严禁超纲锁）**。

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/suixin9525-web/mogu-novel-studio)

---

## ✨ 核心特性

1. **任何电脑打开网址登录同一账号，无缝接着写**
   - 内置多用户账号注册 / 登录系统（`scrypt` 密码哈希 + `HMAC-SHA256` 30 天免登录会话）。
   - 每位作者拥有完全独立隔离的云端书库、历史版本快照与设定库。
   - **API 配置与自定义模型随账号 AES-256-GCM 加密同步**：家里配好一次模型和 Key，去公司电脑打开网址登录账号即可直接开写，无需重复配置。
2. **⚡ 一键全流程去 AI 精写（稳守 2,400+ 有效字）**
   - 一键串联：**按细纲生成饱满初稿 → 实时墨骨审计 → 定向除味与戏份补实**。
   - 内置 **细纲边界锁（自动读取下一章防抢跑）** + **纯正文围栏提取器** + **防算术数数死循环 & 上一版好稿防丢保护**。
3. **全模型 / 第三方中转站深度兼容**
   - 原生支持 **OpenAI 兼容接口（DeepSeek / 千问 Qwen / Kimi / 各类中转站）**、**Google Gemini 原生 REST**、**Anthropic Claude 原生 API** 与 **本地 Ollama**。
   - 支持从接口一键拉取可用模型列表、手动保存常用自定义模型、400 参数不支持自动降级重试（完美兼容 `kimi-k3` / `gpt-5` / `o3` 等锁温模型）。
4. **智能导入与多格式导出**
   - 支持 `.md` / `.txt` 大纲与百章细纲文件一键智能解析建章（自动兼容 UTF-8 与 Windows GBK/GB18030 编码，绝不覆盖已写正文）。
   - 支持番茄/起点标准缩进单章 TXT、全书合集 TXT、Markdown 及含全部历史快照的完整 JSON 备份包。
5. **零外部依赖（Zero NPM Dependencies）**
   - 后端仅需单个 `server.mjs`（基于 Node.js 18+ 原生内置模块），无需 `npm install` 任何第三方包，秒级启动，永不因依赖过期报错。

---

## 🌐 部署到公网（公司 & 家里任何电脑输入网址即可登录）

### 方式一：Render 免费一键部署 + GitHub 私有库永久防丢稿（推荐 · 0 成本）

点击上方 **Deploy to Render** 按钮（或在 [Render.com](https://render.com) 选择 `New -> Blueprint` 连接本仓库）：

> **💡 为什么推荐配私有库防丢稿？**  
> 免费云容器休眠重启后会清空容器临时磁盘。只要配好下面 2 个环境变量，墨骨会自动把你的账号和加密配置、小说书稿实时同步到你自己的 **GitHub 私有仓库**，重启自动秒级恢复，**永久免费且 100% 绝不丢稿**：

1. 在你的 GitHub 新建一个 **Private（私有）** 空仓库，例如：`你的用户名/mogu-novel-vault`（勾选 Add a README 初始化）。
2. 在 GitHub `Settings -> Developer settings -> Personal access tokens -> Fine-grained tokens` 生成一个仅授权读写该私有仓库 `Contents (Read and write)` 的 Token。
3. 在 Render 环境变量中填入：
   - `GITHUB_STORAGE_REPO` = `你的用户名/mogu-novel-vault`
   - `GITHUB_STORAGE_TOKEN` = `刚才生成的 github_pat_xxx`
4. 部署完成后，Render 会给你一个永久公网网址（如 `https://mogu-novel-studio-xxxx.onrender.com`），公司和家里任何电脑打开该网址登录同一账号即可同步写作！

### 方式二：自有云服务器（阿里云 / 腾讯云 / VPS / Docker）

```bash
git clone https://github.com/suixin9525-web/mogu-novel-studio.git
cd mogu-novel-studio

# 直接用 Node.js (v18+) 启动
PORT=3888 node server.mjs

# 或使用 Docker 挂载持久化目录启动
docker build -t mogu-novel-studio .
docker run -d --name mogu-studio -p 3888:7860 -v $(pwd)/data:/app/data --restart unless-stopped mogu-novel-studio
```

### 方式三：本地 Windows 双击运行

确保已安装 [Node.js 18+](https://nodejs.org/)，直接双击 `start_studio.bat`（或运行 `node server.mjs`），浏览器会自动打开 `http://localhost:3888/`。

---

## ⚙️ 环境变量说明

| 变量名 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `3888` (Docker `7860`) | HTTP 服务监听端口 |
| `DATA_DIR` | `./data` | 用户账号与作品数据存储目录 |
| `AUTH_SECRET` | 自动生成并持久化 | 会话签名与云端 API 配置 AES-256 加密主密钥（云部署建议固定配置） |
| `AUTH_DISABLED` | 空（默认开启登录） | 设为 `1` 可关闭多用户登录，退回纯本机单用户免登录模式 |
| `GITHUB_STORAGE_REPO` | 空（可选） | 免费云托管持久化用私有仓库名（格式：`owner/private-repo`） |
| `GITHUB_STORAGE_TOKEN` | 空（可选） | 拥有上述私有仓库 Contents 读写权限的 GitHub Token |

---

## 📄 开源协议

本项目基于 [MIT License](./LICENSE) 开源。
