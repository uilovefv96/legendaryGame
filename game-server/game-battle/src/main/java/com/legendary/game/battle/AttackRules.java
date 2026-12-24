package com.legendary.game.battle;

/**
 * 第一版普通攻击规则。
 *
 * <p>规则类不依赖网络、场景和持久化，只表达技能编号、攻击距离、伤害和冷却参数。
 * 这样可以单独测试规则，也避免把“客户端请求到了”误当成“攻击一定成功”。</p>
 */
public final class AttackRules {
    public static final int BASIC_ATTACK_SKILL_ID = 1;
    public static final int BASIC_ATTACK_DAMAGE = 10;
    public static final int BASIC_ATTACK_RANGE = 1;
    public static final int BASIC_ATTACK_COOLDOWN_TICKS = 2;

    /** 技能 2：万剑归宗，中程飞剑打击，冷却更长但射程可达 3 格。 */
    public static final int SWORDS_RAIN_SKILL_ID = 2;
    public static final int SWORDS_RAIN_DAMAGE = 15;
    public static final int SWORDS_RAIN_RANGE = 3;
    public static final int SWORDS_RAIN_COOLDOWN_TICKS = 6;

    private AttackRules() {
    }

    public static SkillRule find(int skillId) {
        if (skillId == BASIC_ATTACK_SKILL_ID) {
            return new SkillRule(BASIC_ATTACK_SKILL_ID, BASIC_ATTACK_DAMAGE,
                    BASIC_ATTACK_RANGE, BASIC_ATTACK_COOLDOWN_TICKS);
        }
        if (skillId == SWORDS_RAIN_SKILL_ID) {
            return new SkillRule(SWORDS_RAIN_SKILL_ID, SWORDS_RAIN_DAMAGE,
                    SWORDS_RAIN_RANGE, SWORDS_RAIN_COOLDOWN_TICKS);
        }
        return null;
    }

    public record SkillRule(int skillId, int damage, int range, int cooldownTicks) {
    }
}
