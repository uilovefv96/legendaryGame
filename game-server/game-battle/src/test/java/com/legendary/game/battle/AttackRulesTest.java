package com.legendary.game.battle;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

class AttackRulesTest {
    @Test
    void basicAttackHasExplicitRuleValues() {
        AttackRules.SkillRule rule = AttackRules.find(AttackRules.BASIC_ATTACK_SKILL_ID);

        assertEquals(10, rule.damage());
        assertEquals(1, rule.range());
        assertEquals(2, rule.cooldownTicks());
    }

    @Test
    void unknownSkillIsRejectedByRuleLookup() {
        assertNull(AttackRules.find(999));
    }
}
