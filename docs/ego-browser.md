# ego 浏览器模式

本分支在保留原 GeekGeekRun worker 流程的前提下，新增了 ego lite 浏览器驱动。
**默认使用 ego lite**；如果本机没有找到 ego 可执行文件，会自动回退到 Puppeteer。
设置 `GGR_BROWSER=puppeteer` 可强制使用原来的 Puppeteer 模式。

## 前置条件

1. 安装 ego lite（Citro Labs 发行版，或你的发行版提供的 ego lite）。
2. 在 ego lite 中登录 BOSS 直聘。ego 模式直接复用 ego 的登录态。
3. Node.js 20 和 pnpm。

## 启用与切换

默认无需额外环境变量，直接启动即可：

```bash
pnpm install
pnpm --filter geekgeekrun-ui build
```

如果需要使用每日计划任务脚本，再执行一次打包：

```bash
pnpm --filter geekgeekrun-ui build:unpack
```

打包产物在 `packages/ui/dist/` 下；Windows 每日脚本使用 `dist/win-unpacked/geekgeekrun.exe`。

显式选择模式：

```bash
# 强制 ego
export GGR_BROWSER=ego

# 强制 Puppeteer
export GGR_BROWSER=puppeteer

# Windows PowerShell
$env:GGR_BROWSER = "ego"
```

如果 `GGR_BROWSER=ego` 但本机没有 ego，程序会直接报错，而不是悄悄回退；
只有未设置 `GGR_BROWSER` 的默认模式才会在 ego 缺失时回退到 Puppeteer。

## ego 可执行文件位置

程序会依次查找：

1. `GGR_EGO_EXE`
2. `EGO_BROWSER_BIN` / `EGO_BROWSER_PATH` / `GGR_EGO_BROWSER`
3. 各平台常见安装目录
4. `PATH` 中的 `ego-browser` / `ego`

macOS 安装后，`ego-browser` 通常在 `~/.local/bin`；如果该目录不在 PATH，
用 `EGO_BROWSER_BIN` 指向它即可。

如果自动查找失败，显式指定：

```bash
export EGO_BROWSER_BIN="/path/to/ego-browser"
# 或
export GGR_EGO_EXE="/path/to/ego-browser"
```

Windows 默认安装目录示例：

```text
C:\Program Files\Citro Labs\ego lite\Application\Current\ego-browser.exe
```

## Cookie 与登录

ego 模式不依赖 `~/.geekgeekrun/storage/boss-cookies.json`：

- 登录态来自 ego lite 自己的 profile。
- 新用户只需先在 ego lite 中登录 BOSS，然后启动程序。
- Cookie 助手中的“点击此处”会打开 ego lite，而不是启动 Puppeteer 浏览器。
- ego 不允许外部读取 Cookie，因此 ego 模式下不会自动回填 Cookie 输入框。
  Puppeteer 模式仍保留原有 Cookie 获取流程。

## 并发

每个 ego 桥接进程默认使用独立的 task space：

```text
geekgeekrun-ego-<pid>
```

如需固定名称，可设置：

```bash
export GGR_EGO_TASK_SPACE=my-geekgeekrun
```

## 已知限制

- ego 模式依赖 ego lite 已安装并可用。
- 部分 BOSS 请求通过页面内注入的 fetch/XHR 记录器捕获；页面首次加载前的请求
  不在记录范围内，启动阶段的登录检查已改为直接请求。
- 每日运行/日报脚本是 Windows 辅助脚本，不是 ego 模式的必需组件；它们使用打包后的 Electron Node，不依赖系统 PATH 里的 node。
