# 尸潮之夜 · Night of the Horde

一款在浏览器里直接玩的第一人称 3D 波次生存射击游戏。场景是月夜下的废弃加油站：孤身一人，撑过一波强过一波的尸潮。

- 三把武器：手枪（备弹无限）、霰弹枪、突击步枪，后两把要捡到清场后空投的武器箱才能解锁；外加手雷
- 六种感染者：行尸、疾行者（冲刺）、喷吐者（远程吐酸）、爆裂者（近身或被击杀时爆炸）、屠夫（高大耐打），以及隔几波登场一次的尸王
- 爆头加成、连杀倍率、清场奖励；清完一波会空投补给箱
- 掉落物：弹药、医疗包、手雷，以及限时的双倍伤害和无限弹药；场上还有可引爆的油桶
- 键盘鼠标和触屏都能玩；画面、音效和配乐全部在运行时生成，不带任何素材文件

## 怎么玩

直接用浏览器打开 `index.html` 即可（它只加载同目录下的 `dist/game.js`，仓库里已带打好的包）。也可以起一个本地静态服务：

```bash
npm install
npm run build      # 重新生成 dist/game.js
npm run serve      # http://127.0.0.1:8080/
```

| 操作 | 键鼠 | 触屏 |
| --- | --- | --- |
| 移动 | W A S D / 方向键 | 左半屏拖出摇杆 |
| 视角 | 鼠标 | 右半屏滑动 |
| 开火 | 鼠标左键 | 开火键（按住时也能拖动视角）；有效射程内准星对准感染者时自动开火（可在设置里关掉） |
| 瞄准 | 鼠标右键 | — |
| 换弹 | R | 换弹键 |
| 手雷 | G / 鼠标中键 | 手雷键 |
| 跳跃 | 空格 | 跳跃键 |
| 冲刺 | Shift | 摇杆推到底 |
| 武器 | 1 2 3 直选；Q、滚轮在已解锁的武器间轮换 | 武器键（换到下一把已解锁的武器） |
| 暂停 | Esc / P | 右上角暂停键 |

- 标题画面按 Enter 或点“开始战斗”开局。弹匣打空后继续开火会自动换弹。
- 开局时游戏会锁定鼠标。按 Esc 解除锁定并暂停；暂停菜单里点“继续”或按 P 回到战斗。
- 拿不到鼠标锁定时（例如嵌在不允许锁定鼠标的沙箱 iframe 里）自动改用自由光标视角：在画面上移动鼠标转动视角，光标停在画面边缘会持续转动，画面上会有一条提示，菜单里的“操作”说明也会注明。这种方式下 Esc 和 P 都能暂停和继续。
- 触屏自动开火只在当前武器的有效射程内触发；远处连射把散布打得太开时会停一停，等散布收拢再接着打。
- 触屏瞄准有两项辅助：准星落在感染者身上时，慢速拖动会放慢一些，便于微调；准星左右已经对准、只是高低差一点时，俯仰会被轻轻带向感染者的躯干（手指自己在调高低时不介入）。左右方向始终只听手指的。“触屏自动开火”开关不影响这两项辅助。
- 触屏界面同样接受鼠标：按住左键相当于一根手指，可以点屏幕按键、拖出摇杆、拖动视角。
- 竖屏也能玩：视野会自动加宽，HUD 会重新排布；窗口很小的横屏同样会调整 HUD 的布局。
- 设置（标题画面和暂停菜单里）：灵敏度、音量、静音、画质（自动 / 低 / 中 / 高）、反转 Y 轴；触屏设备上还有“触屏自动开火”开关。
- 设置和最高纪录存在浏览器的本地存储里；打到结算的一局和中途从暂停菜单退出的一局都计入最高纪录。存储不可用时（例如沙箱 iframe）游戏照常运行，只是不保存。
- 浏览器中途丢掉 WebGL 上下文（画面中断）时，游戏自动暂停并在画面上方给出提示，画面恢复之后才能继续。

## 开发

需要 Node.js 18 或更新的版本。

```bash
npm run build                 # 打包 src/ → dist/game.js（压缩）
npm run watch                 # 边改边打包（未压缩，带 source map）
npm run serve                 # 静态服务，默认 http://127.0.0.1:8080/
npm test                      # 纯逻辑单元测试（寻路、波次、数学、计分）
npm run smoke                 # 无头浏览器整局冒烟测试
npm run shot -- --game --out a.png   # 截图
```

冒烟测试和截图工具需要 Node 能解析到的 [Playwright](https://playwright.dev/)（装在本目录，或全局安装并让 `NODE_PATH` 指向它）及其 Chromium；它不在 `package.json` 的依赖里。没有显卡时用软件 WebGL，帧率很低属正常。两个工具都不依赖外网：页面那份可选的网络字体加载失败或迟迟不到都不算错误，只是截图里换成系统字体。

### 工具

- `node tools/build.mjs [--dev | --watch] [--out <目录>]`：`--dev` 打一次未压缩、带 source map 的包；`--out` 把 `index.html` 和 `dist/game.js` 输出到另一个目录，不动本目录的 `dist/`。
- `node tools/serve.mjs [端口] [根目录]`：只监听 127.0.0.1，只提供根目录之内的文件。
- `node tools/smoke.mjs [--waves 3] [--timeout 420] [--scale 10] [--shots <目录>] [--no-fallback] [--no-mobile]`：依次跑三个环节（各开一次浏览器），任何一项检查失败、页面报错或控制台报错都以退出码 1 结束，全部通过时最后一行是 `all checks passed`。
  - 桌面：标题 → 开局（模拟的鼠标锁定）→ 机器人快进打完 `--waves` 波 → Esc 暂停、设置、继续 → 死亡 → 结算 → 再来一局 → 返回标题
  - 自由光标视角（鼠标锁定被拒绝）：鼠标转动视角、停在边缘持续转动、点击开火、P 和 Esc 暂停与继续；`--no-fallback` 跳过
  - 触屏：屏幕按键的显示与隐藏、滑动视角、开火键、暂停键、一小段战斗；`--no-mobile` 跳过
  - `--timeout` 是留给机器人打波次的秒数，`--scale` 是快进倍数，`--shots` 顺带保存各阶段截图。
- `node tools/shot.mjs (--game | --entry <文件.js>) --out <文件.png> [--size 宽x高] [--mobile] [--pointer-lock emulate|deny] [--hint] [--query "?a=b"] [--wait 毫秒] [--eval "<js>"]... [--logs]`：打开游戏（或把一个独立的测试模块打包后打开），依次执行各个 `--eval`，然后截图。`--mobile` 是横屏触屏手机（不给 `--size` 时为 844x390）。页面有报错、某个 `--eval` 抛出异常，或者页面卡死不再应答（最多等一分钟左右就放弃）时，以退出码 1 结束。
- 想测试另一份构建，用环境变量 `ZG_ROOT=<目录>` 让冒烟测试和截图工具打开那个目录（例如 `--out` 输出的目录）。

无头 Chromium 真的拿到鼠标锁定后，页面会被合并的鼠标移动事件淹没：帧率大跌，渲染进程内存不断上涨。所以工具默认不让页面真的锁定鼠标，由 `tools/lib/browser.mjs` 的 `openGame({ pointerLock })` / `openPage(url, { pointerLock })` 决定怎样应答页面的锁定请求：

| 取值 | 行为 |
| --- | --- |
| `'emulate'`（默认） | 在脚本里假装锁定成功，Esc 解除；游戏走正常的鼠标锁定流程 |
| `'deny'` | 一律拒绝，和沙箱 iframe 里一样；游戏改用自由光标视角。`shot.mjs` 在这种方式下默认不把游戏的提示框拍进去，加 `--hint` 保留 |
| `'real'` | 不做替换，页面拿到真正的锁定；只适合持续几秒的检查，`shot.mjs` 不提供 |

自己写检查脚本时，`openGame()` 返回的 `errors` 里是全部控制台报错、页面异常和失败的请求（报错后面带着出处的地址）；`realErrors(errors)` 去掉其中不算页面缺陷的（软件 WebGL 的噪声、网络字体加载失败），`screenshot(page, 文件)` 截图前最多等字体几秒。`page.evaluate()` 自己没有时限，页面卡在死循环里就永远等不到结果：`watchPage(page)` 返回的 `hung` 会在页面一分钟没有应答时拒绝，把它和要做的事一起交给 `Promise.race`，做完后调用 `stop()`。

### 调试钩子

页面上的 `window.__game`：

- `ctx`：共享上下文，所有系统都挂在上面（`ctx.player`、`ctx.input`、`ctx.zombies`、`ctx.weapons`、`ctx.events` 等）
- `start()`、`pause()`、`resume()`、`gameOver()`：直接切换游戏状态
- `snapshot()`：当前状态的精简快照（模式、波次、生命、得分、击杀等）
- `debug.god`（无敌）、`debug.bot`（自动游玩）、`debug.timeScale`（大于 1 快进，小于 1 慢动作）、`debug.noSpawn`（不刷感染者）、`debug.renderEvery`（每 N 帧才画一次，快进时省掉渲染）

### 发布

运行时只需要 `index.html` 和 `dist/game.js` 两个文件，保持相对位置放到任意静态托管即可；`node tools/build.mjs --out <目录>` 会输出只含这两个文件的目录。打出来的包是单个普通脚本（不是 ES 模块），从 `file://`、静态站点和沙箱 iframe 里都能加载；只能放一个文件的地方，可以把 `index.html` 里的 `<script src="dist/game.js"></script>` 换成内联了整个包的 `<script>`。

改过 `src/` 之后先 `npm run build`，再跑 `npm test` 和 `npm run smoke`。

### 目录

```
index.html        页面骨架与全部样式
dist/game.js      打包产物（three.js 一并打入，单个普通脚本）
src/main.js       入口：渲染器、共享上下文、状态机、主循环、调试钩子
src/config.js     全部可调数值（武器、感染者、波次、掉落、画质档位）
src/events.js     事件总线与事件目录        src/storage.js  本地存储的安全封装
src/world.js      场景、灯光、碰撞体          src/nav.js      网格流场寻路
src/waves.js      波次导演                    src/zombies.js  感染者（实例化渲染、AI、动画）
src/player.js     移动与受伤                  src/input.js    键鼠 / 触屏 / 鼠标锁定
src/weapons.js    武器、手雷、第一人称模型    src/pickups.js  掉落物与补给箱
src/barrels.js    油桶                        src/effects.js  粒子、弹道、贴花
src/audio.js      全合成音效与配乐            src/hud.js      HUD 与菜单
src/score.js      计分与连杀                  src/mathutil.js 数学与射线工具
tools/build.mjs   打包                        tools/serve.mjs 静态服务
tools/smoke.mjs   冒烟测试                    tools/shot.mjs  截图
tools/lib/browser.mjs  无头浏览器辅助（打开页面、应答鼠标锁定请求）
test/             单元测试
```

依赖只有 three.js（0.170.0）和 esbuild，均为开发依赖。运行时除了可选的网络字体（加载不到就用系统字体）之外不发任何网络请求。
