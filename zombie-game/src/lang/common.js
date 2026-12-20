// Names the whole game shares: its title, the weapons, the infected. Every module that shows one
// of them asks for it here ('common.weapon.' + id, 'common.zombie.' + type), so a name reads the
// same on the HUD, in a pickup notice and in a banner. The Chinese names match `name` in
// src/config.js (test/i18n.test.js holds the two together).
export const STRINGS = {
  zh: {
    'common.title': '尸潮之夜',
    'common.description': '尸潮之夜是一款在浏览器里直接游玩的第一人称 3D 打僵尸波次生存射击游戏，也可以叫打僵尸 3D 射击游戏或 zombie survival FPS。玩家独自守在月光下的废弃加油站，用手枪、霰弹枪、冲锋枪、突击步枪、狙击枪、榴弹发射器和手雷挡住一波强过一波的尸潮和尸王，争取更高的分数和波次。画面是冷色月夜、钠灯暖光和浓雾，界面像做旧的应急告示牌，支持键盘鼠标和触屏。',
    'common.weapon.pistol': '手枪',
    'common.weapon.shotgun': '霰弹枪',
    'common.weapon.rifle': '突击步枪',
    'common.weapon.smg': '冲锋枪',
    'common.weapon.sniper': '狙击枪',
    'common.weapon.launcher': '榴弹发射器',
    'common.zombie.walker': '行尸',
    'common.zombie.runner': '疾行者',
    'common.zombie.spitter': '喷吐者',
    'common.zombie.exploder': '爆裂者',
    'common.zombie.brute': '屠夫',
    'common.zombie.boss': '尸王',
    'common.grenade': '手雷',
  },
  en: {
    'common.title': 'Night of the Horde',
    'common.description': 'Night of the Horde is a first-person 3D zombie wave-survival shooter that plays right in the browser (zombie survival FPS). Alone at an abandoned gas station under the moon, the player holds off wave after wave of the infected and the Horde King with a pistol, a shotgun, an SMG, an assault rifle, a sniper rifle, a grenade launcher and grenades, chasing a higher score and a later wave. Cold moonlight, warm sodium lamps and thick fog; an interface like weathered emergency signage; keyboard and mouse or touch.',
    'common.weapon.pistol': 'Pistol',
    'common.weapon.shotgun': 'Shotgun',
    'common.weapon.rifle': 'Assault Rifle',
    'common.weapon.smg': 'SMG',
    'common.weapon.sniper': 'Sniper Rifle',
    'common.weapon.launcher': 'Grenade Launcher',
    'common.zombie.walker': 'Walker',
    'common.zombie.runner': 'Runner',
    'common.zombie.spitter': 'Spitter',
    'common.zombie.exploder': 'Burster',
    'common.zombie.brute': 'Butcher',
    'common.zombie.boss': 'Horde King',
    'common.grenade': 'Grenade',
  },
};
