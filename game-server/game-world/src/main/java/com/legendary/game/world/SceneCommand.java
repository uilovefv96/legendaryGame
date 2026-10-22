package com.legendary.game.world;

import java.util.Objects;

/**
 * 提交给场景线程执行的命令。
 *
 * <p>网络线程只能创建并提交命令，不能在提交过程中直接修改玩家、怪物或战斗状态。
 * 当前阶段通过 {@link #named(String, Runnable)} 兼容最小实验；后续进入场景、移动和
 * 攻击会分别实现为有明确字段的命令类，避免把业务数据藏在匿名代码块里。</p>
 */
@FunctionalInterface
public interface SceneCommand {

    /**
     * 执行命令。
     *
     * <p>该方法只能由场景 Tick 线程调用。命令本身不应该执行数据库、网络或磁盘等
     * 阻塞操作，否则会拖慢同一场景中的其他玩家。</p>
     */
    void execute(Scene scene);

    /**
     * 返回用于日志和排查的命令名称。
     *
     * <p>默认名称适合过渡阶段；正式业务命令应覆盖它，使用稳定的业务名称，便于
     * 观察队列积压和定位某类命令的异常。</p>
     */
    default String name() {
        return getClass().getSimpleName();
    }

    /**
     * 为当前小实验创建带名称的命令。
     *
     * <p>这是从匿名 {@link Runnable} 迁移到命令模型的过渡工厂。后续正式命令应使用
     * 独立类保存玩家 ID、输入序号等业务字段，而不是继续把状态捕获在 lambda 中。</p>
     */
    static SceneCommand named(String name, Runnable action) {
        Objects.requireNonNull(name, "name");
        Objects.requireNonNull(action, "action");
        if (name.isBlank()) {
            throw new IllegalArgumentException("name must not be blank");
        }
        return new SceneCommand() {
            @Override
            public void execute(Scene scene) {
                action.run();
            }

            @Override
            public String name() {
                return name;
            }
        };
    }
}
