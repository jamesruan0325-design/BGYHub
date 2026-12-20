// Strings of everything that is not the HUD: the touch controls and look hints (src/input.js),
// pickup notices (src/pickups.js), messages of the page itself (src/main.js). Keys start with 'game.'.
export const STRINGS = {
  zh: {
    // The free-cursor hint: one of the first two as its first line, the third as its second.
    'game.hint.unlocked': '鼠标未锁定',
    'game.hint.relock': '点击画面可重新锁定鼠标',
    'game.hint.edges': '光标停在画面边缘持续转动',

    // Touch buttons: the label under the icon. A screen reader is told the same, except for the
    // weapon button and the scope button, whose names say what they do. The scope button is there
    // with a gun that has a scope; with the scope up it reads the other way (unscope).
    'game.touch.fire': '开火',
    'game.touch.jump': '跳跃',
    'game.touch.reload': '换弹',
    'game.touch.grenade': '手雷',
    'game.touch.swap': '武器',
    'game.touch.swapName': '切换武器',
    'game.touch.scope': '开镜',
    'game.touch.scopeName': '开镜',
    'game.touch.unscope': '关镜',
    'game.touch.unscopeName': '关镜',
    'game.touch.pause': '暂停',

    // Loot the player walked into and could not use.
    'game.full.ammo': '备弹已满',
    'game.full.health': '生命值已满',
    'game.full.grenade': '手雷已满',

    // Loot collected.
    'game.loot.ammo': '弹药补给',
    'game.loot.health': '医疗包 +{n}',
    'game.loot.grenade': '手雷 +1',
    'game.loot.double': '双倍伤害',
    'game.loot.infinite': '无限弹药',

    // Crates: dropped, opened. A supply crate lists what it gave, each part after a separator. The ammo
    // part only says that there was ammunition: most guns are filled up, the grenade launcher is given 4.
    'game.drop.weapon': '武器空投：{name}',
    'game.drop.supply': '补给已空投',
    'game.crate.weapon': '获得 {name}',
    'game.crate.supply': '补给箱',
    'game.crate.separator': ' · ',
    'game.crate.ammo': '弹药',
    'game.crate.grenade': '手雷 +1',
    'game.crate.health': '生命 +{n}',

    // The page itself: it could not start, it stopped, its picture is gone for a while.
    'game.page.bootFailed': '游戏启动失败，请刷新页面重试；若仍无法运行，请换用新版 Chrome、Edge 或 Safari。',
    'game.page.runFailed': '游戏运行出错，请刷新页面重试。',
    'game.page.contextLost': '画面中断，正在恢复…若长时间未恢复，请刷新页面重试。',
    'game.page.noCanvas': '页面缺少 #game-canvas，无法启动游戏。',
    'game.page.noWebGL': '无法创建 WebGL 画面。请换用支持 WebGL 的浏览器，或在浏览器设置中开启硬件加速后重试。',
  },
  en: {
    'game.hint.unlocked': 'Mouse not locked',
    'game.hint.relock': 'Click to lock the mouse again',
    // Where the plate is too narrow for the second line, its last two words go to the next together.
    'game.hint.edges': 'Cursor at a screen edge keeps\u00a0turning',

    'game.touch.fire': 'Fire',
    'game.touch.jump': 'Jump',
    'game.touch.reload': 'Reload',
    'game.touch.grenade': 'Grenade',
    'game.touch.swap': 'Weapon',
    'game.touch.swapName': 'Switch weapon',
    'game.touch.scope': 'Scope',
    'game.touch.scopeName': 'Raise scope',
    'game.touch.unscope': 'Unscope',
    'game.touch.unscopeName': 'Lower scope',
    'game.touch.pause': 'Pause',

    'game.full.ammo': 'Reserve full',
    'game.full.health': 'Health full',
    'game.full.grenade': 'Grenades full',

    'game.loot.ammo': 'Ammo',
    'game.loot.health': 'Medkit +{n}',
    'game.loot.grenade': 'Grenade +1',
    'game.loot.double': 'Double damage',
    'game.loot.infinite': 'Infinite ammo',

    'game.drop.weapon': 'Weapon drop: {name}',
    'game.drop.supply': 'Supply drop landed',
    'game.crate.weapon': '{name} acquired',
    'game.crate.supply': 'Supply crate',
    'game.crate.separator': ' · ',
    'game.crate.ammo': 'ammo',
    'game.crate.grenade': 'grenade +1',
    'game.crate.health': 'health +{n}',

    'game.page.bootFailed': 'The game could not start. Reload the page; if it still fails, try a current version of Chrome, Edge or Safari.',
    'game.page.runFailed': 'The game hit an error. Reload the page to try again.',
    // The spaces inside a clause do not break: a plate of two lines breaks between its sentences, as
    // the Chinese one does. Three full stops and not the ellipsis character, which a Chinese face
    // draws at mid-height wherever one is the fallback.
    'game.page.contextLost': 'Picture\u00a0lost, restoring... If\u00a0it\u00a0stays\u00a0lost, reload\u00a0the\u00a0page.',
    'game.page.noCanvas': 'The page has no #game-canvas: the game cannot start.',
    'game.page.noWebGL': 'WebGL is not available. Use a browser that supports it, or turn on hardware acceleration in the browser settings, then reload.',
  },
};
