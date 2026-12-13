# 尸潮之夜 · Night of the Horde

一款在浏览器里直接玩的第一人称 3D 打僵尸波次生存射击游戏。场景是月夜下的废弃加油站：守住自己，撑过一波强过一波的尸潮。

- 三把武器：手枪（无限备弹）、霰弹枪（第 1 波后空投）、突击步枪（第 3 波后空投），外加手雷
- 六种感染者：行尸、疾行者、喷吐者、自爆者、巨尸，以及每 5 波出现一次的尸王
- 爆头加成、连杀倍率、掉落物（弹药 / 医疗包 / 手雷 / 双倍伤害 / 无限弹药）、可引爆的油桶
- 键盘鼠标和触屏都能玩；拿不到鼠标锁定时（例如嵌在沙箱页面里）自动改用备用视角方式

## 怎么玩

直接用浏览器打开 `index.html` 即可（它只加载同目录下的 `dist/game.js`）。也可以起一个本地静态服务：

```bash
npm install
npm run build      # 生成 dist/game.js
npm run serve      # http://127.0.0.1:8080/
```

| 操作 | 键鼠 | 触屏 |
| --- | --- | --- |
| 移动 | W A S D / 方向键 | 左半屏摇杆（推到底冲刺） |
| 视角 | 鼠标 | 右半屏滑动 |
| 开火 | 鼠标左键 | 开火键；准星对准感染者时自动开火（可在设置里关） |
| 瞄准 | 鼠标右键 | — |
| 换弹 | R | 换弹键 |
| 手雷 | G | 手雷键 |
| 跳跃 / 冲刺 | 空格 / Shift | 跳跃键 / 摇杆推到底 |
| 切换武器 | 1 2 3、Q、滚轮 | 切枪键 |
| 暂停 | Esc / P | 右上角暂停键 |

## 开发

```bash
npm run watch                 # 边改边打包（未压缩，带 source map）
npm test                      # 纯逻辑单元测试（寻路、波次、数学、计分）
npm run smoke                 # 无头浏览器整局冒烟测试：开局 → 机器人打三波 → 暂停 → 死亡 → 重开 → 触屏
node tools/shot.mjs --game --out a.png   # 截图
```

冒烟测试和截图工具需要 Playwright 与 Chromium（没有显卡时用软件 WebGL，帧率很低属正常）。

调试钩子在 `window.__game`：`debug.god`（无敌）、`debug.bot`（自动游玩）、`debug.timeScale`（快进）、`debug.noSpawn`、`debug.renderEvery`、`snapshot()`。

### 目录

```
index.html        页面骨架与全部样式
dist/game.js      打包产物（three.js 一并打入，单个普通脚本）
src/main.js       入口：渲染器、共享上下文、状态机、主循环
src/config.js     全部可调数值（武器、感染者、波次、掉落、画质档位）
src/world.js      场景、灯光、碰撞体          src/nav.js      网格流场寻路
src/waves.js      波次导演                    src/zombies.js  感染者（实例化渲染、AI、动画）
src/player.js     移动与受伤                  src/input.js    键鼠 / 触屏 / 指针锁定
src/weapons.js    武器、手雷、第一人称模型    src/pickups.js  掉落物与补给箱
src/barrels.js    油桶                        src/effects.js  粒子、弹道、贴花
src/audio.js      全合成音效与配乐            src/hud.js      HUD 与菜单
tools/            打包、静态服务、截图、冒烟测试
test/             单元测试
```

依赖只有 three.js（0.170.0）和 esbuild，均为开发依赖；运行时没有任何外部请求（网络字体是可选的，加载不到会回退到系统字体）。
