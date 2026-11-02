package com.legendary.game.world;

/** 怪物对外暴露的只读状态快照。 */
public record MonsterSnapshot(String monsterId, int x, int y, int health) {
}
